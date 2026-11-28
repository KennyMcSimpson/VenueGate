// Tier-0 ($0.00 deterministic zero-Token) Desk-Reject preflight orchestrator.
// Runs 10 deterministic check families against a Resolved Venue Profile before spending a single LLM token.

import fs from 'node:fs';
import path from 'node:path';
import { analyzeLatexDocument, flattenLatexProject, diagnoseLatexLog, isUnsafeTexIncludePath } from './latex-parser.mjs';
import { runStatCheck } from './statcheck.mjs';
import { scanCodeForLeakage, scanCodeStringForLeakage } from './code-leak-scan.mjs';
import { auditCitationsOffline } from './citation-audit.mjs';
import { redactSecrets } from '../core/redact.mjs';
import { resolveContainedPath } from '../core/path-safety.mjs';
import { ingestManuscriptPath, isRichOrArchiveFilePath } from '../core/ingest.mjs';

const KNOWN_ANON_STYLE_PKG_RE = /^(?:neurips|icml|iclr|cvpr|iccv|eccv|acl|emnlp|naacl|eacl|coling|arr|aaai|ijcai|siggraph|acmart|usenix|ieeeconf|chi|uist|cscw|kdd|www|sigir|sigmod|vldb|miccai|corl|rss|wacv|bmvc)/i;

const RETRACTED_CV_DATASETS = [
  { name: 'DukeMTMC / DukeMTMC-ReID', re: /\bDukeMTMC(?:-ReID|-reID)?\b/i, reason: 'Withdrawn surveillance dataset collected without consent (flagged by CVPR/ICCV/ECCV ethics policy).' },
  { name: 'MS-Celeb-1M / MS1M', re: /\b(?:MS-Celeb-1M|MS1M(?:-ArcFace|-RetinaFace)?)\b/i, reason: 'Withdrawn facial recognition dataset with non-consensual scraping (flagged by CV ethics guidelines).' },
  { name: '80 Million Tiny Images', re: /\b80\s*Million\s*Tiny\s*Images\b|\bTinyImages\b/i, reason: 'Withdrawn by MIT due to derogatory labels and unconsented images.' },
  { name: 'MegaFace', re: /\bMegaFace\b/i, reason: 'Decommissioned face dataset due to privacy/consent violations.' },
  { name: 'Brainwash', re: /\bBrainwash\s+dataset\b/i, reason: 'Non-consensual indoor cafe surveillance dataset flagged by CV ethics guidelines.' },
  { name: 'Raw LAION-5B (uncleaned)', re: /\b(?<!Re-)LAION-5B\b/i, reason: 'Original LAION-5B was taken down; migrate to cleaned Re-LAION-5B and document compliance.' }
];

const PLACEHOLDER_TEXT_RE = /\b(?:TODO|TBD|FIXME|lorem\s+ipsum|insert\s+figure\s+here|insert\s+table\s+here)\b/gi;
const FIRST_PERSON_SELF_CITE_RE = /\b(?:in\s+our\s+(?:previous|prior|earlier)\s+(?:work|paper|study)|we\s+previously\s+(?:showed|proposed|introduced)|as\s+we\s+showed\s+in)\s*\\cite/gi;
const NON_ANON_CODE_HOST_RE = /https?:\/\/(?:github\.com|gitlab\.com|bitbucket\.org|huggingface\.co)\/(?!anonymous\b)[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+/gi;
const GRANT_ACK_RE = /\b(?:supported\s+by\s+(?:grant|NSF|NIH|ERC|NSFC)|grant\s+(?:no\.?|number|#)\s*[A-Za-z0-9-]+)\b/gi;

const SECTION_SYNONYMS = {
  limitations: [/^limitations?\b/i, /\blimitations?\b/i],
  ethics: [/^ethic(?:s|al)\b/i, /\bethical\s+(?:considerations?|issues?|impact|statement)\b/i, /compliance\s+with\s+ethical\s+standards/i],
  broader_impact: [/broader\s+impact/i, /impact\s+statement/i, /societal\s+impact/i],
  data_availability: [/data\s+availability/i, /availability\s+and\s+implementation/i, /code\s+and\s+data\s+availability/i, /artifact\s+availability/i],
  open_science: [/open\s+science/i, /compliance\s+with\s+(?:the\s+)?open\s+science/i, /reproducibility/i],
  threats_to_validity: [/threats\s+to\s+validity/i],
  ai_disclosure: [/(?:gen)?ai\s+(?:usage\s+)?disclosure/i, /ai-generated\s+content/i, /declaration\s+of\s+(?:generative\s+)?ai/i],
  paper_checklist: [/checklist/i, /responsible\s+nlp/i],
  artifact_description: [/artifact\s+description/i, /reproducibility\s+appendix/i],
  highlights: [/highlights/i],
  irb_statement: [/\bIRB\b/i, /institutional\s+review\s+board/i, /ethics\s+committee/i, /informed\s+consent/i, /\bIACUC\b/i]
};

function hasSectionOrMarker(parsed, reqKey) {
  const patterns = SECTION_SYNONYMS[reqKey] ?? [new RegExp(reqKey.replace(/_/g, '[\\s_-]+'), 'i')];
  if (parsed.sectionTitlesLower.some((t) => patterns.some((re) => re.test(t)))) {
    return true;
  }
  // Also allow explicit heading/environment or marker in body for statements like Impact/IRB/Checklist
  if (reqKey === 'irb_statement' || reqKey === 'broader_impact' || reqKey === 'ai_disclosure' || reqKey === 'paper_checklist') {
    return patterns.some((re) => re.test(parsed.strippedSource));
  }
  return false;
}

export function runTier0Preflight(input, venue, options = {}) {
  if (!venue) {
    throw new Error('A resolved venue profile is required for Tier-0 preflight.');
  }

  let rawSource = '';
  let bibContent = options.bibContent ?? '';
  let logContent = options.logContent ?? '';
  let flattenedMeta = null;
  let codeScanResult = { scannedFiles: 0, findings: [] };
  const bibSecurityWarnings = [];
  const ingestWarnings = Array.isArray(options.ingestWarnings) ? [...options.ingestWarnings] : [];

  const scanExtraCodeFiles = (filesList) => {
    if (!Array.isArray(filesList)) return;
    for (const cf of filesList) {
      if (!cf || typeof cf.content !== 'string' || !cf.content.trim()) continue;
      const single = scanCodeStringForLeakage(cf.content, cf.filename ?? 'script.py');
      codeScanResult.scannedFiles += single.scannedFiles;
      codeScanResult.findings.push(...single.findings);
    }
  };

  if (options.isFilePath) {
    const absPath = path.resolve(input);
    if (isRichOrArchiveFilePath(absPath)) {
      const ingested = ingestManuscriptPath(absPath);
      rawSource = ingested.manuscript;
      if (!bibContent && ingested.bibContent) bibContent = ingested.bibContent;
      if (!logContent && ingested.logContent) logContent = ingested.logContent;
      ingestWarnings.push(...ingested.warnings);
      scanExtraCodeFiles(ingested.codeFiles);
      if (options.codeDir) {
        const dirRes = scanCodeForLeakage(options.codeDir);
        codeScanResult.scannedFiles += dirRes.scannedFiles;
        codeScanResult.findings.push(...dirRes.findings);
      }
      scanExtraCodeFiles(options.codeFiles);
    } else {
      const dir = path.dirname(absPath);
      const flat = flattenLatexProject(absPath, options.projectRoot ?? dir);
      rawSource = flat.rawSource ?? flat.source;
      flattenedMeta = flat;
      if (!bibContent) {
        const parsedTmp = analyzeLatexDocument(rawSource);
        for (const bf of parsedTmp.bibFiles) {
          if (isUnsafeTexIncludePath(bf)) {
            bibSecurityWarnings.push(`Blocked unsafe \\bibliography target: ${bf}`);
            continue;
          }
          const cand = bf.endsWith('.bib') ? bf : `${bf}.bib`;
          let loaded = false;
          let rejected = false;
          for (const base of [flat.rootDir, dir]) {
            try {
              const relFromRoot = path.relative(flat.rootDir, path.resolve(base, cand));
              const fullBib = resolveContainedPath(flat.rootDir, relFromRoot);
              if (fs.existsSync(fullBib) && fs.statSync(fullBib).isFile()) {
                bibContent += '\n' + fs.readFileSync(fullBib, 'utf8');
                loaded = true;
                break;
              }
            } catch {
              rejected = true;
            }
          }
          if (!loaded && rejected) {
            bibSecurityWarnings.push(`Blocked unsafe \\bibliography target escaping workspace root: ${bf}`);
          }
        }
      }
      if (options.codeDir) {
        codeScanResult = scanCodeForLeakage(options.codeDir);
      }
      scanExtraCodeFiles(options.codeFiles);
    }
  } else {
    rawSource = String(input ?? '');
    if (options.codeContent) {
      codeScanResult = scanCodeStringForLeakage(options.codeContent, options.codeFilename ?? 'experiment.py');
    } else if (options.codeDir) {
      codeScanResult = scanCodeForLeakage(options.codeDir);
    }
    scanExtraCodeFiles(options.codeFiles);
  }

  const pre = options._precomputed ?? null;
  const parsed = pre?.parsed ?? analyzeLatexDocument(rawSource);
  const findings = [];
  const add = (check, severity, code, message, evidence = null) => {
    findings.push({ check, severity, code, message, evidence });
  };

  if (flattenedMeta && flattenedMeta.warnings.length > 0) {
    for (const w of flattenedMeta.warnings) {
      add('latex_structure', 'WARNING', 'TEX_INCLUDE_WARNING', w);
    }
  }
  for (const bw of bibSecurityWarnings) {
    add('latex_structure', 'WARNING', 'TEX_INCLUDE_WARNING', bw);
  }
  for (const iw of ingestWarnings) {
    add('archive_ingest', 'WARNING', 'ARCHIVE_INGEST_WARNING', iw);
  }

  const hg = venue.hard_gates ?? {};

  // 1. Page & Word Limits (with exact page_count_policy awareness)
  if (typeof hg.page_limit === 'number') {
    const policy = hg.page_count_policy ?? 'body_only';
    let measured;
    if (policy === 'all_inclusive') {
      measured = parsed.estimatedTotalPages;
    } else if (policy === 'body_plus_appendix') {
      measured = parsed.estimatedBodyPlusAppendixPages;
    } else {
      measured = parsed.estimatedBodyPages;
    }
    if (measured > hg.page_limit) {
      add(
        'length_limit',
        'BLOCKER',
        'PAGE_LIMIT_EXCEEDED',
        `${venue.name} enforces a hard ${hg.page_limit}-page limit (${policy}); manuscript measures ${measured} pages (${parsed.pageCountSource}).`,
        { measured, limit: hg.page_limit, policy }
      );
    }
  }
  if (typeof hg.min_pages === 'number' && parsed.estimatedBodyPages < hg.min_pages) {
    add(
      'length_limit',
      'BLOCKER',
      'PAGE_LIMIT_BELOW_MINIMUM',
      `${venue.name} requires at least ${hg.min_pages} body pages (measured ${parsed.estimatedBodyPages} pages).`,
      { measured: parsed.estimatedBodyPages, min: hg.min_pages }
    );
  }
  if (typeof hg.ref_page_limit === 'number' && parsed.estimatedRefPages > hg.ref_page_limit) {
    add(
      'length_limit',
      'BLOCKER',
      'REF_PAGE_LIMIT_EXCEEDED',
      `${venue.name} caps References at ${hg.ref_page_limit} pages (measured ${parsed.estimatedRefPages} pages).`,
      { measured: parsed.estimatedRefPages, limit: hg.ref_page_limit }
    );
  }
  if (typeof hg.word_limit === 'number' && parsed.bodyWords > hg.word_limit) {
    add(
      'length_limit',
      'BLOCKER',
      'WORD_LIMIT_EXCEEDED',
      `${venue.name} enforces a ${hg.word_limit}-word body limit (measured ${parsed.bodyWords} words).`,
      { measured: parsed.bodyWords, limit: hg.word_limit }
    );
  }
  if (typeof hg.abstract_word_limit === 'number' && parsed.abstractWords > hg.abstract_word_limit) {
    add(
      'length_limit',
      'WARNING',
      'ABSTRACT_WORD_LIMIT_EXCEEDED',
      `${venue.name} caps Abstract at ${hg.abstract_word_limit} words (measured ${parsed.abstractWords} words).`,
      { measured: parsed.abstractWords, limit: hg.abstract_word_limit }
    );
  }
  if (hg.forbid_appendix && /\\appendix\b|\\section\*?\{\s*Appendix\b/i.test(parsed.maskedSource ?? parsed.strippedSource)) {
    add(
      'length_limit',
      'BLOCKER',
      'APPENDIX_FORBIDDEN',
      `${venue.name} strictly forbids appendices in the main submission PDF.`
    );
  }

  // 2. Template, Layout Hacks & Forbidden Packages (e.g., AAAI 14-package blacklist, RecSys manuscript ban)
  if (Array.isArray(hg.forbidden_packages) && hg.forbidden_packages.length > 0) {
    const forbiddenSet = new Set(hg.forbidden_packages.map((p) => p.toLowerCase()));
    const hits = parsed.packageNames.filter((p) => forbiddenSet.has(p.toLowerCase()));
    if (hits.length > 0) {
      add(
        'template_packages',
        'BLOCKER',
        'FORBIDDEN_LATEX_PACKAGE',
        `${venue.name} forbids LaTeX package(s): ${hits.join(', ')}.`,
        { hits }
      );
    }
  }
  if (Array.isArray(hg.forbidden_class_options) && parsed.docClass) {
    const forbidOpts = new Set(hg.forbidden_class_options.map((o) => o.toLowerCase()));
    const hitOpts = parsed.docClass.options.filter((o) => forbidOpts.has(o.toLowerCase()));
    if (hitOpts.length > 0) {
      add(
        'template_packages',
        'BLOCKER',
        'FORBIDDEN_CLASS_OPTION',
        `${venue.name} forbids documentclass option(s): ${hitOpts.join(', ')}.`,
        { hitOpts }
      );
    }
  }
  if (hg.expected_documentclass && parsed.docClass) {
    const expRe = new RegExp(hg.expected_documentclass, 'i');
    if (!expRe.test(parsed.docClass.name)) {
      add(
        'template_packages',
        'WARNING',
        'TEMPLATE_CLASS_MISMATCH',
        `Detected \\documentclass{${parsed.docClass.name}}, whereas ${venue.name} expects template matching "${hg.expected_documentclass}".`,
        { detected: parsed.docClass.name, expected: hg.expected_documentclass }
      );
    }
  }
  for (const hack of parsed.layoutHacks) {
    add('template_packages', 'BLOCKER', 'LAYOUT_TAMPERING', hack);
  }

  // 3. Mandatory Sections & Artifacts
  for (const reqSec of hg.mandatory_sections ?? []) {
    if (!hasSectionOrMarker(parsed, reqSec)) {
      add(
        'mandatory_sections',
        'BLOCKER',
        `MISSING_MANDATORY_${reqSec.toUpperCase()}`,
        `${venue.name} requires mandatory section/declaration "${reqSec}", which was not found in the manuscript.`
      );
    }
  }

  // 4. Blinding Posture Audit (Double-Blind leak vs Single-Blind accidental anonymization vs Optional/Track-Split)
  const blinding = hg.blinding ?? 'double_blind';
  const isOptionalOrMixedBlinding = /optional|single_blind.*double_blind|double_blind.*single_blind/i.test(blinding);
  const isDoubleBlind = !isOptionalOrMixedBlinding && (blinding.includes('double') || blinding === 'triple_blind');
  if (isDoubleBlind) {
    const anonOption = parsed.docClass?.options.some((o) => /^anonymous$/i.test(o)) ||
      parsed.packages.some((p) =>
        KNOWN_ANON_STYLE_PKG_RE.test(p.name) && p.options.some((o) => /^(?:review|anonymous|blind|submission)$/i.test(o))
      );
    const hasExplicitAuthor = parsed.authorsRaw.some((a) => !/anonymous|author\(s\)|paper\s*id/i.test(a) && a.length > 2);
    if (hasExplicitAuthor && !anonOption) {
      add(
        'blinding',
        'BLOCKER',
        'DOUBLE_BLIND_AUTHOR_LEAK',
        `${venue.name} is ${blinding}, but explicit \\author / \\affiliation text appears without anonymous mode.`
      );
    }
    const selfCiteHits = parsed.strippedSource.match(FIRST_PERSON_SELF_CITE_RE);
    if (selfCiteHits) {
      add(
        'blinding',
        'WARNING',
        'DOUBLE_BLIND_FIRST_PERSON_SELF_CITE',
        `Found ${selfCiteHits.length} first-person self-citation phrase(s) (e.g. "${selfCiteHits[0]}"); rewrite in third person for ${venue.name}.`
      );
    }
    const grantHits = parsed.strippedSource.match(GRANT_ACK_RE);
    if (grantHits) {
      add(
        'blinding',
        'BLOCKER',
        'DOUBLE_BLIND_GRANT_LEAK',
        `Funding/grant acknowledgment detected ("${grantHits[0]}") in ${blinding} submission for ${venue.name}.`
      );
    }
    if (hg.forbid_external_links_in_review && parsed.urls.length > 0) {
      add(
        'blinding',
        'BLOCKER',
        'EXTERNAL_LINKS_FORBIDDEN',
        `${venue.name} strictly forbids external URLs during initial review (found ${parsed.urls.length} URL(s): ${parsed.urls[0]}).`,
        { urls: parsed.urls }
      );
    } else {
      const nonAnonRepo = [...parsed.urls].filter((u) => {
        NON_ANON_CODE_HOST_RE.lastIndex = 0;
        return NON_ANON_CODE_HOST_RE.test(u);
      });
      if (nonAnonRepo.length > 0) {
        add(
          'blinding',
          'BLOCKER',
          'DOUBLE_BLIND_NON_ANON_URL',
          `Non-anonymous repository URL detected (${nonAnonRepo[0]}) in ${blinding} submission for ${venue.name}. Use Anonymous GitHub/Zenodo or remove until camera-ready.`,
          { urls: nonAnonRepo }
        );
      }
    }
  } else if (!isOptionalOrMixedBlinding && blinding === 'single_blind') {
    const looksAnonymized = parsed.authorsRaw.some((a) => /\banonymous\s+author/i.test(a)) ||
      parsed.docClass?.options.some((o) => /^anonymous$/i.test(o));
    if (looksAnonymized) {
      add(
        'blinding',
        'WARNING',
        'SINGLE_BLIND_ACCIDENTAL_ANONYMIZATION',
        `${venue.name} is SINGLE-BLIND (authors must be listed on page 1), but manuscript appears anonymized.`
      );
    }
  }

  // 5. Citations, References & Broken Cross-Refs
  const citeAudit = auditCitationsOffline(parsed, bibContent, venue, pre?.bibEntries ?? null);
  for (const ci of citeAudit.issues) {
    add('citations', ci.severity, ci.code, ci.message);
  }
  if (parsed.brokenRefs.length > 0) {
    add(
      'latex_structure',
      'WARNING',
      'BROKEN_CROSS_REFERENCE',
      `Found ${parsed.brokenRefs.length} unresolved \\ref label(s): ${parsed.brokenRefs.slice(0, 6).join(', ')}.`,
      { brokenRefs: parsed.brokenRefs }
    );
  }
  if (parsed.balanceIssues.length > 0) {
    for (const bi of parsed.balanceIssues.slice(0, 5)) {
      add('latex_structure', 'WARNING', bi.kind.toUpperCase(), `Line ${bi.line}: ${bi.detail}`);
    }
  }

  // 6. Retracted / Ethically Banned Datasets (CVPR / ICCV / ECCV / CV family)
  const checkDatasets = Boolean(hg.check_retracted_datasets) || /cv|vision|multimodal/i.test(venue.domain);
  if (checkDatasets) {
    for (const ds of RETRACTED_CV_DATASETS) {
      if (ds.re.test(parsed.strippedSource)) {
        add(
          'ethics_datasets',
          'BLOCKER',
          'RETRACTED_DATASET_DETECTED',
          `Detected banned/withdrawn dataset "${ds.name}": ${ds.reason}`
        );
      }
    }
  }

  // 7. Residual Placeholders & Accidental Secrets
  const placeholderHits = parsed.strippedSource.match(PLACEHOLDER_TEXT_RE);
  if (placeholderHits && placeholderHits.length > 0) {
    add(
      'manuscript_hygiene',
      'BLOCKER',
      'RESIDUAL_PLACEHOLDER',
      `Found ${placeholderHits.length} residual placeholder token(s) (e.g., "${placeholderHits[0]}").`
    );
  }
  const secretCheck = pre?.secretCheck ?? redactSecrets(rawSource);
  if (secretCheck.count > 0) {
    add(
      'manuscript_hygiene',
      'BLOCKER',
      'CREDENTIAL_IN_MANUSCRIPT',
      `Detected ${secretCheck.count} secret/API key pattern(s) (${secretCheck.categories.join(', ')}) in manuscript source.`
    );
  }

  // 8. Statistical Consistency Re-computation (statcheck)
  const statResult = pre?.statResult ?? runStatCheck(parsed.strippedSource);
  for (const sf of statResult.findings) {
    if (!sf.consistent) {
      add(
        'statcheck',
        sf.decisionError ? 'BLOCKER' : 'WARNING',
        sf.decisionError ? 'STATCHECK_DECISION_ERROR' : 'STATCHECK_INCONSISTENCY',
        `${sf.reason} [${sf.raw}]`,
        sf
      );
    }
  }

  // 9. Accompanying Code Repository Data-Leakage Static Scan
  for (const cf of codeScanResult.findings) {
    add('code_leakage', cf.severity, cf.code, `${cf.file}:${cf.line} — ${cf.message}`, cf);
  }

  // 10. Optional Compile Log Diagnostics + Conference-to-Journal Extension Check
  if (logContent) {
    const logDiags = diagnoseLatexLog(logContent);
    for (const ld of logDiags.filter((d) => d.severity === 'error').slice(0, 5)) {
      add('compile_log', 'BLOCKER', 'LATEX_COMPILE_ERROR', `${ld.file ?? 'log'}:${ld.line ?? '?'} ${ld.message}`);
    }
  }
  if (options.isConferenceExtension && venue.kind === 'journal') {
    const policy = venue.hard_gates.conference_extension_policy ?? '';
    if (/not\s+accept|forbidden|prohibit/i.test(policy)) {
      add(
        'journal_extension',
        'BLOCKER',
        'CONFERENCE_EXTENSION_FORBIDDEN',
        `${venue.name} does not accept direct extensions of published conference papers (${policy}).`
      );
    } else if (!/summary\s+of\s+differences|prior\s+conference|extends\s+our\s+earlier|preliminary\s+version/i.test(parsed.strippedSource)) {
      add(
        'journal_extension',
        'WARNING',
        'MISSING_EXTENSION_DISCLOSURE',
        `${venue.name} requires explicit disclosure of prior conference version and substantial delta (${policy || '>=30% new technical content'}).`
      );
    }
  }

  const blockers = findings.filter((f) => f.severity === 'BLOCKER');
  const warnings = findings.filter((f) => f.severity === 'WARNING');
  const earlyExitHold = blockers.length > 0;

  return {
    venue: {
      id: venue.id,
      name: venue.name,
      full_name: venue.full_name,
      edition_verified: venue.provenance.edition_verified
    },
    costUsd: 0,
    verdict: earlyExitHold ? 'HOLD_DESK_REJECT_RISK' : (warnings.length > 0 ? 'PASS_WITH_WARNINGS' : 'PASS_CLEAN'),
    earlyExitHold,
    summary: {
      blockers: blockers.length,
      warnings: warnings.length,
      bodyWords: parsed.bodyWords,
      abstractWords: parsed.abstractWords,
      estimatedBodyPages: parsed.estimatedBodyPages,
      estimatedBodyPlusAppendixPages: parsed.estimatedBodyPlusAppendixPages,
      estimatedTotalPages: parsed.estimatedTotalPages,
      pageCountSource: parsed.pageCountSource,
      statChecksRun: statResult.checkedCount,
      statInconsistencies: statResult.inconsistentCount,
      codeFilesScanned: codeScanResult.scannedFiles,
      codeLeakFindings: codeScanResult.findings.length
    },
    findings,
    parsedMetrics: {
      title: parsed.title,
      docClass: parsed.docClass,
      packageNames: parsed.packageNames,
      sections: parsed.sections,
      citationsCount: parsed.citations.length,
      bibEntryCount: citeAudit.bibEntryCount,
      figureCount: parsed.figureCount,
      tableCount: parsed.tableCount
    }
  };
}
