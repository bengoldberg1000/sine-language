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
  // Everyday words that are a letter's name, a digit or "naught" (19 Dec 2026: these
  // were being read as the nearest Greek letter: key = chi, hero = rho, too = tau, thought = theta).
  key: 'k', hero: '0', toe: '2', too: '2', thought: 'naught', decks: 'dx',
};

const CALCULUS_WORD = /^(integral|integrals|integrate|antiderivative|derivative|differential|d[xyutz]|d)$/;
const OPS = new Set(['plus', 'minus', 'times', 'over', 'equals', 'equal', 'is', 'divided', '+', '-', '=', '/', '*']);
const STRONG_OPS = new Set(['plus', 'minus', 'times', 'over', 'equals', 'divided', '+', '-', '=', '/', '*']);
const FN_WORDS = new Set([...FN, 'sin', 'tan', 'sec', 'csc', 'cot', 'arc', 'natural']);
const isNum = (w) => /^-?\d+(\.\d+)?$/.test(w);
const isLetter = (w) => /^[a-z]$/.test(w) && w !== 'a' && w !== 'i';
const isTerm = (w) => isNum(w) || isLetter(w) || /^\d+[a-z]$/.test(w) || GREEK.includes(w) || /^d[xytu]$/.test(w);
const isPower = (w) => POST.includes(w) || /^\d+(st|nd|rd|th)$/.test(w) || /^(fourth|fifth|third|second)$/.test(w);

const SHAPE_PART = /^(area|volume|surface|sides?|edges?|faces?|perimeter|diagonals?|corners?|vertices|vertex|length|width|height|center|centre|net|shape|inside|interior)$/;
// Does `said` fit at position i of the lowercase words w? `strict` (used for
// SOUNDS LIKE and for everyday small words) asks for more evidence.
function gate(kind, w, i, n, strict) {
  const prev = w[i - 1] || '', next = w[i + n] || '', next2 = w[i + n + 1] || '';
  const before = isTerm(prev) || STRONG_OPS.has(prev) || FN_WORDS.has(prev) || prev === 'of' || prev === 'negative';
  const after = isTerm(next) || STRONG_OPS.has(next) || isPower(next);
  switch (kind) {
    case 'fn': return isTerm(next) || isPower(next) || next === 'negative' || (next === 'of' && (isTerm(next2) || next2 === 'negative' || FN_WORDS.has(next2)));
    case 'post':
      // "the surface area of a cube is ...": the solid, not a cubed (the grammar keeps it as words, v1.59)
      if (prev === 'a' && w[i - 2] === 'of' && SHAPE_PART.test(w[i - 3] || '')) return false;
      return isLetter(prev) || /^\d+[a-z]$/.test(prev) || GREEK.includes(prev) || (prev === 'a' && (OPS.has(next) || !next));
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
const CHEM_KEEP = new Set('poh pka pkb pkw sys surr univ rxn rev cathode anode naught nought cell rate molar aqueous hydronium hydroxide ion ions'.split(' '));
// First names a recognizer writes for a slurred word ("x alice 1" was "x plus 1"): never a Greek letter by sound.
const NAMES = new Set('alice alex alan beth betty gary pierre phil phyllis ross rhoda tao tom emma'.split(' '));
function inFormula(convert, words, i, letter) {
  const mark = [...words.slice(0, i), letter, ...words.slice(i + 1)];
  let at = 0;
  for (const seg of convert(mark.join(' '))) {
    const sp = String(seg.type === 'math' ? seg.spoken || '' : seg.text || '').trim().split(/\s+/).filter(Boolean);
    if (i < at + sp.length) return seg.type === 'math' && sp.length >= 3 && /[=+\-^_<>(]|\\(frac|le|ge|sum|int|lim|sqrt|cdot|equiv|in|mid|binom|partial|to)\b/.test(seg.latex || '');
    at += sp.length;
  }
  return false;
}
function letterBySound(w) {
  const m = /^([bcdgptvz])ee$/.exec(w) || /^([jk])ay$/.exec(w) || /^e([lmnsx])\1?$/.exec(w);
  return m ? m[1] : w === 'eh' ? 'a' : null;
}
function soundsLike(word) {
  if (word.length < 3 || COMMON.has(word) || NAMES.has(word) || /\d/.test(word)) return [];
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
  // physics word subscripts (F_{net}, R_{eq}, I_{enc}: src/converters/physics.js) are written that way on purpose
  const bare = latex.replace(/\\(text|mathrm|operatorname)\{[^}]*\}/g, ' ').replace(/_\{(net|avg|enc|eq|rms|esc|max|min|cm|beat|out|in)\}/g, ' ').replace(/\\[a-zA-Z]+/g, ' ').toLowerCase();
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
  // Chrome glues two differentials into one word: "dxdt plus ax", "dxdy", "dudx" (letters that make no English word).
  t = t.replace(/\bd([xytursvzqpw])d([xytursvz])\b/gi, 'd$1 d$2');
  // "each of the power negative 2t" = e to the power; "m in versus b" = m inverse is b; "eight transpose a" = A transpose A;
  // "the terminative d" = the determinant of d.
  // "one six times the natural log of u" = one sixth times: the "th" is lost in front of the t of "times" (the free
  // recognizer; Chrome writes "1:6"). Only number words, and only before a function or a root.
  t = t.replace(/\bone (four|six|seven|eight|nine|ten) (?=times (?:the )?(?:natural log|ln|log|sine?|cosine|cos|tangent|tan|square root|integral)\b)/gi, (m, n) => `one ${n.toLowerCase() === 'nine' ? 'ninth' : n.toLowerCase() + 'th'} `);
  // "each of the minus lambda" = e to the minus lambda (Apple's recognizer)
  t = t.replace(/\beach of the (?=(?:minus|negative) (?:\d*[a-z]|\d+|lambda|alpha|beta|theta|mu|omega|sigma|gamma)\b)/gi, 'e to the ');
  t = t.replace(/\beach of the power (?=(?:of )?(?:negative |minus )?(?:\d*[a-z]|\d+)\b)/gi, 'e to the power ')
    .replace(/\b([a-z]) in versus (?=[a-z0-9]+\b)/gi, '$1 inverse is ')
    .replace(/\b(?:eight|8) transpose\b/gi, 'A transpose')
    .replace(/\b(?:the |de)?terminative (?:of )?(?=[a-z]\b)/gi, 'the determinant of ');
  // "from 0 do 1": bounds, "to" heard as "do".
  t = t.replace(/\b(from (?:negative |minus )?(?:\d+(?:\.\d+)?|[a-z]|pi|zero|one)) do (?=(?:negative |minus )?(?:\d|[a-z]\b|pi\b|one\b|two\b|infinity\b))/gi, '$1 to ');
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
      || (sure && r.words <= base.words && r.formulas <= base.formulas && r.size > base.size) // the converter had silently dropped the word
      || (sure === 'letter' && r.words <= base.words && r.formulas <= base.formulas && r.size < base.size); // "ex", "pe" spelled inside the formula became one letter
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
      && (w === 'forex' || /^([xytu]|d[xytu])$/.test(lower[i + 1] || '')
        // "b squared minus for a c" (real Chrome, quadratic formula): 4ac
        || (STRONG_OPS.has(lower[i - 1]) && /^[a-z]$/.test(lower[i + 1] || '') && /^[a-z]$/.test(lower[i + 2] || '')))) {
      const rep = w === 'forex' ? '4x' : '4';
      const cand = [...words.slice(0, i), rep, ...words.slice(i + 1)];
      if (w === 'forex' || check(cand)) { words[i] = rep; lower[i] = rep; base = null; }
      continue;
    }
    // not "solve this equation for dx", "substitute in for du"
    if (w === 'for' && /^d[xytu]$/.test(lower[i + 1] || '') && !isTerm(lower[i - 1]) && !/^(equations?|expression|formula|solv\w*|it|this|that|them|in|out|terms?|substitut\w*|look\w*|account\w*|rule)$/.test(lower[i - 1] || '')) { words[i] = '4'; lower[i] = '4'; base = null; continue; }
    // chemistry words and formulas as Chrome writes them ("pOH", "NaOH", "sys", "cathode") are what was said
    if (/[A-Z]/.test(words[i].slice(1)) || CHEM_KEEP.has(w)) continue;
    // "our p h", "our pKa": a possessive before a chemistry quantity, not the letter r
    if (w === 'our' && /^(p|ph|pka|pkb|poh)$/i.test(words[i + 1] || '')) continue;
    // "put all of our x values together": the speaker's "our", not the letter r (round 47)
    if (w === 'our' && /^(of|all|get|put|move|combine|collect)$/.test(lower[i - 1] || '') && /^(values?|terms?|x's|y's)$/.test(lower[i + 2] || '')) continue;
    // "linearity in row 1", "subtract row 1 from row 2", "times row 1": a row of a matrix, not rho (real Chrome, 18.06 lecture 20)
    // "read the second row 145" (round 53)
    if (w === 'row' && /^(first|second|third|fourth|last|next|top|bottom|each|every)$/.test(lower[i - 1] || '')) continue;
    if (w === 'row' && /^(one|two|three|four|\d)$/.test(lower[i + 1] || '') && (/^(in|of|from|to|on|times|subtract|add|and|swap|exchange|multiply)$/.test(lower[i - 1] || '') || lower.some((x) => /^(matrix|pivot|column|columns|elimination|rows|determinant)$/.test(x)))) continue;
    // "the row is 3 0 1", "this row", "row 2 is 0 1 5": the row of a matrix or table. Nobody says "the rho".
    if (w === 'row' && /^(the|this|that|a|which|what|same|other|another|one|whole|new)$/.test(lower[i - 1] || '')) continue;
    if (w === 'row' && /^(one|two|three|four|\d+)$/.test(lower[i + 1] || '') && /^(is|equals|becomes|has|gives|stays|was)$/.test(lower[i + 2] || '')) continue;
    // "the area of a square is s squared", "about a square": the shape (high school lessons, round 37)
    // "we put a square around 6y": the shape drawn on the board (round 42)
    if (w === 'square' && /^(a|the|this|that)$/.test(lower[i - 1] || '') && /^(around|round|up)$/.test(lower[i + 1] || '')) continue;
    if (w === 'square' && lower[i - 1] === 'a' && /^(of|about|in|for|inside|on)$/.test(lower[i - 2] || '') && !/^(plus|minus|times|over|root)$/.test(lower[i + 1] || '')) continue;
    // "divide that by 29 minus 33 do you get": a question, not du (high school lessons, round 39)
    // "0.012 do that in your calculator": an instruction, not du (round 41)
    if (w === 'do' && /^(that|this|it|the|a|we|they|not|is|here|now|so|next|first)$/.test(lower[i + 1] || '') && !/^d[xyut]$/.test(lower[i + 2] || '')) continue;
    if (w === 'do' && lower[i + 1] === 'you' && /^(get|have|see|know|think|want|remember|mean|need|notice|agree|understand|do|multiply|divide|add|subtract)$/.test(lower[i + 2] || '')) continue;
    let known = Object.prototype.hasOwnProperty.call(KNOWN, w) ? KNOWN[w] : null;
    // "3 decks minus 5": a differential only where calculus is being said; otherwise the letter.
    if (known && /^d[xyu]$/.test(known) && w !== 'do' && w !== 'due' && !lower.some((x) => CALCULUS_WORD.test(x))) known = known[1];
    // A letter's name written out as it sounds: consonant + "ee" (b c d g p t v z), "jay" / "kay",
    // "e" + consonant (l m n s x; "eff" is read by the grammar), "eh" for a. Tried before the Greek sound-alikes ("h over pee" is p, not pi).
    const named = known ? null : letterBySound(w);
    const options = known ? [known] : named ? [named, ...soundsLike(w)] : soundsLike(w);
    for (const said of options) {
      const kind = /^[fgh]$/.test(said) && lower[i + 1] === 'of' ? 'fname' : kindOf(said);
      // Everyday small words and anything matched by sound alone need the strict gate.
      const strict = !known || COMMON.has(w);
      // a spelled-out letter also fits right after a function's power ("sine squared ex")
      // A spelled-out letter also fits wherever the converter already took the word into a formula
      // letter by letter ("pe < 0.05", "sin^2 ex", "kayy"): the formula around it is the evidence.
      if (!gate(kind, lower, i, 1, strict) && !(said === named && inFormula(convert, words, i, said))) continue;
      // the same spelled-out letter said twice in a line ("the sum from kay equals 1 to n of kay") is the same letter both times
      const again = said === named ? lower.map((x, k) => (k > i && x === w ? k : -1)).filter((k) => k > 0) : [];
      const cand = words.map((x, k) => (k === i || again.includes(k) ? said : x));
      if (check(cand, said === named ? 'letter' : !strict)) { for (const k of [i, ...again]) { words[k] = said; lower[k] = said; } break; }
    }
  }
  return words.join(' ');
}

export const _internal = { soundKey, soundsLike, gate, kindOf };
