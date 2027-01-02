// Hearing with context: repair misheard math words without a rule per word.
//
// Chrome's speech service writes what it hears as everyday English, so
// "x raised to the n" can arrive as "X-rays to the n" and "sine" as "sign".
// A person fixes this without thinking: "rays" sits between x and "to the n",
// nothing about rays makes sense there, and "raised" sounds the same. This file
// does that:
//
//  1. Convert the line. Find ordinary words next to math that the converter
//     could not use (not little words like "is", "so", "the").
//  2. For each, list math words that SOUND alike (consonant sounds within one
//     step: rays/raised, sign/sine, cute/cubed, stigma/sigma).
//  3. Convert the line again with each candidate and keep one only if the
//     formula comes out clearly more complete: the odd word disappears into a
//     formula together with its neighbours. Recent lines break ties and lower
//     the bar (after "sine" and "cosine", "co-sign" is almost surely cosine).
//
// "Sign your name" and "apple pie" are left alone because swapping the word in
// does not produce a formula there. Pure functions; the caller passes
// convert(text) -> segments. Cases: tools/stress/mishear.json.

// Math words the converter understands, as spoken. Letters use their names.
const TARGETS = [
  'sine', 'cosine', 'tangent', 'secant', 'cosecant', 'cotangent', 'arctangent', 'arcsine',
  'squared', 'cubed', 'raised', 'root', 'power', 'over', 'sub', 'plus', 'minus', 'times', 'equals', 'divided',
  'pi', 'theta', 'rho', 'mu', 'phi', 'sigma', 'lambda', 'delta', 'epsilon', 'alpha', 'beta', 'gamma', 'omega', 'tau',
  'ln', 'log', 'integral', 'derivative', 'limit', 'infinity', 'sum', 'prime', 'factorial', 'negative', 'absolute',
  'dx', 'dy', 'dt', 'n', 'm', 'k',
];
// How a target sounds when its spelling does not show it.
const SOUNDS_LIKE = { ln: 'ellen', dx: 'deeex', dy: 'deewhy', dt: 'deetee', n: 'en', m: 'em', k: 'kay', pi: 'pie', rho: 'row', mu: 'mew', phi: 'fie', tau: 'tow', theta: 'thayta', sine: 'sign', cosine: 'cosign', raised: 'rayzd', squared: 'skwaird', cubed: 'kyoobd', integral: 'intigral', sub: 'sub' };

const NUMBER_SOUNDS = { to: '2', too: '2', toe: '2', for: '4', fore: '4', ate: '8', won: '1', tree: '3', sex: '6', tin: '10', hero: '0' };

// Little words that are never repaired here (too common next to math).
const KEEP = new Set(('height width length depth radius a an the is are was were be been am it its this that these those there here so and or but if then than as at by for from in into of on to with we you i he she they them us our your my me do does did have has had get gets got can could will would should may might must not no yes just also now well okay ok all any some each every one two three four five six seven eight nine ten zero what which who when where why how because since while about up down out off very more most less same other both such let say says said see means mean gives give given like call called take takes make makes write right left know think want need going go goes come becomes become over under between plus minus times equals equal squared cubed').split(' '));

// Words that are already math to the converter: never suspects.
const KNOWN = new Set([...TARGETS, ...'cos sin tan sec csc cot square cube natural point percent degrees degree quantity parenthesis paren open close bracket matrix vector determinant transpose inverse dot cross mod choose given union intersect subset element probability mean variance deviation function variable constant fraction numerator denominator exponent base radius area volume zero'.split(' '),
  // all-areas vocabulary (grammar v1.23, docs/all-math-map.md): words that carry the notation, never mishearings
  ...'onto under residue projection isomorphic homeomorphic subgroup normal converges divides complement cardinality conjugate supremum infimum ceiling floor reciprocal interval image preimage negation implies modulus symmetric cyclic dihedral transform'.split(' '),
  // what is done to a formula ("multiply by 3 and add 1" was drawn as 3n_1: "and add" sounds like n)
  ...'add adds adding added subtract subtracts multiply multiplies divide divides'.split(' '),
  // physics quantity subscripts and names (src/converters/physics.js): F net, R equivalent, Q enclosed, v escape, the emf
  ...'net average avg enclosed enc equivalent initial final escape esc beat gravity cold hot rms emf maximum max minimum min hat bar direction commutator naught'.split(' '),
  // chemistry vocabulary (src/converters/chemistry.js): words that carry the notation
  ...'per our your joule joules kilojoule kilojoules kelvin liter liters litre litres coulomb coulombs volt volts gram grams torr rate law half life naught nought cell cathode anode concentration equilibrium aqueous solid liquid gas molar molarity hydronium hydroxide ion ions yields produces arrow reaction reactants products sys surr univ rxn rev reversible universe system surroundings formation standard partial pressure total activation electrons electron moles mole initial original kelvin atm sodium chloride zinc copper iron silver calcium lithium magnesium aluminum potassium carbon nitrogen oxygen hydrogen uranium base acid poh pka pkb pkw orbital orbitals octahedral'.split(' ')]);

// Rough sound of a word: consonant skeleton, with a mark for a leading vowel.
// (Both sound functions are asked the same words again on every tentative
// result, so their answers are remembered: same answers, a fraction of the time.)
const KEY_MEMO = new Map();
// Words that make a sentence geometry, where "line" is the noun.
const GEOMETRY_TALK = /\b(parallel|perpendicular|intersects?|intersecting|segments?|rays?|angles?|triangles?|congruent|bisects?|bisector|collinear|transversal|midpoint|vertex|vertices)\b/i;

export function soundKey(word) {
  const asked = String(word);
  let key = KEY_MEMO.get(asked);
  if (key === undefined) {
    key = soundKeyOf(asked);
    if (KEY_MEMO.size > 20000) KEY_MEMO.clear();
    KEY_MEMO.set(asked, key);
  }
  return key;
}
function soundKeyOf(word) {
  let w = String(word).toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return '';
  w = w.replace(/^kn/, 'n').replace(/^wr/, 'r').replace(/^ps/, 's').replace(/gn/g, 'n').replace(/mb$/, 'm').replace(/ght/g, 't').replace(/gh/g, '')
    .replace(/ph/g, 'f').replace(/th/g, '0').replace(/sh|ch/g, 'x').replace(/ck/g, 'k').replace(/qu/g, 'kw').replace(/x/g, 'ks')
    .replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k').replace(/z/g, 's').replace(/dg/g, 'j').replace(/([a-z])\1+/g, '$1');
  const lead = /^[aeiou]/.test(w) ? 'A' : '';
  // w and y are consonants only at the start of a syllable ("why", "you"), vowels after one ("row", "ray").
  w = w.replace(/(?<=[aeiou])[wy]/g, '').replace(/[aeiou]/g, '').replace(/h/g, '');
  return lead + w.replace(/([a-z0])\1+/g, '$1');
}

const NEAR = ['dt0', 'bp', 'sz', 'kg', 'fv', 'mn', 'lr'];
const near = (a, b) => NEAR.some((g) => g.includes(a) && g.includes(b));
// Edit distance on sound keys; similar sounds (d/t/th, b/p, ...) cost half.
const DIST_MEMO = new Map();
export function soundDistance(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return soundDistanceOf(a, b);
  const asked = `${a}|${b}`;
  let d = DIST_MEMO.get(asked);
  if (d === undefined) {
    d = soundDistanceOf(a, b);
    if (DIST_MEMO.size > 50000) DIST_MEMO.clear();
    DIST_MEMO.set(asked, d);
  }
  return d;
}
function soundDistanceOf(a, b) {
  const m = a.length, n = b.length;
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) {
    const sub = a[i - 1] === b[j - 1] ? 0 : near(a[i - 1], b[j - 1]) ? 0.5 : 1;
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + sub);
  }
  // A missing final d/t ("rays" for "raised", "square" for "squared") is the commonest slip: half cost.
  const tail = (x, y) => y.length === x.length + 1 && y.startsWith(x) && /[dt]$/.test(y);
  return tail(a, b) || tail(b, a) ? Math.min(d[m][n], 0.5) : d[m][n];
}

const TARGET_KEYS = TARGETS.map((t) => ({ word: t, key: soundKey(SOUNDS_LIKE[t] || t), key2: soundKey(t) }));

// Math words that sound like `heard` (one or more words run together), nearest first.
export function soundAlikes(heard, max = 4) {
  const key = soundKey(heard);
  if (!key) return [];
  const out = [];
  for (const t of TARGET_KEYS) {
    if (t.word === heard.toLowerCase()) continue;
    let dist = Math.min(soundDistance(key, t.key), soundDistance(key, t.key2));
    // a final "er" / "ar" / "or" is often an "a" that was heard with an r ("theater" theta, "delter" delta, "sigmar" sigma)
    if (dist > 0 && key.length >= 3 && /[aeiou]r$/i.test(heard) && /[a]$/.test(t.word)) dist = Math.min(dist, 0.25 + soundDistance(key.slice(0, -1), t.key2));
    const longest = Math.max(key.length, t.key.length);
    // Short sounds must match exactly; longer ones may differ by one step.
    const limit = longest <= 2 ? 0 : longest <= 3 ? 0.5 : longest <= 5 ? 1 : 1.5;
    if (dist <= limit) out.push({ word: t.word, dist });
  }
  return out.sort((a, b) => a.dist - b.dist).slice(0, max);
}

// How complete the captions' math is for a line: words inside formulas count
// for it, separate formulas and leftover words between formulas count against.
export function quality(segments) {
  const math = segments.filter((s) => s.type === 'math');
  if (!math.length) return { score: 0, mathWords: 0, pieces: 0 };
  const first = segments.findIndex((s) => s.type === 'math'), last = segments.length - 1 - [...segments].reverse().findIndex((s) => s.type === 'math');
  let mathWords = 0, between = 0;
  segments.forEach((s, i) => {
    const words = (s.type === 'math' ? String(s.spoken || s.latex) : s.text).trim().split(/\s+/).filter(Boolean).length;
    if (s.type === 'math') mathWords += words;
    else if (i > first && i < last) between += words;
  });
  return { score: mathWords - 1.5 * math.length - between, mathWords, pieces: math.length };
}

// Does the candidate sit in its formula the way that kind of math word must?
// A function needs something after it, "squared" something before it, a Greek
// letter or a letter needs math on a side, and the formula must not start or
// end on a loose operator ("- sin", "+ in x = 2").
const FUNCTIONS = new Set('sine cosine tangent secant cosecant cotangent arctangent arcsine ln log integral derivative limit sum absolute negative'.split(' '));
const AFTER_SOMETHING = new Set('squared cubed raised power prime factorial sub over plus minus times equals divided'.split(' '));
const MATH_WORD = /^([a-z]|\d+(\.\d+)?|pi|theta|rho|mu|phi|sigma|lambda|delta|epsilon|alpha|beta|gamma|omega|tau|squared|cubed|sine|cosine|tangent|secant|ln|log|root|infinity|zero|one|two|three|four|five|six|seven|eight|nine|ten)$/i;
const GREEK_WORD = /^(theta|rho|mu|phi|sigma|lambda|delta|epsilon|alpha|beta|gamma|omega|tau)$/i;
function fits(word, spoken, latex) {
  const i = spoken.findIndex((w) => w.toLowerCase() === word);
  if (i < 0 || spoken.length < 3) return false;
  // The words must have made real structure (a power, a function, a fraction ...), not one bare symbol.
  if (!/[\^_=+\-\\(]/.test(latex)) return false;
  if (/^\s*(\+|-|=|\\in\b|\\cdot|\\times)/.test(latex) || /(\+|-|=|\\in|\\cdot|\\times)\s*$/.test(latex) || /[+\-=]\s*\\in\b/.test(latex)) return false;
  const before = spoken[i - 1] || '', after = spoken[i + 1] || '', after2 = spoken[i + 2] || '';
  const m = (w) => MATH_WORD.test(w);
  if (FUNCTIONS.has(word)) return m(after) || (/^(of|squared|cubed|from|as)$/i.test(after) && !!after2);
  if (AFTER_SOMETHING.has(word)) return m(before) && (word === 'squared' || word === 'cubed' || word === 'prime' || word === 'factorial' || !!after);
  const toThe = /^the$/i.test(before) && /^to$/i.test(spoken[i - 2] || '');
  // "for all epsilon greater than 0", "there exists a delta bigger than zero", "cosine theta" at the end
  if (GREEK_WORD.test(word)) {
    const rel = /^(greater|less|bigger|smaller|larger|is|equals|goes|approaches|tends|at|not)$/i.test(after) && !!after2;
    const lead = i === 0 || /^(all|every|any|each|some|exists|exist|a|an|is|given|sine|cosine|tangent|secant|cos|sin|tan|i|of|times)$/i.test(before) || m(before);
    if (rel && lead) return true;
    if (i === spoken.length - 1 && /^(sine|cosine|tangent|secant|cos|sin|tan|i)$/i.test(before)) return true;
  }
  return (m(before) || toThe || /^(of|times|plus|minus|over|equals|to|root)$/i.test(before)) && (i === spoken.length - 1 || m(after) || (toThe && /^power$/i.test(after)) || /^(squared|cubed|over|plus|minus|times|equals|sub|to|prime)$/i.test(after))
    || (i === 0 && /^(squared|cubed|over|plus|minus|times|equals|sub|prime)$/i.test(after));
}

const ANGLE_TALK = /\b(sine|cosine|tangent|secant|sin|cos|tan|angles?|radians?|degrees|polar|rotat\w*)\b/i;
const wordsOf = (t) => String(t).trim().split(/\s+/).filter(Boolean);

/**
 * Repair misheard math words in `text`. convert(text) -> segments (the same
 * conversion the caption will use). Returns { text, repairs: [{from, to}] }.
 */
export function hearWithContext(text, { convert, contextText = '', maxTries = 40, tried = null } = {}) {
  let current = String(text);
  let segs = convert(current);
  let base = quality(segs);
  const repairs = [];
  let tries = 0;
  const context = ` ${contextText.toLowerCase()} `;
  // No formula anywhere in the line: nothing says a word here should be math.
  if (!base.pieces) return { text, repairs };
  for (let round = 0; round < 3; round++) {
    // Every ordinary word in a line that has some math in it is a suspect:
    // words left outside formulas ("x rays to the n") and odd words inside
    // them ("1 over ate", "mew equals 5"). Runs of 2-3 words too ("in a girl").
    const lineWords = wordsOf(current);
    // chemical formulas as Chrome writes them ("NaOH", "HCl", "KMnO") are not misheard words
    const odd = (w) => /^[a-z]{3,}$/i.test(w) && !/^zq/.test(w) && !KEEP.has(w.toLowerCase()) && !KNOWN.has(w.toLowerCase()) && !/^(?:[A-Z][a-z]?){2,}$/.test(w);
    const suspects = [];
    lineWords.forEach((w, i) => {
      // "the line y equals m x plus b", "the tangent line": the noun, not ln.
      // "line a b is parallel to line c d", "draw line a b": the line through two points, in a
      // sentence that is plainly geometry. ("line a b equals line a plus line b" stays a suspect: ln.)
      const nounLine = (k) => /^lines?$/i.test(lineWords[k] || '') && (/^(the|a|this|that|tangent|straight|secant|normal|number|horizontal|vertical|each|every|same|dotted|red|blue|draw|drawing|through|extend|segment)$/i.test(lineWords[k - 1] || '')
        || /^segments?$/i.test(lineWords[k + 1] || '') || GEOMETRY_TALK.test(lineWords.join(' ')));
      if (odd(w) && !nounLine(i)) suspects.push(w);
      for (const n of [2, 3]) {
        const run = lineWords.slice(i, i + n);
        if (run.length === n && !run.some((_, j) => nounLine(i + j)) && run.some(odd) && run.every((x) => /^[a-z]+$/i.test(x) && !KNOWN.has(x.toLowerCase())) && run.join('').length <= 12) suspects.push(run.join(' '));
      }
    });
    // Little words that sound like numbers, right after "over", "to the", "times" ...: "pi over to".
    lineWords.forEach((w, i) => {
      if (NUMBER_SOUNDS[w.toLowerCase()] && /^(over|the|times|plus|minus|equals|by|of)$/i.test(lineWords[i - 1] || '') && !(/^of$/i.test(lineWords[i - 1]) && /^(to|for)$/i.test(w))) suspects.push(`#${i}`);
    });
    let best = null;
    for (const heard of [...new Set(suspects)]) {
      // Already tried with these same neighbours and nothing fit: skip (the
      // caller keeps `tried` across the interim results of one line).
      const at = heard[0] === '#' ? Number(heard.slice(1)) : lineWords.findIndex((w, i) => lineWords.slice(i, i + wordsOf(heard).length).join(' ') === heard);
      const key = `${lineWords.slice(Math.max(0, at - 2), at + wordsOf(heard).length + 2).join(' ')}|${heard}|${at < 2}|${lineWords.length - at}`.replace(/\|\d+$/, (m) => (Number(m.slice(1)) > 4 ? '|far' : m));
      if (tried && tried.has(key)) continue;
      if (tried) tried.add(key);
      if (heard[0] === '#') {
        const i = Number(heard.slice(1)), num = NUMBER_SOUNDS[lineWords[i].toLowerCase()];
        const tryText = lineWords.map((w, k) => (k === i ? num : w)).join(' ');
        const trySegs = convert(tryText), q = quality(trySegs);
        const home = trySegs.find((s) => s.type === 'math' && new RegExp(`(^|\\s)${num}(\\s|$)`).test(String(s.spoken || '')));
        if (home && fits(num, wordsOf(home.spoken), home.latex) && q.pieces <= Math.max(1, base.pieces) && q.score > base.score && (!best || q.score - base.score + 1 > best.gain)) {
          // A digit that sounds exactly like the word beats a Greek letter that nearly does ("all over too" is 2, not tau).
          best = { gain: q.score - base.score + 1, heard: lineWords[i], cand: { word: num, dist: 0 }, tryText, trySegs, q };
        }
        continue;
      }
      // "decks" is dx only where calculus is being said; elsewhere it is the letter.
      const calculus = /\b(integral|integrate|antiderivative|derivative|differential|d[xyt])\b/i.test(`${current} ${contextText}`) && !/respect to\s+\S+\s*$/i.test(current.slice(0, current.toLowerCase().indexOf(heard.toLowerCase()) + heard.length));
      const cands = soundAlikes(heard.replace(/\s+/g, '')).map((c) => (/^d[xyt]$/.test(c.word) && !calculus ? { word: c.word[1], dist: c.dist } : c));
      for (const cand of cands) {
        if (++tries > maxTries) break;
        const re = new RegExp(`(^|\\s)${heard.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=\\s|$)`, 'i');
        if (!re.test(current)) continue;
        const tryText = current.replace(re, `$1${cand.word}`);
        const trySegs = convert(tryText);
        const q = quality(trySegs);
        // The candidate must end up inside a formula with company, not alone,
        // and the line's math must grow without breaking into more pieces.
        const home = trySegs.find((s) => s.type === 'math' && new RegExp(`(^|\\s)${cand.word}(\\s|$)`, 'i').test(String(s.spoken || '')));
        if (!home || !fits(cand.word, wordsOf(home.spoken), home.latex)) continue;
        // A function that only nearly sounds right needs "of" after it or to have
        // been said recently ("something like pi y squared" is not log).
        // Two or three everyday words run together ("our choice of M" is not
        // arcsine of m) need the function to have been said recently when it is a short sound.
        if (cand.dist > 0 && FUNCTIONS.has(cand.word) && !context.includes(` ${cand.word} `)
          && ((wordsOf(heard).length > 1 && soundKey(cand.word).length <= 5) || !new RegExp(`(^|\\s)${cand.word}\\s+of\\s`, 'i').test(tryText))) continue;
        // "the weight is m g", "the tower is 50 meters tall": an article and its noun are not a
        // Greek letter ("theta") unless that letter is already in the lecture or an angle is being
        // talked about (sine, cosine, angle ...).
        // The same for the noun alone after its article: "the row is 3 0 1" is a row, not rho.
        const wordBefore = (re.exec(current) ? current.slice(0, re.exec(current).index).trim().split(/\s+/).pop() : '') || '';
        // ("there exists a delter greater than 0" is delta: "a" in a sentence that is choosing a number.)
        const choosing = /\b(exists?|for all|for every|for any|given|choose|chosen|pick|find)\b/i.test(current);
        const article = /^(the|a|an)\s+[a-z]+$/i.test(heard) ? heard.split(/\s+/)[0] : (/^[a-z]+$/i.test(heard) && /^(the|a|an|this|that)$/i.test(wordBefore) ? wordBefore : '');
        // Only where the noun phrase starts the statement ("the weight is ..."). After an operator or a
        // function ("x plus the wait", "cosine of the data") the words are inside the formula.
        const lead = /^(the|a|an)\s+[a-z]+$/i.test(heard) ? wordBefore : (current.slice(0, re.exec(current).index).trim().split(/\s+/).slice(-2, -1)[0] || '');
        const insideMath = MATH_WORD.test(lead) || /^(of|plus|minus|times|over|equals|by|to|cos|sin|tan)$/i.test(lead);
        const articleNoun = !!article && !insideMath && !(/^an?$/i.test(article) && choosing);
        if (GREEK_WORD.test(cand.word) && articleNoun && !context.includes(` ${cand.word} `) && !ANGLE_TALK.test(`${current} ${contextText}`)) continue;
        if (q.pieces > Math.max(1, base.pieces) || q.score <= base.score) continue;
        // Said recently: more likely.
        const seen = context.includes(` ${cand.word} `) ? 0.75 : 0;
        const gain = q.score - base.score + seen - cand.dist;
        if (gain > 0 && (!best || gain > best.gain)) best = { gain, heard, cand, tryText, trySegs, q };
      }
    }
    if (!best) break;
    repairs.push({ from: best.heard, to: best.cand.word });
    current = best.tryText; segs = best.trySegs; base = best.q;
  }
  return { text: current, repairs };
}
