import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  loadRegistry,
  findVenue,
  parseZipArchive,
  parseTarArchive,
  extractDocxText,
  extractPdfText,
  extractHtmlText,
  extractRtfText,
  extractIpynbContent,
  ingestManuscriptBuffer,
  ingestMultipleBuffers,
  analyzeLatexDocument,
  buildFrozenDossier,
  runTier0Preflight,
  runCouncilReview,
  startStudioServer
} from '../src/index.mjs';
import { isUnsafeTexIncludePath } from '../src/tier0/latex-parser.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI_PATH = path.resolve(__dirname, '..', 'bin', 'venuegate.mjs');
const registry = loadRegistry();

// Minimal zero-dependency ZIP builder for deterministic binary archive fixtures
function buildZip(entries) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const rawBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, 'utf8');
    const useDeflate = entry.deflate !== false;
    const compBuf = useDeflate ? zlib.deflateRawSync(rawBuf) : rawBuf;
    const method = useDeflate ? 8 : 0;
    const declaredUncomp = entry.forgedUncompressedSize ?? rawBuf.length;

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0x0800, 6); // UTF-8
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt32LE(0, 14); // CRC not checked by reader
    lfh.writeUInt32LE(compBuf.length, 18);
    lfh.writeUInt32LE(declaredUncomp, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);

    localParts.push(lfh, nameBuf, compBuf);

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(0x0800, 8);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt32LE(0, 16);
    cdh.writeUInt32LE(compBuf.length, 20);
    cdh.writeUInt32LE(declaredUncomp, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);
    cdh.writeUInt16LE(0, 32);
    cdh.writeUInt32LE(offset, 42);

    cdParts.push(cdh, nameBuf);
    offset += lfh.length + nameBuf.length + compBuf.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

// Minimal POSIX ustar TAR.GZ builder
function buildTarGz(entries) {
  const blocks = [];
  for (const entry of entries) {
    const dataBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, 'utf8');
    const hdr = Buffer.alloc(512, 0);
    hdr.write(entry.name.slice(0, 99), 0, 'utf8');
    hdr.write('0000644\0', 100, 'ascii');
    hdr.write('0000000\0', 108, 'ascii');
    hdr.write('0000000\0', 116, 'ascii');
    hdr.write(`${dataBuf.length.toString(8).padStart(11, '0')}\0`, 124, 'ascii');
    hdr.write('00000000000\0', 136, 'ascii');
    hdr.write('        ', 148, 'ascii');
    hdr.write('0', 156, 'ascii');
    hdr.write('ustar\0', 257, 'ascii');
    hdr.write('00', 263, 'ascii');
    let sum = 0;
    for (let i = 0; i < 512; i += 1) sum += hdr[i];
    hdr.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii');

    blocks.push(hdr, dataBuf);
    const rem = dataBuf.length % 512;
    if (rem !== 0) blocks.push(Buffer.alloc(512 - rem, 0));
  }
  blocks.push(Buffer.alloc(1024, 0));
  return zlib.gzipSync(Buffer.concat(blocks));
}

// Minimal valid 3-page PDF with FlateDecode stream & /Title metadata
function buildSamplePdf(pageText) {
  const streamRaw = Buffer.from(`BT /F1 12 Tf 72 720 Td (${pageText}) Tj ET`, 'latin1');
  const streamComp = zlib.deflateSync(streamRaw);
  const parts = [
    Buffer.from('%PDF-1.4\n', 'latin1'),
    Buffer.from('1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n', 'latin1'),
    Buffer.from('2 0 obj << /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >> endobj\n', 'latin1'),
    Buffer.from('3 0 obj << /Type /Page /Parent 2 0 R /Contents 6 0 R >> endobj\n', 'latin1'),
    Buffer.from('4 0 obj << /Type /Page /Parent 2 0 R >> endobj\n', 'latin1'),
    Buffer.from('5 0 obj << /Type /Page /Parent 2 0 R >> endobj\n', 'latin1'),
    Buffer.from(`6 0 obj << /Filter /FlateDecode /Length ${streamComp.length} >>\nstream\n`, 'latin1'),
    streamComp,
    Buffer.from('\nendstream\nendobj\n', 'latin1'),
    Buffer.from('7 0 obj << /Title (Distributed RDMA Consensus PDF Paper) >> endobj\n%%EOF\n', 'latin1')
  ];
  return Buffer.concat(parts);
}

test('Overleaf multi-file ZIP flattens \\input, extracts .bib/.log/.py, detects code leakage, and blocks Zip-Slip', () => {
  const zipBuf = buildZip([
    {
      name: 'project/main.tex',
      data: '\\documentclass{article}\n\\title{Multi-File Overleaf Study}\n\\author{Anonymous Authors}\n\\begin{document}\n\\begin{abstract}We study distributed systems scheduling and consensus.\\end{abstract}\n\\input{sections/method}\n\\bibliography{refs}\n\\end{document}\n'
    },
    {
      name: 'project/sections/method.tex',
      data: '\\section{Method}\nOur RDMA kernel scheduler measures P99 tail latency across clusters \\cite{sys2025}.\n\\section{Limitations}\nCluster size is bounded to 32 nodes.\n'
    },
    {
      name: 'project/refs.bib',
      data: '@inproceedings{sys2025, title={Cluster Scheduling}, author={Doe, Jane}, year={2025}}\n'
    },
    {
      name: 'project/train.py',
      data: 'from sklearn.preprocessing import StandardScaler\nfrom sklearn.model_selection import train_test_split\nX_scaled = StandardScaler().fit_transform(X)\nX_train, X_test = train_test_split(X_scaled)\n'
    },
    {
      name: 'project/build.log',
      data: 'main.tex:12: Undefined control sequence \\badmacro\n'
    },
    { name: '../../evil.tex', data: 'malicious traversal payload' },
    { name: '__MACOSX/._main.tex', data: 'macos resource fork' }
  ]);

  const res = ingestManuscriptBuffer({ filename: 'overleaf-project.zip', buffer: zipBuf });
  assert.equal(res.ok, true);
  assert.equal(res.entryFile, 'project/main.tex');
  assert.ok(res.manuscript.includes('RDMA kernel scheduler'), 'Flattened manuscript must include \\input{sections/method}');
  assert.ok(res.bibContent.includes('sys2025'));
  assert.ok(res.logContent.includes('Undefined control sequence'));
  assert.equal(res.codeFiles.length, 1);
  assert.ok(res.warnings.some((w) => w.includes('Zip-Slip')), 'Zip-Slip path must be blocked with warning');
  assert.ok(!res.extractedFiles.some((f) => f.includes('evil.tex')));

  // Run Tier-0 preflight on extracted bundle -> catches Python fit_transform leakage & compile log error!
  const osdi = findVenue(registry, 'osdi');
  const preflight = runTier0Preflight(res.manuscript, osdi, {
    isFilePath: false,
    bibContent: res.bibContent,
    logContent: res.logContent,
    codeFiles: res.codeFiles
  });
  assert.ok(preflight.findings.some((f) => f.code === 'LEAK_FIT_BEFORE_SPLIT'), 'Bundled .py leakage must be detected');
  assert.ok(preflight.findings.some((f) => f.code === 'LATEX_COMPILE_ERROR'), 'Bundled .log compile error must be detected');
});

test('ZIP parser blocks forged-header Zip-Bomb safely without OOM', () => {
  // 5 MiB of zeros compresses to ~5 KiB, but we forge uncompressedSize=100 in header to test maxOutputLength guard
  const bombData = Buffer.alloc(5 * 1024 * 1024, 0x41);
  const bombZip = buildZip([
    { name: 'bomb.tex', data: bombData, forgedUncompressedSize: 100 },
    { name: 'clean.tex', data: '\\documentclass{article}\\begin{document}Clean text.\\end{document}' }
  ]);

  const parsed = parseZipArchive(bombZip);
  assert.ok(!parsed.files.has('bomb.tex'), 'Zip-Bomb entry must not be extracted');
  assert.ok(parsed.warnings.some((w) => w.includes('zip-bomb')), 'Zip-Bomb rejection must emit diagnostic warning');
  assert.ok(parsed.files.has('clean.tex'), 'Valid sibling entry remains readable');
});

test('arXiv TAR.GZ flattens multi-file TeX and blocks Tar-Slip paths', () => {
  const tgz = buildTarGz([
    { name: 'ms.tex', data: '\\documentclass{article}\n\\title{Tarball Paper}\n\\begin{document}\n\\input{intro}\n\\end{document}\n' },
    { name: 'intro.tex', data: '\\section{Introduction}\nDiffusion model representation alignment on ImageNet.\n' },
    { name: 'refs.bib', data: '@article{a2025, title={Diffusion Study}, author={Lee, Pat}, year={2025}}\n' },
    { name: '../escape.tex', data: 'bad traversal' }
  ]);

  const res = ingestManuscriptBuffer({ filename: 'arxiv-source.tar.gz', buffer: tgz });
  assert.equal(res.ok, true);
  assert.ok(res.manuscript.includes('Diffusion model representation alignment'));
  assert.ok(res.bibContent.includes('a2025'));
  assert.ok(res.warnings.some((w) => w.includes('unsafe TAR member path')));
});

test('DOCX extraction parses title, headings, XML entities, and satisfies non-LaTeX mandatory section & dossier anchors', () => {
  const docxBuf = buildZip([
    {
      name: 'docProps/core.xml',
      data: '<?xml version="1.0"?><cp:coreProperties xmlns:cp="urn:cp" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Multilingual LLM Retrieval &amp; Alignment</dc:title></cp:coreProperties>'
    },
    {
      name: 'word/document.xml',
      data: [
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>',
        '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Abstract</w:t></w:r></w:p>',
        '<w:p><w:r><w:t>We evaluate large language model retrieval-augmented generation and machine translation benchmarks &#x2014; improving faithfulness across 12 languages.</w:t></w:r></w:p>',
        '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Method</w:t></w:r></w:p>',
        '<w:p><w:r><w:t>Our instruction tuning objective aligns semantic retrieval spans.</w:t></w:r></w:p>',
        '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Limitations</w:t></w:r></w:p>',
        '<w:p><w:r><w:t>Low-resource dialects remain challenging.</w:t></w:r></w:p>',
        '</w:body></w:document>'
      ].join('')
    }
  ]);

  const res = ingestManuscriptBuffer({ filename: 'paper.docx', buffer: docxBuf });
  assert.equal(res.sourceFormat, 'DOCX');
  assert.ok(res.manuscript.includes('Multilingual LLM Retrieval & Alignment'));
  assert.ok(res.manuscript.includes('\u2014'));

  const parsed = analyzeLatexDocument(res.manuscript);
  assert.equal(parsed.title, 'Multilingual LLM Retrieval & Alignment');
  assert.ok(parsed.sectionTitlesLower.includes('limitations'), 'DOCX Heading1 Limitations must be recognized');
  assert.ok(parsed.abstractWords >= 15, 'DOCX Abstract must be extracted');

  const acl = findVenue(registry, 'acl');
  const pre = runTier0Preflight(res.manuscript, acl, { isFilePath: false });
  assert.ok(!pre.findings.some((f) => f.code === 'MISSING_MANDATORY_LIMITATIONS'), 'DOCX with Limitations heading must satisfy ACL mandatory section check');

  const dossier = buildFrozenDossier(res.manuscript, acl, pre);
  assert.ok(dossier.envelopedText.includes('[SEC:'), 'Non-LaTeX DOCX dossier must include [SEC:...] section anchors');
});

test('PDF extraction counts exact pages, decodes FlateDecode text, and feeds explicit page metadata to Tier-0', () => {
  const pdfBuf = buildSamplePdf('Distributed RDMA consensus and Linux kernel eBPF scheduling reduce P99 tail latency across cloud clusters.');
  const res = ingestManuscriptBuffer({ filename: 'paper.pdf', buffer: pdfBuf });
  assert.equal(res.sourceFormat, 'PDF');
  assert.equal(res.pageCountOverride, 3);
  assert.ok(res.manuscript.includes('% venuegate:pages=3'));
  assert.ok(res.manuscript.includes('Distributed RDMA consensus'));

  const parsed = analyzeLatexDocument(res.manuscript);
  assert.equal(parsed.estimatedBodyPages, 3);
  assert.equal(parsed.pageCountSource, 'explicit_metadata');
});

test('IPYNB, HTML, RTF, and multi-file drops extract text and notebook code cleanly', () => {
  const nbJson = JSON.stringify({
    cells: [
      { cell_type: 'markdown', source: ['# Medical MRI Tumor Segmentation\n', 'We evaluate brain tumor MRI segmentation across cohorts.'] },
      { cell_type: 'code', source: ['X_norm = scaler.fit_transform(X)\n', 'train, test = train_test_split(X_norm)\n'] }
    ]
  });
  const nb = ingestManuscriptBuffer({ filename: 'study.ipynb', buffer: Buffer.from(nbJson, 'utf8') });
  assert.equal(nb.sourceFormat, 'IPYNB');
  assert.ok(nb.manuscript.includes('Medical MRI Tumor Segmentation'));
  assert.equal(nb.codeFiles.length, 1);

  const html = ingestManuscriptBuffer({
    filename: 'draft.html',
    buffer: Buffer.from('<html><head><title>HTML Draft</title><script>alert(1)</script></head><body><h1>Introduction</h1><p>Neural network scaling study.</p></body></html>', 'utf8')
  });
  assert.ok(html.manuscript.includes('# HTML Draft'));
  assert.ok(!html.manuscript.includes('alert(1)'));

  const rtf = ingestManuscriptBuffer({
    filename: 'draft.rtf',
    buffer: Buffer.from('{\\rtf1\\ansi{\\fonttbl\\f0 Times;}Hello \\b World\\b0\\par Second paragraph.}', 'utf8')
  });
  assert.ok(rtf.manuscript.includes('Hello World'));
  assert.ok(rtf.manuscript.includes('Second paragraph.'));

  const multi = ingestMultipleBuffers([
    { filename: 'main.tex', buffer: Buffer.from('\\documentclass{article}\\begin{document}\\input{sec1}\\end{document}', 'utf8') },
    { filename: 'sec1.tex', buffer: Buffer.from('\\section{Intro} Multi-file drop content.', 'utf8') },
    { filename: 'refs.bib', buffer: Buffer.from('@article{k1, title={Ref}, author={A}, year={2025}}', 'utf8') }
  ]);
  assert.ok(multi.manuscript.includes('Multi-file drop content.'));
  assert.ok(multi.bibContent.includes('k1'));
});

test('Studio POST /api/ingest handles ZIP/DOCX/PDF uploads end-to-end and enforces security controls', async () => {
  const studio = await startStudioServer({ registry, port: 0 });
  try {
    const zipBuf = buildZip([
      {
        name: 'main.tex',
        data: '\\documentclass{article}\n\\title{Studio Zip Upload Paper}\n\\author{Anonymous}\n\\begin{document}\n\\begin{abstract}We evaluate distributed consensus and RDMA tail latency over datacenter networks.\\end{abstract}\n\\section{Evaluation}All P99 benchmarks run on real clusters.\n\\end{document}\n'
      },
      {
        name: 'exp.py',
        data: 'X_scaled = StandardScaler().fit_transform(X)\nX_train, X_test = train_test_split(X_scaled)\n'
      }
    ]);

    // 1. Ingest ZIP via Studio API
    const ingResp = await fetch(`${studio.url}api/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${studio.port}` },
      body: JSON.stringify({
        files: [{ name: 'project.zip', contentBase64: zipBuf.toString('base64') }]
      })
    });
    assert.equal(ingResp.status, 200);
    const ingData = await ingResp.json();
    assert.equal(ingData.ok, true);
    assert.equal(ingData.codeFiles.length, 1);

    // 2. Review ingested bundle via Studio API -> bundled Python data leakage surfaces in Action Plan!
    const revResp = await fetch(`${studio.url}api/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${studio.port}` },
      body: JSON.stringify({
        manuscript: ingData.manuscript,
        bibContent: ingData.bibContent,
        logContent: ingData.logContent,
        codeFiles: ingData.codeFiles,
        venueId: 'osdi',
        tier: 'tier0'
      })
    });
    assert.equal(revResp.status, 200);
    const revData = await revResp.json();
    assert.ok(revData.report.tier0.findings.some((f) => f.code === 'LEAK_FIT_BEFORE_SPLIT'));

    // 3. Negative controls: empty files (400), >32 files (400), corrupt ZIP (400), cross-origin (403), wrong content-type (415)
    const emptyResp = await fetch(`${studio.url}api/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ files: [] })
    });
    assert.equal(emptyResp.status, 400);

    const tooManyResp = await fetch(`${studio.url}api/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ files: Array.from({ length: 33 }, (_, i) => ({ name: `f${i}.txt`, contentBase64: 'QQ==' })) })
    });
    assert.equal(tooManyResp.status, 400);

    const badZipResp = await fetch(`${studio.url}api/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ files: [{ name: 'broken.zip', contentBase64: Buffer.from('not a zip').toString('base64') }] })
    });
    assert.equal(badZipResp.status, 400);
    const badZipJson = await badZipResp.json();
    assert.ok(typeof badZipJson.error === 'string' && badZipJson.error.length > 0);

    const evilOriginResp = await fetch(`${studio.url}api/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: JSON.stringify({ files: [{ name: 'a.txt', contentBase64: 'QQ==' }] })
    });
    assert.equal(evilOriginResp.status, 403);

    const badCtResp = await fetch(`${studio.url}api/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: '{}'
    });
    assert.equal(badCtResp.status, 415);
  } finally {
    await studio.close();
  }
});

test('CLI match and check natively accept .zip and .docx inputs from disk', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vg-ingest-cli-'));
  const zipPath = path.join(tmpDir, 'paper.zip');
  fs.writeFileSync(zipPath, buildZip([
    {
      name: 'main.tex',
      data: '\\documentclass{article}\n\\title{CLI Zip Systems Study}\n\\begin{document}\n\\begin{abstract}Distributed consensus over RDMA switches and Linux kernel scheduling reduce P99 tail latency.\\end{abstract}\n\\section{Eval}Real cluster workloads.\n\\end{document}\n'
    }
  ]));

  const matchOut = JSON.parse(execFileSync(process.execPath, [CLI_PATH, 'match', zipPath, '--top', '4', '--json'], {
    encoding: 'utf8',
    windowsHide: true
  }));
  assert.equal(matchOut.recommendations.length, 4);
  assert.equal(matchOut.paperProfile.title, 'CLI Zip Systems Study');

  const checkOut = JSON.parse(execFileSync(process.execPath, [CLI_PATH, 'check', zipPath, '--venue', 'osdi', '--json'], {
    encoding: 'utf8',
    windowsHide: true
  }));
  assert.equal(checkOut.venue.id, 'osdi');
  assert.equal(checkOut.summary.blockers, 0);
});

test('Red-team v0.2.1 regressions: non-LaTeX %, PDF CMap/TJ parens, overlapping ZIP bomb, 4x O(n^2) DoS, TAR PAX cap, review warning passthrough, and large-bib Studio roundtrip', async () => {
  // 1. P0-1: Non-LaTeX prose containing "%" must NEVER truncate the rest of the line, while % venuegate:pages=N still works
  const mdWithPercent = [
    '% venuegate:pages=7',
    '# Vision Classification Study',
    '## Abstract',
    'We improve top-1 accuracy by 12.4% on ImageNet, t(20) = 1.12, p < 0.001, evaluated on DukeMTMC with TODO fix table and https://github.com/my-lab/secret-repo.'
  ].join('\n');
  const cvpr = findVenue(registry, 'cvpr');
  const prePct = runTier0Preflight(mdWithPercent, cvpr, { isFilePath: false });
  const codes = new Set(prePct.findings.map((f) => f.code));
  assert.ok(codes.has('STATCHECK_DECISION_ERROR'), 'Statcheck error after % must still be detected in non-LaTeX');
  assert.ok(codes.has('RETRACTED_DATASET_DETECTED'), 'DukeMTMC after % must still be detected in non-LaTeX');
  assert.ok(codes.has('RESIDUAL_PLACEHOLDER'), 'TODO after % must still be detected in non-LaTeX');
  assert.ok(codes.has('DOUBLE_BLIND_NON_ANON_URL'), 'GitHub URL after % must still be detected in non-LaTeX');
  assert.equal(prePct.summary.estimatedBodyPages, 7);
  const dosPct = buildFrozenDossier(mdWithPercent, cvpr, prePct);
  assert.ok(dosPct.envelopedText.includes('DukeMTMC'), 'Dossier must preserve text after % in non-LaTeX documents');

  // 2. P0-2 & P1-3: PDF ToUnicode CMap decoding + ligature/out-of-range safety + TJ nested parentheses
  const cmapStream = zlib.deflateSync(Buffer.from(
    '1 beginbfchar\n<01> <0048>\n<02> <0069>\nendbfchar\n2 beginbfrange\n<03> <03> <00660069>\n<05> <05> <110000>\nendbfrange\n',
    'latin1'
  ));
  const contentStream = zlib.deflateSync(Buffer.from(
    'BT /F1 12 Tf <010203010203> Tj [(Figure 1 (a) [results] shows 99% gain)] TJ ET',
    'latin1'
  ));
  const cmapPdf = Buffer.concat([
    Buffer.from('%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n', 'latin1'),
    Buffer.from(`2 0 obj << /Filter /FlateDecode /Length ${cmapStream.length} >>\nstream\n`, 'latin1'),
    cmapStream,
    Buffer.from(`\nendstream\nendobj\n3 0 obj << /Filter /FlateDecode /Length ${contentStream.length} >>\nstream\n`, 'latin1'),
    contentStream,
    Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1')
  ]);
  const pdfOut = extractPdfText(cmapPdf, { allowExternalPdftotext: false });
  assert.ok(pdfOut.text.includes('HifiHifi'), 'PDF ToUnicode CMap + ligature must decode cleanly');
  assert.ok(pdfOut.text.includes('Figure 1 (a) [results] shows 99% gain'), 'PDF TJ nested parens must preserve full text');

  // 3. P0-3: Overlapping ZIP localHeaderOffset bomb (40 entries -> same offset 0) blocked cleanly
  const innerDocx = buildZip([
    { name: 'word/document.xml', data: '<w:document><w:body><w:p><w:r><w:t>Overlap test text.</w:t></w:r></w:p></w:body></w:document>' }
  ]);
  const lfhName = Buffer.from('d0.docx', 'utf8');
  const lfh = Buffer.alloc(30);
  lfh.writeUInt32LE(0x04034b50, 0);
  lfh.writeUInt16LE(20, 4);
  lfh.writeUInt16LE(0x0800, 6);
  lfh.writeUInt16LE(0, 8);
  lfh.writeUInt32LE(innerDocx.length, 18);
  lfh.writeUInt32LE(innerDocx.length, 22);
  lfh.writeUInt16LE(lfhName.length, 26);
  const cdEntries = [];
  for (let i = 0; i < 40; i += 1) {
    const nb = Buffer.from(`d${i}.docx`, 'utf8');
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(0, 10);
    cd.writeUInt32LE(innerDocx.length, 20);
    cd.writeUInt32LE(innerDocx.length, 24);
    cd.writeUInt16LE(nb.length, 28);
    cd.writeUInt32LE(0, 42); // All 40 entries overlap offset 0
    cdEntries.push(cd, nb);
  }
  const cdAll = Buffer.concat(cdEntries);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(40, 8);
  eocd.writeUInt16LE(40, 10);
  eocd.writeUInt32LE(cdAll.length, 12);
  eocd.writeUInt32LE(lfh.length + lfhName.length + innerDocx.length, 16);
  const overlapZip = Buffer.concat([lfh, lfhName, innerDocx, cdAll, eocd]);
  const parsedOverlap = parseZipArchive(overlapZip);
  assert.equal(parsedOverlap.files.size, 1, 'Overlapping localHeaderOffset entries must be rejected after the first');
  assert.ok(parsedOverlap.warnings.some((w) => w.includes('overlapping ZIP local header')));

  // 4. P1-1 & P2-2 & P2-3 & P2-4: 4x O(n^2) DoS regressions, HTML </script   >, nested RTF fonttbl, ipynb null, absolute tex path
  const tHtml = performance.now();
  extractHtmlText('<a'.repeat(50000));
  assert.ok(performance.now() - tHtml < 150, 'HTML unclosed <a flood must stay linear (< 150ms)');
  const spacedScript = extractHtmlText('<script>secret_payload_123()</script   ><p>Clean prose</p>');
  assert.ok(!spacedScript.text.includes('secret_payload_123'), 'HTML </script   > with trailing spaces must be stripped');

  const tRtf = performance.now();
  extractRtfText('{\\*\\foo '.repeat(20000));
  assert.ok(performance.now() - tRtf < 150, 'RTF unclosed destination flood must stay linear (< 150ms)');
  const nestedRtf = extractRtfText('{\\rtf1\\ansi{\\fonttbl{\\f0 Times New Roman;}{\\f1 Arial;}}Real paper text.}');
  assert.ok(!nestedRtf.text.includes('Arial'), 'Nested RTF fonttbl must be skipped completely');
  assert.ok(nestedRtf.text.includes('Real paper text.'));

  const badDocx = buildZip([{ name: 'word/document.xml', data: '<w:p>'.repeat(40000) }]);
  const tDocx = performance.now();
  extractDocxText(badDocx);
  assert.ok(performance.now() - tDocx < 150, 'DOCX unclosed <w:p> flood must stay linear (< 150ms)');

  const badDocxStyle = buildZip([{ name: 'word/document.xml', data: `<w:p>${'<w:pStyle '.repeat(40000)}</w:p>` }]);
  const tDocxStyle = performance.now();
  extractDocxText(badDocxStyle);
  assert.ok(performance.now() - tDocxStyle < 100, 'DOCX repeated unclosed <w:pStyle flood must stay linear (< 100ms)');

  const badPdfStream = Buffer.from(`%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n2 0 obj << >>\nstream\n${'BT '.repeat(40000)}Tj\nendstream\nendobj\n%%EOF\n`, 'latin1');
  const tPdf = performance.now();
  extractPdfText(badPdfStream, { allowExternalPdftotext: false });
  assert.ok(performance.now() - tPdf < 150, 'PDF unclosed BT flood must stay linear (< 150ms)');

  const badPdfLt = Buffer.from(`%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n2 0 obj << >>\nstream\nBT ${'<a'.repeat(50000)} [${'<a'.repeat(50000)}] TJ ET\nendstream\nendobj\n%%EOF\n`, 'latin1');
  const tPdfLt = performance.now();
  extractPdfText(badPdfLt, { allowExternalPdftotext: false });
  assert.ok(performance.now() - tPdfLt < 100, 'PDF unclosed < flood must stay linear (< 100ms)');

  assert.throws(() => extractIpynbContent('null'), /Invalid Jupyter notebook/);
  assert.equal(isUnsafeTexIncludePath('/etc/passwd'), true);
  assert.equal(isUnsafeTexIncludePath('C:\\Windows\\win.ini'), true);

  // 5. P2-1: TAR PAX header flood capped at MAX_TAR_HEADER_OPS (1024)
  const paxBlocks = [];
  for (let i = 0; i < 1200; i += 1) {
    const hdr = Buffer.alloc(512, 0);
    hdr.write('pax', 0, 'ascii');
    hdr.write('00000000000\0', 124, 'ascii');
    hdr.write('x', 156, 'ascii');
    hdr.write('ustar\0', 257, 'ascii');
    paxBlocks.push(hdr);
  }
  const tailHdr = Buffer.alloc(512, 0);
  tailHdr.write('tail.tex', 0, 'ascii');
  tailHdr.write('00000000005\0', 124, 'ascii');
  tailHdr.write('0', 156, 'ascii');
  tailHdr.write('ustar\0', 257, 'ascii');
  const tailData = Buffer.alloc(512, 0);
  tailData.write('hello', 0, 'ascii');
  paxBlocks.push(tailHdr, tailData, Buffer.alloc(1024, 0));
  const tarFlood = parseTarArchive(Buffer.concat(paxBlocks), false);
  assert.ok(!tarFlood.files.has('tail.tex'), 'TAR PAX flood past header ops cap must stop scanning');
  assert.ok(tarFlood.warnings.some((w) => w.includes('header operation limit')));

  // 6. P1-4: runCouncilReview preserves ARCHIVE_INGEST_WARNING from Zip-Slip ZIP
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vg-rev-warn-'));
  const slipZipPath = path.join(tmpDir, 'slip.zip');
  fs.writeFileSync(slipZipPath, buildZip([
    { name: 'main.tex', data: '\\documentclass{article}\\title{Safe Paper}\\author{Anonymous}\\begin{document}\\section{Intro}Distributed systems evaluation.\\end{document}' },
    { name: '../../evil.tex', data: 'traversal' }
  ]));
  const osdi = findVenue(registry, 'osdi');
  const revRes = await runCouncilReview({
    manuscript: slipZipPath,
    venue: osdi,
    options: { isFilePath: true, tier: 'fast', model: 'mock/deterministic', forcePastTier0: true, allowRecheck: true, ledgerPath: null }
  });
  assert.ok(revRes.tier0.findings.some((f) => f.code === 'ARCHIVE_INGEST_WARNING'), 'runCouncilReview must preserve ARCHIVE_INGEST_WARNING');

  // 7. P1-2 & P2-4: Studio /api/ingest trims 2.4 MB .bib so /api/review succeeds (no 413), and rejects invalid base64 with 400
  const studio = await startStudioServer({ registry, port: 0 });
  try {
    const bigBibZip = buildZip([
      { name: 'main.tex', data: '\\documentclass{article}\\title{Big Bib Study}\\author{Anonymous}\\begin{document}\\section{Intro}Distributed systems RDMA consensus study.\\end{document}' },
      { name: 'huge.bib', data: '@article{k0, title={Ref}, author={A}, year={2025}}\n'.repeat(45000) } // ~2.25 MB
    ]);
    const ingResp = await fetch(`${studio.url}api/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ files: [{ name: 'bigbib.zip', contentBase64: bigBibZip.toString('base64') }] })
    });
    assert.equal(ingResp.status, 200);
    const ingJson = await ingResp.json();
    assert.ok(ingJson.bibContent.length <= 350000);
    assert.ok(ingJson.warnings.some((w) => w.includes('350K')));

    const revAfterIng = await fetch(`${studio.url}api/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        manuscript: ingJson.manuscript,
        bibContent: ingJson.bibContent,
        logContent: ingJson.logContent,
        codeFiles: ingJson.codeFiles,
        venueId: 'osdi',
        tier: 'tier0'
      })
    });
    assert.equal(revAfterIng.status, 200, 'Follow-up /api/review after /api/ingest must never self-413');

    const badB64Resp = await fetch(`${studio.url}api/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ files: [{ name: 'bad.txt', contentBase64: '!!!not-valid-base64!!!' }] })
    });
    assert.equal(badB64Resp.status, 400);
  } finally {
    await studio.close();
  }
});
