// A speaker correcting themselves (Ben, 18 Dec 2026: "if someone says something
// wrong it doesn't realize they correct themself").
//
// "x squared, sorry, x cubed" has three parts: what was said wrong, a cue
// ("sorry", "I mean", "no wait", "or rather", "scratch that"), and the repair.
// A reader of the board only ever sees the repair, so the caption should too.
// This file works on the words, before the converter:
//
//  1. CUE: find a cue with math on both sides.
//  2. How far back does the repair reach? Look in the few words before the cue
//     for where the repair starts over:
//       - the same word again        "2x plus 3, sorry, 2x minus 3"  (retrace)
//       - the same kind of word      "sine x, no wait, cosine x"     (function for function,
//                                    number for number, plus for minus, squared for cubed)
//     and drop everything from there up to and including the cue.
//  3. RESTART without a cue: the same words twice in a row with a comma or
//     "uh" between them ("x squared plus, uh, x squared plus 2x"), or ending
//     in "equals" ("f of x equals f of x equals x squared").
//
// Nothing is dropped when the words around a cue are not math ("I'm sorry,
// could you repeat the question"), or when no starting point is found.
// Cases: tools/corrections.mjs.

const CUES = [
  'now or sorry', 'or sorry', 'oh sorry', 'or i should say', 'or i mean',
  'i am sorry', "i'm sorry", 'i’m sorry', 'im sorry', 'sorry about that', 'sorry', 'excuse me', 'pardon me',
  'i mean', 'i meant', 'i meant to say', 'i should say', 'i should have said', 'that should be', 'it should be', 'that should say', 'make that',
  'no wait', 'oh wait', 'wait no', 'wait', 'no no', 'no sorry', 'oops', 'whoops', 'my bad', 'my mistake',
  'or rather', 'rather', 'scratch that', 'strike that', 'correction', 'not that', 'no', 'actually', 'well actually',
].sort((a, b) => b.split(' ').length - a.split(' ').length);
// Cues that are also everyday words: they need the repair to retrace.
const WEAK = new Set(['no', 'actually', 'wait', 'rather', 'well actually']);
const FILLER = /^(uh+|um+|er+|erm+|ah+|hmm+|mm+|like|so|well|oh|okay|ok)$/;

const FN = new Set('sine cosine tangent secant cosecant cotangent sin cos tan sec csc cot ln log arcsine arccosine arctangent sinh cosh tanh'.split(' '));
const OP = new Set('plus minus times'.split(' '));
const POW = new Set('squared cubed'.split(' '));
const REL = new Set('equals equal'.split(' '));
const GREEK = new Set('pi theta phi rho mu sigma lambda alpha beta gamma delta epsilon omega tau'.split(' '));
const NUMWORD = new Set('zero one two three four five six seven eight nine ten eleven twelve twenty thirty forty fifty hundred half third infinity'.split(' '));
const SMALL = new Set('to than or gives paren'.split(' '));
const MATHY = new Set('of over the to from as goes approaches is by negative positive prime sub root square cube power dx dy dt du dz d integral derivative limit sum x'.split(' '));

const MATHWORD = new Set('determinant det partial absolute probability gcd lcm quantity parenthesis paren logarithm natural raised equals transpose inverse factorial choose given bar hat dot cross gradient divergence curl mean variance matrix vector'.split(' '));
const clean = (w) => w.toLowerCase().replace(/^[^a-z0-9’'+\-.]+|[^a-z0-9’']+$/g, '');
const isNum = (w) => /^-?\d+(\.\d+)?$/.test(w) || NUMWORD.has(w);
const isLetter = (w) => /^[a-z]$/.test(w) && w !== 'a' && w !== 'i';
const isTerm = (w) => isNum(w) || isLetter(w) || /^\d+[a-z]$/.test(w) || GREEK.has(w);
function kind(w) {
  if (FN.has(w)) return 'fn';
  if (OP.has(w)) return 'op';
  if (POW.has(w)) return 'pow';
  if (REL.has(w)) return 'rel';
  if (isNum(w)) return 'num';
  if (isTerm(w)) return 'term';
  return '';
}
const mathy = (w) => !!kind(w) || MATHY.has(w);

const CMPW = new Set('less greater bigger smaller larger'.split(' '));
// A comparison, whole or cut short, then a clear cue, then a whole comparison.
const CMP = '(?:less|greater|bigger|smaller|larger|more|fewer)';
const RELFIX = new RegExp(
  '\\b((?:is|are|was) )?((?:strictly |not )?(?:' + CMP + '(?: than)?(?: or equal to)?|equal(?: to)?|equals)),? '
  + '(' + CUES.filter((c) => !WEAK.has(c)).map((c) => c.replace(/[’']/g, '[’\']')).join('|') + '),? '
  + '(?=((?:is|are|was) )?(?:strictly |not )?(?:' + CMP + ' than|equal to|equals)\\b)', 'gi');

// The cue starting at word i, as a count of words (0: none).
function cueAt(lower, i) {
  for (const cue of CUES) {
    const parts = cue.split(' ');
    if (parts.every((p, k) => lower[i + k] === p)) return parts.length;
  }
  return 0;
}

/**
 * Drop what a speaker took back. Returns the text unchanged when there is no
 * correction in it.
 * @returns {{ text: string, corrections: { dropped: string, cue: string }[] }}
 */
export function applySelfCorrections(text) {
  let words = String(text).split(/\s+/).filter(Boolean);
  const corrections = [];
  if (words.length < 3) return { text: String(text), corrections };

  // ---- 0: a comparison taken back ("x is less than, sorry, greater than 5", "is less, sorry, is equal to") ----
  {
    const joined = words.join(' ');
    const fixed = joined.replace(RELFIX, (m, verb, _old, cue, verb2) => {
      corrections.push({ dropped: m.trim(), cue: cue.toLowerCase() });
      return verb2 ? '' : (verb || '');
    });
    if (fixed !== joined) words = fixed.split(/\s+/).filter(Boolean);
  }

  // ---- 1 and 2: cue + repair ----
  for (let guard = 0; guard < 6; guard++) {
    const lower = words.map(clean);
    let done = false;
    for (let i = 1; i < words.length - 1 && !done; i++) {
      const n = cueAt(lower, i);
      if (!n) continue;
      const cue = lower.slice(i, i + n).join(' ');
      // The repair: what follows the cue (fillers skipped).
      let r = i + n;
      while (r < words.length && FILLER.test(lower[r])) r++;
      if (r >= words.length) continue;
      const first = lower[r];
      const next = lower[r + 1] || '';
      // The repair may start over at a small word said just before the cue ("is equal to 50, no wait, to 49",
      // "greater than 1, sorry, than 0", "plus or plus, I mean, or minus", "gives 21, I mean, gives 20").
      let bb = i - 1; while (bb >= 0 && FILLER.test(lower[bb])) bb--;
      const small = SMALL.has(first) && (mathy(next) || next === 'a') && lower.slice(Math.max(0, bb - 3), bb + 1).includes(first);
      // "a" and "i" are letters when an operator follows ("a plus, I mean, a minus b").
      const letterAI = (first === 'a' || first === 'i') && (OP.has(next) || POW.has(next) || REL.has(next) || FN.has(next) || next === 'over' || next === 'sub' || next === 'to');
      // "the derivative of y prime, or sorry, the derivative of y": the same "the <math noun>" again.
      const theNoun = first === 'the' && /^(derivative|integral|limit|sum|product|square|cube|log|logarithm|natural|absolute|determinant|inverse|transpose|gradient|partial|second|antiderivative)$/.test(next) && lower.slice(Math.max(0, bb - 7), bb + 1).includes(next);
      // "a x squared plus b x, I mean, a x squared minus b x": the letter a, said again with the same word after it.
      const aAgain = (first === 'a' || first === 'i') && mathy(next) && lower.slice(Math.max(0, bb - 7), bb).some((w, q, arr) => w === first && arr[q + 1] === next);
      if (!small && !letterAI && !theNoun && !aAgain && (!mathy(first) || first === 'the' || first === 'to' || first === 'as' && !mathy(next))) continue;
      // "x squared, sorry, x cubed": what came before the cue must be math too.
      let b = i - 1;
      while (b >= 0 && FILLER.test(lower[b])) b--;
      if (b < 0 || !(mathy(lower[b]) || lower[b] === 'than' && CMPW.has(lower[b - 1]))) continue;
      // "... y is 2. So excuse me, x is ...": a new sentence that opens with small talk is not a repair.
      if (b !== i - 1 && /[.?!]$/.test(words[b])) continue;
      // Where does the repair start over? Nearest first, at most 8 words back,
      // never across a sentence end.
      let from = -1;
      const k = kind(first);
      // A power, an operator or a function name said right after one of its own kind replaces it
      // ("y cubed, I mean, squared", "b squared plus, sorry, minus 4ac"): look no further back.
      if ((k === 'pow' || k === 'op') && kind(lower[b]) === k) from = b;
      for (let j = b, found = from >= 0; !found && j >= Math.max(0, b - 7); j--) {
        if (/[.?!]$/.test(words[j]) && j !== b) break;
        if (lower[j] === first) {
          // The repair may start over further back than the nearest same word
          // ("x squared plus 2x, sorry, x squared plus 3x"): where more of its words are said again, start there.
          const same = lower[j + 1] === next && j + 1 < i && !!k;
          if (from < 0) { from = j; if (same || !next || !k) found = true; } else if (same) { from = j; found = true; }
        }
        if (!mathy(lower[j]) && !SMALL.has(lower[j]) && !CMPW.has(lower[j]) && lower[j] !== 'a' && lower[j] !== 'i') break;
      }
      if (from < 0 && k && (!WEAK.has(cue) || ((k === 'op' || k === 'fn' || k === 'pow') && cue !== 'no'))) {
        // Same kind of word: a number for a number, cosine for sine, plus for minus.
        // A power word replaces the power before it ("x squared, I mean cubed").
        for (let j = b; j >= Math.max(0, b - 4); j--) {
          if (!mathy(lower[j])) break;
          const kj = kind(lower[j]);
          // A letter or number replaces only the one just said ("x plus y, I mean z", "y squared, I mean z squared").
          if ((k === 'term' || k === 'num') && j < b - (POW.has(lower[b]) ? 1 : 0)) break;
          if (kj === k) { from = j; break; }
        }
      }
      if (from < 0) continue;
      // A coefficient glued to the retraced letter ("2x ... sorry 2x") is one word and is already covered.
      corrections.push({ dropped: words.slice(from, i).join(' '), cue });
      words = [...words.slice(0, from), ...words.slice(r)];
      done = true;
    }
    if (!done) break;
  }

  // ---- 3: restarts without a cue ----
  for (let guard = 0; guard < 6; guard++) {
    const lower = words.map(clean);
    let done = false;
    for (let i = 0; i < words.length && !done; i++) {
      for (let n = Math.min(6, Math.floor((words.length - i) / 2)); n >= 2 && !done; n--) {
        // span A = words[i, i+n), then optional fillers, then A again
        let j = i + n, gap = false;
        if (/[,;]$/.test(words[j - 1])) gap = true;
        while (j < words.length && FILLER.test(lower[j]) && /^(uh+|um+|er+|erm+|ah+|hmm+|mm+)$/.test(lower[j])) { j++; gap = true; }
        if (j + n > words.length) continue;
        let same = true;
        for (let q = 0; q < n; q++) if (lower[i + q] !== lower[j + q] || !lower[i + q]) { same = false; break; }
        if (!same) continue;
        const span = lower.slice(i, i + n);
        // After a spoken "uh" the same words again are a restart whenever they are math words at all
        // ("7 to the uh 7 to the", "the determinant of uh the determinant of", "dy dx uh dy dx").
        const spokenGap = j > i + n;
        const mathWord = (w) => mathy(w) || MATHWORD.has(w) || /^d[a-z]$/.test(w) || /^[a-z]$/.test(w);
        if (!(spokenGap && span.some(mathWord) && span.filter((w) => mathWord(w) || w === 'value' || w === 'a').length >= n - 1)
          && !span.some((w) => (isTerm(w) && !isNum(w)) || FN.has(w))) continue;
        if (OP.has(span[0]) || span[0] === 'over') continue;
        const endsOnRel = REL.has(span[n - 1]) || span[n - 1] === 'is';
        if (!gap && !endsOnRel) continue;
        corrections.push({ dropped: words.slice(i, j).join(' '), cue: '' });
        words = [...words.slice(0, i), ...words.slice(j)];
        done = true;
      }
    }
    if (!done) break;
  }
  return corrections.length ? { text: words.join(' '), corrections } : { text: String(text), corrections };
}

/** Does a new piece of speech open with a correction of what came before? */
export function startsWithCorrection(text) {
  const lower = String(text).split(/\s+/).filter(Boolean).map(clean);
  let i = 0;
  while (i < lower.length && FILLER.test(lower[i])) i++;
  const n = cueAt(lower, i);
  if (!n || WEAK.has(lower.slice(i, i + n).join(' '))) return false;
  const next = lower[i + n] || '';
  // The cue alone ("no wait" ... "x cubed"): the repair is still to come.
  if (!next) return true;
  return mathy(next) && next !== 'the' && next !== 'to';
}

/** Does the line so far end on a correction cue, with the repair still to come? */
export function endsWithCorrectionCue(text) {
  const lower = String(text).split(/\s+/).filter(Boolean).map(clean);
  for (let n = 3; n >= 1; n--) {
    const i = lower.length - n;
    if (i < 1) continue;
    if (cueAt(lower, i) === n && !WEAK.has(lower.slice(i).join(' ')) && mathy(lower[i - 1])) return true;
  }
  return false;
}
