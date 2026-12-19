// "Smart fix": a small on-device language model double-checks the grammar's
// formulas, using what was said around them. Pure JS, no DOM and no model here:
// the caller passes `ask(messages) -> Promise<string>` (Chrome's built-in model,
// or a small model downloaded once and run in the browser). The side panel and
// the offline test bench (tools/simulate.mjs --ai) both use this file.
//
// What gets sent to the model: each formula in a finished caption line (formulas
// with at most two words between them count as one), the words said before it
// (this line and the previous one) for context, and the grammar's version. It
// answers with LaTeX, or NONE. Its answer is used only if it passes the checks
// below; on formulas the grammar is sure about it may regroup (add brackets,
// fix a fraction's extent) but not change letters or numbers.

export const DEFAULT_REFINE_OPTIONS = {
  threshold: 1.01, // check formulas below this confidence. Above 1 = every formula:
                   // on the dev clips, checking only unsure ones (0.8) added 0.4 points,
                   // checking all added 2.0, because most grammar mistakes are confident.
  sureAt: 0.8,     // for formulas the grammar is sure about, the model may only
                   // regroup them (same letters and numbers), not change symbols
  timeoutMs: 6000, // give up and keep the grammar's version after this long
};

const SYSTEM = [
  'You turn spoken math from live lecture captions into LaTeX.',
  'The text comes from speech recognition, so words may be misheard (for example "sign" for "sine", "whole" for "rho", "you" for "u", "the girl" for "integral").',
  'Use the surrounding words to decide what the speaker meant.',
  'Reply with only the LaTeX for the math that was said, with no dollar signs and no explanation. If no math was said, reply NONE.',
  'A rule-based parser\'s guess is given; keep it if it is right, otherwise fix it.',
].join(' ');

// Hand-written examples (not taken from the eval set).
const SHOTS = [
  ['the sign of x squared plus cause of x squared equals one', '\\sin x^{2} + \\cos x^{2} = 1', '\\sin^{2} x + \\cos^{2} x = 1'],
  ['so the integral from zero to one of x squared d x is one third', '\\int_{0}^{1} x^{2} \\, dx = \\frac{1}{3}', '\\int_{0}^{1} x^{2} \\, dx = \\frac{1}{3}'],
  ['whole times sine theta', '\\sin \\theta', '\\rho \\sin \\theta'],
  ['f of x equals x plus 1 squared', 'f(x) = x + 1^{2}', 'f(x) = (x + 1)^{2}'],
  ['and the derivative of e to the 3 x is 3 e to the 3 x', '\\frac{d}{dx} e^{3x} = 3e^{3x}', '\\frac{d}{dx} e^{3x} = 3e^{3x}'],
  ['newton\'s second law says force equals mass times acceleration', '', 'F = ma'],
  ['a over b plus c', '\\frac{a}{b} + c', '\\frac{a}{b} + c'],
  ['so that is one more thing to think about over the weekend', '', 'NONE'],
  ['the limit as n goes to infinity of 1 plus 1 over n to the n is e', '\\lim_{n \\to \\infty} 1 + \\frac{1}{n}^{n} = e', '\\lim_{n \\to \\infty} \\left(1 + \\frac{1}{n}\\right)^{n} = e'],
];

function userMsg(heard, guess, context) {
  return (context ? `Earlier: ${context}\n` : '') + `Heard: ${heard}\nParser guess: ${guess || '(none)'}`;
}

/** Chat messages for one fix. `context` is the previous caption text (optional). */
export function buildMessages(heard, guess, context = '') {
  const m = [{ role: 'system', content: SYSTEM }];
  for (const [t, g, a] of SHOTS) {
    m.push({ role: 'user', content: userMsg(t, g) });
    m.push({ role: 'assistant', content: a });
  }
  m.push({ role: 'user', content: userMsg(heard, guess, context) });
  return m;
}

/** Accept only a reply that looks like one LaTeX expression; otherwise null. */
export function cleanReply(reply) {
  if (typeof reply !== 'string') return null;
  let s = reply.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  s = s.replace(/^```(?:latex)?\s*|\s*```$/g, '').trim();
  s = s.split('\n')[0].trim();
  s = s.replace(/^\$+|\$+$/g, '').replace(/^\\\[|\\\]$/g, '').replace(/^\\\(|\\\)$/g, '').trim();
  s = s.replace(/^\\boxed\{([\s\S]*)\}$/, '$1').trim();
  if (!s || /^none\b/i.test(s) || s.length > 300) return null;
  if (/[a-z]{4,}\s+[a-z]{4,}\s+[a-z]{4,}/i.test(s.replace(/\\[a-zA-Z]+|\\text\{[^}]*\}/g, ''))) return null; // prose, not math
  if (/\\[()]|(\\?[a-zA-Z]+|.)\1{7,}/.test(s)) return null; // inline-math markers, or a stuck repeat
  let depth = 0;
  for (const c of s) { if (c === '{') depth++; if (c === '}') depth--; if (depth < 0) return null; }
  return depth === 0 ? s : null;
}

/**
 * Find the part of a caption line worth sending to the model: an unsure math
 * segment plus any math right next to it (with at most MAX_GAP_WORDS words in
 * between, like "whole" in "integral of whole times sine theta"). Formulas
 * further away in the same line are left alone. Returns null if nothing is
 * unsure.
 */
const MAX_GAP_WORDS = 2;
const MATHY = /\b(equals?|plus|minus|times|divided by|over|squared|cubed|square root|integral|derivative|fraction)\b|[½⅓¼⅕⅙⅛]/i;
export function findRegions(segments, threshold = DEFAULT_REFINE_OPTIONS.threshold, sureAt = DEFAULT_REFINE_OPTIONS.sureAt) {
  const mathIdx = segments.map((s, i) => (s.type === 'math' ? i : -1)).filter((i) => i >= 0);
  if (!mathIdx.length) {
    // No formula found, but the words sound like one ("simple interest equals
    // principal times rate times time"): let the model try, keeping the words.
    const text = segments.map((s) => s.text || '').join(' ').replace(/\s+/g, ' ').trim();
    const words = text.split(' ').length;
    return MATHY.test(text) && words <= 18 ? [{ start: segments.length, end: segments.length - 1, heard: text, guess: '', before: '', append: true }] : [];
  }
  const clusters = [];
  for (const i of mathIdx) {
    const last = clusters.at(-1);
    const gapWords = last ? segments.slice(last.end + 1, i).map((s) => s.text || '').join(' ').trim().split(/\s+/).filter(Boolean).length : Infinity;
    if (last && gapWords <= MAX_GAP_WORDS) last.end = i; else clusters.push({ start: i, end: i });
  }
  const out = [];
  for (const c of clusters) {
    const part = segments.slice(c.start, c.end + 1);
    const maths = part.filter((s) => s.type === 'math');
    const minConf = Math.min(...maths.map((s) => s.confidence ?? 1));
    if (minConf >= threshold) continue;
    const guess = maths.map((s) => s.latex).join(' \\quad ');
    if (minConf >= sureAt && squash(guess).length < 3) continue; // a lone "x" or "1": nothing to fix
    const heard = part.map((s) => (s.type === 'math' ? (s.spoken || s.latex) : s.text)).join(' ').replace(/\s+/g, ' ').trim();
    const before = segments.slice(0, c.start).map((s) => (s.type === 'math' ? (s.spoken || s.latex) : s.text)).join(' ').replace(/\s+/g, ' ').trim();
    out.push({ start: c.start, end: c.end, heard, guess, minConf, before });
  }
  return out;
}

/** The first part of a line worth sending to the model, or null. */
export function findRegion(segments, threshold, sureAt) {
  return findRegions(segments, threshold, sureAt)[0] || null;
}

// Letters and digits of a LaTeX string, ignoring commands (\frac, \sin, \Delta):
// "\frac{x^{2}}{2}" and "x^2/2" have the same symbols. Case counts (C is the
// constant of integration, c may be something else).
export function symbolsOf(latex) {
  return String(latex).replace(/\\text\{[^}]*\}/g, '')
    .replace(new RegExp(`\\\\(${GREEK})\\b`, 'gi'), (m, g) => `#${g.slice(0, 3)}`) // Greek letters are symbols too
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/[^a-zA-Z0-9#]/g, '').split('').sort().join('');
}
const GREEK = 'alpha|beta|gamma|delta|epsilon|varepsilon|zeta|eta|theta|vartheta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|upsilon|phi|varphi|chi|psi|omega';

// Every letter and number of the grammar's version is still there (the model
// may add, e.g. a misheard rho, but not drop what the viewer already saw).
function keepsAll(guess, latex) {
  const have = {};
  for (const c of symbolsOf(latex)) have[c] = (have[c] || 0) + 1;
  for (const c of symbolsOf(guess)) { if (!have[c]) return false; have[c]--; }
  return true;
}

// Answers that look like math but are a known small-model mistake.
function suspicious(latex, region) {
  // A line with no formula: only accept a short one (F = ma, I = Prt), not a derivation.
  if ((region.append || !squash(region.guess)) && squash(latex).length > 30) return true;
  // Far longer than what the grammar heard: it is adding math nobody said.
  if (squash(latex).length > 3 * squash(region.guess).length + 12) return true;
  // A differential pushed into a denominator: x^{-2} dx -> \frac{x^{-2}}{dx}.
  if (/\}\{d[a-z]\}/.test(latex) && !/\}\{d[a-z]\}/.test(region.guess)) return true;
  // Working the problem instead of writing what was said: a chain of results.
  const eq = (s) => (s.match(/=/g) || []).length;
  const saidEq = (region.heard.match(/\b(equals?|is|are|gives?|get)\b/gi) || []).length;
  if (eq(latex) > Math.max(eq(region.guess), saidEq)) return true;
  return false;
}

/** Replace the region with one math segment holding the model's LaTeX
 *  (or, for a line with no formula, add the formula after its words). */
export function applyFix(segments, region, latex) {
  const before = segments.slice(0, region.start), after = segments.slice(region.end + 1);
  return [...before, {
    type: 'math', latex, spoken: region.heard, confidence: 0.75,
    alternatives: [region.guess], source: 'ai', original: region.guess,
  }, ...after];
}

/**
 * Ask the model to fix one caption line: each unsure formula in it (or every
 * formula, with threshold above 1), one question per formula. Returns new
 * segments, or null when nothing changed (the model agreed, timed out, or its
 * answers did not pass the checks).
 */
export async function refineSegments(segments, { ask, context = '', threshold, timeoutMs, validate, sureAt, maxRegions = 6 } = {}) {
  const opts = { ...DEFAULT_REFINE_OPTIONS };
  for (const [k, v] of Object.entries({ threshold, timeoutMs, sureAt })) if (v != null) opts[k] = v;
  if (!ask) return null;
  const regions = findRegions(segments, opts.threshold, opts.sureAt).slice(0, maxRegions);
  const fixes = [];
  for (const region of regions) {
    const earlier = `${context} ${region.before || ''}`.replace(/\s+/g, ' ').trim().slice(-240);
    const latex = await askOnce(ask, buildMessages(region.heard, region.guess, earlier), opts.timeoutMs);
    if (!latex || squash(latex) === squash(region.guess)) continue;
    if (validate && !validate(latex)) continue; // e.g. KaTeX cannot draw it
    if (suspicious(latex, region)) continue;
    if (!region.append && region.minConf >= opts.sureAt && symbolsOf(latex) !== symbolsOf(region.guess)) continue;
    if (!keepsAll(region.guess, latex)) continue; // never take math off the screen
    fixes.push([region, latex]);
  }
  if (!fixes.length) return null;
  let out = segments;
  for (const [region, latex] of fixes.reverse()) out = applyFix(out, region, latex); // back to front keeps indexes valid
  return out;
}

async function askOnce(ask, messages, timeoutMs) {
  let timer;
  try {
    const reply = await Promise.race([
      ask(messages),
      new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('timeout')), timeoutMs); }),
    ]);
    return cleanReply(reply);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Same formula up to spacing and optional braces (x^{2} vs x^2): not worth redrawing.
const squash = (s) => String(s).replace(/\s+|\\[,;!]|\\quad/g, '').replace(/\{([a-zA-Z0-9])\}/g, '$1').replace(/\\left|\\right/g, '');
