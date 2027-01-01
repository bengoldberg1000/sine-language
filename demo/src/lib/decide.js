import { fixSigns } from './arithmetic.js';
import { fixGrouping } from './identities.js';
// Math or talk? Context-aware decisions around the converter.
//
// A teacher says a lot of math-sounding words that are not formulas
// ("we integrate with respect to y first"), and sometimes describes a formula
// without saying it in the usual order ("x from 0 to 8 and y from the cube
// root of x to 2"). The converter reads one line at a time and cannot tell
// these apart. This file looks at the words around a phrase (earlier lines,
// and later words in the same line, which are re-read as Chrome sends more)
// and decides:
//
//  before the converter (decideText):
//   - "a y cubed", "do a u substitution": "a" is the article, not the letter a
//   - "u substitution" is a method's name, not u times something
//   - "inner interval", "double interval": Chrome/Whisper mishearing "integral"
//   - "x from 0 to 8 and y from cube root of x to 2", or "the limits of
//     integration ... cube root of x up to 2 and 0 up to 8", while talking about
//     integrals: write the iterated integral a teacher has on the board
//  after the converter (decideSegments):
//   - "integrate with respect to y first", "the inner integral with respect to
//     x": an integral with nothing to integrate is talk; show the words
//   - "it says dy dx" while integrating: the differentials dy dx, not dy/dx
//   - a lone function name ("get arctangent", "the log") is a word
//
// Pure functions; used by CaptionPipeline.convert (src/lib/pipeline.js).

const VAR = '(?:[a-z]|theta|phi|rho)';
const INTEGRATION_TALK = /\b(integra\w*|antiderivative|double integral|iterated|limits of integration|dy dx|dx dy|dr d theta|d theta dr|region)\b/i;
const DERIVATIVE_TALK = /\b(derivative|differentiat\w*|slope|rate of change|tangent line|implicit)\b/i;

// ---------------------------------------------------------------- text, before
export function decideText(text, { contextText = '', contextSegments = [] } = {}) {
  let t = String(text);
  // "integral" misheard as "interval" after words that only go with integrals.
  t = t.replace(/\b(inner|outer|double|triple|iterated|definite|indefinite|improper)\s+interval(s?)\b/gi, '$1 integral$2');
  // "u substitution", "u sub", "a u-substitution": the method's name.
  // "u sub 0", "U sub I" are subscripts, so "sub" needs a non-math word after it.
  t = t.replace(/\b[uU][- ]?(substitution|sub|subs)\b(?!\s+(?:[a-zA-Z]|\d+|zero|one|two|three|naught|nought|knot|not|plus|minus|times|over|equals|squared|cubed|prime)\b)/g, (m, w) => (w.toLowerCase() === 'substitution' ? 'zqusubstitution' : 'zqusub'));
  // "our tangent" heard for "arctangent" ("integrate that and get our tangent").
  t = t.replace(/\b(get|gets|got|gives?|giving|is|be|equals|of|an?)\s+our\s+tangent\b(?!\s+(line|lines|plane|vector|space|direction|slope))/gi, '$1 arctangent');
  // The article "a" before a variable: "got a y cubed", "was a dy dx", "do a zqusub".
  t = t.replace(/\b(got|have|has|had|get|gets|do|does|did|doing|with|need|needs|want|use|uses|using|call|called|just|was|it['\u2019]s|its|there['\u2019]s|theres|here['\u2019]s|that['\u2019]s|like|as|for|make|makes|take|takes|pick|choose|still|then|now)\s+a\s+(?=(?:[ac-z]|dy|dx|du|dt|dz|zqusub\w*)\b(?!\s*(?:b|c)\b))/g, '$1 zqarticlea ');
  // Letters heard as words right after "with respect to": "with respect to why".
  t = t.replace(/\b(respect to|in terms of)\s+(ex|why|zee|zed|tea|you)\b/gi, (m, a, w) => `${a} ${{ ex: 'x', why: 'y', zee: 'z', zed: 'z', tea: 't', you: 'u' }[w.toLowerCase()]}`);
  // "a product of linear factors lambda minus 2 lambda minus 3", "factors as x minus 2
  // x minus 3": each factor starts again at the same letter, and the board writes
  // (x - 2)(x - 3). Only right after a factoring cue.
  t = t.replace(/\b(product of (?:the |two |three |linear |its )*factors|factors? (?:as|into|to|are)|factor(?:ed|s|izes?)? (?:it |this |that )?(?:as|into|to)|factored form(?: is)?|factorization(?: is)?)\s+((?:[a-zA-Z]|lambda|theta|alpha|beta|mu|omega))\s+(plus|minus)\s+(\w+)((?:\s+(?:times\s+)?\2\s+(?:plus|minus)\s+\w+)+)(?!\s+(?:squared|cubed|to the|over|times|x\b))/gi, (m, cue, v, op, n, rest) => {
    const factors = [`${v} ${op} ${n}`, ...[...rest.matchAll(new RegExp(`(?:times\\s+)?(${v}\\s+(?:plus|minus)\\s+\\w+)`, 'gi'))].map((x) => x[1])];
    if (factors.some((f) => !/\s(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|[a-zA-Z])$/.test(f))) return m;
    return `${cue} ${factors.map((f) => `open paren ${f} close paren`).join(' ')}`;
  });
  // "c must be equal to minus 2a minus b", "x has to equal 4", "x is now equal to 5",
  // "a is exactly equal to b plus 1": the board writes "=". Only right after a letter,
  // a number or the end of a term, so "this is just equal to" stays talk.
  {
    const TERM = "(?:[a-zA-Z]|\\d+(?:\\.\\d+)?|squared|cubed|prime|theta|lambda|alpha|beta|gamma|delta|epsilon|sigma|omega|phi|mu|pi|naught|zero|one|two|three)";
    const MODAL = "(?:must|has to|have to|had to|should|would|will|is going to|are going to|needs to|need to|ends up being|ended up being|turns out to be|turned out to be)";
    const ADVERB = "(?:now|just|exactly|always|then|simply|also|still|actually|really|precisely|therefore|thus|indeed|of course|in fact)";
    t = t.replace(new RegExp(`\\b(${TERM})\\s+(?:${MODAL}\\s+(?:be\\s+)?(?:${ADVERB}\\s+)?(?:equal to|equals|equal)|(?:is|are|was)\\s+${ADVERB}\\s+(?:equal to|equals|equal)|(?:${MODAL})\\s+be\\s+the same as)\\b(?=\\s+(?!to each\\b|each other\\b|to one another\\b|in\\b|so\\b|and\\b|because\\b)\\S)`, 'g'), '$1 equals');
    // "x is going to be positive", "n has to be negative": x > 0 like "x is positive"
    // (the converter alone dropped the words).
    t = t.replace(new RegExp(`\\b(${TERM})\\s+(?:${MODAL}\\s+be|will be|would be|is always|is still|is now|stays|remains)\\s+(positive|negative|non-?negative|non-?zero)\\b`, 'g'), '$1 is $2');
    // "x turns out to be 3", "y is going to be 2x", "u works out to negative 4": also "=",
    // "if g is positive I'm pointing the same way" (real Chrome, 22 Dec): the speaker's "I" is not i.
    t = t.replace(new RegExp(`\\b(${TERM})\\s+is\\s+(positive|negative)(?=\\s+(?:I|zqcontract\\w+|zqwordi)\\b)`, 'g'), (m, v, s) => `${v} is ${s === 'positive' ? 'greater' : 'less'} than 0`);
    // but only when a number comes next ("x is going to be positive" stays talk).
    t = t.replace(new RegExp(`\\b(${TERM})\\s+(?:turns out to be|turned out to be|comes out to be|comes out to|came out to be|works out to be|works out to|ends up being|ended up being|is going to be|will be|would be|is given by|is just|is simply)\\s+(?=(?:negative |minus )?(?:\\d|zero\\b|one\\b|two\\b|three\\b|four\\b|five\\b|six\\b|seven\\b|eight\\b|nine\\b|ten\\b|pi\\b|half\\b))(?!(?:one|two|three|\\d+) of\\b|(?:one|1) more\\b|(?:one|1)\\s+(?:way|thing|step|case|point|side)\\b|\\S+ times as\\b)`, 'g'), '$1 equals ');
    t = t.replace(new RegExp(`\\b(${TERM})\\s+(?:can ?not|can['\u2019]t|does not|doesn['\u2019]t|will not|won['\u2019]t|should not|shouldn['\u2019]t|must not|is never|is not allowed to)\\s+(?:be\\s+)?(?:equal to|equals|equal)\\b`, 'g'), '$1 is not equal to');
  }
  // "Ellen" heard for "ln" before math.
  t = t.replace(/\bellen\b(?=\s+(?:of|absolute|[a-z]\b|\d|x|y))/gi, 'ln');
  // "an intractable integral to one that ...": talk, not bounds.
  t = t.replace(/\b((?:an?|the|this|that|my|our)\s+(?:\w+\s+)?)integral(\s+(?:to|into)\s+(?:one|that|this|an?|the|something|another)\b)/gi, '$1zqintegral$2');
  // "u is the denominator, y^4 + 1": defining u.
  t = t.replace(/\b([a-z])\s+is\s+(?:just\s+)?(?:the|this|that)\s+(?:denominator|numerator|inside|inner part|inner function|exponent|bottom|top|stuff inside)(?:\s+of|\s+which is)?\s+(?=\S)(?!(?:the|this|that|it|a|an)\b)/g, '$1 equals ');
  // "1 / Y ^ 4 + 1": Chrome typed the power sign; the power is just the next token.
  t = t.replace(/\s*\^\s*(\d+|[a-z])\b/g, ' to the $1 power');
  // "an M such that f of M is within ...": a sentence, not set-builder notation.
  // The bar is kept for "the set of x such that", "all x such that", "{ x such that".
  t = t.replace(/\bsuch that\b/gi, (m, at) => (/\b(sets?|all|collection|elements?|points?|numbers?|values?|pairs?|vectors?)\b[^.;]{0,40}$|\{[^}]*$/i.test(t.slice(Math.max(0, at - 60), at))
    || (/\bthere (?:exists?|is|are)\b[^.;,]{0,30}$/i.test(t.slice(0, at)) && !t.slice(at + m.length).trim()) ? m : 'zqsuchthat'));
  t = rewriteBounds(t, contextText, contextSegments);
  return t;
}

// Put placeholders back as words.
export function restoreDecisionWords(segments) {
  const back = (s) => s.replace(/zqsuchthat/g, 'such that').replace(/zqintegral/g, 'integral').replace(/zqarticlea/g, 'a').replace(/zqusubstitution/g, 'u-substitution').replace(/zqusub/g, 'u-sub');
  return segments.map((s) => {
    if (s.type === 'text') return { ...s, text: back(s.text) };
    const out = { ...s };
    if (s.spoken) out.spoken = back(s.spoken);
    if (/zq(articlea|usub|integral|suchthat)/.test(s.latex || '')) out.latex = s.latex.replace(/\\(?:mathrm|text)\{(zq\w+)\}/g, (m, w) => `\\text{${back(w)}}`).replace(/zq(articlea|usub\w*|integral|suchthat)/g, (m) => `\\text{${back(m)}}`);
    return out;
  });
}

// ------------------------------------------------- bounds -> iterated integral
// Two (or three) "VAR from A to B" ranges in a row, while integrals are being
// discussed, describe an iterated integral. Rewritten into the words the
// converter already knows: "the integral from A to B of the integral from C to
// D of <integrand> dy dx". Which range is inner: one whose bounds mention the
// other's variable; otherwise the order of the most recent "dy dx"; otherwise
// the spoken order (first said = outer).
const RANGE_VERB = '(?:(?:is |are )?(?:goes|going|go|runs|running|ranges|ranging|varies|varying|between)\\s+)?';
// A bound is a few words; "of" only inside "cube root of x", "log of 2", ...
const BOUND = "((?:(?:(?<=\\b(?:root|log|ln|sine|sin|cosine|cos|tan|tangent|exp|f|g|h)\\s)of\\s?)|(?:(?!\\b(?:from|to|and|then|while|so|which|where|with|of|dx|dy|dz|dt|we|i|you)\\b)[\\w.']+\\s?)){1,7}?)";
const RANGE_RE = new RegExp(`\\b(${VAR})\\s+${RANGE_VERB}from\\s+${BOUND}\\s*(?:to|up to|until|through)\\s+${BOUND}(?=\\s*(?:,|\\band\\b|\\bthen\\b|\\bof\\b|\\bwith\\b|\\bwhile\\b|\\bso\\b|\\bdx|\\bdy|\\bdz|\\bdt|$|\\s(?:${VAR})\\s+${RANGE_VERB}from\\b))`, 'gi');
const NUMBER_WORDS = /^(zero|one|two|three|four|five|six|seven|eight|nine|ten|\d+)$/i;

function mentionsVar(bound, v) {
  return new RegExp(`(^|\\s)${v}(\\s|$)`, 'i').test(bound);
}

function lastDifferentialOrder(text) {
  const m = [...String(text).matchAll(/\bd ?([a-z]|theta)\s+d ?([a-z]|theta)\b/gi)].filter((x) => x[1] !== x[2]);
  return m.length ? [m[m.length - 1][1].toLowerCase(), m[m.length - 1][2].toLowerCase()] : null;
}

// The integrand named earlier: "the integrand, this 1 over y to the 4th plus 1".
function integrandFromContext(contextSegments, text = '') {
  // Said in the words themselves: "the integrand is 1 over y to the fourth plus 1 and ..."
  const said = String(text).match(/\bintegrand\s+(?:is|was|here is|which is|this)\s+(.+?)\s+(?:and|so|but|which|we|i|it|then)\b/i);
  if (said && said[1].split(' ').length <= 12) return said[1];
  for (let i = contextSegments.length - 1; i > 0; i--) {
    const s = contextSegments[i], before = contextSegments[i - 1];
    if (s.type === 'math' && before.type === 'text' && /\bintegrand\s*(?:is|was|here|this|which is)?\s*$/i.test(before.text) && s.spoken) return s.spoken;
  }
  for (let i = contextSegments.length - 1; i >= 0; i--) {
    const s = contextSegments[i];
    const m = s.type === 'math' && /\\int/.test(s.latex) && s.spoken && s.spoken.match(/\bof\s+(.+?)\s*(?:d\s?[a-z](?:\s+d\s?[a-z])*)?\s*$/i);
    if (m && !/\bintegral\b/.test(m[1])) return m[1];
  }
  return '';
}

const OTHER_VAR = { x: 'y', y: 'x', r: 'theta', theta: 'r', u: 'v', v: 'u', s: 't', t: 's' };
// "integral of 1 over y to the fourth plus 1 dy dx" said earlier: its integrand and order.
const INTEGRAL_PHRASE = /\b(?:the\s+)?(?:double\s+|iterated\s+|triple\s+)?integral\s+of\s+(.+?)\s+d\s?([a-z]|theta)\s+d\s?([a-z]|theta)\b/i;

function rewriteBounds(text, contextText, contextSegments) {
  const talk = INTEGRATION_TALK.test(`${contextText} ${text}`);
  let t = text;
  // "limits of integration ... cube root of x up to 2 and 0 up to 8": ranges
  // without variables; the variables come from the latest "dy dx".
  const lim = talk && t.match(/^(.*?\b(?:limits|bounds)(?: of integration)?\b.{0,60}\b(?:are|is|be|as|now)\s+)((?:(?!\b(?:to|and)\b).){1,40}?)\s+(?:up to|to)\s+((?:(?!\b(?:to|and)\b).){1,40}?)\s+and\s+((?:(?!\b(?:to|and)\b).){1,40}?)\s+(?:up to|to)\s+(\S+(?:\s+(?:over|pi|root|squared|cubed|of|[a-z]|\d+))*?)(?=\s*$|\s+(?:so|now|okay|ok|then|first|well|alright|but|because|which|and then|i|we)\b)/i);
  if (lim) {
    const tail = /[.,;]$/.test(lim[5]) ? lim[5].slice(-1) : '';
    const ranges = [{ lo: lim[2], hi: lim[3] }, { lo: lim[4], hi: tail ? lim[5].slice(0, -1) : lim[5] }];
    let order = lastDifferentialOrder(`${contextText} ${t}`);
    if (!order) {
      // No "dy dx" yet: a range that uses a variable runs inside that variable.
      const dep = ranges.findIndex((r) => /(^|\s)([xyt])(\s|$)/.test(`${r.lo} ${r.hi}`));
      if (dep < 0) return t;
      const outerV = `${ranges[dep].lo} ${ranges[dep].hi}`.match(/(^|\s)([xyt])(\s|$)/)[2];
      order = [OTHER_VAR[outerV] || 'y', outerV];
    }
    const [inner, outer] = order;
    const innerR = ranges.find((r) => mentionsVar(`${r.lo} ${r.hi}`, outer)) || ranges[0];
    const outerR = ranges.find((r) => r !== innerR);
    const integrand = integrandFromContext(contextSegments, lim[1]) || integrandFromContext([], contextText);
    return `${lim[1]}the integral from ${outerR.lo} to ${outerR.hi} of the integral from ${innerR.lo} to ${innerR.hi} of ${integrand ? `${integrand} ` : ''}d${inner} d${outer}${tail}${t.slice(lim[0].length)}`;
  }
  // "integrate with respect to y from cube root of x up to 2": one integral with bounds.
  const one = t.match(new RegExp(`\\b(?:integrate|integrating|integral)\\s+(?:it\\s+|this\\s+)?with respect to\\s+(${VAR})\\s+from\\s+${BOUND}\\s*(?:to|up to|until)\\s+${BOUND}(?=\\s*(?:,|\\band\\b|\\bthen\\b|\\bso\\b|$))`, 'i'));
  if (one && !/\b(curve|bottom|top|left|right|line|point|region|graph|edge|boundary)\b/i.test(`${one[2]} ${one[3]}`)) {
    return `${t.slice(0, one.index)}the integral from ${one[2].trim()} to ${one[3].trim()} of d${one[1].toLowerCase()}${t.slice(one.index + one[0].length)}`;
  }
  // "from x equals 0 to 8 and y equals cube root of x to 2", "x is between 0 and 8":
  // say them the usual way first.
  const u = t
    // (not "the integral from x equals 1 to x equals 3": said in full, the converter reads it)
    .replace(new RegExp(`\\bfrom\\s+(${VAR})\\s+(?:equals|equal to|is)\\s+(?!\\S+(?:\\s+\\S+){0,3}?\\s+to\\s+\\1\\s+(?:equals|equal to|is)\\b)`, 'gi'), '$1 from ')
    .replace(new RegExp(`\\band\\s+(${VAR})\\s+(?:equals|equal to|is)\\s+(?=(?:(?!\\band\\b).)+?\\s(?:to|up to)\\s)`, 'gi'), 'and $1 from ')
    .replace(new RegExp(`\\b(${VAR})\\s+(?:is\\s+|are\\s+|lies\\s+|goes\\s+|runs\\s+)?between\\s+${BOUND}\\s+and\\s+${BOUND}(?=\\s*(?:,|\\band\\b|\\bthen\\b|\\bof\\b|$))`, 'gi'), '$1 from $2 to $3');
  // Bounds given one at a time: "the lower bound for x is 0, the upper bound is
  // y cubed, and for y it's 0 and 2". Say them as ranges; a bound with no
  // variable named takes the inner variable of the latest "dx dy".
  const IS = "(?:is|equals|will be|is going to be|is just|was)";
  const FORV = `(?:\\s+(?:for|of|on|in)\\s+(${VAR}))?`;
  const order0 = lastDifferentialOrder(`${contextText} ${t}`);
  const v = u
    .replace(new RegExp(`\\b(?:the\\s+)?(?:lower|bottom)\\s+(?:bound|limit)${FORV}\\s+${IS}\\s+${BOUND}\\s*(?:,|and|then|so)?\\s*(?:the\\s+)?(?:upper|top)\\s+(?:bound|limit|one)${FORV}\\s+${IS}\\s+${BOUND}(?=\\s*(?:,|\\band\\b|\\bthen\\b|\\bso\\b|$))`, 'gi'),
      (m, v1, lo, v2, hi) => { const name = v1 || v2 || (order0 && order0[0]); return name ? `${name} from ${lo.trim()} to ${hi.trim()} ` : m; })
    .replace(new RegExp(`\\b(?:and\\s+)?for\\s+(${VAR})\\s+(?:it['’]s|it is|we have|it goes from|we go from|it runs from)\\s+${BOUND}\\s+(?:and|to|up to)\\s+${BOUND}(?=\\s*(?:,|\\bthen\\b|\\bso\\b|$))`, 'gi'), (m, a, lo, hi) => `and ${a} from ${lo.trim()} to ${hi.trim()} `);
  const found0 = [...v.matchAll(RANGE_RE)];
  if (found0.length >= 2 && v !== u) return rewriteBounds(v.replace(/\s+/g, ' ').trim(), contextText, contextSegments);
  const found = [...u.matchAll(RANGE_RE)];
  if (found.length < 2) return t;
  for (let i = 0; i + 1 < found.length; i++) {
    const group = [found[i]];
    for (let j = i + 1; j < found.length; j++) {
      const prev = group[group.length - 1];
      const gap = u.slice(prev.index + prev[0].length, found[j].index);
      if (!/^\s*(,|and|then|and then|,? and)?\s*$/i.test(gap)) break;
      group.push(found[j]);
      if (group.length === 3) break;
    }
    if (group.length < 2) continue;
    const ranges = group.map((m) => ({ v: m[1].toLowerCase(), lo: m[2].trim(), hi: m[3].trim() }));
    if (new Set(ranges.map((r) => r.v)).size !== ranges.length || ranges.some((r) => !r.lo || !r.hi)) continue;
    // Integral talk nearby, or one range's bounds use another's variable ("y from 0 to x").
    const dependent = ranges.some((a) => ranges.some((b) => a !== b && mentionsVar(`${a.lo} ${a.hi}`, b.v)));
    if (!talk && (!dependent || ranges.every((r) => /^[nkijm]$/.test(r.v)) || /\b(sum|series|sigma|product)\b/i.test(u.slice(0, group[0].index)))) continue;
    if (/\b(sum|series|sigma)\b/i.test(u.slice(0, group[0].index)) && !/\bintegra/i.test(u.slice(0, group[0].index))) continue;
    const start = group[0].index, end = group[group.length - 1].index + group[group.length - 1][0].length;
    let before = u.slice(0, start), rest = u.slice(end);
    // The speaker goes on to say the integral in full ("... then the integral from x equals 1
    // to x equals 3 ..."): the ranges were talk leading up to it, and the said one is shown.
    if (/\bintegral\s+(?:from|of)\b/i.test(rest) && !/^\s*,?\s*(?:of|for)\b/i.test(rest)) continue;
    let integrand = '', diffOrder = lastDifferentialOrder(contextText);
    const of = rest.match(/^\s*,?\s*(?:of|for)\s+(.+?)(?=\s+(?:and then|so|which|where|we|i)\b|$)/i);
    const said = before.match(INTEGRAL_PHRASE);
    if (of) {
      // Differentials said with the integrand ("... of x y dx dy") give the order: keep it as said.
      const saidDiffs = of[1].match(/\s(d\s?(?:[a-z]|theta)(?:\s+d\s?(?:[a-z]|theta))+)\s*$/i);
      if (saidDiffs) {
        const vs = saidDiffs[1].toLowerCase().split(/\s+(?=d)/).map((d) => d.replace(/^d\s?/, ''));
        if (vs.length === ranges.length && vs.every((v) => ranges.some((r) => r.v === v))) diffOrder = vs;
      }
      integrand = of[1].replace(/\s*(?:d\s?[a-z](?:\s+d\s?[a-z])*)\s*$/i, '');
      rest = rest.slice(of[0].length);
    } else if (said) {
      // "the double integral of f dy dx where y goes from ..." : one formula.
      integrand = said[1];
      diffOrder = [said[2].toLowerCase(), said[3].toLowerCase()];
      before = before.slice(0, said.index);
    } else {
      const ctx = `${contextText}`.match(new RegExp(INTEGRAL_PHRASE.source + '(?![\\s\\S]*\\bintegral\\s+of\\b)', 'i'));
      if (ctx) { integrand = ctx[1]; diffOrder = [ctx[2].toLowerCase(), ctx[3].toLowerCase()]; }
      else integrand = integrandFromContext(contextSegments, before) || integrandFromContext([], contextText);
    }
    const ordered = orderRanges(ranges, diffOrder);
    const diffs = ordered.slice().reverse().map((r) => `d${r.v}`).join(' ');
    before = before.replace(/\b(the\s+)?(double\s+|triple\s+|iterated\s+)?integral\s+(over\s+|where\s+|with\s+|as\s+|from\s+)?$/i, '')
      .replace(/\b(integrate|integrating)\s+(over\s+)?$/i, '').replace(/\b(where|for|with|so|and)\s*$/i, '');
    const phrase = `${ordered.map((r) => `the integral from ${r.lo} to ${r.hi}`).join(' of ')} of ${integrand ? `${integrand} ` : ''}${diffs}`;
    return `${before} ${phrase} ${rest}`.replace(/\s+/g, ' ').trim();
  }
  return t;
}

function orderRanges(ranges, diffOrder) {
  // Outer first. A range whose bounds use another range's variable sits inside it.
  const depends = (a, b) => mentionsVar(`${a.lo} ${a.hi}`, b.v);
  const out = ranges.slice();
  out.sort((a, b) => {
    if (depends(a, b)) return 1;
    if (depends(b, a)) return -1;
    // Polar: r runs inside theta.
    if (/^(r|rho)$/.test(a.v) && b.v === 'theta') return 1;
    if (/^(r|rho)$/.test(b.v) && a.v === 'theta') return -1;
    if (diffOrder) {
      const ia = diffOrder.indexOf(a.v), ib = diffOrder.indexOf(b.v);
      if (ia >= 0 && ib >= 0) return ib - ia; // diffOrder is inner-first
    }
    return ranges.indexOf(a) - ranges.indexOf(b);
  });
  return out;
}

// ------------------------------------------------------------ segments, after
const WRT = new RegExp(`\\b(?:with )?(?:respect to|in terms of|w r t|wrt)\\s+${VAR}\\b`, 'i');
// Only integral signs, commas, variables and differentials: no integrand.
export function isEmptyIntegral(latex) {
  const l = String(latex || '');
  return /\\i+nt\b/.test(l) && !l.replace(/\\i+nt\b|\\,|\\quad|,|\\theta|\b(?:d\s?)?[a-z]\b|\s/g, '').length;
}
// Each "with respect to" follows the integral word itself ("integrate with
// respect to y", "integrate it with respect to y"), so nothing is integrated.
function everyWrtIsBare(spoken) {
  const all = spoken.match(new RegExp(WRT.source, 'gi')) || [];
  const bare = spoken.match(/\b(?:integrat\w*|integrals?|antiderivatives?|and|then|next|first)\s+(?:(?:first|next|again|now|it|this|that|them)\s+)?(?:with )?(?:respect to|in terms of|w r t|wrt)\b/gi) || [];
  if (!/\b(integrat\w*|integrals?|antiderivatives?)\b/i.test(spoken) && !/^(?:(?:and|then|next|now)\s+)+(?:with )?respect to\s+\S+(\s+\w+)?$/i.test(spoken)) return false;
  return all.length > 0 && bare.length === all.length;
}
// "of x squared" or "from 0 to 1" continues the formula; "from the bottom curve" does not.
function continuesFormula(next) {
  return /^of\b/i.test(next) || /^from\s+(?!the\b|this\b|that\b|a\b|an\b|our\b|here\b|there\b)/i.test(next);
}
function proseWithVariables(spoken) {
  const re = new RegExp(`(\\b(?:with )?(?:respect to|in terms of|w r t|wrt)\\s+)(${VAR})\\b`, 'gi');
  const out = []; let at = 0, m;
  while ((m = re.exec(spoken))) {
    out.push({ type: 'text', text: spoken.slice(at, m.index + m[1].length) });
    const v = m[2].toLowerCase();
    out.push({ type: 'math', latex: v.length === 1 ? v : `\\${v}`, spoken: m[2], confidence: 1, decided: 'prose-wrt' });
    at = m.index + m[0].length;
  }
  if (at < spoken.length) out.push({ type: 'text', text: spoken.slice(at) });
  return out;
}
const LONE_FUNCTION = /^\s*\\(tan|sin|cos|sec|csc|cot|log|ln|exp|sinh|cosh|tanh)\s*$/;

export function decideSegments(segments, { contextText = '', text = '', contextSegments = [] } = {}) {
  const talk = `${contextText} ${text}`;
  const integrating = INTEGRATION_TALK.test(talk);
  const out = [];
  segments.forEach((s, i) => {
    if (s.type !== 'math') { out.push(s); return; }
    const spoken = String(s.spoken || '').trim();
    const next = segments[i + 1];
    const nextText = next && next.type === 'text' ? next.text.trim() : '';
    // 1. "integrate with respect to y first", "the inner integral with respect
    // to x and then the outer integral with respect to y": integrals with
    // nothing to integrate are talk. Keep the words, show the variables.
    if (isEmptyIntegral(s.latex) && WRT.test(spoken) && everyWrtIsBare(spoken) && !/\bof\b/.test(spoken) && !continuesFormula(nextText)) {
      out.push(...proseWithVariables(spoken));
      return;
    }
    // 2. "dy dx" said on its own while integrating: the differentials.
    const dd = s.latex.match(/^\s*(a\s*)?\\frac\{d\s*([a-z]|\\theta)\}\{d\s*([a-z]|\\theta)\}\s*$/);
    if (dd && /^(?:(?:a|now|it's|is|then|so|and)\s+)*d\s?\S+\s+d\s?\S+$/i.test(spoken) && integrating && !DERIVATIVE_TALK.test(talk)
      && !/^(=|equals|is|of|at)\b/i.test(nextText)) {
      if (dd[1]) out.push({ type: 'text', text: 'a ' });
      out.push({ ...s, latex: `d${dd[2]} \\, d${dd[3]}`, decided: 'differentials' });
      return;
    }
    // 2b. "... of N sub x minus M sub y dy dx" while integrating: an integrand
    // followed by two differentials, not the integrand times dy/dx.
    const tail = s.latex.match(/^(.*[A-Za-z0-9})])\s*(?:\\cdot\s*)?\\frac\{d\s*([a-z]|\\theta)\}\{d\s*([a-z]|\\theta)\}\s*$/);
    // The two differentials themselves do not count as integration talk here.
    const talkBefore = `${contextText} ${text.replace(/\bd\s?\S+\s+d\s?\S+\s*$/i, '')}`;
    if (tail && tail[2] !== tail[3] && INTEGRATION_TALK.test(talkBefore.replace(/\b(dy dx|dx dy|dr d theta|d theta dr)\b/gi, ' ')) && !DERIVATIVE_TALK.test(talk) && /\bd\s?\S+\s+d\s?\S+$/i.test(spoken)
      && !/^(=|equals|is|of|at)\b/i.test(nextText) && !/=/.test(tail[1])) {
      out.push({ ...s, latex: `${tail[1]} \\, d${tail[2]} \\, d${tail[3]}`, decided: 'differentials' });
      return;
    }
    // 3. "get arctangent", "take the log": a function name alone is a word.
    if (LONE_FUNCTION.test(s.latex) && spoken) { out.push({ type: 'text', text: spoken }); return; }
    // 5. "negative 3 squared is 9": arithmetic says the minus sign is inside the square.
    const signed = fixSigns(s.latex);
    if (signed !== s.latex) { out.push({ ...s, latex: signed, decided: 'signed power' }); return; }
    // 6. "sine of pi over 2 minus theta equals cosine theta": false as written, true with the
    //    difference inside the sine. The math says which grouping was meant.
    const grouped = fixGrouping(s.latex);
    if (grouped !== s.latex) { out.push({ ...s, latex: grouped, decided: 'true grouping' }); return; }
    out.push(s);
  });
  return attachEvaluationBars(mergeText(out), contextSegments, contextText);
}

// "1/4 ln(y^4 + 1) ... evaluating it between y equal to 0 and y equal to 2":
// the bounds belong on an evaluation bar after the formula just said, the way
// a teacher writes it. Only within one line (it is redrawn anyway).
const EVAL_WORDS = /\b(evaluat\w*|plug(?:ging)? in|plugged in)\b(?:(?!\b(?:integral|integrate)\b).){0,60}\b(between|from|at)\b[^.]*$/i;
function boundsOf(seg) {
  const m = seg && seg.type === 'math' && seg.latex.match(/^\s*(?:([a-z])\s*=\s*)?([^,=]+?)\s*(?:,\s*(?:\\quad)?|\\quad|:)\s*(?:([a-z])\s*=\s*)?([^,=]+?)\s*$/);
  if (!m || (m[1] && m[3] && m[1] !== m[3]) || !/\b(and|to)\b/i.test(String(seg.spoken || 'and'))) return null;
  return [m[2], m[4]];
}
const withBar = (f, [a, b]) => ({ ...f, latex: `${f.latex} \\Big|_{${a}}^{${b}}`, decided: 'evaluation-bar' });
const barable = (f) => f && f.type === 'math' && !/\\Big\|/.test(f.latex) && (!/=/.test(f.latex) || /^\s*\\int/.test(f.latex));

function attachEvaluationBars(segs, contextSegments = [], contextText = '') {
  // The line broke right after the formula ("... 1/4 log(y^4 + 1) I'm evaluating"
  // / "it between the endpoints of y = 0 and y = 2"): redraw that formula here with its bar.
  const lastCtx = [...contextSegments].reverse().find((s) => s.type === 'math');
  if (segs.length > 1 && segs[0].type === 'text' && segs[0].text.length <= 90 && barable(lastCtx)
    && EVAL_WORDS.test(`${contextText.split(' ').slice(-4).join(' ')} ${segs[0].text}`)) {
    const bounds = boundsOf(segs[1]);
    if (bounds) segs = [segs[0], withBar(lastCtx, bounds), ...segs.slice(2)];
  }
  for (let i = 2; i < segs.length; i++) {
    const words = segs[i - 1], f = segs[i - 2];
    if (words.type !== 'text' || words.text.length > 90 || !EVAL_WORDS.test(words.text) || !barable(f)) continue;
    const bounds = boundsOf(segs[i]);
    if (bounds) segs[i - 2] = withBar(f, bounds);
  }
  return segs;
}

function mergeText(segs) {
  return segs.reduce((acc, s) => {
    const last = acc[acc.length - 1];
    if (s.type === 'text' && last && last.type === 'text') last.text += (/\s$/.test(last.text) || /^\s/.test(s.text) ? '' : ' ') + s.text;
    else acc.push({ ...s });
    return acc;
  }, []);
}
