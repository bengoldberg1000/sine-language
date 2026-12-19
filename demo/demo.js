// Try-it box on the landing page: the extension's own caption pipeline
// (copied into docs/demo/src by `node tools/devlog.mjs site`), fed typed text
// instead of speech. Same normalization, grammar, dx fill-in as the extension.
import { CaptionPipeline } from './src/lib/pipeline.js';
import grammar from './src/converters/grammar.js';

const input = document.getElementById('try-input');
const out = document.getElementById('try-output');
const pipeline = new CaptionPipeline(grammar);

function show(text, target = out) {
  target.textContent = '';
  if (!text.trim()) return;
  pipeline.clear();
  const segments = pipeline.convert(text);
  const out = target;
  // A formula on its own is drawn large, like the caption box does.
  const alone = segments.filter((s) => s.type === 'math').length === 1 && segments.every((s) => s.type === 'math' || !(s.text || '').trim());
  for (const seg of segments) {
    if (seg.type === 'math' && seg.latex && seg.latex.trim()) {
      const span = document.createElement('span');
      span.className = 'try-math';
      try {
        window.katex.render(seg.latex, span, { throwOnError: true, strict: 'ignore', displayMode: alone });
      } catch {
        span.textContent = seg.spoken || seg.latex;
      }
      span.dataset.latex = seg.latex;
      out.appendChild(span);
    } else if (seg.text) {
      out.appendChild(document.createTextNode(seg.text));
    }
  }
}

let timer = 0;
input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => show(input.value), 120); });
document.querySelectorAll('[data-say]').forEach((b) => b.addEventListener('click', () => {
  input.value = b.dataset.say;
  show(input.value);
}));
out.dataset.ready = '1';
show(input.value);

