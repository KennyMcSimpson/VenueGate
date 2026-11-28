// Zero-dependency secret, credential, and double-blind redaction engine.
// Covers 20+ credential families plus user-supplied --redact-terms / --redact-affiliations.

const SECRET_RULES = [
  { category: 'openai_key', re: /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}\b/g },
  { category: 'anthropic_key', re: /\bsk-ant-(?:api03|admin01)-[A-Za-z0-9_-]{20,}\b/g },
  { category: 'google_api_key', re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { category: 'github_pat', re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b/g },
  { category: 'github_fine_pat', re: /\bgithub_pat_[A-Za-z0-9_]{22,}\b/g },
  { category: 'gitlab_pat', re: /\bglpat-[A-Za-z0-9_-]{20,}\b/g },
  { category: 'aws_access_key', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { category: 'slack_token', re: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g },
  { category: 'stripe_key', re: /\b(?:sk|rk)_(?:live|test)_[0-9a-zA-Z]{24,}\b/g },
  { category: 'huggingface_token', re: /\bhf_[A-Za-z0-9]{30,}\b/g },
  { category: 'npm_token', re: /\bnpm_[A-Za-z0-9]{36,}\b/g },
  { category: 'pypi_token', re: /\bpypi-AgEIcHlwaS5vcmc[A-Za-z0-9_-]{30,}\b/g },
  { category: 'openrouter_key', re: /\bsk-or-v1-[0-9a-f]{64}\b/g },
  { category: 'deepseek_key', re: /\bsk-[0-9a-f]{32}\b/g },
  { category: 'sendgrid_key', re: /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b/g },
  { category: 'twilio_key', re: /\bSK[0-9a-fA-F]{32}\b/g },
  { category: 'jwt_token', re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g },
  { category: 'private_key_pem', re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/g },
  { category: 'bearer_header', re: /\bAuthorization\s*:\s*Bearer\s+[A-Za-z0-9._~+/=-]{16,}/gi },
  { category: 'basic_auth_url', re: /\bhttps?:\/\/[^\s:@/]{1,64}:[^\s@/]{6,128}@[^\s/]+/gi },
  { category: 'generic_env_secret', re: /\b(?:API_KEY|SECRET_KEY|ACCESS_TOKEN|PRIVATE_KEY)\s*=\s*['"]?[A-Za-z0-9._~+/=-]{16,}['"]?/g }
];

function escapeRegex(literal) {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function redactSecrets(input) {
  if (typeof input !== 'string' || input.length === 0) {
    return { text: input ?? '', count: 0, categories: [] };
  }
  let text = input;
  let count = 0;
  const categories = new Set();
  for (const rule of SECRET_RULES) {
    rule.re.lastIndex = 0;
    text = text.replace(rule.re, () => {
      count += 1;
      categories.add(rule.category);
      return `[REDACTED:${rule.category}]`;
    });
  }
  return { text, count, categories: [...categories] };
}

export function redactManuscript(input, options = {}) {
  const { redactTerms = [], redactAffiliations = [] } = options;
  const base = redactSecrets(input);
  let text = base.text;
  let customHits = 0;
  const matchedTerms = [];

  const applyList = (list, label) => {
    for (const raw of list) {
      const term = String(raw ?? '').trim();
      if (term.length < 2) continue;
      const re = new RegExp(escapeRegex(term), 'gi');
      let hit = 0;
      text = text.replace(re, () => {
        hit += 1;
        return `[REDACTED:${label}]`;
      });
      if (hit > 0) {
        customHits += hit;
        matchedTerms.push({ label, count: hit });
      }
    }
  };

  applyList(redactTerms, 'TERM');
  applyList(redactAffiliations, 'AFFILIATION');

  return {
    text,
    secretCount: base.count,
    secretCategories: base.categories,
    customRedactionCount: customHits,
    matchedTerms
  };
}
