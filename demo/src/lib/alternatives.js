// Chrome can return several guesses for a phrase (maxAlternatives > 1), best
// first: "the integral of X-rays to the n" / "the integral of x raised to the
// n". Its first guess is the best English, not the best math. Read each guess
// the way the caption would and keep the first guess unless a later one makes
// clearly more complete math.
import { quality } from './hear.js';

const norm = (t) => String(t || '').trim().replace(/\s+/g, ' ');
const wordCount = (t) => norm(t).split(' ').filter(Boolean).length;

// convert(text) -> segments, the same conversion the caption will use.
// Returns { text, index, scores } (index 0 = Chrome's own first guess).
export function chooseAlternative(alternatives, convert, { margin = 1.5, maxGuesses = 5 } = {}) {
  const seen = new Set();
  const guesses = [];
  for (const a of alternatives || []) {
    const text = norm(typeof a === 'string' ? a : a && a.text);
    const key = text.toLowerCase();
    if (!text || seen.has(key)) continue;
    seen.add(key);
    guesses.push(text);
    if (guesses.length >= maxGuesses) break;
  }
  if (guesses.length < 2) return { text: guesses[0] || '', index: 0, scores: [] };
  const scores = guesses.map((g) => {
    let segments = [];
    try { segments = convert(g) || []; } catch { /* unreadable guess: score 0 */ }
    const q = quality(segments);
    // Leftover words around the math count a little against a guess, so a
    // guess that merely drops words does not win.
    const loose = segments.filter((s) => s.type !== 'math').reduce((n, s) => n + wordCount(s.text), 0);
    // A guess with no math at all scores 0: plain talk is never "worse math".
    return { score: q.pieces ? q.score - 0.25 * loose : 0, mathWords: q.mathWords, pieces: q.pieces, words: wordCount(g) };
  });
  let best = 0;
  for (let i = 1; i < guesses.length; i++) {
    // A first guess that is talk with a stray number in it counts as talk (0), not as bad math.
    const s = scores[i], b = scores[best], first = { ...scores[0], score: Math.max(scores[0].score, 0) };
    // A later guess must beat the first by a clear margin, be about as long
    // (a guess that lost half the sentence is not better), and have math at all.
    if (s.mathWords > 0 && s.score >= first.score + margin && (best === 0 || s.score > b.score) && s.words >= 0.7 * first.words) best = i;
  }
  return { text: guesses[best], index: best, scores };
}
