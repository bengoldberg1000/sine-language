// The caption pipeline, without any DOM: speech pieces in, caption lines out.
// The side panel and the offline test bench (tools/simulate.mjs) both use this
// file, so the tests exercise exactly what the extension does.

import { chooseAlternative } from './alternatives.js';
import { safeConvert } from '../converters/api.js';
import { completeSegments } from './complete.js';
import { refineSegments } from './refine.js';
import { decideText, decideSegments, restoreDecisionWords } from './decide.js';
import { applyDescribedSteps, echoLostPower } from './steps.js';
import { repairMisheard } from './mishear.js';
import { hearWithContext } from './hear.js';
import { applyCapitals } from './capitals.js';
import { applySelfCorrections, startsWithCorrection, endsWithCorrectionCue } from './corrections.js';

// Chrome's speech service writes spoken single letters as capitals ("cos X"),
// so capitals carry no meaning here. Lowercase lone letters, but keep the
// pronoun "I" and anything after "capital"/"big", which the converter handles.
export function normalizeTranscript(text) {
  // A speaker taking something back ("x squared, sorry, x cubed"): keep the repair (corrections.js).
  text = applySelfCorrections(text).text;
  text = softenPunctuation(text);
  text = fixChromeText(text);
  // Contractions ("I'm", "I'll", "that's") use a typographic apostrophe so the
  // converter never reads the ' as a prime ("I prime m").
  text = text.replace(/([A-Za-z])['\u2019](m|ll|s|re|ve|d|t)\b/g, '$1\u2019$2');
  // "little m", "lowercase f": the letter is lowercase anyway; drop the cue word
  // (capitals.js reads it from the original words).
  text = text.replace(/\b(little|lowercase|lower case|small) ([A-Za-z])(?![A-Za-z'])/gi, (m, cue, l) => l.toLowerCase());
  return text.replace(/(^|[^A-Za-z'])([A-HJ-Z])(?![A-Za-z'])/g, (m, pre, letter, offset, whole) => {
    const before = whole.slice(0, offset + pre.length).trimEnd().toLowerCase();
    if (/\b(capital|big|uppercase|upper)$/.test(before)) return m;
    return pre + letter.toLowerCase();
  });
}

// Chrome's speech service writes math the way it writes English. Undo the
// common slips before converting (from the live stress bench, tools/stress.mjs):
// "co sign", "1/2", stutters "x x squared", letters heard as words ("ex",
// "why", "be", "see", "are", "you") when they sit next to math words,
// "the first one" (the word, not 1) and fillers (um, uh).
const MATH_BEFORE = /^(of|plus|minus|times|over|equals|d|sub|and|\d+|pi|root|negative)$/;
const MATH_AFTER = /^(squared|cubed|plus|minus|times|over|equals|prime|sub|to|dx|dy|dt)$/;
const LETTER_WORDS = { ex: 'x', why: 'y', be: 'b', bee: 'b', see: 'c', sea: 'c', are: 'r', tea: 't', you: 'u', eye: 'i' };
// Apple's recognizer (the iPhone and Mac apps) adds commas and periods that
// Chrome never sends, and often in the middle of a formula: "x 0. minus y",
// "F sub x of x, y now, is G prime of x". The converter reads them as breaks
// ("f_x(x, y), = g'(x)"). Drop one when the formula clearly goes on across it.
const CONNECTOR = /^(is|equals?|plus|minus|times|over|divided|of|squared|cubed|prime|sub|to|than|dx|dy|dt|dz)$/i;
const ATOM = /^([a-zA-Z]|\d+(\.\d+)?)$/;
const SAID_EPSILON = /\bepsilon\b|\b(?:e|ep|eb|ab|sub|ebb)s[aeiu]l[aou]n\b/i;
// "the cube root of one over epsilon": the root of the fraction. The converter
// reads a root of 1 over something, which nobody means.
const rootOfOne = (latex) => String(latex).replace(/\\frac\{\\sqrt(\[[^\]]*\])?\{1\}\}\{((?:[^{}]|\{[^{}]*\})*)\}/g, (m, n, den) => `\\sqrt${n || ''}{\\frac{1}{${den}}}`);
export function softenPunctuation(text) {
  // Commas between letters stay: "f of x, y, z" lists arguments.
  return String(text).replace(/(\S+)([,.;:])(?=\s+(\S+))/g, (m, prev, mark, next) => {
    const n = next.replace(/[,.;:?!]+$/, '');
    if (CONNECTOR.test(n) || (CONNECTOR.test(prev) && ATOM.test(n)) || (mark === '.' && ATOM.test(prev) && ATOM.test(n))) return prev;
    return m;
  }).replace(/(^|[^.]\s)(Is|Equals?|Plus|Minus|Times|Over|Divided|Of|Squared|Cubed|Prime|Sub|To|Than)\b/g, (m, pre, w) => pre + w.toLowerCase());
}

const UNIT_FRACTIONS = { 2: 'half', 3: 'third', 4: 'fourth' };
export function fixChromeText(text) {
  let t = String(text);
  // Apple's recognizer hears "with respect to x" as "with back to x" / "puts back to x".
  t = t.replace(/\b(?:with|puts|with a) back to (?=(?:the )?(?:[a-zA-Z]|first|second|third|variable)\b)/gi, 'with respect to ');
  // Decimals written half in words (Apple): "0.one", "3. one", ".one", "+one", ".01".
  const DIGIT = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
  t = t.replace(/(\d)\.\s?(zero|one|two|three|four|five|six|seven|eight|nine)\b/g, (m, d, w) => `${d}.${DIGIT[w]}`);
  t = t.replace(/(^|\s)\.(zero|one|two|three|four|five|six|seven|eight|nine)\b/g, (m, a, w) => `${a}0.${DIGIT[w]}`);
  t = t.replace(/\+(zero|one|two|three|four|five|six|seven|eight|nine)\b/g, (m, w) => `+ ${DIGIT[w]}`);
  t = t.replace(/(^|\s)\.(\d+)\b/g, '$10.$2');
  // Spellings of epsilon that are no English word: "Esilon", "epsalon", "subsalon".
  t = t.replace(/\b(?:e|ep|eb|ab|sub|ebb)s[aeiu]l[aou]n\b/gi, 'epsilon');
  // Letters run together by the recognizer: "XQ" / "x Q" = x cubed, "EVX" = e to the x,
  // "F ofX", "FX" = f of x.
  t = t.replace(/\b[xX] ?Q\b(?! (?:of|sub)\b)/g, 'x cubed').replace(/\bXq\b/g, 'x cubed').replace(/\bE[VT]X\b/g, 'e to the x');
  t = t.replace(/\bof([A-Z])\b/g, 'of $1').replace(/\b([FGH])([XT])\b/g, '$1 of $2');
  // A stumble: "x cubed plus cubed +1" = x cubed plus 1.
  t = t.replace(/\b(plus|minus) (?:cubed|squared) (?=\+|plus\b|minus\b|\d)\+?\s*/gi, '$1 ');
  // "why goes to infinity", "the why approaches": the letter y.
  t = t.replace(/\bwhy(?= (?:goes to|approaches|tends to|is approaching|squared|cubed|prime|sub)\b)/gi, 'y');
  // "x is approaching infinity" = x approaches infinity.
  t = t.replace(/\b([a-zA-Z]) is (?:now )?approaching (?=(?:negative |minus |positive )?(?:infinity|\d|zero|[a-z]\b))/g, '$1 approaches ');
  // "an epsilon of 0.01": naming its value.
  t = t.replace(/\b(?:an?|the|our) (epsilon|delta|alpha|beta|lambda|theta|sigma|mu) of (?=-?\d)/gi, '$1 equals ');
  // "vector dS" = "d S vector": the vector surface / line element (bold on screen, capitals.js).
  t = t.replace(/\b(?:vector d ?([sra])|d([sra]) vector)\b(?! (?:vector|d|over|by)\b)/gi, (m, a, b) => `d ${a || b} vector`);
  t = t.replace(/\bco[- ]?sign\b/gi, 'cosine').replace(/\btan gent\b/gi, 'tangent').replace(/\bsee cant\b/gi, 'secant');
  // "cosx", "sinx", "secx": a function name fused with its variable.
  t = t.replace(/\b(sin|cos|tan|sec|csc|cot|ln|log)([xyzuvwtab])\b/gi, (m, f, v) => (/^(cost|cosh|sinh|tanh|login|logs|loge)$/i.test(m) ? m : `${f} ${v}`));
  t = t.replace(/\b(\d+)\/(\d+)\b/g, (m, a, b) => (a === '1' && UNIT_FRACTIONS[b] ? `one ${UNIT_FRACTIONS[b]}` : `${a} over ${b}`));
  // The letter n heard as "end": "our end value is 3", "x to the end",
  // "end plus 1 over end plus 1".
  t = t.replace(/\b(our|the|your|this|that|an|my) end value\b/gi, '$1 n value')
    .replace(/\b(to the|raised to) end\b(?! of)/gi, '$1 n')
    .replace(/(?<!\bthe )\bend (plus|minus) (\d+|one|two)\b/gi, 'n $1 $2')
    .replace(/\bend (equals|is equal to) (?=\d|negative|minus)/gi, 'n $1 ');
  // "dot dot" and "prime prime" are real math; keep them.
  // Single letters and digits are never stutters: "a a transpose" is AA^T and
  // "1 point 9 3 3" is 1.933. Only repeated words of 2+ characters collapse.
  t = t.replace(/\b(\w{2,6})( \1\b)+/gi, (m, word) => (/^(dot|prime|that|had|very|long)$/i.test(word) ? m : word));
  const w = t.split(/\s+/);
  for (let i = 0; i < w.length; i++) {
    const lw = w[i].toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(LETTER_WORDS, lw)) continue;
    const prev = (w[i - 1] || '').toLowerCase(), next = (w[i + 1] || '').toLowerCase();
    // "to" only counts as math in "x to the ..." ("I want you to try" stays words).
    const after = next === 'to' ? (w[i + 2] || '').toLowerCase() === 'the' : MATH_AFTER.test(next);
    // "you" is far more often the word than the letter u ("add those up and you
    // get", "if you knew"), so it needs math right after it.
    if ((lw !== 'you' && MATH_BEFORE.test(prev)) || after) w[i] = LETTER_WORDS[lw];
  }
  t = w.join(' ');
  t = t.replace(/\b(the|this|that|which|each|every|first|second|third|last|next|other|another|no|any|same) one\b(?! (half|third|thirds|fourth|fourths|fifth|sixth|seventh|eighth|ninth|tenth|quarter|over|plus|minus|times))/gi, '$1 zqwordone');
  t = t.replace(/\b(um+|uh+|erm)\b\s*/gi, '');
  return t;
}

const HEAR_WINDOW = 14; // newest words checked for misheard math on each result

export const DEFAULT_PIPELINE_OPTIONS = {
  joinGapMs: 2500,     // pieces closer than this join the open line...
  danglingJoinMs: 8000, // ...or up to this long if the line stops mid-formula ("pi over 2 minus pi over 3 is")
  maxLineChars: 400,   // ...unless the line would get this long (longer lines give the converter more context)
  fillIn: true,        // fill in parts speakers skip (dx)
  decide: true,        // context decisions: formula or talk about math (decide.js)
  hear: true,          // odd words in a line with math: try sound-alike math words, keep what completes the formula (hear.js)
  steps: true,         // show the formula a described step gives ("add one to the exponent and divide by it"), steps.js
  repairMisheard: true, // swap sound-alike words back to math when the context is math (mishear.js)
  capitals: true,      // put capitals back from context (F vs f, A matrix, P(A)); see capitals.js
};

export class CaptionPipeline {
  constructor(converter, options = {}) {
    this.converter = converter;
    this.opts = { ...DEFAULT_PIPELINE_OPTIONS, ...options };
    this.lines = [];   // { id, text, segments, startMs, endMs, versions: [latex] }
    this.open = null;
  }

  setConverter(converter) { this.converter = converter; }
  setOptions(options) { Object.assign(this.opts, options); }
  setRehear(session) { this.rehearSession = session || null; }
  clear() { this.rehearSession?.clear(); this.lines = []; this.open = null; this.hearHead = null; this.hearFixes = null; this.hearTried = null; this.hearCache = null; this.repairCache = null; }

  convert(text, { final = true, excludeOpen = false, before = null, rules = true, learned = true, caseMemo = null } = {}) {
    const upTo = before ? this.lines.indexOf(before) : -1;
    const past = upTo >= 0 ? this.lines.slice(0, upTo) : excludeOpen && this.open ? this.lines.slice(0, -1) : this.lines;
    // Fixes the local model already made in this lecture go back in at once
    // (src/lib/rehear.js); the model itself is asked after the line is final.
    if (learned && this.rehearSession && this.rehearSession.learned.size) {
      const opts = { final: false, excludeOpen, before, learned: false };
      this.rehearSession.convert = (t) => this.convert(t, opts);
      text = this.rehearSession.quick(text).text;
    }
    const context = past.slice(-3).flatMap((l) => l.segments);
    // Epsilon misheard as "F1" or "an empty" (Ben's class recording, 18 Dec 2026):
    // only in a lecture where epsilon has already been said.
    if (/\bF ?1\b|\bempty\b/.test(text) && this.lines.some((l) => SAID_EPSILON.test(l.text))) {
      text = text.replace(/\bF ?1\b(?! of\b| ?\()/g, 'epsilon').replace(/\b(an|any|every|each) empty\b(?! (?:set|list|space|box|string|sum|product)\b)/gi, '$1 epsilon');
    }
    // Earlier lines and later words in this line decide whether a phrase is a
    // formula or talk about math (src/lib/decide.js).
    // Decisions look further back (about a minute of speech) for the integrand
    // and the order of integration named earlier.
    const contextText = past.slice(-8).map((l) => l.text).join(' ');
    const decideContext = past.slice(-8).flatMap((l) => l.segments);
    // Misheard math words first (src/lib/mishear.js: known pairs and sound-alikes,
    // each checked against what the converter can read).
    const read = (t) => safeConvert(this.converter, protectContractions(normalizeTranscript(t)), { final, context });
    let said = normalizeTranscript(this.opts.repairMisheard && rules ? this.repair(text, read) : text);
    const toSegments = (t) => {
      const decided = this.opts.decide ? decideText(t, { contextText, contextSegments: decideContext }) : t;
      let out = restoreContractions(safeConvert(this.converter, protectContractions(decided), { final, context })).map(restoreHyphen);
      if (this.opts.decide) out = decideSegments(restoreDecisionWords(out), { contextText, text: t, contextSegments: context });
      return out;
    };
    // Then any odd word left in a line with math: sound-alike math words are
    // tried and kept only if the formula comes out more complete (src/lib/hear.js).
    if (this.opts.hear && rules) said = this.hear(said, toSegments, contextText, final);
    const segs = toSegments(said).map((x) => (x.type === 'math' && /\\sqrt(\[[^\]]*\])?\{1\}\}/.test(x.latex || '') ? { ...x, latex: rootOfOne(x.latex) } : x));
    const segs2 = demoteEmptyGroups(segs);
    let done = demoteEmptyOperators(demoteTrivialMath(this.opts.fillIn ? completeSegments(segs2) : segs2));
    if (this.opts.steps) {
      // A step that is described, not read out ("add one to the exponent and
      // divide by that new exponent"): show what it gives, like the board (src/lib/steps.js).
      const toLatex = (words) => { const o = read(words); return o.every((x) => x.type === 'math') ? o.map((x) => x.latex).join(' ') : ''; };
      done = echoLostPower(done, { contextSegments: decideContext });
      done = applyDescribedSteps(done, { text: said, prevText: past.length ? past[past.length - 1].text : '', contextSegments: decideContext, toLatex });
    }
    if (!this.opts.capitals) return done;
    const recent = past.slice(-6);
    return applyCapitals(done, text, { pastTexts: recent.map((l) => l.text), pastLatex: recent.flatMap((l) => l.segments.filter((x) => x.type === 'math').map((x) => x.latex)), memo: caseMemo });
  }

  // Chrome's several guesses for one phrase: keep its first guess unless a
  // later one reads as clearly more complete math (src/lib/alternatives.js).
  // Nothing is remembered from the guesses that lose.
  choose(alternatives, atMs = Date.now(), startMs = atMs) {
    const keep = { hearHead: this.hearHead, hearFixes: this.hearFixes, hearTried: this.hearTried };
    const read = (t) => {
      const joined = this.joinWith(t, atMs, startMs);
      this.hearHead = null; this.hearFixes = null; this.hearTried = null;
      return this.convert(joined ?? t, { final: true, excludeOpen: Boolean(joined) });
    };
    try { return chooseAlternative(alternatives, read); } finally { Object.assign(this, keep); }
  }

  // Looks only at the newest words (a caption line grows a few words at a
  // time and is re-read on every interim result) and remembers each repair by
  // its place in the line, so earlier words keep their repair and the cost
  // stays the same however long the line gets.
  hear(said, toSegments, contextText, final = true) {
    const words = said.split(/\s+/).filter(Boolean);
    const head = words.slice(0, 3).join(' ');
    if (this.hearHead !== head || !this.hearFixes) { this.hearHead = head; this.hearFixes = new Map(); this.hearTried = new Set(); }
    this.hearCache ||= new Map();
    const start = Math.max(0, words.length - HEAR_WINDOW);
    const tail = words.slice(start).join(' ');
    // Tentative captions (interim results) skip words already tried with the
    // same neighbours; a final result is always checked in full.
    const cacheKey = `${final ? 'F' : 'I'}${tail}`;
    let repairs = this.hearCache.get(cacheKey);
    if (!repairs) {
      repairs = hearWithContext(tail, { convert: toSegments, contextText, tried: final ? null : this.hearTried }).repairs;
      if (this.hearCache.size > 300) this.hearCache.clear();
      this.hearCache.set(cacheKey, repairs);
    }
    if (final) for (let i = start; i < words.length; i++) this.hearFixes.delete(i);
    for (const r of repairs) {
      const from = r.from.toLowerCase().split(' ');
      for (let i = start; i + from.length <= words.length; i++) {
        if (from.every((w, k) => words[i + k].toLowerCase() === w)) { this.hearFixes.set(i, { from, to: r.to }); break; }
      }
    }
    if (!this.hearFixes.size) return said;
    const out = [];
    for (let i = 0; i < words.length; i++) {
      const f = this.hearFixes.get(i);
      if (f && f.from.every((w, k) => (words[i + k] || '').toLowerCase() === w)) { out.push(f.to); i += f.from.length - 1; } else out.push(words[i]);
    }
    return out.join(' ');
  }

  // Misheard words are looked for in every interim result, so remember the
  // answer for texts already seen (an interim usually repeats the last one).
  repair(text, read) {
    this.repairCache ||= new Map();
    if (this.repairCache.has(text)) return this.repairCache.get(text);
    // "co sign" is one word to fixChromeText; keep the repair from reading "sign" alone.
    const fixed = repairMisheard(String(text).replace(/\bco[- ]sign\b/gi, 'cosine'), read);
    if (this.repairCache.size > 200) this.repairCache.clear();
    this.repairCache.set(text, fixed);
    return fixed;
  }

  // Chrome finalizes speech in short pieces ("the antiderivative of cos x" /
  // "is sin x plus c"), which can split one formula across lines. Keep adding
  // pieces to the open line while the speaker keeps going, and convert the
  // whole line again each time, so a formula spoken across pieces is read as one.
  // atMs: when the piece was finalized. startMs: when its first words arrived
  // (first interim result); the pause is measured from the previous piece's end
  // to this piece's start, so a long piece still joins. Returns { line, isNew }.
  pushFinal(text, atMs = Date.now(), startMs = atMs) {
    text = String(text || '').trim();
    if (!text) return null;
    const o = this.open;
    const j = this.joinWith(text, atMs, startMs);
    if (j) {
      o.text = j;
      o.endMs = atMs;
      o.segments = this.convert(o.text, { excludeOpen: true, caseMemo: o.caseMemo });
      o.versions.push(mathOf(o.segments));
      return { line: o, isNew: false };
    }
    const caseMemo = new Map(); // letter case shown in this line stays put (capitals.js)
    const segments = this.convert(text, { caseMemo });
    const line = { id: this.lines.length + 1, text, segments, startMs: atMs, endMs: atMs, versions: [mathOf(segments)], caseMemo };
    this.lines.push(line);
    this.open = line;
    return { line, isNew: true };
  }

  // Would a piece that starts at startMs join the open line? Returns the joined
  // text, or null for a new line. Shared by pushFinal and preview so the
  // tentative caption lands where the final one will.
  joinWith(text, atMs, startMs = atMs) {
    const o = this.open;
    if (!o) return null;
    // "sorry, x cubed" after a pause corrects the formula before it: same line.
    const corrects = (startsWithCorrection(text) || endsWithCorrectionCue(o.text)) && o.segments.some((x) => x.type === 'math');
    const midFormula = endsMidFormula(o.text) || startsMidFormula(text) || awaitsIntegrand(o.segments, text) || splitsMathName(o.text, text) || corrects;
    const gapLimit = midFormula ? this.opts.danglingJoinMs : this.opts.joinGapMs;
    const maxChars = midFormula ? this.opts.maxLineChars * 2 : this.opts.maxLineChars;
    // Apple's recognizer ends a piece with a period even mid-formula ("G prime
    // of x 0." then "times x minus x 0"): a piece that carries the formula on
    // still joins, without the period.
    const carriesOn = /\.$/.test(o.text) && (carriesOnAfterPeriod(text) || corrects);
    const joinable = Math.min(startMs, atMs) - o.endMs < gapLimit
      && o.text.length + text.length < maxChars
      && (!/[.?!]$/.test(o.text) || carriesOn);
    if (!joinable) return null;
    if (carriesOn) return `${o.text.slice(0, -1)} ${text.replace(/^[A-Z]/, (c) => c.toLowerCase())}`;
    // "now c is in both terms" starts a new sentence: keep it apart from the
    // formula before it ("delta x" + "c" must not read as \Delta xc).
    const newSentence = !midFormula && SENTENCE_START.test(text);
    return `${o.text}${newSentence ? '.' : ''} ${text}`;
  }

  // Words Chrome has heard but not finished yet (an interim result), drawn as
  // math right away so captions don't wait for the speaker to pause. Changes
  // nothing: the final result replaces it. Returns { lineId, isNew, segments }
  // where lineId is the open line it extends, or the id the new line will get.
  preview(text, atMs = Date.now(), startMs = atMs) {
    text = String(text || '').trim();
    if (!text) return null;
    const joined = this.joinWith(text, atMs, startMs);
    if (joined) return { lineId: this.open.id, isNew: false, text: joined, segments: this.convert(joined, { final: false, excludeOpen: true, caseMemo: new Map(this.open.caseMemo || []) }) };
    return { lineId: this.lines.length + 1, isNew: true, text, segments: this.convert(text, { final: false }) };
  }

  // Optional "smart fix": ask an on-device language model to re-read the
  // formulas in a line, with what was said before (see refine.js). Call it once the
  // line has settled. Resolves to the line if it changed, or null if the model
  // kept the grammar's version, gave up, or the line grew in the meantime.
  // A local language model re-hears a finished line with the lecture so far
  // in mind (src/lib/rehear.js) and puts back math words the recognizer wrote
  // as everyday words. The rules get the first say: a line they already
  // repaired is only added to what the model knows. Returns the line if its
  // math changed, else null.
  async rehear(line) {
    const session = this.rehearSession;
    if (!line || !session || !session.ask) return null;
    const text = line.text;
    const open = { before: line };
    const math = (o) => mathOf(this.convert(text, { ...open, final: false, learned: false, ...o }));
    if (math({}) !== math({ rules: false })) { session.note(text, text, line.id); return null; }
    session.convert = (t) => this.convert(t, { ...open, final: false, learned: false });
    const out = await session.hear(text, line.id);
    if (!out.swaps.length || !this.lines.includes(line)) return null;
    // The speaker may have gone on meanwhile: keep the new words.
    if (line.text !== text) {
      if (!line.text.startsWith(text)) return null;
      line.text = out.text + line.text.slice(text.length);
    } else line.text = out.text;
    const segs = this.convert(line.text, { ...open, learned: false, caseMemo: line.caseMemo });
    const key = mathOf(segs);
    if (key === mathOf(line.segments)) return null;
    line.segments = segs;
    line.versions.push(key);
    return line;
  }

  async refine(line, ask, { threshold, timeoutMs, validate, sureAt } = {}) {
    if (!line || !ask) return null;
    const text = line.text;
    const idx = this.lines.indexOf(line);
    const context = idx > 0 ? this.lines[idx - 1].text : '';
    let segs = await refineSegments(line.segments, { ask, context, threshold, timeoutMs, validate, sureAt });
    if (!segs || line.text !== text) return null;
    if (this.opts.fillIn) segs = completeSegments(segs);
    line.segments = segs;
    line.versions.push(mathOf(segs));
    return line;
  }
}

// A teacher often pauses to write on the board in the middle of a formula:
// "so pi over 2 minus pi over 3 is ... pi over 6". If a line ends on a word
// that needs something after it, the next piece belongs to the same line.
const DANGLING = /\b(is|equals?|equal to|plus|minus|times|over|divided by|of|to|the|sub|squared plus|and|than|at|by|from|into|root|open|open paren|open parenthesis|point|negative|square|cube|absolute|quantity|less|greater|or|all|plus or minus|limit as|the limit|with respect)$/i;
export function endsMidFormula(text) {
  return DANGLING.test(String(text).trim().replace(/[,;:]$/, ''));
}

// The other half: a piece that starts with "of 1 over x squared" or "dx"
// continues the formula from the previous piece.
const CONTINUING = /^(is|of|over|times|plus|minus|equals?|squared|cubed|divided|to the|from|dx|dy|dt|du|d theta|sub|prime|than|close|paren|parenthesis|point|root|value|all over|or equal)\b/i;
export function startsMidFormula(text) {
  return CONTINUING.test(String(text).trim());
}

// Across a period the bar is higher: "Times x minus x 0" carries the formula
// on, "Of course that is wrong" and "Plus we need a new idea" are new sentences.
// The connector must be followed by something a formula is made of.
const ENDS_ALONE = /^(squared|cubed|prime|dx|dy|dt|du)$/i;
const MATH_NEXT = /^([b-hj-zB-HJ-Z]|\d+(\.\d+)?|pi|sine?|cosine|cos|tan|tangent|secant|sec|log|ln|root|square|negative|minus|open|paren|parenthesis|quantity|d[xytu]|theta|alpha|beta|gamma|delta|epsilon|lambda|mu|sigma|phi|omega|infinity|half|zero|one|two|three|four|five|six|seven|eight|nine|ten)$/i;
export function carriesOnAfterPeriod(text) {
  const t = String(text).trim();
  if (!startsMidFormula(t)) return false;
  const words = t.replace(/^(to the|all over|or equal( to)?|d theta)\b/i, 'X').split(/\s+/).map((w) => w.replace(/[,.;:?!]+$/, ''));
  if (ENDS_ALONE.test(words[0])) return true;
  return words.length > 1 && MATH_NEXT.test(words[1]);
}

// A recognizer sometimes cuts a piece inside the name of the operation:
// "you have to take the partial" + "derivative with respect to x".
export function splitsMathName(openText, nextText) {
  return /\b(partial|second|third|mixed|double|triple|definite|indefinite|iterated|line|surface)$/i.test(String(openText).trim().replace(/[,.;:]$/, ''))
    && /^(derivatives?|integrals?)\b/i.test(String(nextText).trim());
}

const SENTENCE_START = /^(now|so|ok|okay|well|alright|all right|next|then)\b/i;

// An integral said with its bounds but not yet what's inside ("the double
// integral from 1 to 2 and 2 to 3 ..." then a pause, then "x y dx dy"): the
// next piece that brings the differential belongs to the same formula.
export function awaitsIntegrand(segments, nextText = '') {
  const math = (segments || []).filter((s) => s.type === 'math');
  const last = math[math.length - 1];
  if (!last || !/\\i*int/.test(last.latex || '')) return false;
  if (/\\,\s*d[a-zA-Z]|\bd[a-zA-Z]\b/.test(last.latex.replace(/\\[a-zA-Z]+/g, ' '))) return false; // already has dx
  const tail = (segments[segments.length - 1] || {});
  if (tail !== last && tail.type === 'text' && tail.text.trim().split(/\s+/).length > 6) return false; // talk moved on
  if (SENTENCE_START.test(String(nextText).trim())) return false; // a new sentence, not the inside of the integral
  return /\bd\s?(x|y|z|t|u|r|s|v|theta)\b/i.test(String(nextText));
}

// The pronoun I followed by an apostrophe looks like "I prime" to a math
// converter ("I'm" -> "I primem"). Swap these words for placeholders the
// converter treats as ordinary words, and put them back afterwards.
const CONTRACTIONS = { m: 'zqcontractim', ll: 'zqcontractill', d: 'zqcontractid', ve: 'zqcontractive' };
export function protectContractions(text) {
  return text.replace(/\b[Ii]['\u2019](m|ll|d|ve)\b/gi, (_, tail) => CONTRACTIONS[tail.toLowerCase()] || `I'${tail}`);
}
export function restoreContractions(segments) {
  const back = (t) => t.replace(/zqcontract(im|ill|id|ive)/g, (_, w) => `I\u2019${w.slice(1)}`).replace(/zqwordone/g, 'one');
  return segments.map((s) => {
    if (s.type === 'text') return { ...s, text: back(s.text) };
    const out = { ...s };
    if (s.spoken) out.spoken = back(s.spoken);
    if (/zqwordone/.test(s.latex || '')) out.latex = s.latex.replace(/\\(mathrm|text)\{zqwordone\}|zqwordone/g, '\\text{one}');
    return out;
  });
}

// "this integral" or "take the limit" with nothing after it is talk about math,
// not a formula: a lone \int or \lim on screen only confuses. Show the words.
const EMPTY_OPERATOR = /^\s*\\(int|iint|oint|lim|sum|prod|to|infty)?\s*(\\(int|lim|sum|prod|to|infty)\s*)*$/;
export function demoteEmptyOperators(segments) {
  const out = segments.map((s, i) => {
    if (s.type !== 'math' || !s.latex.trim() || !EMPTY_OPERATOR.test(s.latex)) return s;
    if (/\\infty/.test(s.latex.replace(/\\to\s*\\infty/, ''))) return s;
    // Keep it when the formula continues right after ("the integral ... of x squared").
    const next = segments[i + 1];
    const nextText = next && next.type === 'text' ? next.text.trim() : '';
    const continues = (next && next.type === 'math') || /^(of|over|with respect)\b/i.test(nextText)
      || /^from\s+(?!the\b|this\b|that\b|these\b|those\b|a\b|an\b|our\b|here\b|there\b|before\b)/i.test(nextText);
    const prevText = segments[i - 1] && segments[i - 1].type === 'text' ? segments[i - 1].text : '';
    const talkAbout = /\b(this|that|these|those|our|my|your|their|an?|another|same|whole|some|any|each|every)\s+(\w+\s+){0,2}$|\b(this|that|these|those|our|an?|another|same|whole)\s*$/i.test(prevText) || /^(this|that|these|those|our|an?)\b/i.test(s.spoken || '');
    // Nothing after it at all ("a pretty easy integral"): also just words.
    const nothingAfter = !next || (next.type === 'text' && !/[A-Za-z0-9]/.test(nextText));
    // Plain words right after a bare integral sign ("integrate that inner
    // integral", "some double integral and I'm returning"): nothing to integrate.
    const wordsAfter = /\\i+nt/.test(s.latex) && next && next.type === 'text';
    return (talkAbout || nothingAfter || wordsAfter) && !continues ? { type: 'text', text: s.spoken || s.latex } : s;
  });
  // Merge neighbouring text segments back together.
  return out.reduce((acc, s) => {
    const last = acc[acc.length - 1];
    if (s.type === 'text' && last && last.type === 'text') last.text += (/\s$/.test(last.text) || /^\s/.test(s.text) ? '' : ' ') + s.text;
    else acc.push({ ...s });
    return acc;
  }, []);
}

// "the first example", "10 seconds", "one hump", "f negative or positive":
// number words and a lone minus in ordinary talk are not formulas. Drawing
// them as math only adds noise; keep them as words.
// A lone number stays math when it is an answer ("the answer is 7"); it
// becomes words when a noun follows it ("10 seconds", "1 hump", "2 signs").
const PUNCT_MATH = /^\s*[-+,;:\s]+\s*$/;
const NUMBER_MATH = /^\s*-?\d+(\.\d+)?\s*$/;
const NOT_A_NOUN = /^(plus|minus|times|over|and|or|is|are|equals?|to|so|then|which|that|but|because|we|you|i|it|this|the|a|of|in|on|at|by|for|from|with|as|if|when|dollars?|cents?|percent|degrees?|pounds?|feet|foot|inches|inch|meters?|centimeters?|miles?|squared|cubed)$/i;
export function demoteTrivialMath(segments) {
  return segments.flatMap((s, i) => {
    if (s.type !== 'math') return s;
    const latex = s.latex || '';
    const next = segments[i + 1];
    const nextWord = next && next.type === 'text' ? (next.text.trim().match(/^[A-Za-z]+/) || [''])[0] : '';
    const nounAfter = nextWord.length > 1 && !NOT_A_NOUN.test(nextWord);
    // "x is going to infinity", "an infinite limit at infinity": the word, said in a
    // sentence (Ben, 18 Dec 2026). The symbol is for formulas: limits, bounds, x -> infinity.
    const talk = (segments.filter((x) => x.type === 'text').map((x) => x.text).join(' ').match(/[a-z']+/gi) || []).length >= 2;
    if (talk && /^\s*[+-]?\s*\\infty\s*$/.test(latex)) return { type: 'text', text: /^[a-z ]+$/i.test(s.spoken || '') ? s.spoken : /^\s*-/.test(latex) ? 'negative infinity' : 'infinity' };
    // "infinity for x and infinity for y": a letter listed with the word.
    const listed = latex.match(/^\s*([a-zA-Z])\s*,\s*(?:\\quad\s*)?\\infty\s*$/);
    const listed2 = latex.match(/^\s*\\infty\s*,\s*(?:\\quad\s*)?([a-zA-Z])\s*$/);
    if (talk && listed2) return [{ type: 'text', text: 'infinity ' }, { ...s, latex: listed2[1], spoken: listed2[1] }];
    if (talk && listed) return [{ ...s, latex: listed[1], spoken: listed[1] }, { type: 'text', text: ' and infinity' }];
    return PUNCT_MATH.test(latex) || (NUMBER_MATH.test(latex) && nounAfter) ? { type: 'text', text: s.spoken || latex } : s;
  });
}

// "3 times the quantity" or "2 times open parenthesis" while the teacher is
// still writing: the converter draws 3() with nothing inside. Show the words
// until the rest arrives (the next piece joins this line and it is redrawn).
const EMPTY_GROUP = /\(\s*\)|\\left\(\s*\\right\)|\[\s*\]|[\^_]\{\s*\}/;
export function demoteEmptyGroups(segments) {
  return segments.map((s) => (s.type === 'math' && EMPTY_GROUP.test(s.latex || '') ? { type: 'text', text: s.spoken || s.latex } : s));
}

// mishear.js keeps "x-rays" (the word) together with a non-breaking hyphen so
// it is not read as "x minus rays"; show the ordinary hyphen again.
function restoreHyphen(s) {
  if (s.type === 'text') return s.text.includes('\u2011') ? { ...s, text: s.text.replace(/\u2011/g, '-') } : s;
  return s.spoken && s.spoken.includes('\u2011') ? { ...s, spoken: s.spoken.replace(/\u2011/g, '-') } : s;
}

function mathOf(segments) {
  return segments.filter((s) => s.type === 'math').map((s) => s.latex).join(' ; ');
}
