// Going back: fix an earlier line once the lecture itself shows what was said.
//
// A recognizer hears each stretch of speech on its own. "Epsilon" comes out
// right in one line and as "Esilon" in another; "x cubed" is clear at 3:40 and
// "XQ" at 4:00. A person reading the transcript fixes these at once, in both
// directions, because the lecture as a whole says which word it is. This file
// does that, with no model:
//
//  1. lectureVocabulary(texts): the math words that were heard CLEARLY somewhere
//     in the lecture (Greek letters and a few others), and the letters that were
//     clearly cubed or squared ("x cubed").
//  2. reviseText(text, vocab, { convert }): in one line, swap
//       - a word that is no everyday word and is one sound and at most two
//         letters away from such a math word            (Esilon -> epsilon)
//       - a letter followed by Q, alone or glued, when that same letter was
//         clearly cubed elsewhere                        (XQ, X Q -> X cubed)
//     and keep a swap only if the converter then shows the math word.
//
// The pipeline runs this over the recent lines after every final line
// (CaptionPipeline.revise), so a clear "epsilon" at minute 6 repairs the
// "Esilon" of minute 5. Nothing happens in a lecture that never says the word
// clearly, and nothing happens to a word the lecture never used.
import { soundKey, soundDistance } from './hear.js';

const GREEK = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi chi psi omega'.split(' ');
const OTHER = 'infinity integral derivative cosine tangent secant cosecant cotangent logarithm factorial'.split(' ');
const VOCAB = new Set([...GREEK, ...OTHER]);
// Everyday words that sit close to a math word by sound and spelling.
const NEVER = new Set('these there their they them then than that this those here where were theme three other mother another either rather the beat bet better data date eat ate meet mean new knew news pie pies row rows road tall toll fee free few chief chi my me no now mood moo too two sigh sign signs lamb lambs alfa gamma gama thetas omegas deltas betas alphas infinite integrate integrated integrals derivatives derive derived tangents cosign'.split(' '));

function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const bare = (w) => w.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');

/** What the lecture said clearly: { words: Map(word -> count), cubed: Set(letter), squared: Set(letter) }. */
export function lectureVocabulary(texts) {
  const words = new Map(), cubed = new Set(), squared = new Set();
  for (const text of texts) {
    const ws = String(text).split(/\s+/).map(bare).filter(Boolean);
    ws.forEach((w, i) => {
      const lw = w.toLowerCase();
      if (VOCAB.has(lw)) words.set(lw, (words.get(lw) || 0) + 1);
      if (i > 0 && /^[A-Za-z]$/.test(ws[i - 1])) {
        if (lw === 'cubed') cubed.add(ws[i - 1].toLowerCase());
        if (lw === 'squared') squared.add(ws[i - 1].toLowerCase());
      }
    });
  }
  return { words, cubed, squared };
}

/** The math word of the lecture that `word` most likely was, or null. */
export function nearVocabulary(word, vocab) {
  const w = word.toLowerCase();
  if (!/^[a-z]{4,}$/.test(w) || VOCAB.has(w) || NEVER.has(w)) return null;
  const key = soundKey(w);
  let best = null;
  for (const v of vocab.words.keys()) {
    if (v[0] !== w[0] && soundKey(v)[0] !== key[0]) continue;
    const spell = editDistance(w, v);
    // Short words need a near-identical spelling: "these" is not theta.
    if (spell > (Math.min(w.length, v.length) >= 6 ? 2 : 1)) continue;
    const sound = soundDistance(key, soundKey(v));
    if (sound > 1) continue;
    if (!best || spell + sound < best.cost) best = { word: v, cost: spell + sound };
  }
  return best ? best.word : null;
}

const mathOf = (segments) => segments.filter((s) => s.type === 'math').map((s) => s.latex).join(' ');

/**
 * One line, read again with the lecture's vocabulary.
 * @returns {{ text: string, swaps: { from: string, to: string }[] }}
 */
export function reviseText(text, vocab, { convert } = {}) {
  if (!vocab || (!vocab.words.size && !vocab.cubed.size)) return { text, swaps: [] };
  let tokens = String(text).split(/(\s+)/);          // words and the spaces between them, so the line is rebuilt as it was
  const swaps = [];
  const shows = (candidate, needle) => !convert || needle.test(mathOf(convert(candidate)));
  for (let i = 0; i < tokens.length; i += 2) {
    const raw = tokens[i], w = bare(raw);
    if (!w) continue;
    // Esilon -> epsilon
    const near = nearVocabulary(w, vocab);
    if (near) {
      const next = [...tokens];
      next[i] = raw.replace(w, near);
      if (shows(next.join(''), new RegExp(`\\\\(var)?${near}\\b`))) { tokens = next; swaps.push({ from: w, to: near }); continue; }
    }
    // XQ -> X cubed, X Q -> X cubed
    const glued = /^([A-Za-z])[Qq]$/.exec(w);
    const apart = /^[A-Za-z]$/.test(w) && /^[Qq]$/.test(bare(tokens[i + 2] || ''));
    const letter = glued ? glued[1] : apart ? w : null;
    if (letter && vocab.cubed.has(letter.toLowerCase())) {
      const next = [...tokens];
      if (glued) next[i] = raw.replace(w, `${letter} cubed`);
      else next[i + 2] = tokens[i + 2].replace(bare(tokens[i + 2]), 'cubed');
      if (shows(next.join(''), /\^\{?3\}?/)) { tokens = next; swaps.push({ from: glued ? w : `${w} ${bare(text.split(/\s+/)[i / 2 + 1] || 'Q')}`, to: `${letter} cubed` }); }
    }
  }
  return { text: swaps.length ? tokens.join('') : text, swaps };
}
