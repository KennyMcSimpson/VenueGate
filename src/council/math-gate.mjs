// Clean-Room mathematical peer-review gatekeeper.
// Enforces 5 deterministic invariants:
// 1. Zero-excluded 6-point forced-stance scale: {-3, -2, -1, +1, +2, +3}
// 2. 10-dimension charter floor (weakest-link bucket): D_min >= 1 across all seats
// 3. Severity Score Cap (anti-soft-verdict): unresolved P0 <= -3, P1 <= -1, P2 <= +1
// 4. Prose-safe severity parser (immune to p0.05, p1.2s, p1-p2 interaction, P100 GPU, P2P)
// 5. Binomial rubber-stamp detector: p0 = 0.20, alpha = 0.05 => N_min = 14 consecutive non-rejections

export const VALID_STANCE_SCORES = Object.freeze([-3, -2, -1, 1, 2, 3]);

export const TEN_CHARTER_DIMENSIONS = Object.freeze([
  'evidence_grounding',
  'methodological_rigor',
  'statistical_validity',
  'reproducibility',
  'scope_venue_fit',
  'novelty_contribution',
  'baseline_fairness',
  'limitations_honesty',
  'ethics_compliance',
  'presentation_clarity'
]);

export const SEVERITY_SCORE_CAPS = Object.freeze({
  P0: -3,
  P1: -1,
  P2: 1
});

export const RUBBER_STAMP_PARAMS = Object.freeze({
  p0: 0.20,
  alpha: 0.05,
  nMin: 14 // (1 - 0.20)^13 = 0.05498 >= 0.05; (1 - 0.20)^14 = 0.04398 < 0.05
});

// Matches explicit structured severity tags like [P0], (P1), **P0**, "P0:", "P0 - ...", "Severity: P1", "is a P0."
// Explicitly rejects statistical/hardware/participant prose such as "p0.05", "p1.2 seconds", "p1-p2 interaction",
// "P100", "P2P", "participant P1", "no P0 issues", "prior P0 resolved".
const STRUCTURED_SEVERITY_TAG_RE = /(?:^|[\s(\[*`])(P[012])(?=(?:\s*[:\])\*`.,;\-—–]|$|\s+(?:blocker|critical|major|minor|issue|finding|defect|concern|flaw|violation|gap|error)\b))/g;
const NEGATED_OR_PARTICIPANT_BEFORE_RE = /\b(?:no|zero|without|resolved|fixed|addressed|cleared|closed|prior|previous|former|participant|participants|subject|subjects|patient|patients|person|user)\s+(?:(?:remaining|open|active|prior|previous|unresolved)\s+)?[([*`]*$/i;
const RESOLVED_AFTER_RE = /^\s*(?:[:\])\*`—–-]\s*)?(?:issue|finding|defect|blocker|concern|flaw)?\s*(?:is|was|has\s+been|are|were|have\s+been)?\s*(?:resolved|fixed|addressed|cleared|closed)\b/i;

export function parseStructuredSeverities(text) {
  const str = String(text ?? '');
  const hits = { P0: 0, P1: 0, P2: 0, matches: [] };
  STRUCTURED_SEVERITY_TAG_RE.lastIndex = 0;
  let m;
  while ((m = STRUCTURED_SEVERITY_TAG_RE.exec(str)) !== null) {
    const tag = m[1];
    const tagStart = m.index + m[0].length - tag.length;
    const afterIdx = m.index + m[0].length;
    const nextChar = str[afterIdx] ?? '';
    const nextTwo = str.slice(afterIdx, afterIdx + 2);
    // Reject alphanumeric tokens (P100, P2P), decimals (P0.05, P1.2), and ranges (P1-P2)
    if (/[0-9A-Za-z]/.test(nextChar) || /^\.\d/.test(nextTwo) || /^-[Pp][012]/.test(nextTwo)) {
      continue;
    }
    // Reject negated/resolved/participant context in the same clause
    const beforeWindow = str.slice(Math.max(0, tagStart - 48), tagStart);
    const afterWindow = str.slice(afterIdx, Math.min(str.length, afterIdx + 48));
    if (NEGATED_OR_PARTICIPANT_BEFORE_RE.test(beforeWindow) || RESOLVED_AFTER_RE.test(afterWindow)) {
      continue;
    }
    hits[tag] += 1;
    hits.matches.push({ tag, index: tagStart });
  }
  return hits;
}

export function validateSeatBallot(ballot) {
  const violations = [];
  if (!ballot || typeof ballot !== 'object') {
    return { valid: false, violations: ['BALLOT_NOT_AN_OBJECT'], effectiveScore: -3, severityCapsTriggered: [] };
  }

  const score = ballot.overall_score;
  if (!VALID_STANCE_SCORES.includes(score)) {
    violations.push(`INVALID_SCORE_SCALE: score=${String(score)} not in {-3,-2,-1,+1,+2,+3} (zero/neutral hedging is forbidden)`);
  }

  // Validate 10 charter dimensions (0..3)
  const dims = ballot.dimensions ?? {};
  const dimValues = [];
  for (const dim of TEN_CHARTER_DIMENSIONS) {
    const val = dims[dim];
    if (!Number.isInteger(val) || val < 0 || val > 3) {
      violations.push(`INVALID_DIMENSION_${dim.toUpperCase()}: expected integer 0..3, got ${String(val)}`);
    } else {
      dimValues.push(val);
    }
  }
  const dMin = dimValues.length === TEN_CHARTER_DIMENSIONS.length ? Math.min(...dimValues) : 0;

  // Inspect structured findings + free-text summary for unresolved P0/P1/P2
  const structuredFindings = Array.isArray(ballot.findings) ? ballot.findings : [];
  let hasP0 = false;
  let hasP1 = false;
  let hasP2 = false;
  const unanchoredFindings = [];

  for (const f of structuredFindings) {
    const sev = String(f?.severity ?? '').toUpperCase();
    const resolved = Boolean(f?.resolved);
    if (!resolved) {
      if (sev === 'P0') hasP0 = true;
      else if (sev === 'P1') hasP1 = true;
      else if (sev === 'P2') hasP2 = true;
    }
    if ((sev === 'P0' || sev === 'P1') && (!f?.evidence_anchor || String(f.evidence_anchor).trim().length < 3)) {
      unanchoredFindings.push(f?.id ?? f?.summary ?? 'unnamed_finding');
    }
  }

  if (unanchoredFindings.length > 0) {
    violations.push(`UNANCHORED_HIGH_SEVERITY_FINDINGS: ${unanchoredFindings.join(', ')}`);
  }

  // Also check explicit structured severity tags in weaknesses prose (prose-safe parser; summary may discuss resolved prior P0/P1)
  const proseHits = parseStructuredSeverities(
    (Array.isArray(ballot.weaknesses) ? ballot.weaknesses : []).join('\n')
  );
  if (proseHits.P0 > 0) hasP0 = true;
  if (proseHits.P1 > 0) hasP1 = true;
  if (proseHits.P2 > 0) hasP2 = true;

  // Apply Severity Score Cap
  let maxAllowedScore = 3;
  const severityCapsTriggered = [];
  if (hasP0) {
    maxAllowedScore = Math.min(maxAllowedScore, SEVERITY_SCORE_CAPS.P0);
    severityCapsTriggered.push('P0_CAP_-3');
  } else if (hasP1) {
    maxAllowedScore = Math.min(maxAllowedScore, SEVERITY_SCORE_CAPS.P1);
    severityCapsTriggered.push('P1_CAP_-1');
  } else if (hasP2) {
    maxAllowedScore = Math.min(maxAllowedScore, SEVERITY_SCORE_CAPS.P2);
    severityCapsTriggered.push('P2_CAP_+1');
  }

  let effectiveScore = VALID_STANCE_SCORES.includes(score) ? score : -3;
  if (effectiveScore > maxAllowedScore) {
    violations.push(
      `SEVERITY_SCORE_CAP: ballot gave overall_score=${effectiveScore} while raising unresolved ${severityCapsTriggered[0]} (max allowed ${maxAllowedScore})`
    );
    effectiveScore = maxAllowedScore;
  }

  return {
    valid: violations.length === 0,
    violations,
    rawScore: score,
    effectiveScore,
    clamped: VALID_STANCE_SCORES.includes(score) && effectiveScore !== score,
    dMin,
    hasP0,
    hasP1,
    hasP2,
    severityCapsTriggered,
    unresolvedHighFindings: structuredFindings.filter((f) => {
      const sev = String(f?.severity ?? '').toUpperCase();
      return !f?.resolved && (sev === 'P0' || sev === 'P1');
    })
  };
}

export function aggregateCouncilDecision(seatResults, options = {}) {
  const {
    incompletePackage = false,
    partialHalted = false,
    persistentOpenIssues = [],
    tier0EarlyExit = false
  } = options;

  const validated = seatResults.map((s) => ({
    seatId: s.seatId,
    role: s.role,
    model: s.model,
    ballot: s.ballot,
    audit: validateSeatBallot(s.ballot)
  }));

  const effectiveScores = validated.map((v) => v.audit.effectiveScore);
  const rawScores = validated.map((v) => v.audit.rawScore);
  const allDMin = validated.map((v) => v.audit.dMin);
  const globalDMin = allDMin.length > 0 ? Math.min(...allDMin) : 0;

  // Per-dimension weakest-link floor across all seats
  const dimensionFloors = {};
  for (const dim of TEN_CHARTER_DIMENSIONS) {
    const vals = validated
      .map((v) => v.ballot?.dimensions?.[dim])
      .filter((x) => Number.isInteger(x));
    dimensionFloors[dim] = vals.length > 0 ? Math.min(...vals) : 0;
  }

  const anyP0 = validated.some((v) => v.audit.hasP0) || persistentOpenIssues.some((i) => i.severity === 'P0' && !i.resolved);
  const anyP1 = validated.some((v) => v.audit.hasP1) || persistentOpenIssues.some((i) => i.severity === 'P1' && !i.resolved);
  const meanEffective = effectiveScores.length > 0
    ? Number((effectiveScores.reduce((a, b) => a + b, 0) / effectiveScores.length).toFixed(2))
    : -3;
  const spread = effectiveScores.length > 1
    ? Math.max(...effectiveScores) - Math.min(...effectiveScores)
    : 0;

  const capViolations = validated.flatMap((v) =>
    v.audit.violations.map((msg) => `${v.seatId}: ${msg}`)
  );

  // Mechanical decision gate — chair cannot override math floor, unresolved P0/P1, or partial halted runs
  const blockReasons = [];
  if (tier0EarlyExit) blockReasons.push('TIER0_DESK_REJECT_BLOCKER');
  if (anyP0) blockReasons.push('UNRESOLVED_P0_DEFECT');
  if (anyP1) blockReasons.push('UNRESOLVED_P1_DEFECT');
  if (globalDMin < 1) blockReasons.push('CHARTER_BUCKET_FLOOR_BREACHED (D_min < 1)');
  if (partialHalted) blockReasons.push('PARTIAL_PANEL_HALTED (unconditional ACCEPT forbidden)');
  if (incompletePackage) blockReasons.push('INCOMPLETE_PACKAGE (unconditional ACCEPT forbidden)');

  let verdict;
  if (tier0EarlyExit || anyP0 || meanEffective <= -2) {
    verdict = 'REJECT';
  } else if (anyP1 || globalDMin < 1 || meanEffective < 1) {
    verdict = 'MAJOR_REVISION';
  } else if (partialHalted) {
    verdict = 'PARTIAL_HALTED';
  } else if (incompletePackage) {
    verdict = 'CONDITIONAL_INCOMPLETE_PACKAGE';
  } else if (meanEffective >= 2 && validated.every((v) => v.audit.effectiveScore >= 1)) {
    verdict = 'ACCEPT';
  } else {
    verdict = 'MINOR_REVISION';
  }

  return {
    verdict,
    meanEffectiveScore: meanEffective,
    effectiveScores,
    rawScores,
    scoreSpread: spread,
    needsArbitration: spread >= 4,
    globalDMin,
    dimensionFloors,
    blockReasons,
    capViolations,
    seats: validated
  };
}

export function evaluateRubberStampHealth(adjudicationHistory) {
  const closed = (adjudicationHistory ?? []).filter((a) => a && typeof a.verdict === 'string');
  const total = closed.length;
  const rejections = closed.filter((a) => a.verdict === 'REJECT' || a.verdict === 'MAJOR_REVISION').length;

  // Count trailing consecutive non-rejections
  let trailingNonReject = 0;
  for (let i = closed.length - 1; i >= 0; i -= 1) {
    const v = closed[i].verdict;
    if (v === 'REJECT' || v === 'MAJOR_REVISION') break;
    trailingNonReject += 1;
  }

  const pZeroReject = Number(Math.pow(1 - RUBBER_STAMP_PARAMS.p0, trailingNonReject).toFixed(5));
  let status;
  if (trailingNonReject >= RUBBER_STAMP_PARAMS.nMin) {
    status = 'RUBBER_STAMP_ALERT';
  } else if (total < RUBBER_STAMP_PARAMS.nMin && rejections === 0) {
    status = 'UNDETERMINED';
  } else {
    status = 'HEALTHY';
  }

  return {
    status,
    totalAdjudications: total,
    rejectionOrMajorCount: rejections,
    rejectionRate: total > 0 ? Number((rejections / total).toFixed(4)) : null,
    trailingConsecutiveNonReject: trailingNonReject,
    pValueUnderHealthyNull: pZeroReject,
    thresholdNMin: RUBBER_STAMP_PARAMS.nMin,
    assumptions: { p0: RUBBER_STAMP_PARAMS.p0, alpha: RUBBER_STAMP_PARAMS.alpha }
  };
}
