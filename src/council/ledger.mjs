// Persistent anti-reviewer-shopping & cross-round P0/P1 issue ledger.
// Zero delete APIs: uses atomic temp-write + renameSync for safe state persistence.
// Tracks:
// - dossier_sha256 + venue_id (blocks silent "reviewer shopping" rerolls on identical drafts)
// - Unresolved P0/P1 issues carried forward into revision rounds (Tier-3 Delta re-review)
// - Adjudication history for the binomial rubber-stamp detector (N_min = 14)

import fs from 'node:fs';
import path from 'node:path';
import { writeFileAtomicNoDelete } from '../core/path-safety.mjs';
import { evaluateRubberStampHealth } from './math-gate.mjs';

const DEFAULT_STATE = {
  version: 1,
  dailySpendUsd: {},
  runs: [],
  adjudications: []
};

export function loadLedger(ledgerPath) {
  if (!ledgerPath || !fs.existsSync(ledgerPath)) {
    return structuredClone(DEFAULT_STATE);
  }
  try {
    const raw = fs.readFileSync(ledgerPath, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      version: 1,
      dailySpendUsd: parsed.dailySpendUsd ?? {},
      runs: Array.isArray(parsed.runs) ? parsed.runs : [],
      adjudications: Array.isArray(parsed.adjudications) ? parsed.adjudications : []
    };
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

export function saveLedger(ledgerPath, state) {
  if (!ledgerPath) return;
  writeFileAtomicNoDelete(ledgerPath, JSON.stringify(state, null, 2) + '\n');
}

export function checkReviewerShopping(ledger, dossierSha256, venueId, options = {}) {
  const prior = ledger.runs.find((r) => r.dossierSha256 === dossierSha256 && r.venueId === venueId);
  if (!prior) {
    return { blocked: false, priorRun: null };
  }
  if (options.allowRecheck) {
    return {
      blocked: false,
      priorRun: prior,
      warning: `Recheck explicitly authorized on identical dossier ${dossierSha256.slice(0, 12)} for ${venueId} (prior verdict: ${prior.verdict}).`
    };
  }
  return {
    blocked: true,
    priorRun: prior,
    reason: `NO_REVIEWER_SHOPPING: Identical manuscript (${dossierSha256.slice(0, 12)}) was already reviewed for ${venueId} at ${prior.timestamp} (verdict: ${prior.verdict}). Revise the manuscript or pass --allow-recheck for audited re-evaluation.`
  };
}

export function getRevisionContext(ledger, prevShaPrefix, venueId) {
  if (!prevShaPrefix) {
    return { found: false, priorRun: null, openIssues: [], wakeupSeats: [] };
  }
  const prior = [...ledger.runs].reverse().find((r) =>
    r.dossierSha256.startsWith(prevShaPrefix) && (!venueId || r.venueId === venueId)
  );
  if (!prior) {
    return { found: false, priorRun: null, openIssues: [], wakeupSeats: [] };
  }
  const openIssues = (prior.openHighIssues ?? []).filter((i) => !i.resolved);
  const wakeupSeats = [...new Set(openIssues.map((i) => i.seatId).filter(Boolean))];
  return {
    found: true,
    priorRun: prior,
    openIssues,
    wakeupSeats: wakeupSeats.length > 0 ? wakeupSeats : ['methods-rigor']
  };
}

export function recordCouncilRun(ledger, runRecord) {
  const day = (runRecord.timestamp ?? new Date().toISOString()).slice(0, 10);
  const spend = Number(runRecord.actualCostUsd ?? 0);
  ledger.dailySpendUsd[day] = Number(((ledger.dailySpendUsd[day] ?? 0) + spend).toFixed(6));

  ledger.runs.push({
    runId: runRecord.runId,
    timestamp: runRecord.timestamp ?? new Date().toISOString(),
    dossierSha256: runRecord.dossierSha256,
    venueId: runRecord.venueId,
    tier: runRecord.tier,
    verdict: runRecord.verdict,
    meanEffectiveScore: runRecord.meanEffectiveScore,
    actualCostUsd: spend,
    revisionOf: runRecord.revisionOf ?? null,
    openHighIssues: runRecord.openHighIssues ?? []
  });

  // Bounded history (keep most recent 500 entries without deleting files)
  if (ledger.runs.length > 500) {
    ledger.runs = ledger.runs.slice(-500);
  }

  if (!runRecord.excludeFromAdjudications && runRecord.verdict !== 'PARTIAL_HALTED') {
    ledger.adjudications.push({
      timestamp: runRecord.timestamp ?? new Date().toISOString(),
      venueId: runRecord.venueId,
      dossierSha256: runRecord.dossierSha256,
      verdict: runRecord.verdict
    });
    if (ledger.adjudications.length > 500) {
      ledger.adjudications = ledger.adjudications.slice(-500);
    }
  }

  return evaluateRubberStampHealth(ledger.adjudications);
}

export function getTodaySpendUsd(ledger, dateStr = null) {
  const day = dateStr ?? new Date().toISOString().slice(0, 10);
  return Number(ledger.dailySpendUsd?.[day] ?? 0);
}

export function defaultLedgerPath(workspaceDir) {
  return path.join(path.resolve(workspaceDir), '.venuegate', 'ledger.json');
}
