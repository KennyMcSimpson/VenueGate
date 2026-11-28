import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { loadRegistry, findVenue, diffVenues, runCouncilReview } from '../src/index.mjs';

const registry = loadRegistry();

describe('Cross-Venue Retargeting Diff & Class B/C Soul Discrimination Matrix', () => {
  it('generates an actionable retargeting diff from NeurIPS to IEEE TPAMI (single-blind, 2-col, >=30% extension, no rebuttal)', () => {
    const diff = diffVenues(registry, 'neurips', 'tpami');
    assert.ok(diff.changeCount >= 6);
    assert.ok(diff.migrationChecklist.some((m) => m.includes('IEEEtran')));
    assert.ok(diff.migrationChecklist.some((m) => m.includes('2-column')));
    assert.ok(diff.migrationChecklist.some((m) => m.includes('30%')));
    assert.ok(diff.targetUniqueAntiPatterns[0].toLowerCase().includes('conference-shaped'));
    // Must NOT leak ACM MM or CVPR 1-page rebuttal rules into IEEE TPAMI
    assert.ok(!diff.targetUniqueAntiPatterns.some((a) => a.includes('ACM MM')));
    assert.ok(!diff.targetUniqueAntiPatterns.some((a) => a.includes('1-page PDF rebuttal')));
  });

  it('generates exact blinding reversal notice when moving from double-blind ACL to single-blind ICASSP', () => {
    const diff = diffVenues(registry, 'acl', 'icassp');
    assert.ok(diff.migrationChecklist.some((m) => m.includes('SINGLE-BLIND')));
    assert.ok(diff.migrationChecklist.some((m) => m.includes('4 pages')));
  });

  it('Class B paired soul-violation benchmarks trigger domain-specific P0/P1 findings on matching venues', async () => {
    const pairs = [
      {
        venue: 'osdi',
        mutant: '\\begin{document}\\section{Evaluation}We evaluate using microbenchmark only and average latency only.\\end{document}',
        expectSubstr: 'P99'
      },
      {
        venue: 'ieee-sp',
        mutant: '\\begin{document}\\section{Method}We build an adversarial defense system evaluated on static noise.\\section{Ethical Considerations}None.\\end{document}',
        expectSubstr: 'Threat Model'
      },
      {
        venue: 'icse',
        mutant: '\\begin{document}\\section{Results}Our tool improves accuracy.\\section{Data Availability}Archived.\\end{document}',
        expectSubstr: 'Threats to Validity'
      },
      {
        venue: 'chi',
        mutant: '\\begin{document}\\section{Method}We used Reflexive Thematic Analysis and computed Cohen\'s kappa for inter-rater reliability.\\end{document}',
        expectSubstr: 'epistemology mismatch'
      },
      {
        venue: 'rss',
        mutant: '\\begin{document}\\section{Evaluation}All tasks run in simulation only (MuJoCo only) with no real robot.\\section{Limitations}Sim only.\\end{document}',
        expectSubstr: 'simulation-only'
      },
      {
        venue: 'ieee-tmi',
        mutant: '\\begin{document}\\section{Data}We use random slice-level split across 3D MRI scans.\\section{Ethics}IRB approved.\\end{document}',
        expectSubstr: 'slice-level'
      }
    ];

    for (const p of pairs) {
      const res = await runCouncilReview({
        manuscript: p.mutant,
        venue: findVenue(registry, p.venue),
        options: { tier: 'fast', model: 'mock/deterministic', forcePastTier0: true, allowRecheck: true }
      });
      const allFindings = res.decision.seats.flatMap((s) => s.ballot.findings).map((f) => f.summary).join(' ');
      assert.ok(
        allFindings.toLowerCase().includes(p.expectSubstr.toLowerCase()),
        `Expected "${p.expectSubstr}" for ${p.venue}, got: ${allFindings}`
      );
    }
  });

  it('Class C Cross-Venue Discrimination Matrix: pairwise anti-pattern overlap across 6 distinct domains stays well below 60%', () => {
    const sampleIds = ['neurips', 'osdi', 'acl', 'ieee-sp', 'icse', 'chi'];
    const sets = sampleIds.map((id) => new Set(findVenue(registry, id).soul.fatal_anti_patterns));
    for (let i = 0; i < sets.length; i += 1) {
      for (let j = i + 1; j < sets.length; j += 1) {
        const inter = [...sets[i]].filter((x) => sets[j].has(x)).length;
        const overlap = inter / Math.min(sets[i].size, sets[j].size);
        assert.ok(overlap <= 0.6, `Excessive overlap (${overlap}) between ${sampleIds[i]} and ${sampleIds[j]}`);
      }
    }
  });
});
