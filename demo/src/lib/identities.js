// The math decides where the brackets go (statements with letters).
//
// "sine of pi over 2 minus theta equals cosine theta" can be written
// sin(pi/2) - theta = cos theta or sin(pi/2 - theta) = cos theta. Said aloud
// they are the same words; only the second is true, and it is what the teacher
// writes. When a statement with one equals sign is FALSE as the converter wrote
// it (tried with numbers put in for the letters) and one other way of grouping
// the same words is TRUE, the true one is shown. A statement that is already
// true, that is an equation to solve (false either way), or that this file
// cannot read is left exactly as it was.
//
// arithmetic.js does the same for pure numbers ("negative 3 squared is 9").
// No eval (the extension's pages forbid it): a small reader for numbers,
// letters, Greek letters, + - and products, brackets, powers, \frac, \sqrt and
// sin cos tan sec csc cot log ln.

const FUNCS = { sin: Math.sin, cos: Math.cos, tan: Math.tan, sec: (x) => 1 / Math.cos(x), csc: (x) => 1 / Math.sin(x), cot: (x) => 1 / Math.tan(x), log: Math.log10, ln: Math.log };
const GREEK = new Set(['theta', 'alpha', 'beta', 'gamma', 'phi', 'varphi', 'omega', 'lambda', 'mu', 'sigma', 'rho', 'tau', 'psi', 'delta', 'epsilon', 'varepsilon', 'eta', 'kappa', 'nu', 'xi', 'zeta', 'chi']);
const FUNC_RE = /\\(sin|cos|tan|sec|csc|cot|log|ln)(?![a-zA-Z])/;

function tokenize(latex) {
  const out = [];
  const s = String(latex).replace(/\\(?:left|right)(?![a-zA-Z])/g, '').replace(/\\[,;!]/g, '');
  const re = /\s+|(\d+(?:\.\d+)?)|\\([a-zA-Z]+)|([a-zA-Z])|([-+*/^(){}[\]])/y;
  let i = 0;
  while (i < s.length) {
    re.lastIndex = i;
    const m = re.exec(s);
    if (!m) return null;
    i = re.lastIndex;
    if (m[1]) out.push({ t: 'num', v: Number(m[1]) });
    else if (m[2]) {
      if (m[2] === 'cdot' || m[2] === 'times') out.push({ t: '*' });
      else if (m[2] === 'pi') out.push({ t: 'num', v: Math.PI });
      else if (m[2] === 'frac' || m[2] === 'sqrt') out.push({ t: m[2] });
      else if (FUNCS[m[2]]) out.push({ t: 'func', v: m[2] });
      else if (GREEK.has(m[2])) out.push({ t: 'var', v: `\\${m[2]}` });
      else return null;
    } else if (m[3]) out.push(m[3] === 'e' ? { t: 'num', v: Math.E } : { t: 'var', v: m[3] });
    else if (m[4]) out.push({ t: m[4] });
  }
  return out;
}

// Value of one side with the given numbers for its letters; throws when it cannot be read.
function valueOf(tokens, vars) {
  let i = 0;
  const peek = () => (tokens[i] ? tokens[i].t : null);
  const take = (t) => { if (peek() !== t) throw new Error(`want ${t}`); i++; };
  const isAtom = (t) => t === 'num' || t === 'var' || t === 'frac' || t === 'sqrt';
  function group() {
    if (peek() === '{') { i++; const v = expr(); take('}'); return v; }
    const k = tokens[i++];
    if (!k) throw new Error('end');
    if (k.t === 'num') return k.v;
    if (k.t === 'var') return vars(k.v);
    throw new Error('group');
  }
  function atom() {
    const k = tokens[i++];
    if (!k) throw new Error('end');
    if (k.t === 'num') return k.v;
    if (k.t === 'var') return vars(k.v);
    if (k.t === '(') { const v = expr(); take(')'); return v; }
    if (k.t === 'frac') { const a = group(); const b = group(); return a / b; }
    if (k.t === 'sqrt') {
      let n = 2;
      if (peek() === '[') { i++; n = expr(); take(']'); }
      const v = group();
      return n === 2 ? Math.sqrt(v) : v ** (1 / n);
    }
    throw new Error('atom');
  }
  const powered = (read) => { const b = read(); if (peek() === '^') { i++; return b ** group(); } return b; };
  function func() {
    const f = FUNCS[tokens[i++].v];
    let power = 1;
    if (peek() === '^') { i++; power = group(); if (power < 0) throw new Error('inverse'); }
    let arg;
    if (peek() === '(') { i++; arg = expr(); take(')'); }
    else {
      // sin 2x, cos theta: the argument is the numbers and letters written right after
      if (!isAtom(peek())) throw new Error('argument');
      arg = 1;
      while (isAtom(peek())) arg *= powered(atom);
    }
    return f(arg) ** power;
  }
  function factor() {
    if (peek() === '-') { i++; return -factor(); }
    if (peek() === '+') { i++; return factor(); }
    if (peek() === 'func') return func();
    return powered(atom);
  }
  function term() {
    let v = factor();
    for (;;) {
      const t = peek();
      if (t === '*') { i++; v *= factor(); }
      else if (t === '/') { i++; v /= factor(); }
      else if (isAtom(t) || t === '(' || t === 'func') v *= factor();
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
  if (i !== tokens.length) throw new Error('trailing');
  return v;
}

// Three fixed sets of numbers for the letters (no chance involved, so a caption never changes between runs).
const SEEDS = [0.6180339887, 0.4142135623, 0.7320508075];
function numberFor(name, seed) {
  let h = 7;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 9973;
  return 0.35 + (((h * seed * 17.13) % 1) + 1) % 1 * 1.1;
}

// true: both sides agree for all three sets of numbers. false: they differ. null: cannot tell.
export function holds(statement) {
  const sides = String(statement).split('=');
  if (sides.length !== 2 || !sides[0].trim() || !sides[1].trim()) return null;
  if (/\\frac\{d|\\partial|[<>'_|!]/.test(statement)) return null;
  const a = tokenize(sides[0]); const b = tokenize(sides[1]);
  if (!a || !b || !a.length || !b.length) return null;
  let same = true;
  for (const seed of SEEDS) {
    const vars = (name) => numberFor(name, seed);
    let x; let y;
    try { x = valueOf(a, vars); y = valueOf(b, vars); } catch { return null; }
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    const gap = Math.abs(x - y) / Math.max(1, Math.abs(x), Math.abs(y));
    if (gap > 1e-6) same = false;
    else if (gap > 1e-9) return null;
  }
  return same;
}

// One side cut into its terms at the plus and minus signs that are not inside brackets.
function terms(side) {
  const out = [];
  let depth = 0; let start = 0; let sign = '';
  const s = side.trim();
  for (let k = 0; k < s.length; k++) {
    const c = s[k];
    if (c === '(' || c === '{' || c === '[') depth++;
    else if (c === ')' || c === '}' || c === ']') depth--;
    else if ((c === '+' || c === '-') && depth === 0 && s.slice(start, k).trim() && !/[\^*(]\s*$/.test(s.slice(0, k)) && !/\\(?:cdot|times)\s*$/.test(s.slice(0, k))) {
      out.push({ sign, text: s.slice(start, k).trim() });
      sign = c; start = k + 1;
    }
  }
  out.push({ sign, text: s.slice(start).trim() });
  return depth === 0 && out.every((t) => t.text) ? out : null;
}
const joined = (list) => list.map((t, k) => (k === 0 ? (t.sign === '-' ? '-' : '') + t.text : `${t.sign} ${t.text}`)).join(' ');
const bare = (t) => ({ sign: '', text: t.text });

function wrapped(s) {
  if (!s.startsWith('(') || !s.endsWith(')')) return false;
  let depth = 0;
  for (let k = 0; k < s.length; k++) {
    if (s[k] === '(') depth++;
    else if (s[k] === ')') { depth--; if (depth === 0 && k < s.length - 1) return false; }
  }
  return depth === 0;
}

// Other ways to group one side, each made of exactly the same spoken words.
function regroupings(side) {
  const ts = terms(side);
  const out = [];
  if (!ts) return out;
  const put = (before, made, after) => out.push(joined([...before, made, ...after]));
  for (let k = 0; k < ts.length; k++) {
    const t = ts[k];
    // (a) "sine of A minus B": the words after the function all belong to its argument
    const last = [...t.text.matchAll(new RegExp(FUNC_RE.source, 'g'))].pop();
    if (last && k < ts.length - 1) {
      const headEnd = last.index + last[0].length;
      const arg = t.text.slice(headEnd).trim();
      const plainArg = wrapped(arg) ? arg.slice(1, -1) : arg;
      if (arg && !arg.startsWith('^') && !/[()]/.test(wrapped(arg) ? '' : arg)) {
        for (let n = k + 1; n < ts.length; n++) {
          const inside = joined([{ sign: '', text: plainArg }, ...ts.slice(k + 1, n + 1)]);
          put(ts.slice(0, k), { sign: t.sign, text: `${t.text.slice(0, headEnd)}(${inside})` }, ts.slice(n + 1));
        }
      }
    }
    // (b) "log of a over b": the fraction is what the function is taken of
    const fr = /^\\frac\{(\\(?:sin|cos|tan|sec|csc|cot|log|ln)) ?([^{}]+)\}\{([^{}]+)\}$/.exec(t.text);
    if (fr && !/[()\\]/.test(fr[2])) put(ts.slice(0, k), { sign: t.sign, text: `${fr[1]}(\\frac{${fr[2]}}{${fr[3]}})` }, ts.slice(k + 1));
    // (c) "the square root of a times b": the root covers the product
    const rt = /^(.*\\sqrt)\{([^{}]+)\}([a-zA-Z0-9]+)$/.exec(t.text);
    if (rt) put(ts.slice(0, k), { sign: t.sign, text: `${rt[1]}{${rt[2]}${rt[3]}}` }, ts.slice(k + 1));
  }
  const end = ts[ts.length - 1];
  if (ts.length > 1) {
    // (d) "x plus y over x y": everything said before "over" is on top
    const fr = /^\\frac\{([^{}]+)\}\{([^{}]+)\}$/.exec(end.text);
    if (fr) {
      for (let k = 0; k < ts.length - 1; k++) {
        const top = joined([bare(ts[k]), ...ts.slice(k + 1, -1), { sign: end.sign, text: fr[1] }]);
        put(ts.slice(0, k), { sign: ts[k].sign, text: `\\frac{${top}}{${fr[2]}}` }, []);
      }
    }
    // (e) "a plus b squared": the whole sum is squared
    const pw = /^([a-zA-Z0-9]+|\\[a-z]+)(\^\{\d+\})$/.exec(end.text);
    if (pw) {
      for (let k = 0; k < ts.length - 1; k++) {
        const sum = joined([bare(ts[k]), ...ts.slice(k + 1, -1), { sign: end.sign, text: pw[1] }]);
        put(ts.slice(0, k), { sign: ts[k].sign, text: `(${sum})${pw[2]}` }, []);
      }
    }
  }
  return out;
}

const WORTH_A_LOOK = /\\(?:sin|cos|tan|sec|csc|cot|log|ln|frac|sqrt)(?![a-zA-Z])|\^\{/;
const remembered = new Map();

function fixStatement(st) {
  if (!WORTH_A_LOOK.test(st) || !/[a-zA-Z]/.test(st.replace(/\\[a-zA-Z]+/g, (m) => (GREEK.has(m.slice(1)) ? 'x' : '')))) return st;
  if (holds(st) !== false) return st;
  const [left, right] = st.split('=');
  const tries = [];
  for (const l of regroupings(left)) tries.push(`${l} =${right}`);
  for (const r of regroupings(right)) tries.push(`${left}= ${r}`);
  const good = [...new Set(tries.filter((t) => holds(t) === true))];
  // Two different true groupings: no way to know which was meant, so leave it.
  return good.length === 1 ? good[0] : st;
}

export function fixGrouping(latex) {
  const s = String(latex || '');
  if (!s.includes('=') || !WORTH_A_LOOK.test(s)) return s;
  if (remembered.has(s)) return remembered.get(s);
  const out = s.split(/(,\s*\\quad\s*)/).map((part, k) => (k % 2 ? part : fixStatement(part))).join('');
  if (remembered.size > 500) remembered.clear();
  remembered.set(s, out);
  return out;
}

export const _test = { tokenize, valueOf, terms, regroupings };
