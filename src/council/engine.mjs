// Clean-Room blind multi-seat peer-review engine (Fast / Standard / Deep / Tier-3 Delta).
// Orchestrates:
// 1. Tier-0 $0 deterministic preflight (optional Early-Exit HOLD on BLOCKER)
// 2. Tier-1 SHA-256 enveloped anchored dossier + anti-reviewer-shopping ledger check
// 3. Tier-2 1+N cache-warmup scheduling (Seat 1 warms prefix cache -> Seat 2 cache-miss tripwire -> parallel fan-out; Ollama runs serial KV reuse)
// 4. Isolation state machine (sealInitialReviews verifies blind independence before aggregation/arbitration)
// 5. Mechanical mathematical gatekeeper + persistent ledger + itemized USD receipt

import crypto from 'node:crypto';
import path from 'node:path';
import { runTier0Preflight } from '../tier0/preflight.mjs';
import { flattenLatexProject } from '../tier0/latex-parser.mjs';
import { ingestManuscriptPath, isRichOrArchiveFilePath } from '../core/ingest.mjs';
import { buildFrozenDossier, verifyDossierEnvelope } from './dossier.mjs';
import { aggregateCouncilDecision, validateSeatBallot } from './math-gate.mjs';
import {
  TIER_CONFIGS,
  buildSharedSystemPrefix,
  buildSeatUserSuffix,
  choosePoolRouting,
  estimateBudgetBounds,
  checkPreFlightBudget,
  checkSeat2CacheTripwire,
  computeActualCallCostUsd,
  getPricing
} from './budget.mjs';
import { invokeSeatProvider } from './providers.mjs';
import {
  loadLedger,
  saveLedger,
  checkReviewerShopping,
  getRevisionContext,
  recordCouncilRun,
  getTodaySpendUsd
} from './ledger.mjs';

export const COUNCIL_SEAT_ROSTER = Object.freeze([
  {
    id: 'area-chair-triage',
    title: 'Area Chair / Editor Triage',
    focus: 'Scope fit, contribution ceiling, archival completeness, and venue-specific desk-reject risks.',
    pool: 'fast',
    thinkingBudget: 0
  },
  {
    id: 'methods-rigor',
    title: 'Methods & Theoretical Rigor Specialist',
    focus: 'Proof/algorithm soundness, data-split isolation, leakage traps, statistical validity, and ablation discipline.',
    pool: 'strong',
    thinkingBudget: 1500
  },
  {
    id: 'skeptic-adversary',
    title: 'Adversarial Skeptic & Baseline Auditor',
    focus: 'Weak/outdated baselines, overclaiming, threat model/adaptive attack gaps, failure modes, and fatal venue anti-patterns.',
    pool: 'strong',
    thinkingBudget: 1500
  },
  {
    id: 'reproducibility-ethics',
    title: 'Reproducibility, Artifacts & Ethics Auditor',
    focus: 'Code/data availability, artifact evaluability, IRB/ethics/AI-disclosure compliance, and claim-to-evidence traceability.',
    pool: 'fast',
    thinkingBudget: 0
  },
  {
    id: 'clarity-impact',
    title: 'Clarity, Positioning & Impact Reviewer',
    focus: 'Narrative clarity, figure/table legibility, related-work fairness, limitations honesty, and community impact.',
    pool: 'fast',
    thinkingBudget: 0
  }
]);

function selectSeats(tier, revisionContext) {
  if (tier === 'delta' && revisionContext?.found) {
    const wanted = new Set(revisionContext.wakeupSeats);
    const matched = COUNCIL_SEAT_ROSTER.filter((s) => wanted.has(s.id));
    // Wake every seat holding an open prior P0/P1 veto (bounded by roster size) so no veto is orphaned
    return matched.length > 0 ? matched : [COUNCIL_SEAT_ROSTER[1]];
  }
  if (tier === 'fast') return [COUNCIL_SEAT_ROSTER[0]];
  if (tier === 'standard') return [COUNCIL_SEAT_ROSTER[0], COUNCIL_SEAT_ROSTER[1], COUNCIL_SEAT_ROSTER[2]];
  return [...COUNCIL_SEAT_ROSTER];
}

export function sealInitialReviews(initialSeatResults) {
  if (!Array.isArray(initialSeatResults) || initialSeatResults.length === 0) {
    throw new Error('Cannot seal empty initial reviews.');
  }
  for (const r of initialSeatResults) {
    if (!r.blindIsolated) {
      throw new Error(`BLIND_ISOLATION_BREACH: seat ${r.seatId} did not execute in strict blind mode.`);
    }
  }
  const sealPayload = JSON.stringify(initialSeatResults.map((r) => ({ seatId: r.seatId, ballot: r.ballot })));
  return {
    sealed: true,
    seatCount: initialSeatResults.length,
    sealedAt: new Date().toISOString(),
    sealSha256: crypto.createHash('sha256').update(sealPayload, 'utf8').digest('hex')
  };
}

function reconcilePersistentOpenIssues(priorOpenIssues, seatResults) {
  if (!Array.isArray(priorOpenIssues) || priorOpenIssues.length === 0) {
    return [];
  }
  const bySeat = new Map();
  const explicitlyResolvedScoped = new Set();
  const explicitlyReopenedScoped = new Set();
  const explicitlyResolvedBare = new Set();
  const explicitlyReopenedBare = new Set();

  for (const r of seatResults) {
    const audit = validateSeatBallot(r.ballot);
    bySeat.set(r.seatId, { result: r, audit });
    const findings = Array.isArray(r.ballot?.findings) ? r.ballot.findings : [];
    for (const f of findings) {
      if (!f || !f.id) continue;
      const scopedKey = `${r.seatId}:${f.id}`;
      if (f.resolved === true) {
        explicitlyResolvedScoped.add(scopedKey);
        explicitlyResolvedBare.add(f.id);
      } else {
        explicitlyReopenedScoped.add(scopedKey);
        explicitlyReopenedBare.add(f.id);
      }
    }
  }

  const remaining = [];
  for (const issue of priorOpenIssues) {
    if (issue.resolved) continue;
    const hasSeat = Boolean(issue.seatId);
    // Scope explicit resolution strictly by seatId:id so Seat A resolving "F1" never erases Seat B's "F1"
    if (issue.id) {
      if (hasSeat) {
        const sk = `${issue.seatId}:${issue.id}`;
        if (explicitlyResolvedScoped.has(sk) && !explicitlyReopenedScoped.has(sk)) {
          continue;
        }
      } else if (explicitlyResolvedBare.has(issue.id) && !explicitlyReopenedBare.has(issue.id)) {
        continue;
      }
    }
    // Seat-level re-verification: only if the originating seat actually executed in this revision round,
    // did not re-raise this issue or any active finding of same/higher severity, and scored >= +1
    const seatEntry = hasSeat ? bySeat.get(issue.seatId) : null;
    const reopenedForSeat = hasSeat && issue.id && explicitlyReopenedScoped.has(`${issue.seatId}:${issue.id}`);
    if (seatEntry && !reopenedForSeat) {
      const sev = String(issue.severity ?? '').toUpperCase();
      const seatClearedSeverity = sev === 'P0'
        ? !seatEntry.audit.hasP0
        : (!seatEntry.audit.hasP0 && !seatEntry.audit.hasP1);
      if (seatClearedSeverity && seatEntry.audit.effectiveScore >= 1) {
        continue;
      }
    }
    remaining.push(issue);
  }
  return remaining;
}

function buildArbitrationSuffix(decision, seal) {
  const summaryRows = decision.seats.map((s) => ({
    seatId: s.seatId,
    role: s.role,
    effectiveScore: s.audit.effectiveScore,
    dMin: s.audit.dMin,
    highFindings: s.audit.unresolvedHighFindings.map((f) => ({ id: f.id, severity: f.severity, anchor: f.evidence_anchor, summary: f.summary }))
  }));
  return [
    'SEAT ROLE: meta-arbitrator (Post-Seal Divergence Arbitrator)',
    `SEAL_SHA256: ${seal.sealSha256}`,
    `SCORE_SPREAD: ${decision.scoreSpread} (>= 4 triggers short synthesis)`,
    'MANDATE: Reconcile disagreement across the sealed blind panel strictly from the dossier. You CANNOT override mechanical D_min < 1 or unresolved P0/P1 gates.',
    `SEALED_PANEL_SUMMARY: ${JSON.stringify(summaryRows)}`,
    'Return ONLY valid JSON matching the standard ballot schema.'
  ].join('\n');
}

export async function runCouncilReview({ manuscript, venue, options = {} }) {
  const tier = options.tier ?? 'standard';
  const cfg = TIER_CONFIGS[tier];
  if (!cfg) {
    throw new Error(`Unknown review tier "${tier}". Use fast, standard, deep, or delta.`);
  }

  const strongModel = options.model ?? 'mock/deterministic';
  const weakModel = options.weakModel ?? strongModel;
  const routing = choosePoolRouting(strongModel, weakModel);

  // Read and expand real manuscript contents when a file path is provided (supports .tex, .zip, .tar.gz, .pdf, .docx, .md, .ipynb, etc.)
  let manuscriptText = String(manuscript ?? '');
  let extraBib = options.bibContent ?? '';
  let extraLog = options.logContent ?? '';
  let extraCodeFiles = Array.isArray(options.codeFiles) ? [...options.codeFiles] : [];
  let extraIngestWarnings = Array.isArray(options.ingestWarnings) ? [...options.ingestWarnings] : [];
  let ingestedArchive = false;
  if (options.isFilePath) {
    const absPath = path.resolve(manuscript);
    if (isRichOrArchiveFilePath(absPath)) {
      const ingested = ingestManuscriptPath(absPath);
      manuscriptText = ingested.manuscript;
      if (!extraBib && ingested.bibContent) extraBib = ingested.bibContent;
      if (!extraLog && ingested.logContent) extraLog = ingested.logContent;
      if (ingested.codeFiles.length > 0) extraCodeFiles = [...extraCodeFiles, ...ingested.codeFiles];
      if (ingested.warnings.length > 0) extraIngestWarnings = [...extraIngestWarnings, ...ingested.warnings];
      ingestedArchive = true;
    } else {
      const flat = flattenLatexProject(absPath, options.projectRoot ?? path.dirname(absPath));
      manuscriptText = flat.rawSource ?? flat.source;
    }
  }

  // Step 1: Tier-0 $0 deterministic preflight
  const tier0 = options.tier0Report ?? runTier0Preflight(ingestedArchive ? manuscriptText : manuscript, venue, {
    isFilePath: ingestedArchive ? false : options.isFilePath,
    projectRoot: options.projectRoot,
    bibContent: extraBib,
    codeDir: options.codeDir,
    codeContent: options.codeContent,
    codeFiles: extraCodeFiles,
    ingestWarnings: extraIngestWarnings,
    logContent: extraLog,
    isConferenceExtension: options.isConferenceExtension
  });

  if (tier0.earlyExitHold && !options.forcePastTier0) {
    return {
      status: 'EARLY_EXIT_TIER0_HOLD',
      venue: tier0.venue,
      tier,
      tier0,
      dossier: null,
      decision: {
        verdict: 'REJECT',
        blockReasons: ['TIER0_DESK_REJECT_BLOCKER'],
        meanEffectiveScore: -3,
        seats: []
      },
      budget: {
        actualCostUsd: 0,
        callsMade: 0,
        savedByEarlyExit: true
      }
    };
  }

  // Step 2: Tier-1 Compact Anchored Dossier & SHA-256 Envelope (always operates on real manuscript contents)
  const dossier = buildFrozenDossier(manuscriptText, venue, tier0, {
    maxChars: options.maxDossierChars,
    redactTerms: options.redactTerms,
    redactAffiliations: options.redactAffiliations,
    hasBibliography: Boolean(extraBib || (tier0.parsedMetrics?.bibEntryCount > 0)),
    hasCode: Boolean(options.codeDir || options.codeContent || extraCodeFiles.length > 0),
    requireFullPackage: Boolean(options.requireFullPackage)
  });

  if (!verifyDossierEnvelope(dossier.envelopedText, dossier.envelopeHash16)) {
    throw new Error('DOSSIER_ENVELOPE_INTEGRITY_FAILED');
  }

  // Step 3: Anti-Reviewer-Shopping & Tier-3 Revision Ledger
  const ledger = loadLedger(options.ledgerPath);
  const shoppingCheck = checkReviewerShopping(ledger, dossier.dossierSha256, venue.id, {
    allowRecheck: Boolean(options.allowRecheck)
  });
  if (shoppingCheck.blocked) {
    return {
      status: 'BLOCKED_NO_REVIEWER_SHOPPING',
      reason: shoppingCheck.reason,
      priorRun: shoppingCheck.priorRun,
      venue: tier0.venue,
      tier,
      tier0,
      dossier: { dossierSha256: dossier.dossierSha256, envelopeHash16: dossier.envelopeHash16 },
      budget: { actualCostUsd: 0, callsMade: 0 }
    };
  }

  const revisionContext = getRevisionContext(ledger, options.revisionOf, venue.id);
  const seats = selectSeats(tier, revisionContext);
  const seatModelFor = (seat) => (routing.strategy === 'dual_pool' && seat.pool === 'fast') ? weakModel : strongModel;
  const seatModels = seats.map(seatModelFor);
  const effectiveMaxCallsDag = tier === 'delta' ? Math.max(cfg.maxCallsDag, seats.length) : cfg.maxCallsDag;

  // Step 4: Build byte-identical shared system prefix & check Pre-Flight Hard Budget Caps
  const systemPrefix = buildSharedSystemPrefix(venue, dossier);
  const systemTokens = Math.ceil(systemPrefix.length / 4);
  const bounds = estimateBudgetBounds({
    systemTokens,
    tier,
    modelId: strongModel,
    seatCountOverride: seats.length,
    seatModels,
    maxCallsDagOverride: effectiveMaxCallsDag
  });

  const maxBudgetUsd = options.maxBudgetUsd ?? cfg.defaultMaxBudgetUsd;
  const dailyCapUsd = options.dailyCapUsd ?? null;
  const spentTodayUsd = getTodaySpendUsd(ledger);

  const preflightBudget = checkPreFlightBudget({ bounds, maxBudgetUsd, dailyCapUsd, spentTodayUsd });
  if (!preflightBudget.allowed) {
    return {
      status: 'HALTED_BUDGET_CAP',
      code: preflightBudget.code,
      reason: preflightBudget.message,
      venue: tier0.venue,
      tier,
      tier0,
      bounds,
      budget: { actualCostUsd: 0, callsMade: 0 }
    };
  }

  if (options.dryRun) {
    return {
      status: 'DRY_RUN_ESTIMATE',
      venue: tier0.venue,
      tier,
      routing,
      seats: seats.map((s) => s.id),
      tier0,
      dossier: {
        dossierSha256: dossier.dossierSha256,
        envelopeHash16: dossier.envelopeHash16,
        estimatedTokens: dossier.estimatedTokens,
        incompletePackage: dossier.incompletePackage
      },
      bounds
    };
  }

  // Step 5: Tier-2 Blind Panel Execution (1+N Cache Warmup per model pool; Ollama forces serial KV reuse)
  const runSeat = async (seat, index) => {
    const modelForSeat = seatModelFor(seat);
    const userSuffix = buildSeatUserSuffix(seat, revisionContext);
    const result = await invokeSeatProvider({
      modelId: modelForSeat,
      systemPrefix,
      userSuffix,
      maxOutputTokens: cfg.maxOutputTokensPerSeat,
      seat: { ...seat, index },
      venue,
      tier0Report: tier0,
      options
    });
    const costUsd = computeActualCallCostUsd(result.usage, modelForSeat);
    return {
      seatId: seat.id,
      role: seat.title,
      model: modelForSeat,
      blindIsolated: true,
      ballot: result.ballot,
      usage: result.usage,
      costUsd
    };
  };

  // Order execution so if any model pool has >=2 seats, prioritize the highest-input-cost repeated model
  // (e.g., strongModel in Dual-Pool Deep) to warm cache on Call 1 and probe cache-hit on Call 2
  const modelCounts = new Map();
  for (const s of seats) {
    const m = seatModelFor(s);
    modelCounts.set(m, (modelCounts.get(m) ?? 0) + 1);
  }
  const repeatedModel = [...modelCounts.entries()]
    .filter(([, cnt]) => cnt >= 2)
    .sort((a, b) => getPricing(b[0]).input - getPricing(a[0]).input)[0]?.[0] ?? null;
  const executionPlan = repeatedModel
    ? [
        ...seats.filter((s) => seatModelFor(s) === repeatedModel).slice(0, 2),
        ...seats.filter((s) => seatModelFor(s) === repeatedModel).slice(2),
        ...seats.filter((s) => seatModelFor(s) !== repeatedModel)
      ]
    : [...seats];

  const seatResults = [];
  let totalCostUsd = 0;
  let callsMade = 0;
  let tripwireNotice = null;
  const warmedModels = new Set();
  const isSerialProvider = Boolean(getPricing(strongModel).serialKv) ||
    (routing.strategy === 'dual_pool' && Boolean(getPricing(weakModel).serialKv));

  // Seat 1 warms its model pool's shared system prefix cache
  const first = await runSeat(executionPlan[0], 0);
  seatResults.push(first);
  warmedModels.add(first.model);
  totalCostUsd += first.costUsd;
  callsMade += 1;

  if (executionPlan.length > 1) {
    if (typeof maxBudgetUsd === 'number' && totalCostUsd >= maxBudgetUsd && getPricing(seatModelFor(executionPlan[1])).input > 0) {
      tripwireNotice = {
        trip: true,
        code: 'RUNTIME_BUDGET_CAP_REACHED',
        projectedTotalUsd: Number(totalCostUsd.toFixed(6)),
        message: `Running spend ($${totalCostUsd.toFixed(4)}) reached --max-budget-usd ($${maxBudgetUsd.toFixed(4)}) after Seat 1; halting remaining seats.`
      };
    } else {
      // Seat 2 executes next; if it shares a warmed model pool, verify prefix cache hit via Seat-2 Tripwire
      const second = await runSeat(executionPlan[1], 1);
      const secondSharesWarmedPool = warmedModels.has(second.model);
      seatResults.push(second);
      warmedModels.add(second.model);
      totalCostUsd += second.costUsd;
      callsMade += 1;

      const remainingSeats = executionPlan.slice(2);
      if (remainingSeats.length > 0) {
        if (typeof maxBudgetUsd === 'number' && totalCostUsd >= maxBudgetUsd && remainingSeats.some((s) => getPricing(seatModelFor(s)).input > 0)) {
          tripwireNotice = {
            trip: true,
            code: 'RUNTIME_BUDGET_CAP_REACHED',
            projectedTotalUsd: Number(totalCostUsd.toFixed(6)),
            message: `Running spend ($${totalCostUsd.toFixed(4)}) reached --max-budget-usd ($${maxBudgetUsd.toFixed(4)}) after Seat 2; halting remaining seats.`
          };
        } else {
          const trip = secondSharesWarmedPool
            ? checkSeat2CacheTripwire({
                seat2Usage: second.usage,
                remainingSeats: remainingSeats.length,
                remainingSeatModels: remainingSeats.map(seatModelFor),
                maxOutputTokensPerSeat: cfg.maxOutputTokensPerSeat,
                systemTokens,
                suffixTokens: 550,
                modelId: second.model,
                spentSoFarUsd: totalCostUsd,
                maxBudgetUsd
              })
            : { trip: false };

          if (trip.trip) {
            tripwireNotice = trip;
          } else if (isSerialProvider) {
            for (let i = 0; i < remainingSeats.length; i += 1) {
              if (callsMade >= effectiveMaxCallsDag) break;
              if (typeof maxBudgetUsd === 'number' && totalCostUsd >= maxBudgetUsd && getPricing(seatModelFor(remainingSeats[i])).input > 0) {
                tripwireNotice = {
                  trip: true,
                  code: 'RUNTIME_BUDGET_CAP_REACHED',
                  projectedTotalUsd: Number(totalCostUsd.toFixed(6)),
                  message: `Running spend ($${totalCostUsd.toFixed(4)}) reached --max-budget-usd ($${maxBudgetUsd.toFixed(4)}); halting remaining seats.`
                };
                break;
              }
              const res = await runSeat(remainingSeats[i], i + 2);
              seatResults.push(res);
              warmedModels.add(res.model);
              totalCostUsd += res.costUsd;
              callsMade += 1;
            }
          } else {
            const fanOut = await Promise.all(
              remainingSeats.slice(0, effectiveMaxCallsDag - callsMade).map((s, idx) => runSeat(s, idx + 2))
            );
            for (const res of fanOut) {
              seatResults.push(res);
              warmedModels.add(res.model);
              totalCostUsd += res.costUsd;
              callsMade += 1;
            }
          }
        }
      }
    }
  }

  // Restore canonical roster order for deterministic reporting
  const orderIndex = new Map(seats.map((s, idx) => [s.id, idx]));
  seatResults.sort((a, b) => (orderIndex.get(a.seatId) ?? 99) - (orderIndex.get(b.seatId) ?? 99));

  // Step 6: Seal Blind Initial Reviews -> Reconcile Prior Delta Issues -> Mechanical Math Gatekeeper
  const seal = sealInitialReviews(seatResults);
  const remainingPersistentOpenIssues = reconcilePersistentOpenIssues(revisionContext.openIssues, seatResults);
  const decision = aggregateCouncilDecision(seatResults, {
    incompletePackage: dossier.incompletePackage,
    partialHalted: Boolean(tripwireNotice),
    persistentOpenIssues: remainingPersistentOpenIssues,
    tier0EarlyExit: tier0.earlyExitHold
  });

  // Optional 6th short post-seal arbitration seat when Deep panel has high score divergence (spread >= 4)
  let arbitration = null;
  if (
    cfg.allowArbitration &&
    decision.needsArbitration &&
    !tripwireNotice &&
    callsMade < effectiveMaxCallsDag &&
    (typeof maxBudgetUsd !== 'number' || totalCostUsd < maxBudgetUsd || getPricing(strongModel).input === 0)
  ) {
    const arbSuffix = buildArbitrationSuffix(decision, seal);
    const arbRes = await invokeSeatProvider({
      modelId: strongModel,
      systemPrefix,
      userSuffix: arbSuffix,
      maxOutputTokens: Math.min(700, cfg.maxOutputTokensPerSeat),
      seat: { id: 'meta-arbitrator', title: 'Post-Seal Divergence Arbitrator', index: callsMade },
      venue,
      tier0Report: tier0,
      options
    });
    const arbCost = computeActualCallCostUsd(arbRes.usage, strongModel);
    totalCostUsd += arbCost;
    callsMade += 1;
    arbitration = {
      seatId: 'meta-arbitrator',
      model: strongModel,
      sealSha256: seal.sealSha256,
      ballot: arbRes.ballot,
      usage: arbRes.usage,
      costUsd: arbCost
    };
  }

  // Collect remaining + newly raised open P0/P1 issues for future Tier-3 Delta re-review ledger
  const openHighIssues = [...remainingPersistentOpenIssues];
  const seenOpenKeys = new Set(openHighIssues.map((i) => `${i.seatId}:${i.id}`));
  for (const s of decision.seats) {
    for (const f of s.audit.unresolvedHighFindings) {
      const k = `${s.seatId}:${f.id}`;
      if (seenOpenKeys.has(k)) continue;
      seenOpenKeys.add(k);
      openHighIssues.push({
        seatId: s.seatId,
        id: f.id,
        severity: String(f.severity ?? '').toUpperCase(),
        evidence_anchor: f.evidence_anchor,
        summary: f.summary,
        resolved: false
      });
    }
  }

  const runId = `vg-${Date.now().toString(36)}-${dossier.envelopeHash16.slice(0, 6)}`;
  const rubberStampHealth = recordCouncilRun(ledger, {
    runId,
    dossierSha256: dossier.dossierSha256,
    venueId: venue.id,
    tier,
    verdict: decision.verdict,
    meanEffectiveScore: decision.meanEffectiveScore,
    actualCostUsd: Number(totalCostUsd.toFixed(6)),
    revisionOf: options.revisionOf ?? null,
    openHighIssues,
    excludeFromAdjudications: Boolean(tripwireNotice)
  });
  if (options.ledgerPath) {
    saveLedger(options.ledgerPath, ledger);
  }

  const allExecutedCalls = arbitration ? [...seatResults, arbitration] : seatResults;
  const totalInput = allExecutedCalls.reduce((a, r) => a + (r.usage?.inputTokens ?? 0), 0);
  const totalCached = allExecutedCalls.reduce((a, r) => a + (r.usage?.cachedInputTokens ?? 0), 0);
  const totalOutput = allExecutedCalls.reduce((a, r) => a + (r.usage?.outputTokens ?? 0), 0);

  return {
    status: tripwireNotice ? 'PARTIAL_CACHE_MISS_HALTED' : 'COMPLETED',
    runId,
    venue: {
      id: venue.id,
      name: venue.name,
      full_name: venue.full_name,
      edition_verified: venue.provenance.edition_verified,
      kind: venue.kind,
      domain: venue.domain
    },
    tier,
    routing,
    seal,
    tier0,
    dossier: {
      dossierSha256: dossier.dossierSha256,
      envelopeHash16: dossier.envelopeHash16,
      estimatedTokens: dossier.estimatedTokens,
      incompletePackage: dossier.incompletePackage,
      incompleteReasons: dossier.incompleteReasons
    },
    decision,
    arbitration,
    tripwireNotice,
    rubberStampHealth,
    budget: {
      callsMade,
      maxCallsDag: effectiveMaxCallsDag,
      totalInputTokens: totalInput,
      totalCachedInputTokens: totalCached,
      cacheHitRatePct: totalInput > 0 ? Number(((totalCached / totalInput) * 100).toFixed(1)) : 0,
      totalOutputTokens: totalOutput,
      actualCostUsd: Number(totalCostUsd.toFixed(6)),
      estimatedCostUsd: bounds.expectedCostUsd,
      worstCaseCapUsd: maxBudgetUsd
    }
  };
}
