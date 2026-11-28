// Tier-1 Compact Anchored Dossier builder & SHA-256-derived anti-injection envelope.
// Wraps manuscript excerpts in <<<DOSSIER <hash16> BEGIN/END>>> derived from its own content hash,
// making it mathematically infeasible for prompt injections embedded in the paper to forge closing bounds.

import crypto from 'node:crypto';
import { redactManuscript } from '../core/redact.mjs';
import { analyzeLatexDocument, looksLikeLatex, stripLatexComments, stripNonLatexMetaDirectives } from '../tier0/latex-parser.mjs';

export const FACT_PRIORITY_CHAIN = [
  'raw_data',
  'split_preprocessing',
  'code_config',
  'run_log',
  'analysis',
  'figure_table',
  'claim_ledger',
  'prose'
];

function sanitizePreExistingEnvelopes(text) {
  // Neutralize any forged dossier envelope tags embedded inside an untrusted manuscript
  return String(text ?? '').replace(/<<<\s*DOSSIER\b[^>]*>>>/gi, '[NEUTRALIZED_ENVELOPE_TAG]');
}

function buildAnchoredExcerpts(rawSource, maxChars) {
  const commentStripped = looksLikeLatex(rawSource)
    ? stripLatexComments(rawSource)
    : stripNonLatexMetaDirectives(rawSource);
  const clean = sanitizePreExistingEnvelopes(commentStripped);
  const parsed = analyzeLatexDocument(clean);

  const blocks = [];
  if (parsed.title) {
    blocks.push(`[TITLE] ${parsed.title}`);
  }
  if (parsed.abstractText) {
    blocks.push(`[ABSTRACT] ${parsed.abstractText.slice(0, 2200)}`);
  }

  // Extract section-anchored text slices with proportional budget allocation
  const bodyIdx = clean.indexOf('\\begin{document}');
  const body = bodyIdx !== -1 ? clean.slice(bodyIdx) : clean;
  const secRe = /\\section\*?\{([^}]{1,160})\}/g;
  const secMatches = [];
  let m;
  while ((m = secRe.exec(body)) !== null) {
    secMatches.push({ title: m[1].replace(/\s+/g, ' ').trim(), index: m.index, end: secRe.lastIndex });
  }

  // Support Markdown / DOCX / PDF headings when no LaTeX \section{} markers exist
  if (secMatches.length === 0) {
    const mdSecRe = /^#{1,2}\s+(.{2,140})$/gm;
    let mm;
    while ((mm = mdSecRe.exec(body)) !== null) {
      const hTitle = mm[1].replace(/\s*#+\s*$/, '').replace(/\s+/g, ' ').trim();
      if (parsed.title && hTitle === parsed.title && secMatches.length === 0) continue;
      secMatches.push({ title: hTitle, index: mm.index, end: mdSecRe.lastIndex });
    }
  }

  if (secMatches.length === 0) {
    blocks.push(`[BODY:1] ${clean.slice(0, Math.max(1000, maxChars - 2500))}`);
  } else {
    const remainingBudget = Math.max(2000, maxChars - blocks.join('\n').length);
    const perSecCap = Math.max(800, Math.floor(remainingBudget / Math.min(secMatches.length, 14)));
    for (let i = 0; i < secMatches.length; i += 1) {
      const cur = secMatches[i];
      const nextIdx = i + 1 < secMatches.length ? secMatches[i + 1].index : body.length;
      const slice = body.slice(cur.end, nextIdx)
        .replace(/\\(?:label|ref|cite[a-z]*)\{[^}]*\}/g, (tok) => tok)
        .replace(/\s+/g, ' ')
        .trim();
      const truncated = slice.length > perSecCap ? `${slice.slice(0, perSecCap)} ...[TRUNCATED]` : slice;
      blocks.push(`[SEC:${i + 1} ${cur.title}] ${truncated}`);
      if (blocks.join('\n').length >= maxChars) break;
    }
  }

  // Append figure/table captions as high-priority factual anchors
  const capRe = /\\caption(?:\[[^\]]*\])?\{([^}]{1,300})\}/g;
  let cm;
  let capCount = 0;
  while ((cm = capRe.exec(body)) !== null && capCount < 12) {
    capCount += 1;
    blocks.push(`[CAPTION:${capCount}] ${cm[1].replace(/\s+/g, ' ').trim()}`);
  }

  let assembled = blocks.join('\n\n');
  if (assembled.length > maxChars) {
    assembled = `${assembled.slice(0, maxChars)}\n...[DOSSIER_BUDGET_CAP]`;
  }
  return assembled;
}

export function buildFrozenDossier(rawManuscript, venue, tier0Report = null, options = {}) {
  // Adaptive budget: 96k chars (~24k tokens) for archival journals, 64k chars (~16k tokens) for conferences
  const defaultMaxChars = venue?.kind === 'journal' ? 96000 : 64000;
  const maxChars = options.maxChars ?? defaultMaxChars;
  const redacted = redactManuscript(String(rawManuscript ?? ''), {
    redactTerms: options.redactTerms ?? [],
    redactAffiliations: options.redactAffiliations ?? []
  });

  const anchoredBody = buildAnchoredExcerpts(redacted.text, maxChars);
  const artifactsProvided = {
    manuscript: true,
    bibliography: Boolean(options.hasBibliography),
    code_repository: Boolean(options.hasCode),
    raw_data_or_logs: Boolean(options.hasDataOrLogs),
    supplementary: Boolean(options.hasSupplementary)
  };

  const incompleteReasons = [];
  if (venue?.hard_gates?.mandatory_sections?.includes('data_availability') && !artifactsProvided.code_repository && !options.codeUnavailableJustified) {
    incompleteReasons.push('Code/artifact repository not provided for empirical/open-science venue.');
  }
  if (options.requireFullPackage && !artifactsProvided.code_repository) {
    incompleteReasons.push('Accompanying code or run logs missing under strict package check.');
  }

  const tier0Digest = tier0Report
    ? {
        verdict: tier0Report.verdict,
        blockers: tier0Report.summary?.blockers ?? 0,
        warnings: tier0Report.summary?.warnings ?? 0,
        estimatedBodyPages: tier0Report.summary?.estimatedBodyPages ?? null,
        bodyWords: tier0Report.summary?.bodyWords ?? null,
        statInconsistencies: tier0Report.summary?.statInconsistencies ?? 0,
        codeLeakFindings: tier0Report.summary?.codeLeakFindings ?? 0,
        topFindings: (tier0Report.findings ?? []).slice(0, 12).map((f) =>
          sanitizePreExistingEnvelopes(`[${f.severity}] ${f.code}: ${f.message}`)
        )
      }
    : null;

  const canonicalPayload = JSON.stringify({
    venue_id: venue?.id ?? 'unknown',
    edition: venue?.provenance?.edition_verified ?? '2026',
    artifactsProvided,
    tier0Digest,
    anchoredBody
  });

  const dossierSha256 = crypto.createHash('sha256').update(canonicalPayload, 'utf8').digest('hex');
  const envelopeHash16 = dossierSha256.slice(0, 16);

  const beginTag = `<<<DOSSIER ${envelopeHash16} BEGIN>>>`;
  const endTag = `<<<DOSSIER ${envelopeHash16} END>>>`;

  const envelopedText = [
    beginTag,
    `TARGET_VENUE: ${venue?.name ?? 'Unknown'} (${venue?.full_name ?? ''}) [${venue?.id ?? 'unknown'}]`,
    `EDITION_VERIFIED: ${venue?.provenance?.edition_verified ?? '2026'}`,
    `PACKAGE_STATUS: ${incompleteReasons.length > 0 ? 'INCOMPLETE_PACKAGE' : 'COMPLETE_FOR_INITIAL_REVIEW'}`,
    `ARTIFACTS_PROVIDED: ${JSON.stringify(artifactsProvided)}`,
    `FACT_PRIORITY_CHAIN: ${FACT_PRIORITY_CHAIN.join(' > ')}`,
    tier0Digest ? `TIER0_PREFLIGHT_DIGEST: ${JSON.stringify(tier0Digest)}` : 'TIER0_PREFLIGHT_DIGEST: none',
    '--- MANUSCRIPT_ANCHORED_EXCERPTS ---',
    anchoredBody,
    endTag
  ].join('\n');

  return {
    dossierSha256,
    envelopeHash16,
    beginTag,
    endTag,
    envelopedText,
    estimatedTokens: Math.ceil(envelopedText.length / 4),
    incompletePackage: incompleteReasons.length > 0,
    incompleteReasons,
    artifactsProvided,
    redactionSummary: {
      secretCount: redacted.secretCount,
      customRedactionCount: redacted.customRedactionCount
    }
  };
}

export function verifyDossierEnvelope(envelopedText, expectedHash16) {
  const beginTag = `<<<DOSSIER ${expectedHash16} BEGIN>>>`;
  const endTag = `<<<DOSSIER ${expectedHash16} END>>>`;
  const firstBegin = envelopedText.indexOf(beginTag);
  const lastBegin = envelopedText.lastIndexOf(beginTag);
  const firstEnd = envelopedText.indexOf(endTag);
  const lastEnd = envelopedText.lastIndexOf(endTag);
  return (
    firstBegin !== -1 &&
    firstBegin === lastBegin &&
    firstEnd !== -1 &&
    firstEnd === lastEnd &&
    firstEnd > firstBegin
  );
}
