// Zero-dependency statistical consistency checker (inspired by Nuijten et al. statcheck).
// Extracts APA/scientific test statistics: t(df), F(df1, df2), r(df), chi2(df), z
// Recomputes exact two-tailed p-values using Lanczos log-gamma + Lentz continued fractions
// for regularized incomplete beta/gamma functions, flagging gross and decision-changing errors.

function logGamma(z) {
  const g = 7;
  const p = [
    0.99999999999980993,
    676.5203681218851,
    -1259.1392167224028,
    771.32342877765313,
    -176.61502916214059,
    12.507343278686905,
    -0.13857109526572012,
    9.9843695780195716e-6,
    1.5056327351493116e-7
  ];
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  z -= 1;
  let x = p[0];
  for (let i = 1; i < g + 2; i += 1) {
    x += p[i] / (z + i);
  }
  const t = z + g + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
}

function betacf(a, b, x) {
  const MAXIT = 200;
  const EPS = 3e-12;
  const FPMIN = 1e-30;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAXIT; m += 1) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

function regIncompleteBeta(a, b, x) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betacf(a, b, x)) / a;
  }
  return 1 - (bt * betacf(b, a, 1 - x)) / b;
}

function regUpperGamma(a, x) {
  if (x <= 0) return 1;
  const EPS = 3e-12;
  const FPMIN = 1e-30;
  if (x < a + 1) {
    // Series representation for lower incomplete gamma P(a, x), return Q = 1 - P
    let ap = a;
    let sum = 1 / a;
    let del = sum;
    for (let n = 1; n <= 200; n += 1) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * EPS) break;
    }
    const p = sum * Math.exp(-x + a * Math.log(x) - logGamma(a));
    return Math.max(0, Math.min(1, 1 - p));
  }
  // Continued fraction for upper incomplete gamma Q(a, x)
  let b = x + 1 - a;
  let c = 1 / FPMIN;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= 200; i += 1) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = b + an / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return Math.max(0, Math.min(1, Math.exp(-x + a * Math.log(x) - logGamma(a)) * h));
}

function erfc(x) {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const ans = t * Math.exp(
    -z * z - 1.26551223 + t * (
      1.00002368 + t * (
        0.37409196 + t * (
          0.09678418 + t * (
            -0.18628806 + t * (
              0.27886807 + t * (
                -1.13520398 + t * (
                  1.48851587 + t * (
                    -0.82215223 + t * 0.17087277
                  )
                )
              )
            )
          )
        )
      )
    )
  );
  return x >= 0 ? ans : 2 - ans;
}

export function pValueFromT(tVal, df) {
  if (!Number.isFinite(tVal) || !Number.isFinite(df) || df <= 0) return null;
  const x = df / (df + tVal * tVal);
  return Math.max(0, Math.min(1, regIncompleteBeta(df / 2, 0.5, x)));
}

export function pValueFromF(fVal, df1, df2) {
  if (!Number.isFinite(fVal) || fVal < 0 || df1 <= 0 || df2 <= 0) return null;
  if (fVal === 0) return 1;
  const x = df2 / (df2 + df1 * fVal);
  return Math.max(0, Math.min(1, regIncompleteBeta(df2 / 2, df1 / 2, x)));
}

export function pValueFromR(rVal, df) {
  if (!Number.isFinite(rVal) || Math.abs(rVal) > 1 || df <= 0) return null;
  if (Math.abs(rVal) === 1) return 0;
  const t = rVal * Math.sqrt(df / (1 - rVal * rVal));
  return pValueFromT(t, df);
}

export function pValueFromChi2(chi2Val, df) {
  if (!Number.isFinite(chi2Val) || chi2Val < 0 || df <= 0) return null;
  return regUpperGamma(df / 2, chi2Val / 2);
}

export function pValueFromZ(zVal) {
  if (!Number.isFinite(zVal)) return null;
  return Math.max(0, Math.min(1, erfc(Math.abs(zVal) / Math.SQRT2)));
}

function roundingHalfUlp(reportedRaw) {
  const s = String(reportedRaw ?? '').trim().toLowerCase();
  const sci = s.match(/^(\d*(?:\.(\d+))?)e([+-]?\d+)$/);
  if (sci) {
    const mantissaDecimals = sci[2] ? sci[2].length : 0;
    const exp = Number(sci[3]);
    return 0.5 * Math.pow(10, exp - mantissaDecimals);
  }
  const dotIdx = s.indexOf('.');
  if (dotIdx !== -1) {
    const decimals = s.length - dotIdx - 1;
    return 0.5 * Math.pow(10, -decimals);
  }
  return 0.5;
}

function evaluateConsistency(computedP, op, reportedP, reportedRaw, alpha = 0.05) {
  if (computedP === null) return { consistent: true, decisionError: false };
  const eps = 1e-6;
  let consistent = true;
  if (op === '=') {
    // Allow exact reported-decimal rounding tolerance (+ small float epsilon)
    const halfUlp = roundingHalfUlp(reportedRaw);
    consistent = Math.abs(computedP - reportedP) <= Math.max(halfUlp + eps, eps);
  } else if (op === '<' || op === '<=') {
    consistent = computedP <= reportedP + eps;
  } else if (op === '>' || op === '>=') {
    consistent = computedP >= reportedP - eps;
  }

  const reportedSig = (op === '<' || op === '<=') ? reportedP <= alpha : (op === '=' ? reportedP < alpha : false);
  const computedSig = computedP < alpha;
  const decisionError = !consistent && reportedSig !== computedSig;
  return { consistent, decisionError };
}

export function runStatCheck(text, options = {}) {
  const alpha = options.alpha ?? 0.05;
  const cleaned = String(text ?? '')
    .replace(/\\chi\^2|\\chi\^\{2\}|chi-squared|chi2|χ2|χ²/gi, 'chi2')
    .replace(/\\le\b|\\leq\b|≤/g, '<=')
    .replace(/\\ge\b|\\geq\b|≥/g, '>=')
    .replace(/(\d+(?:\.\d+)?)\s*(?:\\times|×|\*)\s*10\s*\^\s*\{?\s*([+-]?\d+)\s*\}?/gi, '$1e$2')
    .replace(/([<>=]\s*)10\s*\^\s*\{?\s*([+-]?\d+)\s*\}?/gi, '$11e$2')
    .replace(/[$]/g, '');

  const findings = [];
  const P_NUM = '((?:0?\\.\\d+|\\d+(?:\\.\\d+)?)(?:e[+-]?\\d+)?)';

  const patterns = [
    {
      stat: 't',
      tailLabel: 'two-tailed p',
      re: new RegExp(`\\bt\\s*\\(\\s*(\\d+(?:\\.\\d+)?)\\s*\\)\\s*=\\s*(-?\\d+(?:\\.\\d+)?)\\s*[,;]\\s*p\\s*(<=|>=|<|>|=)\\s*${P_NUM}`, 'gi'),
      compute: (m) => ({ df: [Number(m[1])], value: Number(m[2]), op: m[3], reportedRaw: m[4], reportedP: Number(m[4]), computedP: pValueFromT(Number(m[2]), Number(m[1])) })
    },
    {
      stat: 'F',
      tailLabel: 'upper-tail p',
      re: new RegExp(`\\bF\\s*\\(\\s*(\\d+(?:\\.\\d+)?)\\s*,\\s*(\\d+(?:\\.\\d+)?)\\s*\\)\\s*=\\s*(\\d+(?:\\.\\d+)?)\\s*[,;]\\s*p\\s*(<=|>=|<|>|=)\\s*${P_NUM}`, 'gi'),
      compute: (m) => ({ df: [Number(m[1]), Number(m[2])], value: Number(m[3]), op: m[4], reportedRaw: m[5], reportedP: Number(m[5]), computedP: pValueFromF(Number(m[3]), Number(m[1]), Number(m[2])) })
    },
    {
      stat: 'r',
      tailLabel: 'two-tailed p',
      re: new RegExp(`\\br\\s*\\(\\s*(\\d+)\\s*\\)\\s*=\\s*(-?0?\\.\\d+|-?1(?:\\.0+)?)\\s*[,;]\\s*p\\s*(<=|>=|<|>|=)\\s*${P_NUM}`, 'gi'),
      compute: (m) => ({ df: [Number(m[1])], value: Number(m[2]), op: m[3], reportedRaw: m[4], reportedP: Number(m[4]), computedP: pValueFromR(Number(m[2]), Number(m[1])) })
    },
    {
      stat: 'chi2',
      tailLabel: 'upper-tail p',
      re: new RegExp(`\\bchi2\\s*\\(\\s*(\\d+(?:\\.\\d+)?)\\s*(?:,\\s*N\\s*=\\s*\\d+)?\\s*\\)\\s*=\\s*(\\d+(?:\\.\\d+)?)\\s*[,;]\\s*p\\s*(<=|>=|<|>|=)\\s*${P_NUM}`, 'gi'),
      compute: (m) => ({ df: [Number(m[1])], value: Number(m[2]), op: m[3], reportedRaw: m[4], reportedP: Number(m[4]), computedP: pValueFromChi2(Number(m[2]), Number(m[1])) })
    },
    {
      stat: 'z',
      tailLabel: 'two-tailed p',
      re: new RegExp(`\\bz\\s*=\\s*(-?\\d+(?:\\.\\d+)?)\\s*[,;]\\s*p\\s*(<=|>=|<|>|=)\\s*${P_NUM}`, 'gi'),
      compute: (m) => ({ df: [], value: Number(m[1]), op: m[2], reportedRaw: m[3], reportedP: Number(m[3]), computedP: pValueFromZ(Number(m[1])) })
    }
  ];

  for (const pat of patterns) {
    let m;
    while ((m = pat.re.exec(cleaned)) !== null) {
      const calc = pat.compute(m);
      if (!Number.isFinite(calc.reportedP) || calc.reportedP < 0 || calc.reportedP > 1) {
        findings.push({
          stat: pat.stat,
          raw: m[0],
          df: calc.df,
          value: calc.value,
          op: calc.op,
          reportedP: calc.reportedP,
          computedP: calc.computedP,
          consistent: false,
          decisionError: true,
          reason: `Impossible reported p-value (${calc.reportedP})`
        });
        continue;
      }
      const verdict = evaluateConsistency(calc.computedP, calc.op, calc.reportedP, calc.reportedRaw, alpha);
      const formattedComputed = calc.computedP !== null
        ? (calc.computedP < 0.0001 && calc.computedP > 0 ? calc.computedP.toExponential(2) : calc.computedP.toFixed(4))
        : 'n/a';
      findings.push({
        stat: pat.stat,
        raw: m[0],
        df: calc.df,
        value: calc.value,
        op: calc.op,
        reportedP: calc.reportedP,
        computedP: calc.computedP !== null ? Number(calc.computedP.toFixed(6)) : null,
        consistent: verdict.consistent,
        decisionError: verdict.decisionError,
        reason: verdict.consistent
          ? 'Consistent'
          : (verdict.decisionError
              ? `Decision-changing discrepancy: reported p ${calc.op} ${calc.reportedRaw}, recomputed ${pat.tailLabel} = ${formattedComputed}`
              : `Numerical discrepancy: reported p ${calc.op} ${calc.reportedRaw}, recomputed ${pat.tailLabel} = ${formattedComputed}`)
      });
    }
  }

  return {
    checkedCount: findings.length,
    inconsistentCount: findings.filter((f) => !f.consistent).length,
    decisionErrorCount: findings.filter((f) => f.decisionError).length,
    findings
  };
}
