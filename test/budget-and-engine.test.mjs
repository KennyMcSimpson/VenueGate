import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  loadRegistry,
  findVenue,
  getPricing,
  choosePoolRouting,
  estimateBudgetBounds,
  computeActualCallCostUsd,
  checkPreFlightBudget,
  checkSeat2CacheTripwire,
  repairAndParseJson,
  runCouncilReview,
  renderHtmlReport,
  renderReadinessBadgeSvg,
  redactSecrets,
  TEN_CHARTER_DIMENSIONS
} from '../src/index.mjs';

const registry = loadRegistry();

const CLEAN_PAPER = `% venuegate:pages=7
\\documentclass[10pt,twocolumn,anonymous]{article}
\\begin{document}
\\begin{abstract}Synthetic study evaluating linear scaling across five balanced seeds.\\end{abstract}
\\section{Introduction}Synthetic baseline study.
\\section{Method}Clear methodology with controlled ablations.
\\section{Limitations}Bounded synthetic benchmarks.
\\section{AI Disclosure}No generative AI used for core prose.
\\end{document}
`;

describe('Budget Engine, 5 Circuit Breakers, Privacy Gate & HTML Report Safety', () => {
  it('enforces the 3.0x cache-split breakeven routing rule', () => {
    // Opus ($5) vs Sonnet ($3) => 1.67x < 3.0x => stay single pool
    const single = choosePoolRouting('anthropic/claude-opus-4.6', 'anthropic/claude-sonnet-4.6');
    assert.equal(single.strategy, 'single_pool_asymmetric_thinking');

    // GPT-5 ($1.25) vs GPT-5-Mini ($0.25) => 5.0x >= 3.0x => dual pool
    const dual = choosePoolRouting('openai/gpt-5', 'openai/gpt-5-mini');
    assert.equal(dual.strategy, 'dual_pool');
  });

  it('keeps Fast < $0.03, Standard < $0.15, and Deep Opus 4.6 < $0.40 on an 8k-token anchored dossier', () => {
    const fastGpt = estimateBudgetBounds({ systemTokens: 8000, tier: 'fast', modelId: 'openai/gpt-5-mini' });
    const stdSonnet = estimateBudgetBounds({ systemTokens: 8000, tier: 'standard', modelId: 'anthropic/claude-sonnet-4.6' });
    const deepOpus = estimateBudgetBounds({ systemTokens: 8000, tier: 'deep', modelId: 'anthropic/claude-opus-4.6' });
    assert.ok(fastGpt.expectedCostUsd < 0.03, `Fast cost too high: ${fastGpt.expectedCostUsd}`);
    assert.ok(stdSonnet.expectedCostUsd < 0.15, `Standard Sonnet cost too high: ${stdSonnet.expectedCostUsd}`);
    assert.ok(deepOpus.expectedCostUsd < 0.40, `Deep Opus cost too high: ${deepOpus.expectedCostUsd}`);
  });

  it('Circuit Breakers 1, 2, 3, and 5: preflight worst-case cap, JSON repair, Seat-2 cache-miss tripwire, and daily cap', () => {
    const bounds = estimateBudgetBounds({ systemTokens: 10000, tier: 'deep', modelId: 'anthropic/claude-opus-4.6' });
    const cb1 = checkPreFlightBudget({ bounds, maxBudgetUsd: 0.05, dailyCapUsd: 10, spentTodayUsd: 0 });
    assert.equal(cb1.allowed, false);
    assert.equal(cb1.code, 'PREFLIGHT_WORST_CASE_CAP_EXCEEDED');

    const cb5 = checkPreFlightBudget({ bounds, maxBudgetUsd: 5.0, dailyCapUsd: 0.20, spentTodayUsd: 0.15 });
    assert.equal(cb5.allowed, false);
    assert.equal(cb5.code, 'DAILY_CAP_EXCEEDED');

    const repaired = repairAndParseJson('Here is JSON:\n```json\n{"overall_score": 1, "items": [1, 2,],}\n```');
    assert.equal(repaired.overall_score, 1);
    assert.deepEqual(repaired.items, [1, 2]);

    const cb3 = checkSeat2CacheTripwire({
      seat2Usage: { inputTokens: 10000, cachedInputTokens: 0, outputTokens: 900 },
      remainingSeats: 3,
      systemTokens: 10000,
      suffixTokens: 550,
      modelId: 'anthropic/claude-opus-4.6',
      spentSoFarUsd: 0.15,
      maxBudgetUsd: 0.25
    });
    assert.equal(cb3.trip, true);
    assert.equal(cb3.code, 'SEAT2_CACHE_MISS_TRIPWIRE');
  });

  it('blocks free-tier Gemini provider unless --confirm-non-confidential is explicitly passed', async () => {
    await assert.rejects(
      () => runCouncilReview({
        manuscript: CLEAN_PAPER,
        venue: findVenue(registry, 'iclr'),
        options: { tier: 'fast', model: 'gemini-free/gemini-2.5-flash', allowRecheck: true }
      }),
      /PRIVACY_GATE_BLOCKED/
    );
  });

  it('runs full blind Standard and Deep reviews with --dry-run and live Mock, plus XSS-safe HTML & SVG export', async () => {
    const venue = findVenue(registry, 'iclr');
    const dry = await runCouncilReview({
      manuscript: CLEAN_PAPER,
      venue,
      options: { tier: 'standard', model: 'openai/gpt-5', dryRun: true, allowRecheck: true }
    });
    assert.equal(dry.status, 'DRY_RUN_ESTIMATE');
    assert.equal(dry.seats.length, 3);

    const res = await runCouncilReview({
      manuscript: CLEAN_PAPER,
      venue,
      options: { tier: 'deep', model: 'mock/deterministic', allowRecheck: true }
    });
    assert.equal(res.status, 'COMPLETED');
    assert.equal(res.seal.sealed, true);
    assert.equal(res.decision.seats.length, 5);
    assert.ok(res.budget.cacheHitRatePct > 50);

    // Inject hostile script-breakout string into venue name copy to verify HTML & SVG escaping
    const hostileReport = {
      ...res,
      venue: { ...res.venue, name: '</script><img src=x onerror=alert(1)>' }
    };
    const html = renderHtmlReport(hostileReport);
    assert.ok(!html.includes('innerHTML'));
    assert.ok(!html.includes('</script><img'));
    assert.ok(html.includes('\\u003c/script\\u003e'));

    const svg = renderReadinessBadgeSvg(hostileReport);
    assert.ok(svg.startsWith('<svg '));
    assert.ok(!svg.includes('<img src=x'));

    // Dynamic credential construction test (keeps test file clean of raw secret literals)
    const fakeKey = ['sk', 'proj', 'abcdefghijklmnopqrstuvwxyz123456'].join('-');
    const red = redactSecrets(`token=${fakeKey}`);
    assert.equal(red.count, 1);
    assert.ok(!red.text.includes(fakeKey));
  });

  it('red-team regressions: file-mode body delivery, Tier-3 Delta P0 resolution, fail-closed NaN caps, JSON-with-codeblock repair, dual-pool pricing/tripwire, 6th arbitration seat, aborted badges', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vg-rt-eng-'));
    const paperPath = path.join(tmpDir, 'paper.tex');
    const ledgerPath = path.join(tmpDir, 'ledger.json');
    const osdi = findVenue(registry, 'osdi');

    // P0-1 & P0-2: Real file mode delivers expanded paper body (not filename string) and Tier-3 Delta resolves fixed P0 -> ACCEPT
    fs.writeFileSync(paperPath, `% venuegate:pages=10
\\documentclass[10pt,twocolumn,anonymous]{article}
\\begin{document}
\\section{Evaluation}
We evaluate using microbenchmark only and average latency only.
\\end{document}`);
    const r1 = await runCouncilReview({
      manuscript: paperPath,
      venue: osdi,
      options: { isFilePath: true, tier: 'standard', model: 'mock/deterministic', ledgerPath }
    });
    assert.equal(r1.status, 'COMPLETED');
    assert.equal(r1.decision.verdict, 'REJECT', 'File-mode OSDI mutant must trigger P0 REJECT');

    // Negative control: cosmetic edit that does NOT fix the OSDI P0 defect MUST remain REJECT in Delta
    fs.writeFileSync(paperPath, `% venuegate:pages=10
\\documentclass[10pt,twocolumn,anonymous]{article}
\\begin{document}
\\section{Evaluation}
Cosmetic wording tweak, still microbenchmark only and average latency only.
\\end{document}`);
    const rUnfixed = await runCouncilReview({
      manuscript: paperPath,
      venue: osdi,
      options: { isFilePath: true, tier: 'delta', model: 'mock/deterministic', ledgerPath, revisionOf: r1.dossier.dossierSha256.slice(0, 12) }
    });
    assert.equal(rUnfixed.decision.verdict, 'REJECT', 'Unfixed P0 defect must stay REJECT in Delta');

    // Revise the SAME file on disk to fix the P0 defect -> dossierSha256 MUST change and Delta review MUST reconcile P0 -> ACCEPT
    fs.writeFileSync(paperPath, `% venuegate:pages=10
\\documentclass[10pt,twocolumn,anonymous]{article}
\\begin{document}
\\section{Evaluation}
We evaluate on real end-to-end cluster workloads reporting P99 tail latency and failure recovery overhead.
\\end{document}`);
    const r2 = await runCouncilReview({
      manuscript: paperPath,
      venue: osdi,
      options: { isFilePath: true, tier: 'delta', model: 'mock/deterministic', ledgerPath, revisionOf: r1.dossier.dossierSha256.slice(0, 12) }
    });
    assert.notEqual(r2.dossier.dossierSha256, r1.dossier.dossierSha256, 'Editing paper.tex must change dossierSha256');
    assert.equal(r2.status, 'COMPLETED');
    assert.equal(r2.decision.verdict, 'ACCEPT', `Expected Delta resolution ACCEPT, got ${r2.decision.verdict} (${JSON.stringify(r2.decision.blockReasons)})`);

    // P0-5: Fail-closed numeric budget guards on NaN, negative, and Infinity
    const bounds = estimateBudgetBounds({ systemTokens: 8000, tier: 'standard', modelId: 'openai/gpt-5' });
    assert.equal(checkPreFlightBudget({ bounds, maxBudgetUsd: Number.NaN, dailyCapUsd: null, spentTodayUsd: 0 }).allowed, false);
    assert.equal(checkPreFlightBudget({ bounds, maxBudgetUsd: -0.1, dailyCapUsd: null, spentTodayUsd: 0 }).allowed, false);
    assert.equal(checkPreFlightBudget({ bounds, maxBudgetUsd: 5, dailyCapUsd: Number.NaN, spentTodayUsd: 0 }).allowed, false);
    assert.equal(checkSeat2CacheTripwire({
      seat2Usage: { inputTokens: 8000, cachedInputTokens: 0, outputTokens: 500 },
      remainingSeats: 2, systemTokens: 8000, suffixTokens: 550, modelId: 'openai/gpt-5', spentSoFarUsd: 0.01, maxBudgetUsd: Number.NaN
    }).trip, true);

    // P1-4: Valid JSON whose string values embed triple-backtick code blocks parses intact
    const jsonWithFenceInString = JSON.stringify({
      overall_score: -1,
      summary: 'See fix:\n```python\nscaler.fit(X_train)\n```\nEnd.'
    });
    const parsedFence = repairAndParseJson(jsonWithFenceInString);
    assert.equal(parsedFence.overall_score, -1);
    assert.ok(parsedFence.summary.includes('scaler.fit(X_train)'));

    // P1-7 & P2-7: gemini-free pricing is $0; Anthropic cache creation billed at 1.25x; Dual-Pool orders same-model warmup without false tripwire
    assert.equal(getPricing('gemini-free/gemini-2.5-flash').input, 0);
    const anthCost = computeActualCallCostUsd(
      { inputTokens: 1000000, cachedInputTokens: 0, cacheCreationInputTokens: 1000000, outputTokens: 0 },
      'anthropic/claude-sonnet-4.6'
    );
    assert.equal(anthCost, 3.75); // 1.25 * $3.00

    const seenModelsInOrder = [];
    const cleanDimsObj = Object.fromEntries(TEN_CHARTER_DIMENSIONS.map((d) => [d, 2]));
    const dualFetch = async (_url, init) => {
      const body = JSON.parse(init.body);
      seenModelsInOrder.push(body.model);
      const isSecondGpt5 = body.model === 'gpt-5' && seenModelsInOrder.filter((m) => m === 'gpt-5').length >= 2;
      return {
        ok: true,
        json: async () => ({
          choices: [{ message: { content: JSON.stringify({ overall_score: 2, confidence: 4, summary: 'Clean', dimensions: cleanDimsObj, strengths: ['Good'], weaknesses: [], findings: [] }) } }],
          usage: { prompt_tokens: 4000, prompt_tokens_details: { cached_tokens: isSecondGpt5 ? 3500 : 0 }, completion_tokens: 200 }
        })
      };
    };
    const origOpenAiKey = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = 'test-key-for-mock-fetch';
    try {
      const dualRes = await runCouncilReview({
        manuscript: CLEAN_PAPER,
        venue: findVenue(registry, 'iclr'),
        options: {
          tier: 'standard',
          model: 'openai/gpt-5',
          weakModel: 'openai/gpt-5-mini',
          maxBudgetUsd: 0.50,
          allowRecheck: true,
          fetch: dualFetch
        }
      });
      assert.equal(dualRes.status, 'COMPLETED');
      assert.equal(dualRes.tripwireNotice, null);
      assert.deepEqual(seenModelsInOrder.slice(0, 2), ['gpt-5', 'gpt-5']);

      // R2-P2-3: Deep Dual-Pool must prioritize expensive strongModel for first two sequential warmup+probe calls
      const deepOrder = [];
      const deepDualFetch = async (_url, init) => {
        const body = JSON.parse(init.body);
        deepOrder.push(body.model);
        return {
          ok: true,
          json: async () => ({
            choices: [{ message: { content: JSON.stringify({ overall_score: 2, confidence: 4, summary: 'Clean', dimensions: cleanDimsObj, strengths: ['Good'], weaknesses: [], findings: [] }) } }],
            usage: { prompt_tokens: 4000, prompt_tokens_details: { cached_tokens: deepOrder.filter((m) => m === body.model).length > 1 ? 3500 : 0 }, completion_tokens: 200 }
          })
        };
      };
      const deepDualRes = await runCouncilReview({
        manuscript: CLEAN_PAPER,
        venue: findVenue(registry, 'iclr'),
        options: { tier: 'deep', model: 'openai/gpt-5', weakModel: 'openai/gpt-5-mini', maxBudgetUsd: 1.0, allowRecheck: true, fetch: deepDualFetch }
      });
      assert.equal(deepDualRes.status, 'COMPLETED');
      assert.deepEqual(deepOrder.slice(0, 2), ['gpt-5', 'gpt-5']);

      // R2-P0-1: Delta cross-seat "F1" collision + partial runtime budget halt MUST NOT clear Seat 2's P0 or output ACCEPT
      const deltaLedgerPath = path.join(tmpDir, 'delta-collision-ledger.json');
      let round1Call = 0;
      const collisionR1Fetch = async () => {
        round1Call += 1;
        const ballot = round1Call <= 2
          ? { overall_score: -3, confidence: 4, summary: 'Fatal flaw', dimensions: cleanDimsObj, strengths: [], weaknesses: ['[P0] Flaw'], findings: [{ id: 'F1', severity: 'P0', evidence_anchor: '[SEC:1]', summary: `Seat ${round1Call} flaw`, resolved: false }] }
          : { overall_score: 2, confidence: 4, summary: 'Clean', dimensions: cleanDimsObj, strengths: ['Ok'], weaknesses: [], findings: [] };
        return {
          ok: true,
          json: async () => ({
            choices: [{ message: { content: JSON.stringify(ballot) } }],
            usage: { prompt_tokens: 4000, prompt_tokens_details: { cached_tokens: 3500 }, completion_tokens: 150 }
          })
        };
      };
      const colR1 = await runCouncilReview({
        manuscript: CLEAN_PAPER,
        venue: findVenue(registry, 'iclr'),
        options: { tier: 'standard', model: 'openai/gpt-5', maxBudgetUsd: 1.0, ledgerPath: deltaLedgerPath, fetch: collisionR1Fetch }
      });
      assert.equal(colR1.decision.verdict, 'REJECT');

      // Round 2 Delta: Seat 1 marks its "F1" resolved, then hits runtime budget cap before Seat 2 executes
      const colR2Fetch = async () => ({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: JSON.stringify({ overall_score: 2, confidence: 4, summary: 'Resolved my F1', dimensions: cleanDimsObj, strengths: ['Fixed'], weaknesses: [], findings: [{ id: 'F1', severity: 'P0', evidence_anchor: '[SEC:1]', summary: 'Fixed', resolved: true }] }) } }],
          usage: { prompt_tokens: 200000, prompt_tokens_details: { cached_tokens: 0 }, completion_tokens: 1000 }
        })
      });
      const colR2 = await runCouncilReview({
        manuscript: CLEAN_PAPER.replace('Synthetic baseline study.', 'Revised synthetic baseline study addressing feedback.'),
        venue: findVenue(registry, 'iclr'),
        options: { tier: 'delta', model: 'openai/gpt-5', maxBudgetUsd: 0.15, ledgerPath: deltaLedgerPath, revisionOf: colR1.dossier.dossierSha256.slice(0, 12), fetch: colR2Fetch }
      });
      assert.equal(colR2.status, 'PARTIAL_CACHE_MISS_HALTED');
      assert.equal(colR2.budget.callsMade, 1);
      assert.equal(colR2.decision.verdict, 'REJECT', 'Un-executed Seat 2 F1 P0 must remain open and block ACCEPT');
      assert.ok(colR2.decision.blockReasons.includes('UNRESOLVED_P0_DEFECT'));
      assert.ok(colR2.decision.blockReasons.some((r) => r.includes('PARTIAL_PANEL_HALTED')));

      // Clean paper halted mid-panel MUST yield PARTIAL_HALTED (never ACCEPT) and MUST NOT pollute rubber-stamp adjudications
      const partialLedgerPath = path.join(tmpDir, 'partial-halt-ledger.json');
      const partialRes = await runCouncilReview({
        manuscript: CLEAN_PAPER,
        venue: findVenue(registry, 'iclr'),
        options: { tier: 'standard', model: 'openai/gpt-5', maxBudgetUsd: 0.15, ledgerPath: partialLedgerPath, fetch: colR2Fetch }
      });
      assert.equal(partialRes.status, 'PARTIAL_CACHE_MISS_HALTED');
      assert.equal(partialRes.decision.verdict, 'PARTIAL_HALTED');
      assert.equal(partialRes.rubberStampHealth.totalAdjudications, 0);

      // P2-5: Deep tier triggers 6th post-seal arbitration seat when spread >= 4
      let callCount = 0;
      const arbFetch = async () => {
        callCount += 1;
        const isDivergent = callCount === 1;
        const ballot = isDivergent
          ? { overall_score: -3, confidence: 4, summary: 'Divergent reject', dimensions: cleanDimsObj, strengths: [], weaknesses: ['[P0] Critical issue'], findings: [{ id: 'D1', severity: 'P0', evidence_anchor: '[SEC:1]', summary: 'Critical issue', resolved: false }] }
          : { overall_score: 2, confidence: 4, summary: 'Clean accept', dimensions: cleanDimsObj, strengths: ['Solid'], weaknesses: [], findings: [] };
        return {
          ok: true,
          json: async () => ({
            choices: [{ message: { content: JSON.stringify(ballot) } }],
            usage: { prompt_tokens: 4000, prompt_tokens_details: { cached_tokens: callCount > 1 ? 3500 : 0 }, completion_tokens: 200 }
          })
        };
      };
      const deepArb = await runCouncilReview({
        manuscript: CLEAN_PAPER,
        venue: findVenue(registry, 'iclr'),
        options: { tier: 'deep', model: 'openai/gpt-5', maxBudgetUsd: 1.0, allowRecheck: true, fetch: arbFetch }
      });
      assert.equal(deepArb.decision.needsArbitration, true);
      assert.ok(deepArb.arbitration !== null, 'Expected 6th post-seal arbitration seat to execute');
      assert.equal(deepArb.budget.callsMade, 6);
      assert.equal(deepArb.decision.verdict, 'REJECT', 'Arbitration must never override unresolved P0 mechanical gate');
    } finally {
      if (origOpenAiKey === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = origOpenAiKey;
    }

    // P1-9: Aborted/blocked/dry-run statuses must NEVER fall back to green PASS_CLEAN badges
    for (const status of ['HALTED_BUDGET_CAP', 'BLOCKED_NO_REVIEWER_SHOPPING', 'DRY_RUN_ESTIMATE']) {
      const aborted = {
        status,
        reason: 'Halted by safety gate',
        venue: { name: 'ICLR', edition_verified: '2026' },
        tier0: { verdict: 'PASS_CLEAN', findings: [] }
      };
      const badge = renderReadinessBadgeSvg(aborted);
      assert.ok(!badge.includes('#2f6f4e'), `${status} badge must not be green`);
      assert.ok(badge.includes(status.replace(/_/g, ' ')));
      const html = renderHtmlReport(aborted);
      assert.ok(html.includes(status));
    }
  });
});
