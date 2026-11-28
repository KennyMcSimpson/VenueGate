// Zero-dependency Model-Agnostic BYOK provider adapters + $0 Ollama serial adapter + deterministic Mock provider.
// Reads API keys exclusively from environment variables (never writes keys to disk).
// Enforces explicit privacy gate for free-tier hosted endpoints (e.g., Google AI Studio free tier).

import { repairAndParseJson } from './budget.mjs';

function parseProviderModel(spec) {
  const raw = String(spec ?? 'mock/deterministic').trim();
  const slash = raw.indexOf('/');
  if (slash === -1) return { provider: raw.toLowerCase(), model: raw };
  return {
    provider: raw.slice(0, slash).toLowerCase(),
    model: raw.slice(slash + 1)
  };
}

// Deterministic venue-calibrated Mock reviewer for $0 demos, offline CI, and cross-venue discrimination tests.
// Inspects the enveloped dossier + venue soul + seat mandate so distinct venues genuinely produce distinct findings.
function runDeterministicMockSeat({ systemPrefix, userSuffix, seat, venue, tier0Report }) {
  const excerptMarker = '--- MANUSCRIPT_ANCHORED_EXCERPTS ---';
  const markerIdx = systemPrefix.indexOf(excerptMarker);
  const manuscriptSlice = markerIdx !== -1 ? systemPrefix.slice(markerIdx + excerptMarker.length) : systemPrefix;
  const lowerDoc = manuscriptSlice.toLowerCase();
  const domain = String(venue?.domain ?? '').toLowerCase();
  const anti = venue?.soul?.fatal_anti_patterns ?? [];
  const findings = [];
  const weaknesses = [];
  const strengths = [`Structured manuscript evaluated against ${venue.name} (${venue.provenance.edition_verified}) rubric.`];

  const dims = {
    evidence_grounding: 2,
    methodological_rigor: 2,
    statistical_validity: 2,
    reproducibility: 2,
    scope_venue_fit: 2,
    novelty_contribution: 2,
    baseline_fairness: 2,
    limitations_honesty: 2,
    ethics_compliance: 2,
    presentation_clarity: 2
  };

  // Detect domain-specific fatal anti-patterns embedded in manuscripts (for negative-control & discrimination benchmarks)
  const addFinding = (severity, anchor, summary, remediation, dimKey, dimCap) => {
    findings.push({
      id: `${seat.id.toUpperCase()}-${findings.length + 1}`,
      severity,
      evidence_anchor: anchor,
      summary,
      remediation,
      resolved: false
    });
    weaknesses.push(`[${severity}] ${summary}`);
    if (dimKey && dims[dimKey] > dimCap) dims[dimKey] = dimCap;
  };

  // Tier-0 blockers propagate as high-severity evidence
  for (const f of (tier0Report?.findings ?? []).filter((x) => x.severity === 'BLOCKER').slice(0, 3)) {
    addFinding('P0', '[TIER0]', `${f.code}: ${f.message}`, 'Resolve Tier-0 desk-reject blocker before submission.', 'ethics_compliance', 0);
  }

  // Systems / Net / Arch / HPC specific detection
  if (/sys|net|arch|hpc|mlsys|db/.test(domain)) {
    if (/\b(?:microbenchmark\s+only|toy\s+workload|simulated\s+latency\s+only|average\s+latency\s+only)\b/i.test(lowerDoc) && !/\bp99\b|\btail\s+latency\b/i.test(lowerDoc)) {
      addFinding(
        'P0',
        '[SEC:EVAL]',
        `${venue.name} systems gate violated: evaluation relies on synthetic microbenchmarks/average latency without end-to-end workloads or P99 tail latency.`,
        'Add end-to-end real workload benchmarks with P99/P99.9 tail latency and failure-recovery overhead.',
        'methodological_rigor',
        0
      );
    }
    if (domain.includes('mlsys') && /\baccuracy\s+improved\b/i.test(lowerDoc) && !/\b(?:throughput|wall-clock|tokens\/s|memory\s+footprint|kernel\s+latency)\b/i.test(lowerDoc)) {
      addFinding(
        'P0',
        '[SEC:EVAL]',
        'MLSys scope violation: reports ML accuracy gains without real wall-clock throughput, memory footprint, or kernel efficiency metrics.',
        'Measure end-to-end wall-clock throughput and GPU memory overhead on real frameworks.',
        'scope_venue_fit',
        0
      );
    }
  }

  // Security / Privacy / Crypto specific detection
  if (/sec|privacy|crypto/.test(domain)) {
    if (!/\bthreat\s+model\b|\badversary\b|\battacker\s+capabilit/i.test(lowerDoc)) {
      addFinding(
        'P0',
        '[SEC:METHOD]',
        `${venue.name} security gate violated: missing formal Threat Model specifying attacker capabilities and trust boundaries.`,
        'Add an explicit Threat Model section defining adversary goals, knowledge, and system assumptions.',
        'methodological_rigor',
        0
      );
    }
    if (/\b(?:adversarial\s+defense|robustness\s+defense|backdoor\s+defense)\b/i.test(lowerDoc) && !/\badaptive\s+attack/i.test(lowerDoc)) {
      addFinding(
        'P1',
        '[SEC:EVAL]',
        'Defense evaluated only against static attacks without adaptive attacker evaluation (Carlini/Tramer criterion).',
        'Construct defense-aware adaptive attacks to test robustness claims.',
        'baseline_fairness',
        1
      );
    }
  }

  // SE / PL / Theory specific detection
  if (/se|software/.test(domain)) {
    if (!/\bthreats\s+to\s+validity\b/i.test(lowerDoc)) {
      addFinding(
        'P1',
        '[SEC:DISCUSSION]',
        `${venue.name} empirical SE gate violated: missing structured Threats to Validity (internal, external, construct, conclusion).`,
        'Add a dedicated 4-dimension Threats to Validity section tied to concrete mitigations.',
        'limitations_honesty',
        1
      );
    }
  }
  if (/pl|formal|theory/.test(domain)) {
    if (/\b(?:heuristic\s+only|empirical\s+only|proof\s+omitted|left\s+to\s+the\s+reader)\b/i.test(lowerDoc) && !/\btheorem\b|\bproof\b|\bsoundness\b/i.test(lowerDoc)) {
      addFinding(
        'P0',
        '[SEC:THEORY]',
        `${venue.name} formal/theory gate violated: claims lack complete proofs, soundness/completeness guarantees, or tight bounds.`,
        'Include complete self-contained formal proofs or mechanized verification artifacts.',
        'evidence_grounding',
        0
      );
    }
  }

  // HCI / Robotics / MedAI specific detection
  if (/hci|chi|vis/.test(domain)) {
    if (/\breflexive\s+thematic\s+analysis\b/i.test(lowerDoc) && /\b(?:cohen'?s?\s+kappa|inter-rater\s+reliability|\bIRR\b)\b/i.test(lowerDoc)) {
      addFinding(
        'P1',
        '[SEC:METHOD]',
        `${venue.name} HCI epistemology mismatch: mixes Reflexive Thematic Analysis (RTA) with inter-rater reliability / Cohen's kappa.`,
        'Align qualitative paradigm: either remove IRR under RTA or switch explicitly to codebook/coding-reliability TA.',
        'methodological_rigor',
        1
      );
    }
  }
  if (/robot/.test(domain)) {
    if (/\b(?:simulation\s+only|mujoco\s+only|no\s+real\s+robot|sim-only)\b/i.test(lowerDoc) && !/\breal-world\s+hardware\b|\bphysical\s+robot\b/i.test(lowerDoc)) {
      addFinding(
        'P0',
        '[SEC:EVAL]',
        `${venue.name} robotics gate violated: simulation-only evaluation without real-world physical robot experiments.`,
        'Run multi-trial physical robot validation with failure-mode analysis and uncut 1x video.',
        'evidence_grounding',
        0
      );
    }
  }
  if (/med|bio|neuro|clinical/.test(domain)) {
    if (/\b(?:slice-level\s+split|random\s+slice\s+split)\b/i.test(lowerDoc)) {
      addFinding(
        'P0',
        '[SEC:DATA]',
        `${venue.name} medical AI fatal flaw: slice-level data split causes patient-level data leakage across train and test.`,
        'Enforce strict patient-level / multi-center split isolation and re-evaluate against nnU-Net.',
        'statistical_validity',
        0
      );
    }
  }

  // Journal archival completeness / conference extension check
  if (venue.kind === 'journal' && /\b(?:8-page\s+conference\s+draft|minor\s+extension|only\s+added\s+one\s+dataset)\b/i.test(lowerDoc)) {
    addFinding(
      'P1',
      '[SEC:INTRO]',
      `${venue.name} archival journal gate violated: looks like a conference-shaped draft or thin extension lacking >=30% substantial new technical contribution.`,
      'Expand core methodology/theory and include an explicit Summary of Differences.',
      'novelty_contribution',
      1
    );
  }

  // In Tier-3 Delta re-reviews, explicitly verify prior-round P0/P1 issues when no active P0/P1 defects remain
  const ledgerPrefix = 'PERSISTENT PRIOR-ROUND P0/P1 LEDGER (must explicitly verify whether each issue is resolved): ';
  const ledgerIdx = String(userSuffix ?? '').indexOf(ledgerPrefix);
  if (ledgerIdx !== -1 && !findings.some((f) => f.severity === 'P0' || f.severity === 'P1')) {
    const rest = userSuffix.slice(ledgerIdx + ledgerPrefix.length);
    const lineEnd = rest.indexOf('\n');
    const jsonChunk = lineEnd === -1 ? rest : rest.slice(0, lineEnd);
    try {
      const priorIssues = JSON.parse(jsonChunk);
      if (Array.isArray(priorIssues)) {
        for (const pi of priorIssues) {
          if (!pi.seatId || pi.seatId === seat.id) {
            findings.push({
              id: pi.id,
              severity: pi.severity,
              evidence_anchor: pi.evidence_anchor || '[SEC:1]',
              summary: `Verified resolved in revision: ${pi.summary}`,
              remediation: 'No further action required.',
              resolved: true
            });
          }
        }
      }
    } catch {
      // Ignore malformed suffix ledger snippet
    }
  }

  // Seat-specific constructive calibration note when manuscript is otherwise clean (non-delta)
  if (findings.length === 0 && anti.length > 0 && seat.id === 'skeptic-adversary' && ledgerIdx === -1) {
    addFinding(
      'P2',
      '[SEC:1]',
      `Verify sensitivity against ${venue.name} hallmark concern: ${anti[0]}`,
      'Add a brief explicit discussion or ablation tightening this boundary.',
      'limitations_honesty',
      2
    );
  }

  const hasP0 = findings.some((f) => !f.resolved && f.severity === 'P0');
  const hasP1 = findings.some((f) => !f.resolved && f.severity === 'P1');
  const hasP2 = findings.some((f) => !f.resolved && f.severity === 'P2');
  const score = hasP0 ? -3 : (hasP1 ? -1 : (hasP2 ? 1 : 2));

  const ballot = {
    overall_score: score,
    confidence: 4,
    summary: `[${seat.title} @ ${venue.name}] Evaluated dossier against ${venue.provenance.edition_verified} rules and domain soul (${findings.length} finding(s)).`,
    dimensions: dims,
    strengths,
    weaknesses,
    findings
  };

  const inTok = Math.ceil((systemPrefix.length + userSuffix.length) / 4);
  const cachedTok = seat.index > 0 ? Math.ceil(systemPrefix.length / 4) : 0;
  return {
    ballot,
    usage: {
      inputTokens: inTok,
      cachedInputTokens: cachedTok,
      outputTokens: Math.ceil(JSON.stringify(ballot).length / 4)
    }
  };
}

export async function invokeSeatProvider({ modelId, systemPrefix, userSuffix, maxOutputTokens = 1000, seat, venue, tier0Report, options = {} }) {
  const { provider, model } = parseProviderModel(modelId);
  const fetchFn = options.fetch ?? globalThis.fetch;

  if (provider === 'mock') {
    return runDeterministicMockSeat({ systemPrefix, userSuffix, seat, venue, tier0Report });
  }

  // Privacy gate for free-tier endpoints that may log/train on inputs
  if (provider === 'gemini-free' && !options.confirmNonConfidential) {
    throw new Error(
      'PRIVACY_GATE_BLOCKED: Free-tier Gemini endpoints may retain prompts. Pass --confirm-non-confidential only for public/non-confidential drafts, or use paid API / local ollama/*.'
    );
  }

  if (provider === 'ollama') {
    const baseUrl = (options.ollamaHost ?? process.env.OLLAMA_HOST ?? 'http://127.0.0.1:11434').replace(/\/$/, '');
    const resp = await fetchFn(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        stream: false,
        format: 'json',
        options: { num_predict: maxOutputTokens, temperature: 0.2 },
        messages: [
          { role: 'system', content: systemPrefix },
          { role: 'user', content: userSuffix }
        ]
      }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 120000)
    });
    if (!resp.ok) throw new Error(`Ollama HTTP ${resp.status}: ${await resp.text()}`);
    const data = await resp.json();
    return {
      ballot: repairAndParseJson(data?.message?.content ?? '{}'),
      usage: {
        inputTokens: data?.prompt_eval_count ?? Math.ceil((systemPrefix.length + userSuffix.length) / 4),
        cachedInputTokens: seat.index > 0 ? Math.ceil(systemPrefix.length / 4) : 0,
        outputTokens: data?.eval_count ?? 400
      }
    };
  }

  if (provider === 'anthropic') {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) throw new Error('Missing ANTHROPIC_API_KEY environment variable.');
    const resp = await fetchFn('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model,
        max_tokens: maxOutputTokens,
        temperature: 0.2,
        system: [{ type: 'text', text: systemPrefix, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: userSuffix }]
      }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 90000)
    });
    if (!resp.ok) throw new Error(`Anthropic HTTP ${resp.status}: ${await resp.text()}`);
    const data = await resp.json();
    const text = (data?.content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join('\n');
    return {
      ballot: repairAndParseJson(text),
      usage: {
        inputTokens: (data?.usage?.input_tokens ?? 0) + (data?.usage?.cache_read_input_tokens ?? 0) + (data?.usage?.cache_creation_input_tokens ?? 0),
        cachedInputTokens: data?.usage?.cache_read_input_tokens ?? 0,
        cacheCreationInputTokens: data?.usage?.cache_creation_input_tokens ?? 0,
        outputTokens: data?.usage?.output_tokens ?? 0
      }
    };
  }

  if (provider === 'gemini' || provider === 'gemini-free') {
    const apiKey = process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY;
    if (!apiKey) throw new Error('Missing GEMINI_API_KEY (or GOOGLE_API_KEY) environment variable.');
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const resp = await fetchFn(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrefix }] },
        contents: [{ role: 'user', parts: [{ text: userSuffix }] }],
        generationConfig: {
          maxOutputTokens,
          temperature: 0.2,
          responseMimeType: 'application/json'
        }
      }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 90000)
    });
    if (!resp.ok) throw new Error(`Gemini HTTP ${resp.status}: ${await resp.text()}`);
    const data = await resp.json();
    const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('\n') ?? '{}';
    const meta = data?.usageMetadata ?? {};
    return {
      ballot: repairAndParseJson(text),
      usage: {
        inputTokens: meta.promptTokenCount ?? 0,
        cachedInputTokens: meta.cachedContentTokenCount ?? 0,
        outputTokens: meta.candidatesTokenCount ?? 0
      }
    };
  }

  // OpenAI-compatible family: openai / deepseek / openrouter
  const endpointMap = {
    openai: { url: 'https://api.openai.com/v1/chat/completions', env: 'OPENAI_API_KEY' },
    deepseek: { url: 'https://api.deepseek.com/chat/completions', env: 'DEEPSEEK_API_KEY' },
    openrouter: { url: 'https://openrouter.ai/api/v1/chat/completions', env: 'OPENROUTER_API_KEY' }
  };
  const cfg = endpointMap[provider];
  if (!cfg) {
    throw new Error(`Unsupported provider "${provider}". Use mock/*, ollama/*, openai/*, anthropic/*, gemini/*, deepseek/*, or openrouter/*.`);
  }
  const apiKey = process.env[cfg.env];
  if (!apiKey) throw new Error(`Missing ${cfg.env} environment variable.`);

  const resp = await fetchFn(cfg.url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      max_tokens: maxOutputTokens,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrefix },
        { role: 'user', content: userSuffix }
      ]
    }),
    signal: AbortSignal.timeout(options.timeoutMs ?? 90000)
  });
  if (!resp.ok) throw new Error(`${provider} HTTP ${resp.status}: ${await resp.text()}`);
  const data = await resp.json();
  const text = data?.choices?.[0]?.message?.content ?? '{}';
  const usage = data?.usage ?? {};
  return {
    ballot: repairAndParseJson(text),
    usage: {
      inputTokens: usage.prompt_tokens ?? 0,
      cachedInputTokens: usage.prompt_tokens_details?.cached_tokens ?? usage.prompt_cache_hit_tokens ?? 0,
      outputTokens: usage.completion_tokens ?? 0
    }
  };
}
