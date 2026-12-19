// Misheard math words, repaired from the words around them.
//
// Chrome's speech service writes what it hears as everyday English: "x raised
// to the n" comes out "X-rays to the n" (Ben, 16 Dec 2026: the caption showed
// "x minus rays n"), "sine" as "sign", "theta" as "data", "ln" as "Ellen".
// This file swaps the everyday word back, but only when the words around it
// are math. Three steps, each stricter about context than the last:
//
//  1. SURE: spellings that are never English next to math ("x-rays to the").
//  2. KNOWN: a table of sound-alikes (heard -> said).
//  3. SOUNDS LIKE: a word that is in no table but sounds like a math word
//     ("scared" ~ "squared", "lock" ~ "log").
//
// Steps 2 and 3 pass two context checks before a word is swapped:
//  - a GATE for the kind of math word it would become: a function (sine, ln)
//    needs something to act on after it, "squared" needs a letter before it, a
//    Greek letter needs math on at least one side, a number or letter heard as a
//    small word ("for" = 4, "you" = u) needs math on both sides;
//  - a PARSE CHECK: the converter must read the sentence better with the swap
//    than without (fewer words left over, and no new stand-alone formula). So
//    "cosine data" becomes cos θ and "the data shows a trend" stays words.
//
// Cases: tools/stress/misheard.json (built by tools/stress/build-misheard.mjs),
// run with tools/misheard.mjs. Pairs that file holds out for testing must not
// be added to KNOWN.

// ---- kinds of math words (what each needs around it) ----
const FN = ['sine', 'cosine', 'cos', 'tangent', 'secant', 'cosecant', 'cotangent', 'ln', 'log'];
const POST = ['squared', 'cubed', 'naught', 'prime'];
const GREEK = ['pi', 'theta', 'phi', 'rho', 'mu', 'sigma', 'lambda', 'alpha', 'beta', 'gamma', 'delta', 'epsilon', 'omega', 'tau', 'chi', 'psi'];
const kindOf = (said) => (FN.includes(said) ? 'fn' : POST.includes(said) ? 'post' : GREEK.includes(said) ? 'greek'
  : said === 'raised' ? 'raised' : said === 'root' ? 'root' : said === 'sum' ? 'sum' : /^(d[xyu]|dt)$/.test(said) ? 'diff'
  : /^([a-z]|\d+)$/.test(said) ? 'symbol' : 'phrase');

// heard -> said. One or two heard words. Only pairs from the dev part of misheard.json.
const KNOWN = {
  race: 'raised', rays: 'raised', raise: 'raised',
  sign: 'sine', sigh: 'sine', cosign: 'cosine', coastline: 'cosine', cause: 'cos',
  squares: 'squared', squirt: 'squared', cube: 'cubed', queued: 'cubed',
  pie: 'pi', pye: 'pi', rude: 'root', ruth: 'root', some: 'sum',
  data: 'theta', thada: 'theta', fee: 'phi', row: 'rho', roe: 'rho', mew: 'mu', moo: 'mu',
  lamda: 'lambda', alfa: 'alpha', knot: 'naught',
  dex: 'dx', do: 'du', due: 'du',
  allen: 'ln', ellen: 'ln', elan: 'ln', long: 'log',
  end: 'n', in: 'n', an: 'n', cue: 'q', pea: 'p', gee: 'g', age: 'h', each: 'h', zee: 'z', our: 'r', tee: 't', axe: 'x',
  crime: 'prime',
};

const OPS = new Set(['plus', 'minus', 'times', 'over', 'equals', 'equal', 'is', 'divided', '+', '-', '=', '/', '*']);
const STRONG_OPS = new Set(['plus', 'minus', 'times', 'over', 'equals', 'divided', '+', '-', '=', '/', '*']);
const FN_WORDS = new Set([...FN, 'sin', 'tan', 'sec', 'csc', 'cot', 'arc', 'natural']);
const isNum = (w) => /^-?\d+(\.\d+)?$/.test(w);
const isLetter = (w) => /^[a-z]$/.test(w) && w !== 'a' && w !== 'i';
const isTerm = (w) => isNum(w) || isLetter(w) || /^\d+[a-z]$/.test(w) || GREEK.includes(w) || /^d[xytu]$/.test(w);
const isPower = (w) => POST.includes(w) || /^\d+(st|nd|rd|th)$/.test(w) || /^(fourth|fifth|third|second)$/.test(w);

// Does `said` fit at position i of the lowercase words w? `strict` (used for
// SOUNDS LIKE and for everyday small words) asks for more evidence.
function gate(kind, w, i, n, strict) {
  const prev = w[i - 1] || '', next = w[i + n] || '', next2 = w[i + n + 1] || '';
  const before = isTerm(prev) || STRONG_OPS.has(prev) || FN_WORDS.has(prev) || prev === 'of' || prev === 'negative';
  const after = isTerm(next) || STRONG_OPS.has(next) || isPower(next);
  switch (kind) {
    case 'fn': return isTerm(next) || isPower(next) || next === 'negative' || (next === 'of' && (isTerm(next2) || next2 === 'negative' || FN_WORDS.has(next2)));
    case 'post': return isLetter(prev) || /^\d+[a-z]$/.test(prev) || GREEK.includes(prev) || (prev === 'a' && (OPS.has(next) || !next));
    case 'greek': return strict ? (before && prev !== 'of' && (after || !next)) || (FN_WORDS.has(prev)) || (STRONG_OPS.has(next) && (before || i === 0)) : before || (after && next !== 'is');
    case 'raised': { const x = next2 === 'the' ? w[i + n + 2] || '' : next2; return (isTerm(prev) || prev === 'a') && next === 'to' && (isTerm(x) || isPower(x) || x === 'negative'); }
    case 'root': return prev === 'square' || prev === 'cube';
    case 'sum': return next === 'from' && /^[a-z]$/.test(next2) && w[i + n + 2] === 'equals';
    case 'diff': return isTerm(prev) || isPower(prev);
    case 'symbol': return (before || (prev === 'the' && w[i - 2] === 'to') || prev === 'sub') && (after || !next || next === 'factorial' || next === 'choose') && !(STRONG_OPS.has(prev) && next === 'the')
      || ((prev === 'sub' || (prev === 'the' && w[i - 2] === 'to')) && (!next || OPS.has(next)))
      || (i === 0 && (isPower(next) || next === 'factorial' || next === 'choose' || (next === 'equals' && isNum(next2))))
      || (prev === 'from' && next === 'equals' && isNum(next2));
    // "gee of x equals", "f of gee of x": a function name.
    case 'fname': return next === 'of' && isTerm(next2) && (!w[i + n + 2] || OPS.has(w[i + n + 2]) || w[i + n + 2] === 'of') && (i === 0 || prev === 'of' || OPS.has(prev));
    default: return true;
  }
}

// ---- sounds-like matching ----
// A rough "how it sounds" key: consonant skeleton with voiced and unvoiced
// pairs merged, so scared ~ squared, lock ~ log, route ~ rude ~ root.
function soundKey(word) {
  let s = word.toLowerCase().replace(/[^a-z]/g, '');
  s = s.replace(/^kn/, 'n').replace(/^wr/, 'r').replace(/^ps/, 's').replace(/gn/g, 'n').replace(/ght/g, 't').replace(/gh/g, '')
    .replace(/ph/g, 'f').replace(/th/g, 't').replace(/ch/g, 'k').replace(/ck/g, 'k').replace(/qu/g, 'kw').replace(/x/g, 'ks')
    .replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k').replace(/q/g, 'k');
  s = s.replace(/[dt]/g, 't').replace(/[bp]/g, 'p').replace(/[gk]/g, 'k').replace(/[vf]/g, 'f').replace(/[zs]/g, 's');
  const first = s[0] || '';
  s = first + s.slice(1).replace(/[aeiouyhw]/g, '');
  return s.replace(/(.)\1+/g, '$1').replace(/^[aeiouy]/, 'A');
}
function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const VOCAB = [...FN, ...POST, ...GREEK, 'raised', 'root'].filter((v) => v !== 'cos' && v !== 'ln').map((v) => [v, soundKey(v)]);
// Everyday words that are never a misheard math word by sound alone.
const COMMON = new Set(('the of to and a in is it you that he was for on are with as i his they be at one have this from or had by not but what all were we when your can said there use an each which she do how their if will up other about out many then them these so some her would make like him into time has look two more write go see no way could my than first been call who its now find long down day did get come made may part let say here just where most know take put does only think also back after very good much before right too any same tell want well even such because turn why ask went need try kind off again still should around another show work three small set end must big high'
  + ' really something going okay ok yes yeah got lets let\'s thats that\'s its it\'s were we\'re dont don\'t youre you\'re im i\'m theres there\'s over plus minus times equals equal divided negative positive point half zero derivative integral limit function number answer problem example question power term terms side sides both').split(' '));
function soundsLike(word) {
  if (word.length < 3 || COMMON.has(word) || /\d/.test(word)) return [];
  const key = soundKey(word);
  const out = [];
  for (const [v, vk] of VOCAB) {
    if (v === word || vk[0] !== key[0]) continue;
    const dist = editDistance(key, vk);
    const spell = editDistance(word, v);
    if (dist === 0 || (dist === 1 && Math.min(key.length, vk.length) >= 3 && spell <= 3) || (spell === 1 && v.length >= 5)) out.push([v, dist * 10 + spell]);
  }
  return out.sort((a, b) => a[1] - b[1]).map((x) => x[0]);
}

// ---- parse check ----
// How well the converter read a sentence: words left outside formulas, plus
// everyday words spelled out INSIDE a formula as if they were variables
// ("4tee + C", "pyer^2"), which is never what was said.
function reading(segments, text) {
  let words = 0, formulas = 0, size = 0, latex = '';
  for (const s of segments) {
    if (s.type === 'math') { formulas++; latex += ` ${s.latex || ''}`; } else words += (String(s.text || '').match(/[A-Za-z0-9']+/g) || []).length;
  }
  const bare = latex.replace(/\\(text|mathrm|operatorname)\{[^}]*\}/g, ' ').replace(/\\[a-zA-Z]+/g, ' ').toLowerCase();
  size = (bare.match(/[a-z0-9]/g) || []).length + (latex.match(/\\[a-zA-Z]+/g) || []).length;
  for (const w of new Set(String(text).toLowerCase().match(/[a-z]{3,}/g) || [])) if (bare.includes(w)) words++;
  return { words, formulas, size };
}

/**
 * Repair misheard math words in one piece of Chrome text.
 * `convert(text) -> segments` is the converter, used for the parse check; if it
 * is missing only the SURE step runs.
 */
export function repairMisheard(text, convert) {
  let t = String(text);
  // 1. SURE.
  // "X-rays to the n", "7 x-rays to the negative 4", "x rays to the n" -> x raised to the n.
  t = t.replace(/\b([a-z])[- ]?rays? (?=to\b)/gi, '$1 raised ');
  // "X-rays n" with "to the" swallowed: only right before a lone letter, a number or "negative".
  t = t.replace(/\b([a-z])-rays? (?=(?:negative )?(?:[a-z]|\d+)(?: |$))/gi, '$1 raised to the ');
  // Any other hyphen inside a word is not a minus sign: "x-rays", "co-sign", "anti-derivative".
  t = t.replace(/\bco-(sign|sine|secant|tangent)\b/gi, 'co$1').replace(/\banti-derivative/gi, 'antiderivative').replace(/\bauntie derivative/gi, 'antiderivative');
  t = t.replace(/\b([a-z])-(rays?)\b/gi, '$1‑$2');
  // Chrome's own spellings of things that are only ever math.
  t = t.replace(/\bcosign(s?)\b/gi, 'cosine$1').replace(/\bcotton gent\b/gi, 'cotangent').replace(/\b(arc|ark) sign\b/gi, 'arc sine').replace(/\bdealt a\b/gi, 'delta')
    .replace(/\bdydx\b/gi, 'dy dx').replace(/\bdie (?=dx\b)/gi, 'dy ').replace(/\b(eats|eat to|e 2) the (?=(?:negative )?(?:\d*[a-z]|\d+)\b)/gi, 'e to the ')
    .replace(/\b([a-z]|\d+) 2 the (?=(?:negative )?(?:[a-z]|\d+(?:st|nd|rd|th)?)\b)/gi, '$1 to the ').replace(/\bl n (?=(?:of )?(?:\d*[a-z]|\d+)\b)/gi, 'ln ')
    .replace(/\b(square|cube) route\b/gi, '$1 root');
  if (!convert) return t;

  // 2 and 3. One candidate at a time, left to right, each kept only if it passes
  // its gate and the parse check.
  const words = t.split(/\s+/).filter(Boolean);
  let lower = words.map((x) => x.toLowerCase());
  let base = null;
  const check = (cand, sure = false) => {
    base ||= reading(convert(words.join(' ')), words.join(' '));
    const r = reading(convert(cand.join(' ')), cand.join(' '));
    const ok = (r.words < base.words && r.formulas <= base.formulas)
      || (r.words <= base.words - 2 && r.formulas <= base.formulas + 1)   // the swap pulled its neighbours into one new formula
      || (sure && r.words <= base.words && r.formulas <= base.formulas && r.size > base.size); // the converter had silently dropped the word
    if (ok) base = r;
    return ok;
  };
  for (let i = 0; i < words.length; i++) {
    const w = lower[i];
    // "the x" for dx, at the end of an integral; "for x" / "for dt" for 4.
    if (w === 'the' && /^[xytu]$/.test(lower[i + 1] || '') && lower.slice(0, i).includes('integral') && (isTerm(lower[i - 1]) || isPower(lower[i - 1])) && !/^(axis|coordinate|value|values|term|is|squared|cubed|plus|minus|times|over|equals|to|sub|prime)$/.test(lower[i + 2] || '')) {
      words.splice(i, 2, `d${lower[i + 1]}`); lower = words.map((x) => x.toLowerCase()); base = null;
      continue;
    }
    if ((w === 'for' || w === 'forex') && (STRONG_OPS.has(lower[i - 1]) || FN_WORDS.has(lower[i - 1]) || (lower[i - 1] === 'the' && lower[i - 2] === 'to') || (lower[i - 1] === 'of' && (FN_WORDS.has(lower[i - 2]) || lower[i - 2] === 'log')))
      && (w === 'forex' || /^([xytu]|d[xytu])$/.test(lower[i + 1] || ''))) {
      const rep = w === 'forex' ? '4x' : '4';
      const cand = [...words.slice(0, i), rep, ...words.slice(i + 1)];
      if (w === 'forex' || check(cand)) { words[i] = rep; lower[i] = rep; base = null; }
      continue;
    }
    if (w === 'for' && /^d[xytu]$/.test(lower[i + 1] || '') && !isTerm(lower[i - 1])) { words[i] = '4'; lower[i] = '4'; base = null; continue; }
    const known = Object.prototype.hasOwnProperty.call(KNOWN, w) ? KNOWN[w] : null;
    const options = known ? [known] : soundsLike(w);
    for (const said of options) {
      const kind = /^[fgh]$/.test(said) && lower[i + 1] === 'of' ? 'fname' : kindOf(said);
      // Everyday small words and anything matched by sound alone need the strict gate.
      const strict = !known || COMMON.has(w);
      if (!gate(kind, lower, i, 1, strict)) continue;
      const cand = [...words.slice(0, i), said, ...words.slice(i + 1)];
      if (check(cand, !strict)) { words[i] = said; lower[i] = said; break; }
    }
  }
  return words.join(' ');
}

export const _internal = { soundKey, soundsLike, gate, kindOf };
