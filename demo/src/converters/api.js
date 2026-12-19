// The plug-in interface between speech-to-text and the caption display.
//
// A converter is an ES module whose default export looks like:
//
//   {
//     id: 'grammar',                       // short, unique
//     name: 'Spoken-math grammar v1',      // shown in settings
//     convert(transcript, options) { ... } // returns Segment[]
//   }
//
// transcript  The raw text from speech recognition, e.g.
//             "So x minus 2, y minus 1, and z plus 1 dot product with 1,5,10."
//             It can contain digits, punctuation, capitals, and ordinary words
//             around the math.
// options     { final: boolean,        // false while the sentence is still being spoken
//               context: Segment[] }   // previous finalized segments (may be empty)
//
// Segment     { type: 'text', text: string }
//           | { type: 'math', latex: string, spoken?: string,
//               confidence?: number, alternatives?: string[] }
//
// Rules: synchronous, a few milliseconds at most, no DOM, no network, no eval or
// new Function (the extension's CSP forbids them), and never throw.

/** Wrap a converter so a bug in it can never break the captions. */
export function safeConvert(converter, transcript, options = {}) {
  const opts = { final: true, context: [], ...options };
  try {
    const out = converter.convert(String(transcript ?? ''), opts);
    if (!Array.isArray(out)) throw new Error('convert() must return an array');
    return out.filter(isSegment);
  } catch (err) {
    console.warn(`[math-captions] converter "${converter && converter.id}" failed:`, err);
    return [{ type: 'text', text: String(transcript ?? '') }];
  }
}

function isSegment(s) {
  if (!s || typeof s !== 'object') return false;
  if (s.type === 'text') return typeof s.text === 'string';
  if (s.type === 'math') return typeof s.latex === 'string';
  return false;
}

/** The LaTeX of all math segments, joined, for scoring and export. */
export function segmentsToLatex(segments) {
  return segments.filter((s) => s.type === 'math').map((s) => s.latex).join(' ');
}

/** A plain-text rendering with $...$ around math, for transcript export. */
export function segmentsToMarkdown(segments) {
  return segments
    .map((s) => (s.type === 'math' ? `$${s.latex}$` : s.text))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}
