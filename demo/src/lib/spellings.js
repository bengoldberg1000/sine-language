// The right words, written the recognizer's way. Apple's speech recognizer (the iPhone app)
// glues letters into one word ("DDX of x squared", "the integral of SecXDX", "TLNT", "x sub1",
// "omegar", "Evector"), writes plurals as possessives ("the torque's equals") and glues digits
// said one by one ("One over 31 over 9" for 1 over 3, 1 over 9). Every rule here turns such a
// spelling back into the words that were said, and only where the reading is safe: the words
// themselves are never changed, so a sentence without these spellings comes through as it is.
// Runs first in normalizeTranscript (pipeline.js). Cases: tools/spellings.mjs.

const FUNC = 'arcsin|arccos|arctan|sinh|cosh|tanh|sin|cos|tan|sec|csc|cot|ln|log';
const DVAR = 'xyztruv';
// all capitals glued, or a function name with capitals glued after it: T LN T, Sec X DX, X DX
const GLUED = new RegExp(`^([A-Z]{0,2}?)(${FUNC})?([A-Z]{0,2}?)((?:D[${DVAR.toUpperCase()}]){0,3})$`, 'i');
const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
// capitals that are words or names, never glued letters
const NOT_GLUED = /^(COST|COSTS|SINK|TANK|LOGS|SECT|COTS|TANS|SINS|LNG|EDT|PDT|CDT|MDT|IDS|ADS|CDS|LEDS|TDS|SIN|COS|TAN|SEC|CSC|COT|LOG|LN)$/;

function unglue(word, text) {
  if (NOT_GLUED.test(word)) return null;
  // "DDX of ...": d dx
  let m = /^DD([XYZUVTRS])$/.exec(word);
  if (m) return `d d${m[1].toLowerCase()}`;
  if (!/^[A-Z]/.test(word) || !/[A-Z]/.test(word.slice(1))) return null; // needs a capital inside
  m = GLUED.exec(word);
  if (!m) return null;
  const [, pre, fn, mid, ds] = m;
  if (!fn && !ds) return null;
  if (fn && fn !== fn.toUpperCase() && !/^[A-Z][a-z]+$/.test(fn)) return null; // "LN" or "Sec", not "sEc"
  if (fn && !pre && !mid && !ds) return null;
  const diffs = ds ? ds.toLowerCase().match(/d./g) : [];
  if (!fn && diffs.length === 1) {
    // one differential with letters in front ("XDX"): only the same letter, or when an integral is being said
    const same = (pre + mid).length === 1 && (pre + mid).toLowerCase() === diffs[0][1];
    if (!same && !/\bintegra/i.test(text)) return null;
    if (!(pre + mid)) return null;
  }
  if (!fn && diffs.length >= 2) return null; // "yZDZDXDY": the grammar's own rule reads these
  return [...pre.toLowerCase(), fn ? fn.toLowerCase() : '', ...mid.toLowerCase(), ...diffs].filter(Boolean).join(' ');
}

export function recognizerSpellings(text) {
  let t = String(text || '');
  if (!t) return t;
  // "from one to 2.,": a full stop the recognizer left in front of a comma
  if (t.includes('.,')) t = t.replace(/(\w)\.,/g, '$1,');
  // "x sub1": the index glued to "sub"
  if (/\bsub\d/i.test(t)) t = t.replace(/\bsub(\d{1,2})\b/gi, 'sub $1');
  // glued capitals with a function name or a differential in them
  if (/[A-Z][A-Za-z]*[A-Z]/.test(t)) {
    t = t.replace(/\b[A-Z][A-Za-z]{2,7}\b/g, (w, at) => {
      if (/^DD[TRS]$/.test(w) && !/^ of\b/i.test(t.slice(at + w.length))) return w;
      return unglue(w, t) || w;
    });
  }
  // "E to the At", "e to the minus Kt": a capital with t or x glued on, in a power (the free recognizer)
  if (/\bto the (?:minus |negative )?[A-Z][tx]\b/.test(t)) t = t.replace(/\b(to the (?:minus |negative )?)([A-Z])([tx])\b/g, '$1$2 $3');
  // "R transposer": the next letter glued to "transpose" (not "transposed", "transposes")
  if (/\btranspose[a-ce-rt-z]\b/i.test(t)) t = t.replace(/\btranspose([a-ce-rt-z])\b/gi, 'transpose $1');
  // "FS equals negative KX": two capitals glued in front of "equals" are two letters (F sub s, K E), not a word;
  // not before X, Y, Z, T: "FX equals" is f of x (mishear.js)
  if (/\b[A-Z]{2} (?:equals|is equal to)\b/.test(t)) t = t.replace(/\b(?!(?:OK|PH|US|UK|TV|AM|PM|ID|IQ|AI|IT|IF|IS|SO|WE|HE|ME|MY|NO|OR|ON|AT|AS|AN|BE|BY|DO|GO|IN|OF|TO|UP)\b)([A-Z])([A-SU-W])(?= (?:equals|is equal to)\b)/g, '$1 $2');
  // "X equals 0x equals pi": a bound glued to the variable said again
  if (/\b[a-z] equals \S+[a-z] equals\b/i.test(t)) t = t.replace(/\b([a-z]) equals ((?:negative |minus )?\d+)\1 (?=equals\b)/gi, '$1 equals $2 $1 ');
  // "to the K1 minus P to the": the power, then 1 minus p
  if (/\bto the [A-Za-z]1 minus [a-z] to the\b/i.test(t)) t = t.replace(/\b(to the [A-Za-z])1 (?=minus [a-z] to the\b)/gi, '$1 1 ');
  // "Secnd one"
  if (/\bsecnd\b/i.test(t)) t = t.replace(/\bsecnd\b/gi, 'second');
  // "omegar", "omegat": omega with r or t glued on. Only omega: "sigmar", "thetar" are how a recognizer
  // mishears the bare letter (mishear.js), so those stay.
  if (/\bomega[rt]\b/i.test(t)) t = t.replace(/\b(omega)([rt])\b/gi, '$1 $2');
  // "Evector equals": a letter glued to "vector"
  if (/\b[A-Za-z]vector\b/.test(t)) t = t.replace(/\b([A-Za-z])vector\b/g, '$1 vector');
  // "the torque's equals", "the integer's mod n": a plural written as a possessive before an operator
  // (never a contraction: "that's equal to", "what's equal")
  if (/[a-z]['\u2019]s (?:equals|mod|is equal)\b/i.test(t)) t = t.replace(/\b(?!(?:that|what|there|here|where|who|how|let|she|this|which|everything|something|nothing|one)['\u2019])([a-z]{4,})['\u2019]s (?=(?:equals|mod|is equal)\b(?! signs?\b))/gi, '$1s ');
  // "rise overrun"
  if (/\brise overrun\b/i.test(t)) t = t.replace(/\brise overrun\b/gi, 'rise over run');
  // "An X1 equals": the matrix A before a letter with an index, or before a letter and an operator
  if (/\bAn [A-Za-z]\d/.test(t)) t = t.replace(/\bAn (?=[A-Za-z]\d\b)/g, 'A ');
  // "Lambda 1x1", "lambda 1 x 1": the eigenvector with the same number as its eigenvalue (not "times 1")
  if (/\d ?[a-z] ?\d/i.test(t)) t = t.replace(/\b(lambda|mu|sigma) (\d) ?([xvu]) ?\2\b(?! ?\d)/gi, '$1 $2 $3 sub $2');
  // "One over 31 over 9": two fractions with the same top said in a row, the second top glued to the first bottom
  if (/\bover \d\d over\b/i.test(t)) {
    t = t.replace(/\b(one|\d) over ([2-9])(\d) over (\d+)\b(?! over)/gi, (m, a, b, c, d) => {
      const top = NUM[a.toLowerCase()] !== undefined ? String(NUM[a.toLowerCase()]) : a;
      return top === c ? `${top} over ${b} , ${c} over ${d}` : m;
    });
  }
  // "the 21 entry": row and column glued
  if (/\bthe [1-9][1-9] entry\b/i.test(t)) t = t.replace(/\b(the) ([1-9])([1-9]) (?=entry\b)/gi, '$1 $2 $3 ');
  // "A one, one, a 22 minus a one, two, a 21": entries of one matrix, each index said digit by digit. Read as
  // entries only when the same letter carries two digits at least twice in the sentence.
  if (/\b[a-z] (?:[1-9][1-9]|(?:one|two|three),? (?:one|two|three))\b/i.test(t)) {
    const ENTRY = /\b([a-z]) (?:([1-9])([1-9])|(one|two|three),? (one|two|three))(?=[\s,.?!]|$),?/gi;
    const letters = [...t.matchAll(ENTRY)].map((m) => m[1].toLowerCase());
    const twice = letters.find((l, i) => letters.indexOf(l) !== i);
    if (twice) t = t.replace(ENTRY, (m, l, d1, d2, w1, w2) => (l.toLowerCase() === twice ? `${l} ${d1 || NUM[w1.toLowerCase()]} ${d2 || NUM[w2.toLowerCase()]}` : m));
  }
  return t;
}
