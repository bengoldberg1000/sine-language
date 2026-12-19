// "Think ahead": fill in parts of a formula that speakers usually leave unsaid.
// Runs on converter output, so it works with any converter. Each filled-in part
// is listed in segment.inferred so the display can mark it.
//
// v0.2 rule: an integral with no differential gets one. "The antiderivative of
// cos x" -> \int \cos x \, dx. The variable is the integrand's most likely one
// (x, then t, u, theta, ...), defaulting to x.

const VAR_PREFERENCE = ['x', 't', 'u', 'y', 'z', 's', 'r', 'v', 'w', '\\theta', 'n', 'k'];
const RELATION = /(=|\\le(?:q)?\b|\\ge(?:q)?\b|<|>|\\approx|\\ne(?:q)?\b)/;

// True if a differential already appears: "\, dx", "xdx", "dr d\theta", "d^{3}x", "\mathrm{d}x".
function hasDifferential(text) {
  const t = text.replace(/\\(?:cdot|ldots|dots|ddot|dot|det|deg|delta|Delta|frac\{d)/g, (m) => (m.startsWith('\\frac') ? 'DIFF' : ' '));
  return /DIFF|\\mathrm\{d\}|d[\^_]\{?\d|(?:^|[^a-zA-Z\\])d\s*(?:\\theta|\\phi|\\varphi|\\rho|\\tau|\\mu)|d[a-z](?![a-zA-Z])/.test(t);
}

function guessVariable(integrand) {
  const stripped = integrand.replace(/\\(sin|cos|tan|sec|csc|cot|ln|log|exp|sqrt|frac|left|right|cdot|times|pi|infty)\b/g, ' ');
  for (const v of VAR_PREFERENCE) {
    const re = v.startsWith('\\') ? new RegExp(v.replace('\\', '\\\\') + '\\b') : new RegExp(`(^|[^a-zA-Z\\\\])${v}(?![a-zA-Z])`);
    if (re.test(stripped)) return v;
  }
  return 'x';
}

// Skip over \int and optional _{...} / ^{...} bounds; return index after them.
function skipBounds(s, i) {
  for (;;) {
    while (s[i] === ' ') i++;
    if (s[i] !== '_' && s[i] !== '^') return i;
    i++;
    while (s[i] === ' ') i++;
    if (s[i] === '{') {
      let depth = 0;
      for (; i < s.length; i++) {
        if (s[i] === '{') depth++;
        else if (s[i] === '}' && --depth === 0) { i++; break; }
      }
    } else if (s[i] === '\\') {
      i++;
      while (/[a-zA-Z]/.test(s[i] || '')) i++;
    } else {
      i++;
    }
  }
}

// Find where the integrand ends: the first relation symbol at brace depth 0.
function integrandEnd(s, from) {
  let depth = 0;
  for (let i = from; i < s.length; i++) {
    const c = s[i];
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (depth === 0 && RELATION.test(s.slice(i, i + 6)) && s.slice(i).search(RELATION) === 0) return i;
    else if (depth === 0 && s.startsWith('\\int', i)) return i; // next integral
  }
  return s.length;
}

export function fillMissingDifferentials(latex, after = '') {
  const added = [];
  let out = '';
  let i = 0;
  while (i < latex.length) {
    const at = latex.indexOf('\\int', i);
    if (at < 0 || /[a-zA-Z]/.test(latex[at + 4] || '')) {
      // \int not found, or it's \intop etc: copy the rest
      if (at < 0) { out += latex.slice(i); break; }
      out += latex.slice(i, at + 4);
      i = at + 4;
      continue;
    }
    const bodyStart = skipBounds(latex, at + 4);
    const end = integrandEnd(latex, bodyStart);
    let integrand = latex.slice(bodyStart, end);
    // "\int e^x + \int x^2": the "+" belongs between the integrals, not inside the first.
    const tailOp = integrand.match(/\s*([+-]|\\cdot|\\times)\s*$/);
    const tail = tailOp ? tailOp[0] : '';
    if (tail) integrand = integrand.slice(0, -tail.length);
    out += latex.slice(i, bodyStart);
    const nextInt = latex.indexOf('\\int', bodyStart);
    // A multiple integral shares its differentials at the end ("\\int\\int f \\, dr \\, d\\theta"),
    // and the converter may put "dr" in a later segment, so look ahead.
    const rest = nextInt < 0 ? latex.slice(bodyStart) + ' ' + after : latex.slice(bodyStart);
    if (integrand.trim() && !hasDifferential(rest)) {
      const v = guessVariable(integrand);
      const trailing = tail || integrand.match(/\s*$/)[0] || (end < latex.length ? ' ' : '');
      out += `${integrand.trimEnd()} \\, d${v}${trailing}`;
      added.push(`d${v.replace('\\', '')}`);
    } else {
      out += integrand + tail;
    }
    i = end;
  }
  return { latex: out, added };
}

export function completeSegments(segments) {
  return segments.map((seg, i) => {
    if (seg.type !== 'math' || !seg.latex.includes('\\int')) return seg;
    const after = segments.slice(i + 1).filter((s) => s.type === 'math').map((s) => s.latex).join(' ');
    const { latex, added } = fillMissingDifferentials(seg.latex, after);
    return added.length ? { ...seg, latex, inferred: [...(seg.inferred || []), ...added] } : seg;
  });
}
