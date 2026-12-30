// Arithmetic decides where the brackets go.
//
// "negative 3 squared is 9" can be written -3^2 = 9 or (-3)^2 = 9. Only the
// second is true, and it is what a teacher writes. When a statement is pure
// arithmetic, is false as written, and becomes true by putting the minus sign
// inside the power, the brackets are added. A statement that is already true
// ("negative 3 squared is negative 9" -> -3^2 = -9), has a letter in it, or is
// not rescued by the brackets is left exactly as it was.
//
// No eval (the extension's pages forbid it): a small parser for numbers,
// + - * /, brackets, powers and \frac.

function toPlain(latex) {
  let s = String(latex);
  for (let i = 0; i < 4 && /\\frac\{[^{}]*\}\{[^{}]*\}/.test(s); i++) s = s.replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '(($1)/($2))');
  s = s.replace(/\^\{([^{}]*)\}/g, '^($1)').replace(/\\(?:cdot|times)/g, '*').replace(/\\(?:left|right|,|;|!)/g, '').replace(/\s+/g, '');
  return /^[0-9+\-*/^().]+$/.test(s) ? s : null;
}

function evaluate(s) {
  let i = 0;
  const peek = () => s[i];
  function base() {
    if (peek() === '(') { i++; const v = expr(); if (peek() !== ')') throw new Error('bracket'); i++; return v; }
    const m = /^\d+(?:\.\d+)?/.exec(s.slice(i));
    if (!m) throw new Error('number');
    i += m[0].length;
    return Number(m[0]);
  }
  function factor() {
    if (peek() === '-') { i++; return -factor(); }
    if (peek() === '+') { i++; return factor(); }
    const b = base();
    if (peek() === '^') { i++; return b ** factor(); }
    return b;
  }
  function term() {
    let v = factor();
    for (;;) {
      if (peek() === '*') { i++; v *= factor(); }
      else if (peek() === '/') { i++; v /= factor(); }
      else if (peek() === '(' || /\d/.test(peek() || '')) v *= factor();   // 2(-3), written side by side
      else return v;
    }
  }
  function expr() {
    let v = term();
    for (;;) {
      if (peek() === '+') { i++; v += term(); }
      else if (peek() === '-') { i++; v -= term(); }
      else return v;
    }
  }
  const v = expr();
  if (i !== s.length) throw new Error('trailing');
  return v;
}

function holds(statement) {
  const sides = statement.split('=');
  if (sides.length !== 2) return null;
  const a = toPlain(sides[0]); const b = toPlain(sides[1]);
  if (a === null || b === null || !a || !b) return null;
  try {
    const x = evaluate(a); const y = evaluate(b);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return Math.abs(x - y) < 1e-9 * Math.max(1, Math.abs(x), Math.abs(y));
  } catch { return null; }
}

// A minus sign in front of a number (or a bracket) that is raised to a power.
const SIGNED_POWER = /(^|[=(]\s*|[+\-]\s*(?=-)|\\cdot\s*|\\times\s*)-(\d+(?:\.\d+)?|\((?:[^()])+\))(\^\{\d+\})/g;

function fixStatement(st) {
  if (!st.includes('-') || !st.includes('^{') || holds(st) !== false) return st;
  const spots = [...st.matchAll(SIGNED_POWER)];
  for (const m of spots) {
    const inner = m[2].startsWith('(') ? m[2].slice(1, -1) : m[2];
    const at = m.index + m[1].length;
    const tried = `${st.slice(0, at)}(-${inner})${m[3]}${st.slice(at + 1 + m[2].length + m[3].length)}`;
    // 2((-3)^{2}) -> 2(-3)^{2}: the bracket the converter put round the power is no longer needed
    if (holds(tried) === true) return tried.replace(/\(\((-[^()]+)\)(\^\{\d+\})\)/g, '($1)$2');
  }
  return st;
}

export function fixSigns(latex) {
  const s = String(latex || '');
  if (!s.includes('-') || !s.includes('^{') || !s.includes('=')) return s;
  return s.split(/(,\s*\\quad\s*)/).map((part, k) => (k % 2 ? part : fixStatement(part))).join('');
}

export const _test = { toPlain, evaluate, holds };
