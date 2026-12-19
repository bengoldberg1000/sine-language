// Described step -> formula ("think ahead", part 2).
//
// A teacher often says what to DO instead of reading the result: "add one to
// the exponent and then divide by that new exponent" while writing
// 3x^{2+1} / (2+1) under the integral of 3x^2. A hearing student gets both; a
// caption reader gets only the sentence. This file applies the described
// operation to the formula it is about (the latest one in this line or the
// lines just before) and shows the result unsimplified, the way the board
// does, right after the sentence. The added formula is marked
// inferred: ['step'] so the display can show it was worked out, not spoken.
//
// Operations: power rule for integrals and for derivatives, add / subtract /
// multiply / divide on both sides (chained: the next step acts on the tidied
// result of the one before), square / root / log of both sides, plug in a
// value, plug in the bounds, exponent laws, cross multiply. A step is shown
// only when there is a formula of the right shape for it to act on, which is
// what keeps ordinary talk ("add one more example") as talk.
// Also `echoLostPower`: "the integral of 3x dx" right after 3x^2 was on
// screen is the same 3x^2 with "squared" lost by the recognizer.
//
// Pure functions on converter output. Cases: tools/stress/multi/steps.json (node tools/steps.mjs).

const NUM_WORDS = { zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10' };

// ------------------------------------------------------------ small LaTeX help
// Split at top-level occurrences of any of `ops` (single characters), keeping them.
function splitTop(latex, ops) {
  const parts = []; let depth = 0, cur = '';
  for (let i = 0; i < latex.length; i++) {
    const c = latex[i];
    if (c === '{' || c === '(' || c === '[') depth++;
    else if (c === '}' || c === ')' || c === ']') depth--;
    if (depth === 0 && ops.includes(c) && cur.trim() && !/[\^_]\s*$/.test(cur)) { parts.push(cur.trim(), c); cur = ''; } else cur += c;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}
const unbrace = (s) => { const t = String(s).trim(); return /^\{[^{}]*\}$/.test(t) ? t.slice(1, -1) : t; };
const hasSum = (s) => splitTop(s, '+-').length > 1;
const paren = (s) => (hasSum(s) ? `(${s})` : s);
const atom = (s) => /^(\d+(\.\d+)?|[a-zA-Z])$/.test(s.trim());
function stripOuter(s) {
  let t = s.trim().replace(/^\\left\(([\s\S]*)\\right\)$/, '($1)');
  while (/^\(/.test(t) && /\)$/.test(t)) {
    let d = 0, whole = true;
    for (let i = 0; i < t.length - 1; i++) { if (t[i] === '(') d++; else if (t[i] === ')') d--; if (d === 0) { whole = false; break; } }
    if (!whole) break;
    t = t.slice(1, -1).trim();
  }
  return t;
}
// \frac{a}{b} as a whole expression -> [a, b].
function fracParts(s) {
  const t = s.trim();
  if (!t.startsWith('\\frac{')) return null;
  let d = 0, i = 5, mid = -1;
  for (; i < t.length; i++) {
    if (t[i] === '{') d++;
    else if (t[i] === '}') { d--; if (d === 0) { if (mid < 0) { mid = i; if (t[i + 1] !== '{') return null; } else break; } }
  }
  return mid > 0 && i === t.length - 1 ? [t.slice(6, mid), t.slice(mid + 2, i)] : null;
}

// c x^{n}: coefficient (may be empty), variable, exponent (default 1; a number, a letter or a simple fraction).
export function parseMonomial(latex) {
  const m = String(latex).trim().match(/^(-?\d*(?:\.\d+)?)\s*([a-zA-Z]|\\theta)\s*(?:\^\s*(\{-?[\w.]+\}|\{-?\\frac\{\d+\}\{\d+\}\}|[\w.]))?$/);
  if (!m) return null;
  return { coef: m[1], v: m[2], n: m[3] == null ? '1' : unbrace(m[3]) };
}
const mono = (coef, v, exp) => `${coef}${v}^{${exp}}`;

// Sides of the last top-level "=" (no integrals, sums or limits: those are not solved by "both sides" steps here).
function sides(latex) {
  const p = splitTop(latex.replace(/,\s*\\quad[\s\S]*$/, ''), '=');
  if (p.length < 3) return null;
  return [p[p.length - 3], p[p.length - 1]];
}
const lastSide = (latex) => { const p = splitTop(latex.replace(/,\s*\\quad[\s\S]*$/, ''), '='); return p[p.length - 1] || ''; };

// ---------------------------------------------- tidy a linear side: 2x + 3 - 3 -> 2x
// Only for chaining steps ("subtract 3 from both sides, then divide by 2"):
// the second step acts on 2x = 8, which nobody may have said. Fractions exact.
const gcd = (a, b) => (b ? gcd(b, a % b) : Math.abs(a));
const fr = (n, d = 1) => { if (d < 0) { n = -n; d = -d; } const g = gcd(n, d) || 1; return [n / g, d / g]; };
const fadd = (a, b) => fr(a[0] * b[1] + b[0] * a[1], a[1] * b[1]);
const fmul = (a, b) => fr(a[0] * b[0], a[1] * b[1]);
function linear(latex) {
  const s = latex.replace(/\\left|\\right|\\,|\s+/g, '').replace(/\\cdot|\\times/g, '*');
  let i = 0, v = null;
  const fail = () => { throw new Error('not linear'); };
  const expr = () => {
    let acc = { k: fr(0), c: fr(0) }, sign = 1;
    if (s[i] === '-') { sign = -1; i++; } else if (s[i] === '+') i++;
    for (;;) {
      const t = term();
      acc = { k: fadd(acc.k, fmul(t.k, fr(sign))), c: fadd(acc.c, fmul(t.c, fr(sign))) };
      if (s[i] === '+') { sign = 1; i++; } else if (s[i] === '-') { sign = -1; i++; } else return acc;
    }
  };
  const term = () => {
    let acc = { k: fr(0), c: fr(1) }, any = false;
    for (;;) {
      if (s[i] === '*') { i++; continue; }
      let f;
      const num = /^\d+(\.\d+)?/.exec(s.slice(i));
      if (num) { if (num[1]) fail(); i += num[0].length; f = { k: fr(0), c: fr(+num[0]) }; }
      else if (/[a-zA-Z]/.test(s[i] || '') && s[i - 1] !== '\\') { if (v && v !== s[i]) fail(); v = s[i]; i++; f = { k: fr(1), c: fr(0) }; }
      else if (s[i] === '(' || s[i] === '{') { const close = s[i] === '(' ? ')' : '}'; i++; f = expr(); if (s[i] !== close) fail(); i++; }
      else if (s.startsWith('\\frac{', i)) {
        i += 6; const a = expr(); if (s[i] !== '}' || s[i + 1] !== '{') fail(); i += 2; const b = expr(); if (s[i] !== '}') fail(); i++;
        if (b.k[0] !== 0 || b.c[0] === 0) fail();
        const inv = fr(b.c[1], b.c[0]); f = { k: fmul(a.k, inv), c: fmul(a.c, inv) };
      } else break;
      if (s[i] === '^') fail();
      if (acc.k[0] !== 0 && f.k[0] !== 0) fail();
      acc = { k: fadd(fmul(acc.k, f.c), fmul(acc.c, f.k)), c: fmul(acc.c, f.c) };
      any = true;
    }
    if (!any) fail();
    return acc;
  };
  try { const r = expr(); return i === s.length ? { ...r, v } : null; } catch { return null; }
}
const fnum = (f) => (f[1] === 1 ? `${Math.abs(f[0])}` : `\\frac{${Math.abs(f[0])}}{${f[1]}}`);
function tidy(latex) {
  const r = linear(latex);
  if (!r) return null;
  let out = '';
  if (r.k[0] !== 0) out = `${r.k[0] < 0 ? '-' : ''}${r.k[1] === 1 && Math.abs(r.k[0]) === 1 ? '' : fnum(r.k)}${r.v}`;
  if (r.c[0] !== 0 || !out) out += out ? ` ${r.c[0] < 0 ? '-' : '+'} ${fnum(r.c)}` : `${r.c[0] < 0 ? '-' : ''}${fnum(r.c)}`;
  return out;
}

// ----------------------------------------------------------------- operations
function integratePower(term) {
  const t = term.trim();
  if (/^\d+(\.\d+)?$/.test(t)) return null;
  const m = parseMonomial(t);
  return m ? `\\frac{${mono(m.coef, m.v, `${m.n}+1`)}}{${m.n}+1}` : null;
}
function differentiatePower(term) {
  const m = parseMonomial(term);
  if (!m || m.n === '1') return null;
  const front = m.coef && m.coef !== '-' ? `${m.coef} \\cdot ${m.n}` : `${m.coef}${m.n}`;
  return mono(front, m.v, `${m.n}-1`);
}
function eachTerm(expr, fn) {
  const parts = splitTop(stripOuter(expr), '+-');
  const out = parts.map((p) => (p === '+' || p === '-' ? ` ${p} ` : fn(p)));
  return out.length && !out.some((x) => x == null) ? out.join('') : null;
}
// Put a value in for a letter: f(x) -> f(2), 3x -> 3(2), x^2 -> (2)^2, lone x -> 2.
function substitute(latex, v, val) {
  const simple = /^\d+(\.\d+)?$/.test(val);
  let out = '';
  for (let i = 0; i < latex.length; i++) {
    const c = latex[i];
    if (c === '\\') { const m = /^\\[a-zA-Z]+|^\\./.exec(latex.slice(i)); out += m[0]; i += m[0].length - 1; continue; }
    if (c !== v || /[a-zA-Z]/.test(latex[i + 1] || '') || /[a-zA-Z]/.test(latex[i - 1] || '')) { out += c; continue; }
    const prev = out.trimEnd().slice(-1), next = latex.slice(i + 1).trimStart()[0] || '';
    const wrapped = (prev === '(' && next === ')') || (prev === '{' && next === '}');
    const touching = /[\d)}a-zA-Z]/.test(prev) || next === '^' || /[\d({a-zA-Z\\]/.test(next);
    out += wrapped || (simple && !touching) ? val : `(${val})`;
  }
  return out;
}
const mentions = (latex, v) => new RegExp(`(?<![a-zA-Z\\\\])${v}(?![a-zA-Z])`).test(latex.replace(/\\[a-zA-Z]+/g, ' '));

// Wordings are matched by their parts, in either order where teachers use both:
// what is done (add, take away, times, divide ...), to what (both sides, each
// side, everything, the exponent ...), and the amount, a few words apart.
const OP = '((?:\\S+ ){0,5}?\\S+)';
const SIDES = '(?:both sides|each side|either side|the two sides|both of the sides|both (?:the )?left and (?:the )?right(?: hand)?(?: sides?)?|the left and (?:the )?right(?: hand)?(?: sides?)?|the left side and the right side)(?: of (?:the|this|that|our) equation)?';
const ALL = `(?:${SIDES}|everything|through|every term|each term|the whole equation|the whole thing)`;
const END = '(?=$| and | so | then | to | which | we | you | i | that | because | now | on | in | here | and$)';
const W = (n) => `(?:\\S+ ){0,${n}}?`;
const EXPO = '(?:exponent|power)';
const DOWN = '(?:subtract\\w*|minus|tak\\w+ (?:away )?(?:one|1)(?: away)?|lower\\w*|decreas\\w*|reduc\\w*|drop\\w*)';
const VERB = { add: '(?:add|adds|adding|plus)', sub: '(?:subtract|subtracts|subtracting|minus|take away|taking away|takes away)', mul: '(?:multiply|multiplies|multiplying|times)', div: '(?:divide|divides|dividing)' };
const DONE = { add: 'added', sub: 'subtracted', mul: 'multiplied', div: 'divided' };
const R = (src) => new RegExp(src);
// [pattern, kind, operand groups]. Operands are spoken words, turned to LaTeX by toLatex.
const STEPS = [
  // power rule, integrals: the exponent goes up by one, then divide by the new one
  [R(`\\b(?:add\\w*|plus) (?:one|1) to ${W(2)}${EXPO}\\b[\\s\\S]{0,50}?\\bdivid\\w+ ${W(3)}by\\b`), 'int-power'],
  [R(`\\b${EXPO} ${W(3)}(?:up|increas\\w+|rais\\w+) ${W(2)}by (?:one|1)\\b[\\s\\S]{0,50}?\\bdivid\\w+ ${W(3)}by\\b`), 'int-power'],
  [R(`\\b(?:increas\\w+|rais\\w+|bump\\w*) ${W(2)}${EXPO} ${W(1)}by (?:one|1)\\b[\\s\\S]{0,50}?\\bdivid\\w+ ${W(3)}by\\b`), 'int-power'],
  // power rule, derivatives: the exponent comes down in front, then one less
  [R(`\\b${EXPO},? ${W(4)}(?:down|to the front|out front|in front|out in front)\\b[\\s\\S]{0,50}?\\b${DOWN}\\b[\\s\\S]{0,30}?\\b(?:one|1)\\b`), 'der-power'],
  [R(`\\b(?:bring\\w*|pull\\w*|drop\\w*|mov\\w+|tak\\w+) down ${W(2)}${EXPO}\\b[\\s\\S]{0,50}?\\b${DOWN}\\b[\\s\\S]{0,30}?\\b(?:one|1)\\b`), 'der-power'],
  [R(`\\b(?:multipl\\w+|times) by ${W(1)}${EXPO}\\b[\\s\\S]{0,50}?\\b${DOWN}\\b[\\s\\S]{0,30}?\\b(?:one|1)\\b`), 'der-power'],
  // "use the power rule" right after an integral or a derivative nobody has worked out yet
  [/\b(?:us(?:e|es|ing)|appl(?:y|ies|ying)|by) the power rule\b/, 'power-rule'],
  // the same thing on both sides
  ...['add', 'sub', 'mul', 'div'].flatMap((k) => {
    const to = k === 'mul' || k === 'div' ? ALL : SIDES;
    return [
      [R(`\\b${VERB[k]} ${to} by ${OP}${END}`), k],
      [R(`\\b${VERB[k]} by ${OP} on ${to}`), k],
      [R(`\\b${to} (?:get|gets|are|is|get both|both get) ${DONE[k]} by ${OP}${END}`), k],
      [R(`\\b${OP} (?:gets|is|get) ${DONE[k]} (?:to|from|on|onto) ${SIDES}`), k],
      ...(k === 'add' || k === 'sub' ? [[R(`\\b${VERB[k]} ${OP} (?:to|on|onto|from|off|off of) ${SIDES}`), k]] : []),
    ];
  }),
  [R(`\\btak\\w+ ${OP} (?:off|off of|away from|from) ${SIDES}`), 'sub'],
  [R(`\\b(?:tak\\w+ |apply\\w* |appl\\w+ )?(?:the )?(square roots?|cube roots?|natural log|natural logarithm|log|ln) (?:of|on|to) ${SIDES}`), 'fn'],
  [R(`\\b(square root|cube root) ${SIDES}`), 'fn'],
  [R(`\\bsquar(?:e|ing|es) ${SIDES}`), 'square'],
  [R(`\\brais\\w+ ${SIDES} to the (?:second power|power of (?:two|2))`), 'square'],
  [R(`\\bcub(?:e|ing|es) ${SIDES}`), 'cube'],
  [/\bcross[- ]?multipl\w+/, 'cross'],
  // exponent laws
  [R(`\\b(?:add\\w*) ${W(2)}(?:exponents|powers)\\b|\\b(?:exponents|powers) ${W(2)}added\\b`), 'exp-add'],
  [R(`\\b(?:subtract\\w*) ${W(2)}(?:exponents|powers)\\b|\\b(?:exponents|powers) ${W(2)}subtracted\\b`), 'exp-sub'],
  [R(`\\b(?:multipl\\w+) ${W(2)}(?:exponents|powers)\\b|\\b(?:exponents|powers) ${W(2)}multiplied\\b`), 'exp-mul'],
  // plug in the bounds
  [R(`\\b(?:plug\\w*|evaluat\\w+|substitut\\w+) ${W(3)}(?:bounds|limits of integration|limits|endpoints)\\b`), 'bounds'],
  [R(`\\b(?:upper|top)\\b[\\s\\S]{0,50}?\\b(?:minus|subtract\\w*)\\b[\\s\\S]{0,40}?\\b(?:lower|bottom)\\b(?: (?:limit|bound|number|one))?`), 'bounds'],
  // plug in a value
  [R(`\\b(?:plug|plugging|plugged|substitute|substituting|sub in|subbing in|evaluate|evaluating) (?:in |it |this |that |back |the function )*(?:at )?([a-z]) (?:equals|equal to|is equal to|is) ${OP}${END}`), 'plug-rev'],
  [R(`\\b(?:plug|plugging|plugged|substitute|substituting|sub in|subbing in|put|putting|stick|sticking) (?:in )?${OP} (?:in |back in )?for ([a-z])\\b`), 'plug'],
  [R(`\\breplac\\w+ ([a-z]) (?:with|by) ${OP}${END}`), 'plug-rev'],
];

function operandLatex(words, toLatex) {
  const w = words.trim().replace(/^(a|an|the)\s+/, '');
  if (NUM_WORDS[w]) return NUM_WORDS[w];
  if (/^\d+(\.\d+)?$/.test(w)) return w;
  const l = toLatex ? toLatex(w) : '';
  return l && /[a-zA-Z0-9]/.test(l) && !/\\text|=|[A-Za-z]{3,}/.test(l.replace(/\\[a-zA-Z]+/g, '')) ? l.trim() : '';
}

// Latest formula an operation can act on (a step shown before counts through its tidied result).
function latest(before, test) {
  for (let i = before.length - 1; i >= 0; i--) {
    const s = before[i];
    if (s.type !== 'math') continue;
    const r = test(s.result || s.latex);
    if (r) return r;
  }
  return null;
}
const integrandOf = (latex) => { const m = latex.match(/\\int(?:_\{?[^\s{}]*\}?\^\{?[^\s{}]*\}?)?\s*([\s\S]+?)\s*\\,\s*d([a-z])\s*$/); return m ? stripOuter(m[1]) : null; };
const derivandOf = (latex) => { const m = latex.match(/\\frac\{d\}\{d([a-z])\}\s*([^=]+?)\s*$/); return m ? stripOuter(m[2].replace(/^\[([\s\S]*)\]$/, '($1)')) : null; };
const EXP = '(\\{[^{}]*\\}|\\w)';

function compute(kind, m, before, toLatex) {
  const same = (latex) => ({ latex });
  if (kind === 'power-rule') {
    const last = before.filter((x) => x.type === 'math' && !(x.inferred || []).includes('step')).slice(-1)[0];
    if (!last) return null;
    const i = integrandOf(last.latex), d = i ? null : derivandOf(last.latex);
    const r = i ? eachTerm(i, integratePower) : d ? eachTerm(d, differentiatePower) : null;
    return r && same(r);
  }
  if (kind === 'int-power') {
    const e = latest(before, (l) => integrandOf(l) || (!/\\int|\\frac\{d\}/.test(l) && eachTerm(lastSide(l), integratePower) ? lastSide(l) : null));
    const r = e && eachTerm(e, integratePower);
    return r && same(r);
  }
  if (kind === 'der-power') {
    const e = latest(before, (l) => derivandOf(l) || (!/\\int|\\frac\{d\}/.test(l) && eachTerm(lastSide(l), differentiatePower) ? lastSide(l) : null));
    const r = e && eachTerm(e, differentiatePower);
    return r && same(r);
  }
  if (kind === 'plug' || kind === 'plug-rev') {
    const [valWords, v] = kind === 'plug' ? [m[1], m[2]] : [m[2], m[1]];
    let val = operandLatex(valWords, toLatex);
    if (!val || mentions(val, v)) return null;
    if (!/^\d+(\.\d+)?$/.test(val)) val = stripOuter(val);
    const f = latest(before, (l) => (mentions(l, v) && !/\\int|\\frac\{d|\\lim|\\sum|\\Big\|/.test(l) && !new RegExp(`(?:^|,|\\\\quad)\\s*${v}\\s*(?:=|$)`).test(l) && l.replace(/[^a-zA-Z0-9]/g, '').length > 2 ? l : null));
    return f ? same(substitute(f, v, val)) : null;
  }
  if (kind === 'bounds') {
    const f = latest(before, (l) => { const b = lastSide(l).match(/^([\s\S]+?)\s*\\Big\|_\{?([^{}^]+)\}?\^\{?([^{}]+)\}?$/); return b && b; });
    if (!f) return null;
    const body = stripOuter(f[1].replace(/^\\left\[([\s\S]*)\\right\]$/, '$1').replace(/^\[([\s\S]*)\]$/, '$1'));
    const v = (body.replace(/\\[a-zA-Z]+/g, ' ').match(/[a-z]/g) || []).filter((c) => c !== 'e' && c !== 'd').pop();
    if (!v) return null;
    const lo = substitute(body, v, f[2].trim()), hi = substitute(body, v, f[3].trim());
    return same(`${hi} - ${hasSum(lo) ? `(${lo})` : lo}`);
  }
  if (kind === 'exp-add' || kind === 'exp-sub' || kind === 'exp-mul') {
    const res = {
      'exp-add': [new RegExp(`([a-zA-Z])\\^${EXP}\\s*(?:\\\\cdot|\\\\times)?\\s*\\1\\^${EXP}`), (_, v, a, b) => `${v}^{${unbrace(a)}+${unbrace(b)}}`],
      'exp-sub': [new RegExp(`\\\\frac\\{([a-zA-Z])\\^${EXP}\\}\\{\\1\\^${EXP}\\}`), (_, v, a, b) => `${v}^{${unbrace(a)}-${unbrace(b)}}`],
      'exp-mul': [new RegExp(`(?:\\(([a-zA-Z])\\^${EXP}\\)|\\{([a-zA-Z])\\^${EXP}\\})\\^${EXP}`), (_, v1, a1, v2, a2, b) => `${v1 || v2}^{${unbrace(a1 || a2)} \\cdot ${unbrace(b)}}`],
    }[kind];
    const f = latest(before, (l) => (res[0].test(lastSide(l)) ? lastSide(l) : null));
    return f ? same(f.replace(res[0], res[1])) : null;
  }
  const eq = latest(before, (l) => (/\\int|\\sum|\\lim|\\Big\|/.test(l) ? null : sides(l)));
  if (!eq) return null;
  const [L, R_] = eq;
  let shown, a, b;
  if (kind === 'cross') {
    const l = fracParts(L), r = fracParts(R_);
    if (!l || !r) return null;
    return same(`${paren(l[0])} \\cdot ${paren(r[1])} = ${paren(l[1])} \\cdot ${paren(r[0])}`);
  }
  const pow = (s, n) => (atom(s) ? `${s}^{${n}}` : `(${s})^{${n}}`);
  if (kind === 'square') return same(`${pow(L, 2)} = ${pow(R_, 2)}`);
  if (kind === 'cube') return same(`${pow(L, 3)} = ${pow(R_, 3)}`);
  if (kind === 'fn') {
    const fn = { 'square root': '\\sqrt', 'cube root': '\\sqrt[3]', 'natural log': '\\ln', 'natural logarithm': '\\ln', ln: '\\ln', log: '\\log' }[m[1].replace(/roots$/, 'root')];
    if (!fn) return null;
    return same(/sqrt/.test(fn) ? `${fn}{${L}} = ${fn}{${R_}}` : `${fn}(${L}) = ${fn}(${R_})`);
  }
  const k = operandLatex(m[1], toLatex);
  if (!k) return null;
  if (kind === 'add') { a = `${L} + ${k}`; b = `${R_} + ${k}`; }
  else if (kind === 'sub') { a = `${L} - ${paren(k)}`; b = `${R_} - ${paren(k)}`; }
  else if (kind === 'mul') { const by = (s) => (hasSum(s) ? `${paren(k)}(${s})` : `${paren(k)} \\cdot ${s}`); a = by(L); b = by(R_); }
  else if (kind === 'div') { if (k === '0') return null; a = `\\frac{${L}}{${k}}`; b = `\\frac{${R_}}{${k}}`; }
  else return null;
  shown = `${a} = ${b}`;
  const ta = tidy(a), tb = tidy(b);
  return { latex: shown, result: ta && tb ? `${ta} = ${tb}` : shown };
}

const plain = (s) => String(s || '').toLowerCase().replace(/[’']/g, "'").replace(/[.,?!]/g, ' ').replace(/\s+/g, ' ').trim();
const key = (latex) => latex.replace(/\s+|\\,|\\left|\\right/g, '');

/**
 * Add the formula a described step produces. `text` is the line as heard;
 * `prevText` the line before (a description may start there);
 * contextSegments are the lines before; toLatex(words) converts an operand.
 */
export function applyDescribedSteps(segments, { text = '', prevText = '', contextSegments = [], toLatex } = {}) {
  const said = plain(text);
  if (!/\b(?:exponents?|powers?|sides?|left|everything|through|term|whole|plug|substitut|sub|put|stick|replac|evaluat|cross|top|upper|rule)/.test(said)) return segments;
  const pre = plain(prevText).split(' ').slice(-14).join(' ');
  const full = pre ? `${pre} ${said}` : said;
  const offset = full.length - said.length;
  // Every way a description can be read in the line (a previous line may hold
  // the first half of a power rule), in the order said; of readings ending at the same word the longest that works wins.
  const found = [];
  for (const [re, kind] of STEPS) {
    const g = new RegExp(re.source, 'g');
    let m;
    while ((m = g.exec(full))) {
      const end = m.index + m[0].length;
      if (end > offset && (m.index >= offset || /power$/.test(kind))) found.push({ m, kind, start: m.index, end });
      g.lastIndex = m.index + 1;
    }
  }
  if (!found.length) return segments;
  found.sort((a, b) => a.end - b.end || a.start - b.start);
  let out = segments;
  const used = [];
  for (const { m, kind, start, end } of found) {
    if (used.some((u) => start < u.end && u.start < end)) continue;
    // Where the description ends in the segments: after the piece holding its last words.
    const lastWords = m[0].trim().split(' ').slice(-2).join(' ');
    const nth = said.slice(0, Math.max(0, end - offset)).split(lastWords).length - 1;
    let at = -1, seen = '';
    out.forEach((s, i) => {
      if (s.type === 'math' && (s.inferred || []).includes('step')) return;
      seen = plain(`${seen} ${s.type === 'math' ? s.spoken || '' : s.text}`);
      if (at < 0 && nth > 0 && seen.split(lastWords).length - 1 >= nth) at = i;
    });
    if (at < 0) at = out.length - 1;
    while (out[at + 1] && (out[at + 1].inferred || []).includes('step')) at++;
    const r = compute(kind, m, [...contextSegments, ...out.slice(0, at + 1)], toLatex);
    if (!r) continue;
    // Read out right after as well ("... so 2x plus 3 minus 3 equals 11 minus 3")? Then it is on screen already.
    if (out.slice(at + 1).some((s) => s.type === 'math' && key(s.latex) === key(r.latex))) continue;
    const step = { type: 'math', latex: r.latex, spoken: '', confidence: 0.9, inferred: ['step'], decided: `step:${kind}` };
    if (r.result && r.result !== r.latex) step.result = r.result;
    out = [...out.slice(0, at + 1), step, ...out.slice(at + 1)];
    used.push({ start, end });
  }
  return out;
}

/**
 * "the integral of 3x dx" right after 3x^2 was shown: the power was lost by
 * the recognizer. Only when the formula just before ends in the same
 * coefficient and letter with a power, and this one has none.
 */
export function echoLostPower(segments, { contextSegments = [] } = {}) {
  return segments.map((s, i) => {
    if (s.type !== 'math' || !/^\s*\\int/.test(s.latex)) return s;
    const e = integrandOf(s.latex), me = e && parseMonomial(e);
    if (!me || me.n !== '1' || /\^/.test(e) || !me.coef) return s;
    const before = [...contextSegments.slice(-6), ...segments.slice(0, i)].filter((x) => x.type === 'math');
    const prev = before[before.length - 1];
    if (!prev) return s;
    const tail = parseMonomial(lastSide(prev.latex));
    if (!tail || tail.n === '1' || tail.v !== me.v || tail.coef !== me.coef) return s;
    return { ...s, latex: s.latex.replace(e, mono(tail.coef, tail.v, tail.n)), decided: 'echo-power', inferred: [...(s.inferred || []), 'power'] };
  });
}
