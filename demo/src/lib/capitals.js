// Capital letters, chosen automatically from context.
//
// Speech has no letter case, and Chrome's speech service writes every spoken
// letter as a capital, so the pipeline lowercases them all (normalizeTranscript).
// On the board, though, case often carries meaning: F is the antiderivative of
// f, A is a matrix and a a number, T a temperature and t a time, P(A) a
// probability of an event, H_2O water. This file puts capitals back on finished
// formulas, using only what a listener has too:
//
//   1. What the speaker says about a letter: "capital F" / "big M" (the grammar
//      already writes these as capitals) and "little m" / "lowercase f".
//   2. What the speaker calls a letter: "the tension T", "matrix A", "the sample
//      space S", "where m is the mass". Remembered for the next few lines.
//   3. If the speaker says "capital X" for a letter, they are telling the two
//      apart themselves, so a bare X stays lowercase.
//   4. The subject being taught, from the words around the formula ("matrix",
//      "force", "probability", "triangle") and from the formula itself (F = ma,
//      PV = nRT, A^T, P(A | B), AB \parallel CD), and that subject's usual
//      letters (docs/capitals.md lists every case and its clues).
//
// Rules only ever turn a lowercase letter into a capital; a capital the speaker
// asked for is never lowered. Letters in subscripts, exponents, \text{} and
// differentials (the x in dx) are left alone.

import { knownPhysics } from './physics-formulas.js';

// ---------- what the speaker says ----------

const UPPER_CUE = /\b(capital|big|uppercase|upper case)\s+([a-z])\b/gi;
const LOWER_CUE = /\b(little|lowercase|lower case|small)\s+([a-z])(?![a-z'])/gi;

// Words that name what a letter stands for. "the tension T", "T is the tension".
// Value: 'U' (written as a capital) or 'L' (lowercase).
const NOUNS = {
  // physics
  force: 'U', 'net force': 'U', 'normal force': 'U', 'the normal': 'U', tension: 'U', weight: 'U', work: 'U', 'kinetic energy': 'U',
  'potential energy': 'U', 'internal energy': 'U', 'total energy': 'U', energy: 'U', power: 'U', impulse: 'U', torque: 'L',
  current: 'U', resistance: 'U', voltage: 'U', 'potential difference': 'U', emf: 'U', capacitance: 'U', inductance: 'U',
  'electric field': 'U', 'magnetic field': 'U', field: 'U', 'angular momentum': 'U', 'moment of inertia': 'U', period: 'U', 'angular velocity': 'L',
  'total charge': 'U', heat: 'U', 'big mass': 'U', 'gravitational constant': 'U',
  mass: 'L', charge: 'L', time: 'L', radius: 'L', velocity: 'L', speed: 'L', acceleration: 'L', distance: 'L', height: 'L',
  frequency: 'L', displacement: 'L', momentum: 'L', 'spring constant': 'L', 'coulomb constant': 'L',
  // chemistry
  pressure: 'U', volume: 'U', temperature: 'U', enthalpy: 'U', entropy: 'U', 'free energy': 'U', 'gibbs free energy': 'U',
  'equilibrium constant': 'U', 'reaction quotient': 'U', 'gas constant': 'U', 'molar mass': 'U', molarity: 'U', faraday: 'U',
  'number of moles': 'L', moles: 'L', 'rate constant': 'L', 'specific heat': 'L', concentration: 'L',
  // linear algebra, probability, sets, geometry
  matrix: 'U', matrices: 'U', 'the identity': 'U', 'random variable': 'RV', 'random variables': 'RV', event: 'U', events: 'U',
  set: 'U', sets: 'U', 'sample space': 'U', 'null hypothesis': 'U', hypothesis: 'U', point: 'U', points: 'U', vertex: 'U',
  vertices: 'U', triangle: 'U', angle: 'U', segment: 'U', 'line segment': 'U', ray: 'U', line: 'L', quadrilateral: 'U',
  rectangle: 'U', square: 'U', polygon: 'U', parallelogram: 'U', 'the region': 'U', region: 'U',
  vector: 'L', vectors: 'L', scalar: 'L', eigenvalue: 'L', function: 'L', functions: 'L', 'the function': 'L', number: 'L',
  integer: 'L', constant: 'L', variable: 'L', slope: 'L', 'y intercept': 'L', index: 'L', 'sample mean': 'L', 'sample size': 'L',
  // calculus and K-12
  antiderivative: 'U', 'an antiderivative': 'U', area: 'U', 'surface area': 'U', perimeter: 'U', circumference: 'U', principal: 'U',
  'final amount': 'U', amount: 'U', 'the limit': 'U', limit: 'U',
};
// Nouns that are also ordinary words name only their usual letter ("the power P",
// not "x to the power n"; "the area A").
const NOUN_LETTERS = { power: 'p', work: 'w', weight: 'w', heat: 'q', period: 't', field: 'eb', current: 'i', energy: 'eku', volume: 'v',
  area: 'a', amount: 'a', 'final amount': 'a', limit: 'l', 'the limit': 'l', principal: 'p', region: 'rds', 'the region': 'rds',
  set: 'abcdefghsuvwxyz', number: 'abcdefghijklmnpqrstuvwxyz', perimeter: 'p', circumference: 'c', impulse: 'j' };
const NOUN_LIST = Object.keys(NOUNS).sort((a, b) => b.split(' ').length - a.split(' ').length);
const NOUN_PARTS = NOUN_LIST.map((n) => n.split(' '));
// After "matrix a", these words show the a is the letter, not the article.
const AFTER_LETTER = /^(and|or|is|was|equals|equal|times|transpose|inverse|plus|minus|over|then|has|have|which|that|of|so|squared|cubed|prime|sub|be|we|will|here|there|to|in|on|at|with|by|from|for|if|but|as|when|where|$)$/;

// A caption line is read again on every tentative result, with the same lines
// before it each time. The few most recent answers of the pure helpers below
// are kept (frozen, so nothing can change them): same answers, less time.
function remember(fn, size) {
  const memo = new Map();
  return (key) => {
    let v = memo.get(key);
    if (v === undefined) {
      v = fn(key);
      if (memo.size >= size) memo.delete(memo.keys().next().value);
      memo.set(key, v);
    }
    return v;
  };
}
const wordsOf = remember((text) => Object.freeze(text.toLowerCase().replace(/[^a-z0-9'\s]/g, ' ').split(/\s+/).filter(Boolean)), 12);
function words(text) {
  return wordsOf(String(text || ''));
}
const paddedWords = remember((text) => ` ${words(text).join(' ')} `, 12);

// Letters the speaker names: Map(letter -> 'U' | 'L').
export function namedLetters(text) {
  const w = words(text);
  const named = new Map();
  const isLetterAt = (i) => /^[a-z]$/.test(w[i] || '') && (w[i] !== 'a' || AFTER_LETTER.test(w[i + 1] || '')) && w[i] !== 'i';
  const nounEndingAt = (i) => NOUN_LIST.find((n, q) => { const p = NOUN_PARTS[q]; return p.every((x, k) => w[i - p.length + 1 + k] === x); });
  for (let i = 0; i < w.length; i++) {
    if (!isLetterAt(i)) continue;
    // "the tension T", "matrices A and B", "points A B and C"
    let j = i - 1;
    while (j >= 0 && (w[j] === 'and' || w[j] === 'or' || (/^[a-z]$/.test(w[j]) && w[j] !== 'a'))) j--;
    let noun = j >= 0 && j < i ? nounEndingAt(j) : null;
    // "to the power n" is an exponent, not the power P
    if (noun === 'power' && (w[j - 1] === 'to' || w[j - 2] === 'to' || w[j - 1] === 'nth')) noun = null;
    // "3 x square y cube", "a square y" (a recognizer's "x squared y cubed"): a power said as "square" after a letter or number, not the square Y
    if (noun === 'square' && /^(?:[a-z]|\d[\d.]*|\d+[a-z])$/.test(w[j - 1] || '') && w[j - 1] !== 'a' || noun === 'square' && w[j - 1] === 'a' && /^(?:plus|minus|times|over|equals|to|by|into|\d[\d.]*)$/.test(w[j - 2] || '')) noun = null;
    // "the line y equals x", "the point x equals 2": an equation, not a name
    if (noun && /^(line|point|points|set|region|square|ray|segment|angle|the region|function|the function)$/.test(noun) && (/^(equals|equal|dot|prime|squared|cubed|plus|minus|times|over|of|sub|to|bar|hat)$/.test(w[i + 1] || '') || (w[i + 1] === 'is' && /^(equal|less|greater|at)$/.test(w[i + 2] || '')))) noun = null;
    if (noun && j !== i - 1 && !/^(and|or)$/.test(w[i - 1]) && !/^[a-z]$/.test(w[i - 1])) noun = null;
    // "T is the tension", "let A be the matrix", "m stands for the mass", "where m is the mass"
    if (!noun) {
      let k = i + 1;
      if (/^(is|be|represents|denotes|means)$/.test(w[k]) || (w[k] === 'stands' && w[k + 1] === 'for' && k++)) {
        k++;
        while (/^(the|a|an|our|my|some|any|its|this)$/.test(w[k] || '')) k++;
        // longest noun starting at k
        noun = NOUN_LIST.find((n) => n.split(' ').every((x, q) => w[k + q] === x)) || null;
        if (noun && /^(root|roots|of)$/.test(w[k + noun.split(' ').length] || '') && /^(square|power|function|set|area|line|point|angle)$/.test(noun)) noun = null;
      }
    }
    if (noun && NOUN_LETTERS[noun] && !NOUN_LETTERS[noun].includes(w[i])) noun = null;
    // "let X be the number of heads": a random variable (but "n is the number of trials" is a count)
    if (noun === 'number' && w[i + 1 + 1 + (w[i + 2] === 'the' ? 1 : 0) + 1] === 'of' && /^[xyzw]$/.test(w[i])) { named.set(w[i], 'RV'); continue; }
    if (noun) named.set(w[i], NOUNS[noun]);
  }
  return named;
}

function cues(text, re) {
  const out = new Set();
  for (const m of String(text || '').matchAll(re)) out.add(m[2].toLowerCase());
  return out;
}

// ---------- the subject ----------

const SUBJECT_WORDS = {
  la: ['matrix', 'matrices', 'eigenvalue', 'eigenvalues', 'eigenvector', 'eigenvectors', 'determinant', 'transpose', 'pivot', 'pivots',
    'elimination', 'column space', 'null space', 'nullspace', 'row space', 'rank', 'invertible', 'singular', 'symmetric', 'orthogonal',
    'projection', 'subspace', 'basis', 'span', 'factorization', 'diagonalize', 'diagonal', 'permutation', 'row reduce', 'identity matrix',
    'linear combination', 'linearly independent', 'upper triangular', 'lower triangular', 'echelon'],
  sci: ['force', 'forces', 'newton', 'newtons', 'joule', 'joules', 'watt', 'watts', 'kinetic', 'momentum', 'impulse', 'torque', 'friction',
    'tension', 'spring', 'gravity', 'gravitational', 'charge', 'charges', 'voltage', 'resistance', 'resistor', 'resistors', 'capacitor',
    'capacitance', 'circuit', 'magnetic', 'electric', 'coulomb', 'coulombs', 'volts', 'amps', 'ohms', 'pulley', 'incline', 'photon',
    'wavelength', 'inertia', 'angular momentum', 'angular velocity', 'rotational', 'rotation', 'potential', 'spinning', 'circuit', 'acceleration', 'velocity', 'mass', 'masses', 'kilograms', 'meters per second', 'mole', 'moles', 'molar',
    'molarity', 'reaction', 'equilibrium', 'pressure', 'temperature', 'kelvin', 'gas', 'enthalpy', 'entropy', 'gibbs', 'spontaneous',
    'acid', 'acids', 'concentration', 'molecule', 'molecules', 'atoms', 'electron', 'electrons', 'oxidation', 'calorimetry', 'heat',
    'energy', 'potential energy', 'kinetic energy', 'work done', 'free energy', 'physics', 'chemistry', 'reactants', 'products', 'grams',
    'liters', 'atm', 'atmospheres', 'block', 'projectile', 'orbit', 'flux', 'current', 'electric field', 'magnetic field'],
  prob: ['probability', 'probabilities', 'random variable', 'random', 'expected value', 'expectation', 'variance', 'event', 'events',
    'sample space', 'outcome', 'outcomes', 'independent', 'conditional', 'distribution', 'binomial', 'normally distributed', 'hypothesis',
    'null hypothesis', 'standard deviation', 'interquartile range', 'quartile', 'quartiles', 'percentile', 'interquartile', 'statistics', 'statistic', 'p value'],
  set: ['set', 'sets', 'union', 'intersection', 'subset', 'complement', 'empty set', 'element of', 'venn'],
  geo: ['triangle', 'triangles', 'angle', 'angles', 'segment', 'segments', 'ray', 'parallel', 'perpendicular', 'congruent', 'similar',
    'vertex', 'vertices', 'quadrilateral', 'polygon', 'midpoint', 'bisector', 'chord', 'tangent line', 'parallelogram', 'rectangle', 'rhombus',
    'trapezoid', 'point', 'points', 'side', 'sides', 'hypotenuse', 'proof', 'transversal'],
};

function wordScore(text, list) {
  const t = paddedWords(String(text || ''));
  let n = 0;
  for (const p of list) if (t.includes(` ${p} `)) n++;
  return n;
}

// ---------- reading a formula ----------

const GREEK = new Set(['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'varepsilon', 'zeta', 'eta', 'theta', 'iota', 'kappa', 'lambda', 'mu',
  'nu', 'xi', 'pi', 'rho', 'sigma', 'tau', 'upsilon', 'phi', 'varphi', 'chi', 'psi', 'omega', 'Delta', 'Gamma', 'Lambda', 'Sigma', 'Phi',
  'Pi', 'Omega', 'Theta', 'Psi']);
const ARG_CMDS = /^(text|operatorname|mathrm|mathbb|mathbf|mathcal|mathfrak|hat|vec|bar|overline|tilde|dot|ddot|textrm|mathit|boldsymbol|sqrt)$/;
const REL = new Set(['=', '<', '>', 'leq', 'geq', 'le', 'ge', 'neq', 'approx', 'propto', 'equiv']);

function group(s, i) { // s[i] === '{' -> index after the matching '}'
  let d = 0;
  for (let j = i; j < s.length; j++) { if (s[j] === '{') d++; else if (s[j] === '}' && --d === 0) return j + 1; }
  return s.length;
}

function readScript(s, i) { // s[i] is ^ or _ -> { text, end }
  let j = i + 1;
  while (s[j] === ' ') j++;
  let end;
  if (s[j] === '{') end = group(s, j);
  else if (s[j] === '\\') end = j + 1 + Math.max(1, (s.slice(j + 1).match(/^[A-Za-z]+/) || [''])[0].length);
  else end = j + 1;
  return { text: s.slice(j, end).replace(/^\{|\}$/g, '').trim(), end };
}

export function tokenize(s) {
  const toks = [];
  let depth = 0;
  for (let i = 0; i < s.length;) {
    const c = s[i];
    let t;
    if (c === ' ') { i++; continue; }
    if (c === '^' || c === '_' || c === "'") {
      const prev = toks[toks.length - 1];
      if (c === "'") { if (prev) prev.prime = true; i++; continue; }
      const sc = readScript(s, i);
      if (prev) { if (c === '^') prev.sup = sc.text; else prev.sub = sc.text; prev.end = sc.end; }
      i = sc.end;
      continue;
    }
    if (c === '\\') {
      const name = (s.slice(i + 1).match(/^[A-Za-z]+/) || [''])[0];
      let end = i + 1 + Math.max(1, name.length);
      t = { kind: name && GREEK.has(name) ? 'greek' : 'cmd', name: name || s[i + 1], text: s.slice(i, end), start: i, end, depth };
      if (ARG_CMDS.test(name)) {
        let j = end;
        while (s[j] === ' ') j++;
        if (s[j] === '{') { const g = group(s, j); t.arg = s.slice(j + 1, g - 1); t.argStart = j + 1; end = g; }
        else if (/[A-Za-z]/.test(s[j] || '')) { t.arg = s[j]; t.argStart = j; end = j + 1; }
        t.end = end;
      }
      i = end;
    } else if (/[A-Za-z]/.test(c)) {
      t = { kind: 'letter', text: c, start: i, end: i + 1, depth };
      i++;
    } else if (/[0-9.]/.test(c)) {
      const m = s.slice(i).match(/^[0-9.]+/)[0];
      t = { kind: 'num', text: m, start: i, end: i + m.length, depth };
      i += m.length;
    } else if (c === '{') { t = { kind: 'open', text: c, start: i, end: i + 1, depth }; depth++; i++; }
    else if (c === '}') { depth--; t = { kind: 'close', text: c, start: i, end: i + 1, depth }; i++; }
    else { t = { kind: 'op', text: c, start: i, end: i + 1, depth }; i++; }
    toks.push(t);
  }
  return toks;
}

const isRel = (t) => t && ((t.kind === 'op' && /[=<>]/.test(t.text)) || (t.kind === 'cmd' && REL.has(t.name)));
const isLetter = (t, l) => t && t.kind === 'letter' && (!l || t.text.toLowerCase() === l);
const isCmd = (t, n) => t && t.kind === 'cmd' && (Array.isArray(n) ? n.includes(t.name) : t.name === n);

// Runs of letters multiplied together ("mgh", "nrt"), as [startIndex, endIndex] over toks.
function runs(toks) {
  const out = [];
  for (let k = 0; k < toks.length;) {
    if (toks[k].kind !== 'letter') { k++; continue; }
    let e = k;
    while (toks[e + 1] && toks[e + 1].kind === 'letter' && toks[e + 1].depth === toks[k].depth) e++;
    out.push([k, e]);
    k = e + 1;
  }
  return out;
}

// ---------- subject signals inside the formula ----------

const SCI_RUNS = new Set(['ma', 'mg', 'mgh', 'mv', 'mc', 'kq', 'qvb', 'hf', 'hc', 'nrt', 'pv', 'ir', 'iv', 'cv', 'rc', 'nkt', 'kt', 'fd',
  'fv', 'mrt', 'gm', 'gmm', 'il', 'it', 'nfe', 'mgcos', 'mgsin', 'qv', 'qe', 'qvbsin', 'fdcos', 'rfsin', 'ba', 'mr', 'pe', 'ke']);
SCI_RUNS.delete('cv'); // w = cv is as often a vector times a number
const SCI_WEAK = new Set(['mv', 'mr', 'it', 'ba', 'pe', 'ke', 'fd', 'fv', 'iv', 'kt', 'mc', 'cv', 'rc', 'il', 'ir', 'gm']);

const formulaSignals = remember((latex) => Object.freeze(formulaSignalsOf(latex)), 400);
function formulaSignalsOf(latex) {
  const s = String(latex);
  const toks = tokenize(s);
  const sig = { la: 0, sci: 0, prob: 0, set: 0, geo: 0 };
  for (const [a, b] of runs(toks)) {
    const r = toks.slice(a, b + 1).map((t) => t.text.toLowerCase()).join('');
    if (SCI_RUNS.has(r)) sig.sci += SCI_WEAK.has(r) ? 0.5 : 1;
  }
  // "W = Fd", "P = IV", "F = dp/dt": one letter that physics writes as a capital,
  // equal to a product of letters or a rate of change. Weak alone.
  const eq = toks.findIndex((t) => t.kind === 'op' && t.text === '=');
  if (eq === 1 && isLetter(toks[0]) && /^[fwpekuvilrcqbtnj]$/i.test(toks[0].text) && !toks[0].sup) {
    const right = toks.slice(2);
    const letters = right.filter((t) => isLetter(t) || (t.kind === 'greek' && t.name !== 'Delta' && t.name !== 'pi'));
    const plain = right.every((t) => t.kind === 'letter' || t.kind === 'greek' || t.kind === 'num' || t.kind === 'open' || t.kind === 'close'
      || (t.kind === 'op' && /^[-()]$/.test(t.text)) || isCmd(t, ['frac', 'cos', 'sin', 'Delta', 'int', ',', 'cdot', 'times']));
    const rate = toks[2] && /^-?\\frac\{d[a-z]\}\{d[tx]\}$/.test(s.slice(toks[2].start).replace(/\s+/g, '').trim());
    if (plain && (letters.length >= 2 || rate) && !right.some((t) => isCmd(t, 'int') && !letters.length)) sig.sci += 0.5;
  }
  if (/(^|[^a-z\\])q(<|>|=|\\[lg]eq?)k($|[^a-z])/i.test(s.replace(/\s+/g, ''))) sig.sci += 0.5; // Q < K
  for (const [a, b] of runs(toks)) {
    const r = toks.slice(a, b + 1).map((t) => t.text.toLowerCase()).join('');
    if (/^(lu|qr|ldu|plu|ldl|qtq)$/.test(r) && toks.length <= 8) sig.la += 1; // A = LU, A = QR
  }
  // A x = lambda x: an eigenvalue equation
  const lam = toks.findIndex((t) => t.kind === 'greek' && t.name === 'lambda');
  if (lam > 0 && eq > 0 && isLetter(toks[lam + 1]) && isLetter(toks[eq - 1]) && toks[eq - 1].text === toks[lam + 1].text && eq >= 2 && isLetter(toks[eq - 2])) sig.la += 1;
  if (lam >= 0 && isLetter(toks[lam + 1], 'i') && toks[lam + 1].depth === toks[lam].depth) sig.la += 1; // A - lambda I
  toks.forEach((t, k) => {
    if (t.kind === 'greek' && t.name === 'Delta' && isLetter(toks[k + 1]) && /^[ghs]$/.test(toks[k + 1].text)) sig.sci += /^[gh]$/.test(toks[k + 1].text) ? 1.5 : 1;
    if (t.kind === 'greek' && t.name === 'Delta' && isLetter(toks[k + 1], 'u')) sig.sci += 0.5;
    if (t.kind === 'greek' && /^(mu|epsilon|varepsilon)$/.test(t.name) && /^(0|\\circ|\\text\{?naught)/.test(t.sub || '')) sig.sci += 2;
    if (t.kind === 'cmd' && t.name === 'hat' && /^[ijk]$/.test(t.arg || '')) sig.sci += 1;
    if (t.kind === 'greek' && /^(tau|omega)$/.test(t.name)) sig.sci += 0.5;
    if (isLetter(t) && /^[qm]$/.test(t.text) && t.sub === '1' && isLetter(toks[k + 1], t.text) && toks[k + 1].sub === '2') sig.sci += 1;
    if (isLetter(t) && t.sup && /^(t|T|\\top)$/.test(t.sup)) sig.la += 1;
    if (isLetter(t) && t.sup === '-1' && !/^[fgh]$/.test(t.text) && !(toks[k - 1] && toks[k - 1].kind === 'cmd')) sig.la += 1;
    if (isCmd(t, ['det', 'operatorname']) && (t.name === 'det' || /^(rank|tr|null|col|span|trace)$/.test(t.arg || ''))) sig.la += 1;
    if (isCmd(t, ['cap', 'cup', 'setminus', 'subset', 'subseteq', 'supset', 'supseteq', 'emptyset', 'varnothing'])) sig.set += 1;
    if (isCmd(t, ['parallel', 'perp', 'triangle', 'angle', 'cong', 'overline'])) sig.geo += 1;
    if (isCmd(t, 'mid') || (t.kind === 'op' && t.text === '|' && toks[k - 1] && toks[k + 1] && isLetter(toks[k - 1]) && isLetter(toks[k + 1]))) sig.prob += 0.5;
    // P(A), E(X), Var(X): a capital-able letter applied to letters
    if (isLetter(t, 'p') && toks[k + 1] && toks[k + 1].text === '(') sig.prob += 0.5;
    if (isLetter(t, 'e') && toks[k + 1] && toks[k + 1].text === '(' && isLetter(toks[k + 2]) && /^[xyz]$/.test(toks[k + 2].text)) sig.prob += 1;
    if (isLetter(t, 'h') && /^(0|1|a|\\circ)$/.test(t.sub || '') && toks[k + 1] && (toks[k + 1].kind === 'greek' || isLetter(toks[k + 1], 'p') || toks[k + 1].text === ':')) sig.prob += 2;
  });
  return sig;
}

// ---------- the rules ----------

const SCI_CHEM_ELEMENTS = new Set(('H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Ti Cr Mn Fe Co Ni Cu Zn Br Ag Sn I Ba Pt Au Hg Pb U Xe Kr Rb Sr Cs Li').split(' '));
const ONE_LETTER_ELEMENTS = new Set(['h', 'b', 'c', 'n', 'o', 'f', 'p', 's', 'k', 'v', 'y', 'i', 'w', 'u']);

// "h_{2}o" -> "H_{2}O", "nacl" -> "NaCl". Returns null when it isn't a formula.
export function chemFormula(latex, { chem = false } = {}) {
  // Already written with element capitals ("CuSO_4", "NaCl"; chemistry.js in the grammar): keep it.
  const cased = String(latex).trim().split(/\s*(?:\+|\\to|\\rightarrow|\\rightleftharpoons|\\leftrightarrow)\s*/);
  if (cased.every((p) => /^\d*(?:[A-Z][a-z]?(?:_\{?\d+\}?)?)+$/.test(p) && [...p.matchAll(/[A-Z][a-z]?/g)].every((e) => SCI_CHEM_ELEMENTS.has(e[0])))
    && /[A-Z][a-z]/.test(latex) && cased.some((p) => [...p.matchAll(/[A-Z][a-z]?/g)].length >= 2)) return String(latex).trim();
  // The grammar may already have capitalized part of it ("mgCl_{2}"): read it all lowercase.
  const s = /^[A-Za-z0-9_{}+\s\\]+$/.test(String(latex)) && !/\\(?!to\b|rightarrow|rightleftharpoons|leftrightarrow)/.test(String(latex)) ? String(latex).trim().replace(/[A-Z]/g, (c) => c.toLowerCase()) : String(latex).trim();
  // species separated by + and arrows, each an optional coefficient then element letters with number subscripts
  const parts = s.split(/(\s*(?:\+|\\to|\\rightarrow|\\rightleftharpoons|\\leftrightarrow)\s*)/);
  let out = '', symbols = 0, twoLetter = 0, digits = 0, distinct = new Set();
  for (let p = 0; p < parts.length; p++) {
    const part = parts[p];
    if (p % 2 === 1) { out += part; continue; }
    const m = part.replace(/([a-z])(\d+)/g, '$1_{$2}').match(/^(\d*)((?:[a-z](?:_\{?\d+\}?)?)+)$/);
    if (!m) return null;
    const letters = [...m[2].matchAll(/([a-z])(_\{?\d+\}?)?/g)].map((x) => ({ l: x[1], sub: x[2] ? `_{${x[2].replace(/[_{}]/g, '')}}` : '' }));
    let o = m[1];
    for (let i = 0; i < letters.length; i++) {
      const a = letters[i], b = letters[i + 1];
      const two = b && !a.sub && SCI_CHEM_ELEMENTS.has(a.l.toUpperCase() + b.l)
        && (!SCI_CHEM_ELEMENTS.has(a.l.toUpperCase()) || !ONE_LETTER_ELEMENTS.has(b.l));
      if (two) { o += a.l.toUpperCase() + b.l + b.sub; twoLetter++; distinct.add(a.l + b.l); i++; }
      else if (SCI_CHEM_ELEMENTS.has(a.l.toUpperCase())) { o += a.l.toUpperCase() + a.sub; distinct.add(a.l); }
      else return null;
      symbols++;
      if (a.sub || (two && b.sub)) digits++;
    }
    out += o;
  }
  const plain = s.replace(/_\{?\d+\}?/g, '');
  if (SCI_RUNS.has(plain) && !digits) return null; // mgh, mg: physics, not Mg H
  const ok = chem ? symbols >= 1 && (symbols >= 2 || digits > 0) : (digits > 0 && distinct.size >= 2) || (twoLetter > 0 && symbols >= 2);
  return ok ? out : null;
}

// Physics and chemistry: which reading of each letter fits the formula.
// t = token index, toks, S = set of letters in the formula, s = latex.
function sciRule(l, k, toks, S, s) {
  const t = toks[k], L = toks[k - 1], R = toks[k + 1];
  const nbL = (x) => isLetter(L, x) && L.depth === t.depth, nbR = (x) => isLetter(R, x) && R.depth === t.depth && !t.sub;
  const nb = (x) => nbL(x) || nbR(x);
  const afterDelta = L && L.kind === 'greek' && L.name === 'Delta';
  const inDiff = isLetter(L, 'd') && L.depth === t.depth && !(toks[k - 2] && toks[k - 2].kind === 'letter' && toks[k - 2].depth === t.depth);
  const has = (re) => re.test(s.replace(/\s+/g, ''));
  const digitSub = /^\d$/.test(t.sub || '');
  switch (l) {
    case 'f': {
      if (/^(s|k|\\text\{?[sk]|\\mathrm\{?[sk])/.test(t.sub || '')) return false; // friction f_s, f_k
      if (nb('h') || has(/\\frac\{1\}\{f\}/) || has(/(^|[^a-z])f=\\frac\{1\}\{t\}/)) return false; // frequency
      if (has(/(^|[^a-z\\])f=\\mu/)) return false; // friction f = mu N
      return true;
    }
    case 'w': return (has(/\\delta\{?u/i) || !(S.has('q') && has(/q[+-]w|w[+-]q/))) && !has(/(^|[^a-z])w=-p\\delta/i);
    case 'n': return (L && L.kind === 'greek' && L.name === 'mu') || nbR('k') || has(/(^|[^a-z])n=mg/) || has(/n-mg|mg-n/);
    case 't': {
      if (inDiff) return false;
      if (nbL('r') || nbL('k') || (R && R.kind === 'greek' && R.name === 'Delta' && isLetter(toks[k + 2], 's'))) return true;
      if (afterDelta) return has(/mc\\delta/i) || has(/\\deltat\}?$/i) && S.has('c') && S.has('m');
      if (digitSub && (S.has('v') || S.has('p'))) return true;
      if (has(/\\frac\{2\\pi\}\{t\}/) || has(/(^|[^a-z])t=\\frac\{1\}\{f\}/) || (has(/\\frac\{1\}\{t\}/) && S.has('f'))) return true;
      if (has(/(^|[^a-z])t[-=]mg|(^|[^a-z])t=m[ga]/) && !L) return true;
      if (L && L.kind === 'op' && /[-=]/.test(L.text) && has(/t[-+]mg|=mg[+-]ma/) && k <= 1) return true;
      return false;
    }
    case 'k': {
      // rate constants k_1, k_2, k_{-1} stay small next to an activation energy or a rate (chemistry kinetics)
      if (digitSub && has(/e_\{?a\}?|\\text\{rate\}|k_\{-1\}|^k_\{?\d\}?\s*\[/i)) return false;
      if (afterDelta || digitSub) return true;
      if (nbR('e') || has(/(^|[^a-z])k=\\frac\{1\}\{2\}mv/)) return true;
      if (S.has('u') && has(/k[+-]u|u[+-]k|[+=]k(_\{?\d\}?)?$/)) return true;
      if (S.has('q') && has(/q[<>=]k|k[<>=]q|q\\(l|g)eqk/)) return true;
      if (/^(a|b|c|w|sp|eq|p|\\text\{?(a|b|c|w|sp|eq|p))/.test(t.sub || '')) return true; // K_a, K_sp, K_eq
      return false;
    }
    case 'u': return !(t.sub && /^[xyz]$/.test(t.sub)); // potential / internal energy (u_x is a velocity component)
    case 'e': {
      if (t.sup && !/^(\\circ|0|\\text|\\prime)/.test(t.sup)) return false; // e^{...} is the exponential
      if (L && L.kind === 'num' && nbR('v')) return false; // 13.6 eV
      if (nbL('q') || (isLetter(L, 'v') && isLetter(toks[k - 2], 'e'))) return true;
      return true;
    }
    case 'p': {
      if (afterDelta || inDiff || (L && isCmd(L, 'times'))) return false; // momentum: Δp, dp/dt, r × p
      if (nbR('h') || nbR('o') || (R && isLetter(R, 'k'))) return false; // pH, pOH, pKa
      if (has(/(^|[^a-z])p=mv/)) return false;
      if (S.has('e') && nbR('e')) return true; // PE
      return true;
    }
    case 'v': {
      if (inDiff && !S.has('p') && !S.has('i')) return false;
      if (afterDelta) return S.has('p');
      if (nb('m') && !(digitSub && L && isLetter(L, 'm') && L.sub)) return false;
      if (nb('q') || nb('b') || nb('f')) return false;
      if (/\\omega/.test(s)) return false; // v = omega r
      if (digitSub && (S.has('p') || S.has('t') || (L && isLetter(L, 'm') && L.sub && !/\+|'/.test(s)))) return true;
      if (S.has('m') && !(L && isLetter(L, 'm') && L.sub)) return false;
      return ['i', 'r', 'c', 'p', 'n', 'q', 'k'].some((x) => S.has(x));
    }
    case 'i': return !t.sub;
    case 'l': return true;
    case 'r': {
      if (nb('i') || nb('c') || nbL('n') || nbR('t') || nbL('m')) return !(nbR('t') && S.has('e') && has(/\^\{?rt/));
      if (digitSub) return true; // R_1, R_2
      if (L && L.kind === 'greek' && L.name === 'rho') return false;
      if (has(/\\rho[a-z]*\}\{a\}/) || has(/\\frac\{1\}\{r\}=/)) return true;
      return false;
    }
    case 'c': {
      if (nb('v') || nb('r')) return !(nbL('m') || nbL('h'));
      if (has(/(^|[^a-z])c=\\frac\{\\(epsilon|varepsilon)/)) return true;
      return false;
    }
    case 'q': {
      if (S.has('k') && has(/q[<>=]k|k[<>=]q|q\\(l|g)eqk/)) return true;
      if (L && isCmd(L, ['log', 'ln'])) return true;
      if (has(/(^|[^a-z])q=cv/) || has(/(^|[^a-z])q=it/) || has(/\\frac\{dq\}\{dt\}/)) return true;
      if (has(/\\delta\{?u\}?=q/i)) return true;
      return false;
    }
    case 'b': {
      if (nbL('v') && isLetter(toks[k - 2], 'q')) return true;
      if ((L && isCmd(L, 'times')) || has(/\\mu_\{?0/)) return true;
      if (nbR('a') && R && toks[k + 2] && isCmd(toks[k + 2], 'cos')) return true;
      if (has(/(^|[^a-z])b=\\frac\{\\mu/)) return true;
      return false;
    }
    case 'g': {
      if (afterDelta || /^(\\circ|0)$/.test(t.sub || '') || /^(\\circ|0)$/.test(t.sup || '')) return true;
      if (nbR('m') && !t.sub) return true;
      if (R && R.kind === 'op' && R.text === '=' && toks[k + 2] && toks[k + 2].kind === 'num' && /^6\.67/.test(toks[k + 2].text)) return true;
      return false;
    }
    case 'm': {
      if (isLetter(L, 'g') && L.depth === t.depth && !t.sub && (isLetter(R, 'm') || !(R && R.kind === 'letter' && R.depth === t.depth))) return !(toks[k - 2] && isLetter(toks[k - 2], 'm') && toks[k - 2].depth === t.depth); // G M m, GM/r^2 (not mg m)
      if (digitSub && isLetter(R, 'v') && R.sub && !R.prime && !/\+|'/.test(s)) return true; // M_1 V_1 (not momentum m_1v_1 + m_2v_2)
      if (nbR('r') && isLetter(toks[k + 2], 't')) return true; // MRT
      if (has(/\\frac\{m\}\{m\}/) && toks[k - 1] && toks[k - 1].kind === 'open' && toks[k - 2] && toks[k - 2].kind === 'close') return true; // m/M
      return false;
    }
    case 'h': return afterDelta || (R && R.kind === 'greek' && R.name === 'psi');
    case 's': return afterDelta;
    case 'a': {
      if (L && L.kind === 'greek' && /epsilon/.test(L.name)) return true;
      if (nbL('b') && R && isCmd(R, 'cos')) return true;
      if (L && L.kind === 'open' && toks[k - 2] && toks[k - 2].kind === 'close' && has(/\\rho/)) return true; // ρL/A
      return false;
    }
    case 'j': return true;
    default: return false;
  }
}

function probRules(toks, s, up, domainProb) {
  const matchParen = (k) => { let d = 0; for (let j = k; j < toks.length; j++) { if (toks[j].text === '(') d++; else if (toks[j].text === ')' && --d === 0) return j; } return -1; };
  const word = (k, w) => w.split('').every((ch, q) => isLetter(toks[k + q], ch) && toks[k + q].depth === toks[k].depth);
  toks.forEach((t, k) => {
    if (!isLetter(t) || t.sub || t.sup) {
      // H_0, H_1: hypotheses
      if (isLetter(t, 'h') && /^(0|1|a|\\circ)$/.test(t.sub || '') && (domainProb || (toks[k + 1] && (toks[k + 1].kind === 'greek' || toks[k + 1].text === ':')))) up.add(k);
      if (isLetter(t, 'q') && /^[123]$/.test(t.sub || '') && (domainProb || /iqr|IQR/.test(s))) up.add(k);
      return;
    }
    const open = toks[k + 1];
    if (!open || open.text !== '(') return;
    const close = matchParen(k + 1);
    if (close < 0) return;
    const inner = toks.slice(k + 2, close);
    const letters = inner.map((x, q) => [x, k + 2 + q]).filter(([x]) => isLetter(x));
    const rel = inner.some(isRel);
    const setOp = inner.some((x) => isCmd(x, ['cap', 'cup', 'mid', 'setminus']) || x.text === '|' || x.prime || /^(c|\\complement)$/.test(x.sup || ''));
    const events = letters.length && letters.every(([x]) => /^[a-hs]$/.test(x.text));
    const rv = letters.length && letters.every(([x]) => /^[xyzw]$/.test(x.text));
    const oneEvent = (letters.length === 1 && inner.length === 1 && /^[abs]$/.test(letters[0][0].text)) || (inner.length === 1 && inner[0].kind === 'greek' && /^(Omega|emptyset)$/.test(inner[0].name));
    if (isLetter(t, 'p') && (rel || setOp || events || oneEvent) && (domainProb || rel || setOp || oneEvent)) {
      if (rv && !rel && !setOp) return; // p(x): a probability function, lowercase
      up.add(k);
      for (const [x, q] of letters) if (/^[a-hs]$/.test(x.text) || (rel && /^[xyzw]$/.test(x.text))) up.add(q);
    }
    // E(X): unless other letters are applied to x too (e(x)/q(x) is a slip for e^x/q(x))
    const fnOfX = toks.some((x, q) => q !== k && isLetter(x) && x.text !== 'p' && toks[q + 1] && toks[q + 1].text === '(' && isLetter(toks[q + 2]) && /^[xyz]$/.test(toks[q + 2].text));
    if (isLetter(t, 'e') && rv && !rel && (domainProb || !fnOfX)) { up.add(k); letters.forEach(([, q]) => up.add(q)); }
  });
  // X ~ N(0, 1)
  toks.forEach((t, k) => {
    if (!isCmd(t, 'sim')) return;
    if (isLetter(toks[k - 1]) && /^[xyz]$/.test(toks[k - 1].text)) up.add(k - 1);
    if (isLetter(toks[k + 1], 'n') && toks[k + 2] && toks[k + 2].text === '(') up.add(k + 1);
    if (isLetter(toks[k + 1], 'b') && toks[k + 2] && toks[k + 2].text === '(') up.add(k + 1);
  });
}


// Var(X), Cov(X, Y), SD(X), IQR, pH, pOH: words written in letters. Always on:
// no one says "v a r of x" meaning v times a times r.
function acronymRules(toks, up, sciOn) {
  const matchParen = (k) => { let d = 0; for (let j = k; j < toks.length; j++) { if (toks[j].text === '(') d++; else if (toks[j].text === ')' && --d === 0) return j; } return -1; };
  const word = (k, w) => w.split('').every((ch, q) => isLetter(toks[k + q], ch) && toks[k + q].depth === toks[k].depth && (q === w.length - 1 || !toks[k + q].sub));
  // Var(X), SD(X), Cov(X, Y), IQR
  for (const [w, rep] of [['var', '\\mathrm{Var}'], ['cov', '\\mathrm{Cov}'], ['sd', '\\mathrm{SD}'], ['iqr', '\\mathrm{IQR}']]) {
    toks.forEach((t, k) => {
      if (!word(k, w) || (toks[k - 1] && isLetter(toks[k - 1]) && toks[k - 1].depth === t.depth)) return;
      const after = toks[k + w.length];
      if (w !== 'iqr' && !(after && after.text === '(')) return;
      if (w === 'iqr' && after && isLetter(after) && after.depth === t.depth) return;
      up.replace.push({ start: t.start, end: toks[k + w.length - 1].end, text: rep });
      if (w !== 'iqr') { const close = matchParen(k + w.length); for (let q = k + w.length + 1; q < close; q++) if (isLetter(toks[q]) && /^[xyz]$/.test(toks[q].text)) up.add(q); }
    });
  }
  // pH, pOH, pKa
  toks.forEach((t, k) => {
    if (!isLetter(t, 'p') || (isLetter(toks[k - 1]) && toks[k - 1].depth === t.depth)) return;
    const poh = word(k, 'poh') && !(isLetter(toks[k + 3]) && toks[k + 3].depth === t.depth);
    const ph = word(k, 'ph') && !(isLetter(toks[k + 2]) && toks[k + 2].depth === t.depth);
    const pk = isLetter(toks[k + 1], 'k') && /^(a|b|\\text\{?[ab])/.test(toks[k + 1].sub || '') && !(isLetter(toks[k + 2]) && toks[k + 2].depth === t.depth);
    if (poh) { up.add(k + 1); up.add(k + 2); }
    if (ph && (sciOn || toks.some((x, q) => isLetter(x, 'p') && word(q, 'poh')) || toks.some((x) => x.kind === 'num' && Number(x.text) <= 14))) up.add(k + 1);
    if (pk) up.add(k + 1);
    if (poh || ph || pk) up.lockLower.add(k);
  });
}

function setRules(toks, up, domainSet) {
  const OPS = ['cap', 'cup', 'setminus', 'subset', 'subseteq', 'supset', 'supseteq', 'nsubseteq'];
  toks.forEach((t, k) => {
    if (isCmd(t, OPS)) {
      for (const q of [k - 1, k + 1]) if (isLetter(toks[q]) && !/^[xyzn]$/.test(toks[q].text)) up.add(q);
    }
    if (isCmd(t, 'in') && domainSet && isLetter(toks[k + 1]) && !/^[xyzn]$/.test(toks[k + 1].text) && !(toks[k + 2] && isLetter(toks[k + 2]) && toks[k + 2].depth === toks[k + 1].depth)) up.add(k + 1);
    // A' or A^c (complement)
    if (domainSet && isLetter(t) && /^[a-hs]$/.test(t.text) && (t.prime || /^(c|\\complement)$/.test(t.sup || ''))) up.add(k);
    // A = \emptyset
    if (isCmd(t, ['emptyset', 'varnothing']) && isRel(toks[k - 1]) && isLetter(toks[k - 2]) && !(isLetter(toks[k - 3]) && toks[k - 3].depth === toks[k - 2].depth)) up.add(k - 2);
  });
}

function geoRules(toks, up, domainGeo) {
  const rs = runs(toks);
  const runAt = (k) => rs.find(([a, b]) => k >= a && k <= b);
  const mark = (k) => { const r = runAt(k); if (r && r[1] > r[0] && r[1] - r[0] <= 3) for (let q = r[0]; q <= r[1]; q++) up.add(q); };
  toks.forEach((t, k) => {
    if (isCmd(t, ['parallel', 'perp', 'cong'])) { if (isLetter(toks[k - 1])) mark(k - 1); if (isLetter(toks[k + 1])) mark(k + 1); }
    if (isCmd(t, ['triangle', 'angle']) && isLetter(toks[k + 1])) mark(k + 1);
    if (isCmd(t, 'overline') && t.arg && /^[a-z]{2}$/.test(t.arg)) up.replace.push({ start: t.argStart, end: t.argStart + 2, text: t.arg.toUpperCase() });
  });
  if (domainGeo) {
    // "AB = 5", "AB + BC = AC": two-letter runs in a geometry lesson are segments
    for (const [a, b] of rs) if (b - a === 1 && rs.length <= 4 && !toks.slice(a, b + 1).some((x) => x.sup || x.sub)
      && !toks.some((x) => x.kind === 'cmd' && /^(frac|sqrt|int|lim|sin|cos|tan)$/.test(x.name))) { up.add(a); up.add(b); }
  }
}

// A = P(1 + r)^t, A = Pe^{rt}: money formulas
function moneyRule(toks, up) {
  const s = toks.map((t) => t.text + (t.sup ? `^${t.sup}` : '')).join('');
  if (!/^a=p(\(1\+|e\^)/.test(s.replace(/\\left|\\right/g, ''))) return;
  up.add(0); up.add(2);
}

// Linear algebra: the textbook convention (A, B matrices; x, b, v vectors).
// From proposals/la-C1-matrix-capitals.diff, measured in the linear algebra thread.
const LA_STRONG = new Set(['a', 'i', 'l', 's', 'q']);
const LA_VECTOR = new Set(['x', 'y', 'z', 'v', 'w', 'u', 'b', 'e', 'c', 'p', 'h', 'f', 'g', 't', 'j', 'n', 'd']);
const LA_SPREAD = new Set(['b', 'c', 'e', 'p', 'm', 'u', 'r', 'd', 'v', 'n']);
const LA_INDEXED = new Set(['e', 'p', 'c', 'm']);

export function linearAlgebraCapitals(latex) {
  const s = String(latex);
  const toks = [];
  for (let i = 0; i < s.length;) {
    const c = s[i];
    if (c === '\\') {
      const name = (s.slice(i + 1).match(/^[A-Za-z]+/) || [''])[0];
      let end = i + 1 + Math.max(1, name.length);
      if (/^(text|operatorname|mathrm|mathbb|mathbf|begin|end)$/.test(name) && s[end] === '{') end = group(s, end);
      toks.push({ kind: name === 'lambda' || name === 'sigma' ? 'greek' : 'cmd', text: s.slice(i, end), name, start: i, end });
      i = end;
    } else if (/[A-Za-z]/.test(c)) {
      toks.push({ kind: 'letter', text: c, start: i, end: i + 1 });
      i++;
    } else if (c === '^' || c === '_') {
      const sc = readScript(s, i);
      const prev = toks[toks.length - 1];
      if (prev && prev.end === i) { if (c === '^') prev.sup = sc.text; else prev.sub = sc.text; prev.end = sc.end; } else toks.push({ kind: 'other', text: s.slice(i, sc.end), start: i, end: sc.end });
      i = sc.end;
    } else if (c === ' ') {
      i++;
    } else {
      toks.push({ kind: 'other', text: c, start: i, end: i + 1 });
      i++;
    }
  }
  const isL = (t) => t && t.kind === 'letter';
  const upper = new Set();
  toks.forEach((t, k) => {
    if (!isL(t)) return;
    const l = t.text.toLowerCase();
    if (t.sub && LA_INDEXED.has(l) && /^[0-9ijkmn]{2}$/.test(t.sub.replace(/\s/g, ''))) { upper.add(k); return; }
    if (l === 'r' && t.sub && /^\d$/.test(t.sub)) { upper.add(k); return; } // row operations: R_2 - 3R_1
    if (t.sub) return;
    if (l === 'p' && /^(T|t|\\top|2)$/.test(t.sup || '')) { upper.add(k); return; } // projection matrix: P^2 = P
    if (t.sup === '-1') { upper.add(k); return; }
    if (t.sup && /^(T|t|\\top)$/.test(t.sup) && !LA_VECTOR.has(l)) { upper.add(k); return; }
    if (LA_STRONG.has(l)) {
      // dividing by a^T a: a is a vector (projection onto a line), not a matrix
      if (l === 'a' && /\{a\^\{?(T|t|\\top)\}?\s*a\}/.test(s)) return;
      // "ad - bc", "a + bi": a and i are numbers there.
      if (l === 'a' && (/ad\s*-\s*bc/.test(s) || /^d/.test(s.slice(t.end)))) return;
      if (l === 'i' && toks[k - 1] && isL(toks[k - 1]) && toks[k - 1].text === 'b') return;
      upper.add(k);
      return;
    }
    if ((l === 'n' || l === 'c') && toks[k + 1] && toks[k + 1].text === '(' && isL(toks[k + 2]) && LA_STRONG.has(toks[k + 2].text.toLowerCase())) upper.add(k);
  });
  // Spread to letters multiplied right next to a matrix (AB, LU, QR, U Sigma V^T).
  for (let pass = 0; pass < 3; pass++) {
    toks.forEach((t, k) => {
      if (!isL(t) || upper.has(k) || t.sub) return;
      const l = t.text.toLowerCase();
      if (!LA_SPREAD.has(l)) return;
      const left = toks[k - 1], right = toks[k + 1];
      const mat = (x, j) => x && ((x.kind === 'letter' && upper.has(j)) || (x.kind === 'greek' && x.cap));
      // a vector letter on the right of a matrix is A v, not a product of matrices
      if (LA_VECTOR.has(l) && !(t.sup && /^(T|t|\\top|-1)$/.test(t.sup)) && !mat(right, k + 1) && !(l === 'b' || l === 'd' || (l === 'u' && left && left.text.toLowerCase() === 'l'))) return;
      if (l === 'b' && !mat(right, k + 1) && !(mat(left, k - 1) && !(left.sup))) return;
      if (mat(left, k - 1) || mat(right, k + 1)) upper.add(k);
    });
    toks.forEach((t, k) => {
      if (t.kind !== 'greek' || t.cap) return;
      const L = toks[k - 1], R = toks[k + 1];
      if (isL(L) && isL(R) && (upper.has(k - 1) || upper.has(k + 1) || /^(T|t|\\top|-1)$/.test(R.sup || ''))) t.cap = true;
    });
  }
  // e^{at}: the exponent's a is the matrix too.
  toks.forEach((t) => { if (isL(t) && t.text === 'e' && t.sup && /^a\s*t$/.test(t.sup)) t.expAt = true; });
  let out = '', last = 0;
  toks.forEach((t, k) => {
    if (upper.has(k)) { out += s.slice(last, t.start) + t.text.toUpperCase(); last = t.start + 1; }
    else if (t.expAt) { const seg = s.slice(t.start, t.end); out += s.slice(last, t.start) + seg.replace(/\{a(\s*t)\}/, '{A$1}').replace(/\^a(\s*t)/, '^{A$1}'); last = t.end; }
    else if (t.kind === 'greek' && t.cap) { out += s.slice(last, t.start) + (t.name === 'lambda' ? '\\Lambda' : '\\Sigma'); last = t.start + t.name.length + 1; }
  });
  return out + s.slice(last);
}

// ---------- putting it together ----------

const namedLettersOf = remember((text) => Object.freeze([...namedLetters(text)]), 6);
const subjectScores = remember((text) => Object.freeze(Object.fromEntries(Object.entries(SUBJECT_WORDS).map(([k, list]) => [k, wordScore(text, list)]))), 6);
// Context for one caption line: its words, and the few lines before it.
export function capitalContext(text, pastTexts = [], pastLatex = []) {
  const past = pastTexts.join(' ');
  const all = `${past} ${text}`;
  const named = new Map([...namedLettersOf(past), ...namedLetters(text)]);
  const said = cues(all, UPPER_CUE);
  const lower = cues(text, LOWER_CUE);
  const subject = {};
  const pastScore = subjectScores(past);
  for (const [k, list] of Object.entries(SUBJECT_WORDS)) subject[k] = wordScore(text, list) + 0.75 * pastScore[k];
  for (const lx of pastLatex) { const f = formulaSignals(lx); for (const k of Object.keys(f)) subject[k] += 0.5 * Math.min(2, f[k]); }
  const chem = /\b(water|reactions?|calorimet\w*|moles?|molar|solutions?|grams?|beaker|aqueous|enthalpy|reactants?|products?|ice|melting|boiling|chemistry|chemical)\b/i.test(all);
  return { named, said, lower, subject, chem, sampleSpace: /\bsample space\b/i.test(all) };
}

function decide(latex, ctx, lineSignals) {
  const s = String(latex);
  const own = formulaSignals(s);
  const score = {};
  for (const k of Object.keys(ctx.subject)) score[k] = ctx.subject[k] + 2 * own[k] + (lineSignals ? lineSignals[k] : 0);
  const on = (k) => score[k] >= 2;
  const chem = chemFormula(s, { chem: ctx.subject.sci >= 2 });
  if (chem) return chem;
  // A standard physics formula (Q = CV, \tau = I\alpha): the board's capitals (physics-formulas.js),
  // unless the speaker named a letter's case themselves ("little m", "capital T").
  const phys = knownPhysics(s, { chem: ctx.chem });
  if (phys && ![...(phys.replace(/\\[a-zA-Z]+/g, '').match(/[A-Za-z]/g) || [])].some((c) => ctx.lower.has(c.toLowerCase()) || ctx.said.has(c.toLowerCase())
    || ctx.named.get(c.toLowerCase()) === (c === c.toUpperCase() ? 'L' : 'U'))) return phys;
  let out = s;
  const laOn = on('la') && score.la >= score.sci && score.la >= score.prob;
  let la = laOn ? linearAlgebraCapitals(s) : s;
  if (la.length !== s.length) { out = la; la = out; } // rare (e^{at} gained braces): take it as is
  const toks = tokenize(out);
  const up = new Set();
  up.replace = [];
  up.lockLower = new Set();
  // Linear algebra's capitals, as edits (so the steady-case memo below applies to them too)
  if (la !== out) {
    toks.forEach((t, k) => {
      if (isLetter(t) && la[t.start] !== out[t.start]) up.add(k);
      else if (t.kind === 'greek' && la.slice(t.start, t.start + t.name.length + 1) !== out.slice(t.start, t.start + t.name.length + 1)) up.replace.push({ start: t.start, end: t.start + t.name.length + 1, text: la.slice(t.start, t.start + t.name.length + 1) });
    });
  }
  const S = new Set(toks.filter((t) => isLetter(t) && !t.sub).map((t) => t.text));
  // \det d: what has a determinant is a matrix
  toks.forEach((t, k) => { if (isCmd(t, 'det') && isLetter(toks[k + 1]) && !(isLetter(toks[k + 2]) && toks[k + 2].depth === toks[k + 1].depth)) up.add(k + 1); });
  moneyRule(toks, up);
  if (!laOn || score.sci > score.la) {
    if (on('sci') && score.sci >= score.prob) {
      toks.forEach((t, k) => {
        if (!isLetter(t) || t.text !== t.text.toLowerCase() || t.depth < 0) return;
        if (t.prime && t.text === 'f') return;
        if (sciRule(t.text, k, toks, S, out)) up.add(k);
      });
      toks.forEach((t, k) => {
        // ΣF: the sum of forces; \vec a -> \vec A; flux Φ
        if (t.kind === 'greek' && t.name === 'sigma' && (isLetter(toks[k + 1], 'f') || (toks[k + 1] && toks[k + 1].kind === 'greek' && toks[k + 1].name === 'tau'))) up.replace.push({ start: t.start, end: t.start + 6, text: '\\Sigma' });
        if (isCmd(t, 'vec') && /^[a-z]$/.test(t.arg || '') && !/^[rvxp]$/.test(t.arg)) up.replace.push({ start: t.argStart, end: t.argStart + 1, text: t.arg.toUpperCase() });
      });
    }
    if (on('prob') || own.prob || own.set) probRules(toks, out, up, on('prob'));
    else probRules(toks, out, up, false);
    if (on('set') || on('prob') || own.set) setRules(toks, up, on('set') || on('prob'));
    if (on('geo') || own.geo) geoRules(toks, up, ctx.subject.geo >= 2);
  }
  acronymRules(toks, up, on('sci'));
  // the sample space Omega
  if (ctx.sampleSpace) toks.forEach((t) => { if (t.kind === 'greek' && t.name === 'omega') up.replace.push({ start: t.start, end: t.start + 6, text: '\\Omega' }); });
  // A random variable is a capital where it is the variable itself: P(X = 2), E(X), X ~ N(0, 1).
  // Its values stay lowercase: E(X) = \sum x p(x).
  const rvSpot = (k) => {
    if (toks.length === 1 || isCmd(toks[k + 1], 'sim')) return true;
    let d = 0;
    for (let j = k - 1; j >= 0; j--) {
      if (toks[j].text === ')') d++;
      else if (toks[j].text === '(' && d-- === 0) {
        const f = toks[j - 1];
        return Boolean(f && ((isLetter(f) && /^[pe]$/i.test(f.text) && !(isLetter(toks[j - 2]) && toks[j - 2].depth === f.depth)) || /^(var|cov|sd)$/i.test(toks.slice(Math.max(0, j - 3), j).map((x) => x.text).join(''))));
      }
    }
    return false;
  };
  for (const k of up.lockLower) up.delete(k);
  // What the speaker said beats the subject's convention.
  toks.forEach((t, k) => {
    if (!isLetter(t)) return;
    const l = t.text.toLowerCase();
    const named = ctx.named.get(l);
    if (named === 'U' && !t.sub && !(isLetter(toks[k - 1], 'd') && toks[k - 1].depth === t.depth && !(isLetter(toks[k - 2]) && toks[k - 2].depth === t.depth))) up.add(k);
    if (named === 'RV' && rvSpot(k)) up.add(k);
    if (named === 'RV' && !rvSpot(k)) up.delete(k);
    if (named === 'L' || ctx.lower.has(l) || (ctx.said.has(l) && named !== 'U')) up.delete(k);
  });
  // Steady captions: once a letter has been shown in this line, it keeps its case
  // while the line grows (memo), so more words never flip a formula on screen.
  toks.forEach((t, k) => {
    if (!isLetter(t) || t.text !== t.text.toLowerCase()) return;
    const l = t.text;
    const was = ctx.memo.get(l);
    if (was === 'U') up.add(k); else if (was === 'L') up.delete(k);
    else if (!was) { const d = up.has(k) ? 'U' : 'L'; const seen = ctx.memoNext.get(l); ctx.memoNext.set(l, seen && seen !== d ? 'mixed' : d); }
  });
  // Never touch the d of a differential or e of an exponential.
  const edits = [...up].filter((k) => toks[k] && isLetter(toks[k]))
    .filter((k) => !(toks[k].text === 'd' && isLetter(toks[k + 1]) && toks[k + 1].depth === toks[k].depth && !ctx.named.has('d') && !toks[k - 1]?.name?.startsWith('det')))
    .map((k) => ({ start: toks[k].start, end: toks[k].start + 1, text: toks[k].text.toUpperCase() }));
  const all = [...edits, ...up.replace].sort((a, b) => b.start - a.start);
  let res = out;
  let lastStart = Infinity;
  for (const e of all) { if (e.end > lastStart) continue; res = res.slice(0, e.start) + e.text + res.slice(e.end); lastStart = e.start; }
  return res;
}

// segments: the converter's output for one line. text: what was said.
// memo: Map(letter -> 'U' | 'L') kept with the caption line (see decide()).
// Vector calculus (18.02-style boards): the field is F, its components M, N or
// P, Q, R, curves and regions C, R, S, D, and the area, surface and volume
// elements dA, dS, dV. Each rewrite needs vector-calculus evidence in the
// formula itself, or (for the weaker shapes) in the talk around it.
const VC_TALK = /\b(vector fields?|flux|curl|divergence|line integrals?|surface integrals?|green'?s|stokes'?s?|conservative|gradient field|work done|normal vector|closed curve|path independent)\b/i;
const VC_OWN = /\\nabla|\\operatorname\{(div|curl)\}|\\oint|\\iint|\\iiint|\\int_c\b|\\cdot\s*d\s?r\b|\\hat\{n\}/;
export function vectorCalculusCapitals(latex, talk = '') {
  // "the integral over R of ... dx dy" (or dA): one integral sign said, a region
  // under it and an area element after it: the board writes a double integral.
  latex = String(latex).replace(/\\int_([rds])(?![a-zA-Z^{])((?:(?!\\o?i*nt)[^=])*?\\,\s*(?:d[xyz]\s*\\,\s*d[xyz]|d\s?a|d\s?r\s*\\,\s*d\\theta)(?![a-zA-Z]))/gi, '\\iint_$1$2');
  // A surface S under one integral sign with dS after it: a surface integral.
  latex = latex.replace(/\\int_s(?![a-zA-Z^{])((?:(?!\\o?i*nt)[^=])*?(?:\\,|\\cdot)\s*d\s?s(?![a-zA-Z]))/gi, '\\iint_s$1');
  // "m dx + n dy" and "f = xi + yj" are vector calculus on their own.
  const form = /(^|[^a-zA-Z\\_^{])[mp]\s*\\,\s*d\s?x\s*[+\-]\s*[nq]\s*\\,\s*d\s?y\b/.test(latex) || /^\s*f\s*=\s*-?[^=,]*?[a-z0-9})]i\s*[+\-][^=,]*?[a-z0-9})]?j\b/.test(latex);
  const own = VC_OWN.test(latex) || form;
  const said = VC_TALK.test(talk);
  if (!own && !said) return /\\vec\{d\s?[sra]\}|d\\vec\{[sra]\}/i.test(latex) ? boldVectors(latex, talk) : latex;
  let t = latex;
  // The field: after div / curl / del, before a dot product with dr, n, T, dS, or "F = <vector>".
  t = t.replace(/(\\operatorname\{(?:div|curl)\}\s*|\\nabla\s*(?:\\cdot|\\times)\s*)f(?![a-zA-Z_(^'])/g, '$1F');
  // (not the scalar f in "gradient of f dot dr")
  t = t.replace(/(^|[^a-zA-Z\\_^{])f(\s*\\cdot\s*(?:d\s?r\b|\\hat\{n\}|n\b|t\b|d\s?s\b))/g, (m, a, b, at, whole) => (/\\nabla\s*$/.test(whole.slice(0, at + a.length)) ? m : `${a}F${b}`));
  t = t.replace(/^(\s*)f(\s*=\s*(?:\\nabla\s*f\b|\\langle|[^=]*\b[ijk]\b\s*(?:[+\-]|$)|[^=\\]*[a-z0-9})]i\s*[+\-][^=\\]*j\b))/, (m, a, b) => (/[a-z0-9})]i\s*[+\-]|\\langle|\\nabla/.test(b) ? `${a}F${b}` : m));
  const field = /(^|[^a-zA-Z\\])F(?![a-zA-Z])/.test(t);
  // T, the unit tangent, in F . T ds.
  t = t.replace(/(F\s*\\cdot\s*)t\b/g, '$1T');
  // Curves and regions under an integral sign.
  t = t.replace(/(\\o?int)_c\b/g, '$1_C').replace(/(\\iint)_([rsd])\b/g, (m, a, l) => `${a}_${l.toUpperCase()}`).replace(/(\\iiint)_([dervw])\b/g, (m, a, l) => `${a}_${l.toUpperCase()}`);
  // dA, dS, dV at the end of a double / triple integral.
  const ii = t.lastIndexOf('\\iint');
  if (ii >= 0) t = t.slice(0, ii) + t.slice(ii).replace(/(\\,\s*|\\cdot\s*)d\s?a\b/g, '$1dA').replace(/(\\,\s*|\\cdot\s*)d\s?s\b/g, '$1dS');
  if (/\\iiint/.test(t)) t = t.replace(/(\\,\s*|\\cdot\s*)d\s?v\b/g, '$1dV');
  // Components M, N (plane) and P, Q, R (space): M dx + N dy, N_x - M_y, <P, Q, R>, Mi + Nj.
  if (own || said) {
    t = t.replace(/(^|[^a-zA-Z\\_^{])([mnpqr])(\s*\\,\s*d\s?[xyz]\b)/g, (m, a, l, d) => `${a}${l.toUpperCase()}${d}`);
    if (/\b[mn]_\{[xy]\}.*\b[mn]_\{[xy]\}|\b[pqr]_\{[xyz]\}.*\b[pqr]_\{[xyz]\}/.test(t) || field) {
      t = t.replace(/(^|[^a-zA-Z\\_^{])([mnpqr])(_\{[xyz]\})/g, (m, a, l, sub) => `${a}${l.toUpperCase()}${sub}`);
    }
    t = t.replace(/\\langle\s*([mnpqr])\s*,\s*([mnpqr])\s*(?:,\s*([mnpqr])\s*)?\\rangle/g, (m, a, b, c) => `\\langle ${[a, b, c].filter(Boolean).map((x) => x.toUpperCase()).join(', ')} \\rangle`);
    t = t.replace(/(=\s*)mi(\s*\+\s*)nj\b/, '$1Mi$2Nj');
    t = t.replace(/\\frac\{\\partial ([pqr])\}\{\\partial ([xyz])\}/g, (m, l, v) => (({ p: 'x', q: 'y', r: 'z' })[l] === v ? `\\frac{\\partial ${l.toUpperCase()}}{\\partial ${v}}` : m));
  }
  return boldVectors(t, talk);
}

// Bold for vectors, the way a textbook prints them: the field F, the unit
// normal n and tangent T, and the vector elements dS and dr in
// "F . dS" (flux) and "F . dr" (work). The scalar elements stay plain:
// "F . n dS", "F . T ds", "f dS", dA, dV. A said "d S vector" arrives from the
// converter as d\vec{s}.
export function boldVectors(latex, talk = '') {
  let t = latex;
  const surface = /\\iint/.test(t) || /\b(flux|surface)\b/i.test(talk) || /(^|[^a-zA-Z\\])n\s*\\,\s*d\s?s\b/i.test(t);
  t = t.replace(/\\vec\{d\s?([sra])\}/gi, 'd\\vec{$1}');
  // "d S vector": drop the differential the fill-in added after it, then bold.
  t = t.replace(/d\\vec\{([sra])\}(\s*\\,\s*d\s?\1\b)?/gi, (m, l) => `d\\mathbf{${/a/i.test(l) || (/s/i.test(l) && surface) ? l.toUpperCase() : l.toLowerCase()}}`);
  // F . dS under a double integral, F . dr anywhere.
  const ii = t.lastIndexOf('\\iint');
  if (ii >= 0) t = t.slice(0, ii) + t.slice(ii).replace(/(\\cdot\s*)dS\b/g, '$1d\\mathbf{S}');
  t = t.replace(/(\\cdot\s*)d\s?r\b/g, '$1d\\mathbf{r}');
  // n and T dotted with the field, or multiplying the scalar element: "dS = n dS".
  t = t.replace(/(F\s*\\cdot\s*)(\\hat\{n\}|n\b|T\b)/g, (m, a, v) => `${a}${v === '\\hat{n}' ? '\\hat{\\mathbf{n}}' : `\\mathbf{${v}}`}`);
  if (/d\\mathbf\{S\}/.test(t)) t = t.replace(/(^|[^a-zA-Z\\_^{])n(\s*\\,\s*d\s?s\b)/gi, (m, a, b) => `${a}\\mathbf{n}${b.replace(/d\s?s$/i, 'dS')}`);
  // The field itself, wherever one of the shapes above shows it is a vector.
  t = t.replace(/(\\operatorname\{(?:div|curl)\}\s*|\\nabla\s*(?:\\cdot|\\times)\s*)F(?![a-zA-Z_(^'])/g, '$1\\mathbf{F}');
  t = t.replace(/(^|[^a-zA-Z\\_^{])F(\s*\\cdot\s*(?:d\\mathbf|\\mathbf|\\hat\{\\mathbf))/g, '$1\\mathbf{F}$2');
  t = t.replace(/(^|[^a-zA-Z\\_^{])f(\s*\\cdot\s*d\\mathbf)/g, (m, a, b, at, whole) => (/\\nabla\s*$/.test(whole.slice(0, at + a.length)) ? m : `${a}\\mathbf{F}${b}`));
  t = t.replace(/^(\s*)F(\s*=\s*(?:\\nabla\s*f\b|\\langle|[^=]*\b[ijk]\b\s*(?:[+\-]|$)|[^=\\]*[a-z0-9})]i\s*[+\-][^=\\]*j\b))/, '$1\\mathbf{F}$2');
  return t;
}

// Limit definitions (Ben's class, 18 Dec 2026: "we want an M such that f of M is within
// 0.1 units of 3", "for every positive number M there is a corresponding N such that"):
// the bound is a capital M (and N) on the board. Needs limit talk nearby AND a
// definition cue in the letter's own sentence; once M is on screen it stays capital
// while the limit talk goes on. A letter inside a product (y = mx + b) is left alone.
const LIMIT_TALK = /\b(limits?|epsilon|infinity|approach(?:es|ing)?|within)\b/i;
const SEQUENCE_TALK = /\b(sequences?|series|terms?|a sub n|nth|partial sums?)\b/i;
const boundCue = (l) => new RegExp(`\\b(?:an?|every|any|some|each|number|choice of|corresponding|let|find|pick|choose)\\s+(?:(?:positive|real|big|large|whole|natural)\\s+)?(?:number\\s+)?${l}\\b[^.?!]{0,60}\\b(?:such that|so that|there (?:is|exists)|corresponding)\\b|\\b(?:such that|so that|for (?:every|any|each|all)|there (?:is|exists)|corresponding|choice of|given an?|we want an?|find an?)\\b[^.?!]{0,40}\\b${l}\\b`, 'i');
const lone = (L) => new RegExp(`(?<![a-zA-Z\\\\])(?<![\\^_]\\{)${L}(?![a-zA-Z_^{(])`);
export function boundCapitals(latex, text = '', pastTexts = [], pastLatex = [], shownBefore = [], bound = null) {
  if (!/(?<![a-zA-Z\\])[mn](?![a-zA-Z])/.test(latex)) return latex;
  const talk = `${pastTexts.join(' ')} ${text}`;
  const limitTalk = LIMIT_TALK.test(talk);
  let out = latex;
  for (const l of ['m', 'n']) {
    if (l === 'n' && SEQUENCE_TALK.test(talk)) continue;
    const L = l.toUpperCase();
    // Already written as a capital earlier in this lecture: it stays one.
    const shown = [...pastLatex, ...shownBefore].some((x) => lone(L).test(x));
    // `bound`: letters this stretch of the lecture has settled as capitals, also by LATER lines
    // (the pipeline goes back over earlier lines with it).
    const settled = Boolean(bound && bound.has(L));
    const strong = new RegExp(`\\ban?\\s+${l}\\s*,?\\s+(?:such that|so that)\\b`, 'i').test(text);
    // "given epsilon greater than 0 we pick M": the bound chosen for an epsilon.
    const forEpsilon = new RegExp(`\\bepsilon\\b[^.?!]{0,60}\\b(?:pick|choose|find|need|want|get)\\s+(?:an?\\s+)?${l}\\b`, 'i').test(text);
    const cue = strong || forEpsilon || (limitTalk && boundCue(l).test(text));
    if (!(shown || settled || cue)) continue;
    if (cue && bound && lone(l).test(out)) bound.add(L);
    out = out.replace(new RegExp(lone(l).source, 'g'), L);
  }
  return out;
}

export function applyCapitals(segments, text, { pastTexts = [], pastLatex = [], memo = null, shownBefore = [], bound = null } = {}) {
  const ctx = capitalContext(text, pastTexts, pastLatex);
  ctx.memo = memo || new Map();
  ctx.memoNext = new Map(); // what this version shows; kept for the next version
  const maths = segments.filter((x) => x.type === 'math');
  if (!maths.length) return segments;
  // Signals from the line's other formulas count too ("PV = nRT so n = PV/RT").
  const lineSig = { la: 0, sci: 0, prob: 0, set: 0, geo: 0 };
  for (const m of maths) { const f = formulaSignals(m.latex); for (const k of Object.keys(f)) lineSig[k] += Math.min(2, f[k]); }
  const vcTalk = `${pastTexts.slice(-3).join(' ')} ${text}`;
  const shownHere = [];
  const out = segments.map((x) => {
    if (x.type !== 'math') return x;
    const own = formulaSignals(x.latex);
    const others = {};
    for (const k of Object.keys(lineSig)) others[k] = lineSig[k] - Math.min(2, own[k]);
    const latex = boundCapitals(vectorCalculusCapitals(decide(x.latex, ctx, others), vcTalk), text, pastTexts, [...pastLatex, ...shownHere], shownBefore, bound);
    shownHere.push(latex);
    return latex === x.latex ? x : { ...x, latex };
  });
  if (memo) for (const [l, d] of ctx.memoNext) if (!memo.has(l)) memo.set(l, d);
  return out;
}
