import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  loadRegistry,
  findVenue,
  runTier0Preflight,
  analyzeLatexDocument,
  stripLatexComments,
  parseBibtex,
  checkMathAndEnvBalance,
  flattenLatexProject,
  runStatCheck,
  verifyCitationsOnline,
  scanCodeStringForLeakage,
  isZipSlipEntry
} from '../src/index.mjs';

const registry = loadRegistry();

const CLEAN_DOUBLE_BLIND_BASE = `% venuegate:pages=8
\\documentclass[10pt,twocolumn,anonymous]{article}
\\usepackage{graphicx}
\\title{Synthetic Study A: Neutral Algorithmic Evaluation}
\\author{Anonymous Author(s)}
\\begin{document}
\\begin{abstract}
We present a neutral synthetic benchmark evaluating baseline scheduling methods.
\\end{abstract}
\\section{Introduction}
Prior work \\cite{ref2025} established standard protocols. Notice 50\\% overhead and \\$100 cost.
\\section{Method}
\\begin{align}
x &= y \\\\[4pt]
z &= w
\\end{align}
We observed $t(28) = 3.10, p = 0.0044$.
\\section{Limitations}
Our synthetic benchmark evaluates bounded workloads only.
\\section{Ethical Considerations}
This synthetic study raises no ethical concerns.
\\section{Open Science}
Anonymous replication scripts are bundled in the supplement.
\\section{Data Availability}
All synthetic generation scripts are openly archived.
\\section{Paper Checklist}
Responsible NLP Research Checklist completed.
\\bibliography{refs}
\\end{document}
`;

const CLEAN_BIB = `@inproceedings{ref2025,
  title={Standard Scheduling Benchmark Protocols},
  author={Alice Smith and Bob Jones},
  year={2025},
  doi={10.1145/1234567.1234568}
}
`;

describe('Tier-0 Deterministic Preflight — Class A Negative-Control Mutations', () => {
  it('passes cleanly on a compliant double-blind 8-page manuscript for ACL, OSDI, and CVPR', () => {
    for (const id of ['acl', 'osdi', 'cvpr']) {
      const r = runTier0Preflight(CLEAN_DOUBLE_BLIND_BASE, findVenue(registry, id), { bibContent: CLEAN_BIB });
      assert.equal(r.summary.blockers, 0, `${id} unexpectedly blocked: ${JSON.stringify(r.findings)}`);
      assert.equal(r.earlyExitHold, false);
      assert.equal(r.costUsd, 0);
    }
  });

  it('page overflow mutation: 10-page paper triggers BLOCKER at NeurIPS (9p) but PASSES at OSDI (12p)', () => {
    const tenPage = CLEAN_DOUBLE_BLIND_BASE.replace('pages=8', 'pages=10');
    const rNeurips = runTier0Preflight(tenPage, findVenue(registry, 'neurips'), { bibContent: CLEAN_BIB });
    const rOsdi = runTier0Preflight(tenPage, findVenue(registry, 'osdi'), { bibContent: CLEAN_BIB });
    assert.ok(rNeurips.findings.some((f) => f.code === 'PAGE_LIMIT_EXCEEDED'));
    assert.ok(!rOsdi.findings.some((f) => f.code === 'PAGE_LIMIT_EXCEEDED'));
  });

  it('minimum-page and reference-page mutations at ACM MM (6-8p + <=2p refs)', () => {
    const tooShort = CLEAN_DOUBLE_BLIND_BASE.replace('pages=8', 'pages=4') + '\n% venuegate:ref_pages=3\n';
    const rMm = runTier0Preflight(tooShort, findVenue(registry, 'acm-mm'), { bibContent: CLEAN_BIB });
    assert.ok(rMm.findings.some((f) => f.code === 'PAGE_LIMIT_BELOW_MINIMUM'));
    assert.ok(rMm.findings.some((f) => f.code === 'REF_PAGE_LIMIT_EXCEEDED'));
  });

  it('forbidden LaTeX package blacklist fires at AAAI (hyperref/geometry) and manuscript ban fires at RecSys', () => {
    const withBannedPkg = CLEAN_DOUBLE_BLIND_BASE.replace('\\usepackage{graphicx}', '\\usepackage{hyperref}\n\\usepackage{geometry}');
    const rAaai = runTier0Preflight(withBannedPkg, findVenue(registry, 'aaai'), { bibContent: CLEAN_BIB });
    assert.ok(rAaai.findings.some((f) => f.code === 'FORBIDDEN_LATEX_PACKAGE'));

    const withManuscriptOpt = CLEAN_DOUBLE_BLIND_BASE.replace('twocolumn,anonymous', 'manuscript,anonymous');
    const rRecsys = runTier0Preflight(withManuscriptOpt, findVenue(registry, 'recsys'), { bibContent: CLEAN_BIB });
    assert.ok(rRecsys.findings.some((f) => f.code === 'FORBIDDEN_CLASS_OPTION'));
  });

  it('mandatory section mutations: missing Limitations blocks ACL/RSS; missing Open Science blocks ACM CCS', () => {
    const noLim = CLEAN_DOUBLE_BLIND_BASE.replace('\\section{Limitations}', '\\section{Discussion}');
    assert.ok(runTier0Preflight(noLim, findVenue(registry, 'acl'), { bibContent: CLEAN_BIB }).findings.some((f) => f.code === 'MISSING_MANDATORY_LIMITATIONS'));
    assert.ok(runTier0Preflight(noLim, findVenue(registry, 'rss'), { bibContent: CLEAN_BIB }).findings.some((f) => f.code === 'MISSING_MANDATORY_LIMITATIONS'));

    const noOs = CLEAN_DOUBLE_BLIND_BASE.replace('\\section{Open Science}', '\\section{Appendix Notes}');
    assert.ok(runTier0Preflight(noOs, findVenue(registry, 'acm-ccs'), { bibContent: CLEAN_BIB }).findings.some((f) => f.code === 'MISSING_MANDATORY_OPEN_SCIENCE'));
  });

  it('adaptive blinding: catches double-blind leaks at ICLR, blocks external URLs at RSS, and warns on accidental anonymization at single-blind IEEE TSE', () => {
    const leaked = CLEAN_DOUBLE_BLIND_BASE
      .replace('twocolumn,anonymous', 'twocolumn')
      .replace('Anonymous Author(s)', 'Dr. Jane Example, Example Institute')
      .replace('established standard protocols.', 'In our previous work \\cite{ref2025}, code at https://github.com/example-lab/proj supported by Grant No. NSF-12345.');

    const rIclr = runTier0Preflight(leaked, findVenue(registry, 'iclr'), { bibContent: CLEAN_BIB });
    assert.ok(rIclr.findings.some((f) => f.code === 'DOUBLE_BLIND_AUTHOR_LEAK'));
    assert.ok(rIclr.findings.some((f) => f.code === 'DOUBLE_BLIND_NON_ANON_URL'));
    assert.ok(rIclr.findings.some((f) => f.code === 'DOUBLE_BLIND_GRANT_LEAK'));
    assert.ok(rIclr.findings.some((f) => f.code === 'DOUBLE_BLIND_FIRST_PERSON_SELF_CITE'));

    const withAnonUrl = CLEAN_DOUBLE_BLIND_BASE.replace('established standard protocols.', 'Code at https://anonymous.4open.science/r/demo-1234.');
    const rRss = runTier0Preflight(withAnonUrl, findVenue(registry, 'rss'), { bibContent: CLEAN_BIB });
    assert.ok(rRss.findings.some((f) => f.code === 'EXTERNAL_LINKS_FORBIDDEN'));

    const rTse = runTier0Preflight(CLEAN_DOUBLE_BLIND_BASE, findVenue(registry, 'ieee-tse'), { bibContent: CLEAN_BIB });
    assert.ok(rTse.findings.some((f) => f.code === 'SINGLE_BLIND_ACCIDENTAL_ANONYMIZATION'));
  });

  it('catches retracted CV datasets (DukeMTMC / MS-Celeb-1M), ISCA et al. reference ban, and TNSRE merged numbering', () => {
    const withBannedData = CLEAN_DOUBLE_BLIND_BASE + '\nWe benchmark on DukeMTMC-ReID and MS-Celeb-1M.\n';
    const rCvpr = runTier0Preflight(withBannedData, findVenue(registry, 'cvpr'), { bibContent: CLEAN_BIB });
    assert.equal(rCvpr.findings.filter((f) => f.code === 'RETRACTED_DATASET_DETECTED').length, 2);

    const etAlBib = `@inproceedings{ref2025, title={Chip Design}, author={Alice Smith and others}, year={2025}}`;
    const rIsca = runTier0Preflight(CLEAN_DOUBLE_BLIND_BASE, findVenue(registry, 'isca'), { bibContent: etAlBib });
    assert.ok(rIsca.findings.some((f) => f.code === 'BIB_FORBIDDEN_ET_AL'));

    const mergedRefs = CLEAN_DOUBLE_BLIND_BASE + '\nAs shown in [37a, 37b], signals converge.\n';
    const rTnsre = runTier0Preflight(mergedRefs, findVenue(registry, 'ieee-tnsre'), { bibContent: CLEAN_BIB });
    assert.ok(rTnsre.findings.some((f) => f.code === 'REF_MERGED_NUMBERING'));
  });

  it('statcheck catches decision-changing p-value errors while passing consistent statistics', () => {
    const res = runStatCheck('Good: t(28) = 3.10, p = 0.0044. Bad: t(28) = 1.42, p < 0.01. Good chi2: chi2(2) = 9.21, p = 0.010.');
    assert.equal(res.checkedCount, 3);
    assert.equal(res.inconsistentCount, 1);
    assert.equal(res.decisionErrorCount, 1);
    assert.equal(res.findings[1].decisionError, true);
  });

  it('code-leak-scan catches fit_transform before split, subject_id random split, slice split, and fitting on X_test', () => {
    const leakyPy = `
import pandas as pd
from sklearn.preprocessing import StandardScaler
from sklearn.model_selection import train_test_split
df = pd.read_csv("cohort.csv") # has patient_id
X = StandardScaler().fit_transform(X)
X_train, X_test, y_train, y_test = train_test_split(all_slices, y, test_size=0.2)
scaler.fit_transform(X_test)
`;
    const scan = scanCodeStringForLeakage(leakyPy, 'train.py');
    const codes = new Set(scan.findings.map((f) => f.code));
    assert.ok(codes.has('LEAK_FIT_BEFORE_SPLIT'));
    assert.ok(codes.has('LEAK_GROUP_RANDOM_SPLIT'));
    assert.ok(codes.has('LEAK_SLICE_OR_WINDOW_SPLIT'));
    assert.ok(codes.has('LEAK_FIT_ON_TEST'));
  });

  it('LaTeX edge cases: odd/even % stripping, \\[4pt] balance safety, cycle-safe \\input, and zip-slip rejection', () => {
    const stripped = stripLatexComments('Keep 50\\% here % drop comment\nKeep line\\\\ % drop after double backslash');
    assert.ok(stripped.includes('50\\% here'));
    assert.ok(!stripped.includes('drop comment'));
    assert.ok(!stripped.includes('drop after double backslash'));

    const balance = checkMathAndEnvBalance('\\begin{align}\na &= b \\\\[4pt]\nc &= d\n\\end{align}');
    assert.equal(balance.length, 0);

    // Cycle-safe \input + TeX injection guard
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vg-tex-'));
    fs.writeFileSync(path.join(tmpDir, 'a.tex'), '\\section{A}\\input{b}\\input{../escape}\\input{-shell-escape}');
    fs.writeFileSync(path.join(tmpDir, 'b.tex'), '\\section{B}\\input{a}');
    const flat = flattenLatexProject(path.join(tmpDir, 'a.tex'), tmpDir);
    assert.ok(flat.warnings.some((w) => w.includes('Cycle detected')));
    assert.ok(flat.warnings.some((w) => w.includes('Blocked unsafe')));

    assert.equal(isZipSlipEntry('../evil.tex'), true);
    assert.equal(isZipSlipEntry('C:\\Windows\\evil.tex'), true);
    assert.equal(isZipSlipEntry('sections/method.tex'), false);
  });

  it('red-team regressions: file-mode comment directives & secrets, \\bibliography containment, optional double-blind, body_plus_appendix, verbatim/EOF/BibTeX, statcheck precision', async () => {
    // P0-3 & P0-6: file mode preserves % venuegate:pages=N and commented secrets across \input while blocking \bibliography traversal
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vg-rt-t0-'));
    const parentSecretBib = path.join(path.dirname(tmpDir), 'outside-secret.bib');
    const subDir = path.join(tmpDir, 'paper');
    fs.mkdirSync(subDir, { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'outside.bib'), '@article{leak, title={Outside}, author={Eve}, year={2025}}');
    const fakeKey = ['sk', 'proj', 'abcdefghijklmnopqrstuvwxyz123456'].join('-');
    fs.writeFileSync(path.join(subDir, 'sec.tex'), `% secret=${fakeKey}\n\\section{Method}Clean body.\n`);
    const mainTex = path.join(subDir, 'main.tex');
    fs.writeFileSync(mainTex, `% venuegate:pages=11
\\documentclass[anonymous]{article}
\\begin{document}
\\input{sec}
\\bibliography{../outside}
\\end{document}`);
    const fileReport = runTier0Preflight(mainTex, findVenue(registry, 'neurips'), { isFilePath: true, projectRoot: subDir });
    assert.ok(fileReport.findings.some((f) => f.code === 'PAGE_LIMIT_EXCEEDED'), 'File mode must preserve % venuegate:pages=11');
    assert.ok(fileReport.findings.some((f) => f.code === 'CREDENTIAL_IN_MANUSCRIPT'), 'File mode must catch secrets inside comments');
    assert.ok(fileReport.findings.some((f) => f.code === 'TEX_INCLUDE_WARNING' && f.message.includes('bibliography')), 'File mode must block ../outside bibliography traversal');
    assert.equal(fileReport.parsedMetrics.bibEntryCount, 0);
    void parentSecretBib;

    // P1-1: optional double-blind venues (TPAMI / Nature / NMI) allow named authors without DOUBLE_BLIND_AUTHOR_LEAK
    const namedAuthorPaper = CLEAN_DOUBLE_BLIND_BASE
      .replace('twocolumn,anonymous', 'twocolumn')
      .replace('Anonymous Author(s)', 'Dr. Jane Example, Example Institute');
    for (const optId of ['ieee-tpami', 'nature', 'nature-machine-intelligence']) {
      const r = runTier0Preflight(namedAuthorPaper, findVenue(registry, optId), { bibContent: CLEAN_BIB });
      assert.ok(!r.findings.some((f) => f.code === 'DOUBLE_BLIND_AUTHOR_LEAK'), `${optId} falsely flagged named author`);
      const rAnon = runTier0Preflight(CLEAN_DOUBLE_BLIND_BASE, findVenue(registry, optId), { bibContent: CLEAN_BIB });
      assert.ok(!rAnon.findings.some((f) => f.code === 'SINGLE_BLIND_ACCIDENTAL_ANONYMIZATION'), `${optId} falsely flagged anonymized draft`);
    }

    // P3-2: \usepackage[review]{lineno} must NOT satisfy double-blind anonymous mode
    const linenoPaper = namedAuthorPaper.replace('\\usepackage{graphicx}', '\\usepackage[review]{lineno}');
    const rLineno = runTier0Preflight(linenoPaper, findVenue(registry, 'iclr'), { bibContent: CLEAN_BIB });
    assert.ok(rLineno.findings.some((f) => f.code === 'DOUBLE_BLIND_AUTHOR_LEAK'));

    // P1-2 & R2-P2-2: body_plus_appendix (SIGIR 9p) counts appendix even when a long bibliography precedes \appendix
    const sigirOver = CLEAN_DOUBLE_BLIND_BASE.replace('pages=8', 'pages=8\n% venuegate:body_plus_appendix_pages=11');
    const rSigir = runTier0Preflight(sigirOver, findVenue(registry, 'sigir'), { bibContent: CLEAN_BIB });
    assert.ok(rSigir.findings.some((f) => f.code === 'PAGE_LIMIT_EXCEEDED' && f.evidence?.policy === 'body_plus_appendix'));

    const longBibBeforeApp = `% venuegate:pages=8.5
\\documentclass[10pt,twocolumn,anonymous]{article}
\\begin{document}
\\section{Introduction}Short body.
\\begin{thebibliography}{99}
${'\\bibitem{b} Reference citation entry text repeated for length padding.\n'.repeat(250)}
\\end{thebibliography}
\\appendix
\\section{Appendix Proofs}
${'Detailed supplementary theorem proof text '.repeat(220)}
\\end{document}`;
    const rSigirLongBib = runTier0Preflight(longBibBeforeApp, findVenue(registry, 'sigir'), { bibContent: CLEAN_BIB });
    assert.ok(rSigirLongBib.summary.estimatedBodyPlusAppendixPages > 9.0, `Expected >9p, got ${rSigirLongBib.summary.estimatedBodyPlusAppendixPages}`);
    assert.ok(rSigirLongBib.findings.some((f) => f.code === 'PAGE_LIMIT_EXCEEDED'));

    // P1-8: commented \begin{verbatim} must not poison stripping; verbatim blocks must not trigger forbidden pkg or env mismatch; EOF unclosed math; BibTeX 5" title
    const commentVerb = stripLatexComments('% \\begin{verbatim}\nKeep % drop this comment\n');
    assert.ok(!commentVerb.includes('drop this comment'));

    const verbatimExample = CLEAN_DOUBLE_BLIND_BASE.replace('pages=8', 'pages=7').replace(
      '\\section{Method}',
      '\\section{Method}\n\\begin{verbatim}\n\\usepackage{hyperref}\n\\begin{unclosed_demo}\n\\end{verbatim}\n'
    );
    const rAaaiVerb = runTier0Preflight(verbatimExample, findVenue(registry, 'aaai'), { bibContent: CLEAN_BIB });
    assert.ok(!rAaaiVerb.findings.some((f) => f.code === 'FORBIDDEN_LATEX_PACKAGE'));
    assert.ok(!rAaaiVerb.findings.some((f) => f.code === 'UNCLOSED_ENV'));

    const eofMath = checkMathAndEnvBalance('Start\n$$\nx = 1\n');
    assert.ok(eofMath.some((i) => i.kind === 'unclosed_math_display'));
    const eofBracket = checkMathAndEnvBalance('Start\n\\[\nx = 1\n');
    assert.ok(eofBracket.some((i) => i.kind === 'unclosed_math_bracket'));

    const bibWithInches = `@article{a1, title={A 5" Display Architecture}, author={A. Smith}, year={2025}}\n@article{a2, title={Second Entry}, author={B. Jones}, year={2026}}`;
    assert.equal(parseBibtex(bibWithInches).length, 2);

    // P1-3 & P3-1: statcheck LaTeX scientific notation, 0.3e-3, precision tolerance catching p-hacking, upper-tail F/chi2 label
    const sciCheck = runStatCheck('Exact sci: $t(20) = 4.35, p = 3.1 \\times 10^{-4}$. Decimal sci: t(20) = 4.35, p = 0.31e-3.');
    assert.equal(sciCheck.checkedCount, 2);
    assert.equal(sciCheck.inconsistentCount, 0);

    const pHack = runStatCheck('Borderline p-hack: t(20) = 2.05, p < 0.05. Inflated sig: t(20) = 3.05, p < 0.001. Bad F: F(2, 20) = 1.0, p < 0.01.');
    assert.equal(pHack.checkedCount, 3);
    assert.equal(pHack.inconsistentCount, 3);
    assert.equal(pHack.findings[0].decisionError, true);
    assert.equal(pHack.findings[1].consistent, false);
    assert.ok(pHack.findings[2].reason.includes('upper-tail p'));
    assert.ok(!pHack.findings[2].reason.includes('two-tailed p'));

    // P2-3: OpenAlex empty title must not match via includes('')
    const onlineMock = await verifyCitationsOnline(CLEAN_BIB, {
      fetch: async () => ({ ok: true, json: async () => ({ results: [{ title: '---', doi: null }] }) })
    });
    assert.equal(onlineMock.results[0].status, 'mismatch');

    // Real-paper regression: inline formatting macros (\textit/\textbf/\texttt/\textcolor) preserve prose in abstract/body,
    // and preamble/body macro parameter placeholders (\def\figref#1{\ref{#1}}) never trigger false BROKEN_CROSS_REFERENCE
    const macroHeavyTex = `\\documentclass[anonymous]{article}
\\def\\figref#1{Figure~\\ref{#1}}
\\def\\quadfigref#1#2#3#4{Figures~\\ref{#1}, \\ref{#2}, \\ref{#3}, and \\ref{#4}}
\\newcommand{\\myterm}[1]{\\textbf{#1}}
\\begin{document}
\\begin{abstract}
We take inspiration from \\textit{conceptual role semantics} (e.g., \\texttt{apple}, \\texttt{bird}) and discover \\textbf{in-context representations} using \\textcolor{blue}{highlighted terms} and \\myterm{custom prose}.
\\end{abstract}
\\section{Intro}\\label{sec:intro}
See Section~\\ref{sec:intro} and \\ref{sec:missing_real}.
\\newcommand{\\inbodyref}[1]{\\ref{#1}}
\\end{document}`;
    const parsedMacros = analyzeLatexDocument(macroHeavyTex);
    assert.ok(parsedMacros.abstractText.includes('conceptual role semantics'));
    assert.ok(parsedMacros.abstractText.includes('apple'));
    assert.ok(parsedMacros.abstractText.includes('in-context representations'));
    assert.ok(parsedMacros.abstractText.includes('highlighted terms'));
    assert.ok(parsedMacros.abstractText.includes('custom prose'));
    assert.ok(!parsedMacros.abstractText.includes('blue'));
    assert.deepEqual(parsedMacros.brokenRefs, ['sec:missing_real']);
  });
});
