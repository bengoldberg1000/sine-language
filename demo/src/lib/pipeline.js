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
import { recognizerSpellings } from './spellings.js';
import { hearWithContext, quality as hearQuality } from './hear.js';
import { hearTopicWords } from './topic-words.js';
import { lectureVocabulary, reviseText } from './revise.js';
import { applyCapitals } from './capitals.js';
import { applySelfCorrections, startsWithCorrection, endsWithCorrectionCue } from './corrections.js';

// Chrome's speech service writes spoken single letters as capitals ("cos X"),
// so capitals carry no meaning here. Lowercase lone letters, but keep the
// pronoun "I" and anything after "capital"/"big", which the converter handles.
export function normalizeTranscript(text) {
  // A speaker taking something back ("x squared, sorry, x cubed"): keep the repair (corrections.js).
  // The right words written the recognizer's way ("DDX of", "SecXDX", "x sub1"): spellings.js.
  text = recognizerSpellings(text);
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
const X_AFTER = /^(gets|goes|approaches|tends|increases|decreases|grows)$/; // "as ex gets larger"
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
const COEF_FRACTIONS = { 2: ['half', 'halves'], 3: ['third', 'thirds'], 4: ['fourth', 'fourths'], 5: ['fifth', 'fifths'], 6: ['sixth', 'sixths'], 8: ['eighth', 'eighths'], 12: ['twelfth', 'twelfths'] };
const NUM_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const DERIV_VAR = '(?:[a-z]|theta|phi|psi|rho|omega|alpha|beta|gamma|lambda|mu|sigma|tau)';
const DERIV_POWER = '(?: (?:squared|cubed))?';
const DERIVATIVE_BY = new RegExp(
  `\\b((?:multipl\\w*|divid\\w*) (?:\\w+ ){0,2})?` +
  `((?:d|partial|del)${DERIV_POWER}(?: ${DERIV_VAR})?) by ` +
  `((?:d|partial|del) ${DERIV_VAR}\\b)`, 'gi');

const SMALL_NUMBER = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS_NUMBER = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const I_VERB = "am|was|do|did|don't|didn't|have|had|haven't|can|can't|could|would|will|won't|should|might|must|need|needed|want|wanted|know|knew|think|thought|mean|meant|get|got|see|saw|say|said|read|use|used|like|love|hope|guess|bet|just|always|never|also|really|actually|still|already|only|went|go|take|took|put|write|wrote|call|called|tell|told|ask|asked|gave|give|made|make|start|started|try|tried|added|add|multiply|multiplied|divide|divided|subtract|subtracted|spent|bought|paid|forgot|remember|understand|believe|wonder|promise|noticed|notice|picked|pick|chose|choose|look|looked|find|found|end|ended|wind|keep|kept|let|feel|felt|heard|hear|drew|draw|plug|plugged|move|moved|change|changed|come|came|work|worked|showed|show|talked|talk|mentioned|set|leave|left|said|now|almost|better|distribute|distributed|eliminate|eliminated|traded|remove|removed|taught|convert|converted|combine|combined|simplify|simplified|cancel|canceled|solve|solved|show|showed|learned|teach|is"; // "is" never follows the letter i in talk the recognizer writes this way ("so i is")... kept last on purpose
function spokenStyleText(text) {
  let t = text;
  // "muhammad and i are talking", a stuttered "i i see him", lower-case "ap music theory", "sixteen ninetieths"
  t = t.replace(/\b([a-z]{3,}) and i (?=are\b|were\b)/g, '$1 and zqwordi ');
  t = t.replace(/\bi i (?=[a-z]{2,})/g, 'I ');
  t = t.replace(/\b(my|an|the|in|for|your|his|her) ap (?=music|calculus|calc\b|statistics|stats\b|physics|chemistry|biology|class|classes|exam|test|course|courses|students?)/g, '$1 AP ');
  t = t.replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?: (one|two|three|four|five|six|seven|eight|nine))? (thirtieth|fortieth|fiftieth|sixtieth|seventieth|eightieth|ninetieth|hundredth)s?\b/gi, '$1 $2 over $3zqnth').replace(/\b((?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)) (thirtieth|fortieth|fiftieth|sixtieth|seventieth|eightieth|ninetieth)s?\b/gi, '$1 over $2zqnth').replace(/ {2,}/g, ' ').replace(/(thirt|fort|fift|sixt|sevent|eight|ninet)iethzqnth/gi, '$1y').replace(/hundredthzqnth/gi, 'one hundred');
  t = t.replace(/(\b(?:in|since|by|until|year|of|from|around|and) )?\bnineteen (thirty|forty|fifty|sixty|seventy|eighty|ninety)(?: (one|two|three|four|five|six|seven|eight|nine))?\b(?! (?:hundred|thousand|percent|degrees?|over|times|plus|minus)\b)/gi, (m, lead, tens, unit) => (!lead && !unit) ? m : (lead || '') + String(1900 + { thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 }[tens.toLowerCase()] + (unit ? SMALL_NUMBER[unit.toLowerCase()] : 0)));
  // "not three thirty one eighty": two angles said in a row
  t = t.replace(/\bnot (\w+ (?:ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)) (one|two|three) (ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\b/gi, (m, a, h, tens) => `not ${a}, ${{ one: 1, two: 2, three: 3 }[h.toLowerCase()] * 100 + { ten: 10, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 }[tens.toLowerCase()]}`);
  // "a hundred and four", "two hundred six", "one hundred and ninety five" -> 104, 206, 195
  t = t.replace(/\b(a|one|two|three|four|five|six|seven|eight|nine) hundred(?: and)?(?: (twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety))?(?:[ -](one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen))?\b(?! hundred| thousand)/gi, (m, h, tens, unit) => {
    if (!tens && !unit && !/ and$/i.test(m) && /^a$/i.test(h)) return m; // "a hundred" alone stays words
    const n = (/^a$/i.test(h) ? 1 : SMALL_NUMBER[h.toLowerCase()]) * 100 + (tens ? TENS_NUMBER[tens.toLowerCase()] : 0) + (unit ? SMALL_NUMBER[unit.toLowerCase()] : 0);
    return String(n);
  });
  // "x equaling one sixty": a spelled-out way of saying equals
  t = t.replace(/\b(equaling|equalling)\b/gi, 'equals');
  // everyday hundreds: "x equals one sixty", "the cube root of one twenty five", "six fifty times
  // the sine of forty eight", "one oh eight point nine". Only after a word that takes a number.
  const UNIT = 'one|two|three|four|five|six|seven|eight|nine';
  const TENS = 'twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety';
  t = t.replace(new RegExp(`\\b(equals?|equal to|is|was|of|over|times|by|minus|plus|negative|multiply|divide|with|and|or|get|gives?|to|from|at|number|page|problem|exercise|that's|it's|sine|cosine|tangent|not) (${UNIT}) (?:(${TENS})(?: (${UNIT}))?|oh (${UNIT}))\\b(?! (?:hundred|thousand|percent|x\\b|point (?:${UNIT}) (?:${UNIT}|oh|zero) (?:${UNIT}|oh|zero) (?:${UNIT}|oh|zero)))`, 'gi'), (m, lead, h, tens, unit, ohUnit) => {
    if (/^(and|or|to|from|by|with|at)$/i.test(lead) && !/\b(point|equals?|degrees?|root|sine|cosine|tangent|over|times)\b/i.test(t)) return m;
    const n = SMALL_NUMBER[h.toLowerCase()] * 100 + (tens ? TENS_NUMBER[tens.toLowerCase()] + (unit ? SMALL_NUMBER[unit.toLowerCase()] : 0) : SMALL_NUMBER[ohUnit.toLowerCase()]);
    return `${lead} ${n}`;
  });
  t = t.replace(new RegExp(`(^|\\b(?:so|do|multiply|if I do|i do|I do) )(${UNIT}) (${TENS})(?: (${UNIT}))?(?= (?:times|over|plus|minus|divided by) )`, 'gi'), (m, lead, h, tens, unit) => `${lead}${SMALL_NUMBER[h.toLowerCase()] * 100 + TENS_NUMBER[tens.toLowerCase()] + (unit ? SMALL_NUMBER[unit.toLowerCase()] : 0)}`);
  // spoken decimals: "point five oh x", "point twenty five", "one point thirty five", "zero point two five"
  t = t.replace(new RegExp(`(?:\\b(zero|oh|${UNIT}|ten|eleven|twelve|(?:${TENS})(?: (?:${UNIT}))?|\\d+) )?\\bpoint ((?:(?:oh|zero|${UNIT}|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|(?:${TENS})(?: (?:${UNIT}))?)(?: |\\b))+)`, 'gi'), (m, whole, frac, at) => {
    const toks = frac.trim().toLowerCase().split(/\s+/);
    const before = t.slice(Math.max(0, at - 12), at).toLowerCase();
    // "the point two comma three", "at the point one": a point on a graph, left to the grammar
    if (!whole && toks.length === 1 && /\b(the|a|this|that|each|every|which|what) $/.test(before)) return m;
    let digits = '';
    for (let k = 0; k < toks.length; k++) {
      const w = toks[k];
      if (w === 'oh' || w === 'zero') digits += '0';
      else if (TENS_NUMBER[w]) { const u = SMALL_NUMBER[toks[k + 1]] < 10 ? SMALL_NUMBER[toks[k + 1]] : null; digits += String(TENS_NUMBER[w] + (u || 0)); if (u) k++; }
      else digits += String(SMALL_NUMBER[w]);
    }
    let w = '0';
    if (whole) { const lw = whole.toLowerCase(); w = /^\d+$/.test(lw) ? lw : (lw === 'oh' || lw === 'zero') ? '0' : String(lw.split(' ').reduce((a, x) => a + (TENS_NUMBER[x] || SMALL_NUMBER[x] || 0), 0)); }
    return `${w}.${digits}${/\s$/.test(m) ? ' ' : ''}`;
  });
  // angles the free recognizer writes in words: "pi fifteenths minus two pi thirds", "ten pi fifteenths"
  const NTH = { sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, twelfth: 12, fifteenth: 15, sixteenth: 16, eighteenth: 18, twentieth: 20, 'twenty fourth': 24 };
  t = t.replace(/\bpi (twenty fourth|sixth|seventh|eighth|ninth|tenth|twelfth|fifteenth|sixteenth|eighteenth|twentieth)s?\b/gi, (m, o) => `pi over ${NTH[o.toLowerCase()]}`);
  // "mister hann", "okie dok": talk
  t = t.replace(/\b(mister|missus|miss) ([a-z]{2,})\b/g, (m, h, n) => `zqw${h}qz zqw${n}qz`);
  t = t.replace(/\boki?e?y? ?dok(?:e|ey|ie)?\b/gi, 'zqwokayqz');
  t = t.replace(/\b(the|your|my|their) degrees? (?=are|is|of)\b/gi, (m, d) => `zqw${d.toLowerCase()}qz zqwdegreesqz `);
  // Chrome writes numbers from ten up as digits, and the rules below expect that: "in minus
  // eleven equals zero", "forty nine times two", "x plus twenty". One to nine become digits only
  // beside an operation word ("x plus nine", "three times four"); "one" in talk stays a word.
  const TEEN = { ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
  t = t.replace(new RegExp(`\\b(${TENS})(?:[ -](${UNIT}))?\\b(?! hundred)`, 'gi'), (m, tens, unit) => String(TENS_NUMBER[tens.toLowerCase()] + (unit ? SMALL_NUMBER[unit.toLowerCase()] : 0)));
  t = t.replace(/\b(ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)\b(?! hundred)/gi, (m) => String(TEEN[m.toLowerCase()]));
  const OPWORD = 'plus|minus|times|over|equals?|negative|positive|divided by|multiplied by|take away';
  for (let pass = 0; pass < 2; pass++) {
    t = t.replace(new RegExp(`\\b(${OPWORD}|\\d+ and) (zero|two|three|four|five|six|seven|eight|nine)\\b(?! hundred| thousand| (?:of them|ways|things|times a|people|students|more|other))`, 'gi'), (m, op, n) => `${op} ${n.toLowerCase() === 'zero' ? 0 : SMALL_NUMBER[n.toLowerCase()]}`);
    t = t.replace(new RegExp(`\\b(zero|two|three|four|five|six|seven|eight|nine) (?=(?:${OPWORD}|squared|cubed|x|y|n|pi|point \\d)\\b)`, 'gi'), (m, n) => `${n.toLowerCase() === 'zero' ? 0 : SMALL_NUMBER[n.toLowerCase()]} `);
  }
  // a year: "in nineteen eighty nine" is 1989, not 19, 89; "your half angle"; a doubled article "a a fraction"
  t = t.replace(/\b(your|the|a|this|that|our) half angle\b/gi, '$1 zqwhalfqz angle');
  // Not before an operator word: "a plus 0 is a a times 1 is a" is the letter a, then a new statement.
  t = t.replace(/\b(up|have|got|get|is|it's|write|as|with|make) a a (?=[a-z]{3,})(?!(?:times|plus|minus|over|equals?|squared|cubed|divided|prime|transpose|inverse|sub|hat|bar|dot|cross|naught|and|comma)\b)/gi, '$1 a ');
  // lower-case "tv", "t shirt"; a hummed "mm" / "mhm" is not m times m
  t = t.replace(/\b(on|the|a|your|my|watch(?:ing)?) tv\b/g, '$1 TV').replace(/\bt shirts?\b/g, (m) => `T-${m.slice(2)}`);
  t = t.replace(/(^|[.?!,] |\b(?:yeah|okay|ok|so|well|and) )(mm+|mhm+|mm hmm|uh huh)(?= |$)/gi, (m, pre, w) => `${pre}zqw${w.toLowerCase().replace(/ /g, '')}qz`);
  // "two square root of thirty four the cis of what": the question is not the angle; "square roots of three"
  t = t.replace(/\b(?:the )?(cis|cyst|sis) of what\b(?! is)/gi, 'zqwcisqz of what');
  t = t.replace(/\bsquare roots of (?=\w)/gi, 'square root of ');
  // "fourteen thousand seven hundred ninety five dollars and eleven cents", "twelve thousand"
  t = t.replace(/\b(\d{1,3}|two|three|four|five|six|seven|eight|nine) thousand(?: (?:and )?(\d{1,3}|two|three|four|five|six|seven|eight|nine))?\b(?! (?:\w+ )?hundred)/gi, (m, k, rest) => String((/^\d+$/.test(k) ? Number(k) : SMALL_NUMBER[k.toLowerCase()]) * 1000 + (rest ? (/^\d+$/.test(rest) ? Number(rest) : SMALL_NUMBER[rest.toLowerCase()]) : 0)));
  t = t.replace(/\b(\d+) dollars and (\d{1,2}) cents\b/gi, (m, d, c) => `$${d}.${c.padStart(2, '0')}`);
  // "negative seven times positive five is negative 35": the said plus sign is not written
  t = t.replace(/\b(times|multiplied by|divided by|by) positive (?=\d|one\b|[a-z]\b)/gi, '$1 ');
  // factor pairs read as a list: "1 times 12 2 times 6 and 3 times 4"
  t = t.replace(/\b(\d+|one) times (\d+) (?=(?:and )?\d+ times \d+\b)/gi, '$1 times $2, ');
  // stutters the free recognizer writes down as heard: "dw d dt";
  // "sine a pi over two" is sine of pi over two
  t = t.replace(/\b(d[a-z]) d (d[a-z])\b/g, '$1 $2');
  // "partial partial z partial y", "partial w p partial x": a stuttered start of a partial
  // derivative ("partial partial x of f" is the operator and stays)
  t = t.replace(/\bpartial partial (?=[a-z] partial [a-z]\b)/gi, 'partial ').replace(/\bpartial ([a-z]) [pb] partial (?=[a-z]\b)/gi, 'partial $1 partial ');
  // "two time three is six"
  t = t.replace(/\b(\d+|two|three|four|five|six|seven|eight|nine) time (?=(?:\d+|one|two|three|four|five|six|seven|eight|nine) (?:is|equals?|gives)\b)/gi, '$1 times ');
  t = t.replace(/\b(sine|cosine|tangent|secant|cosecant|cotangent) a (?=(?:\d+ )?pi\b)/gi, '$1 of ');
  // entries of a vector read in a row: "3 over under root 11 1 over under root 11 and 1 over under root 11"
  t = t.replace(/\b((?:\d+|one) over (?:under |square )?root (?:of )?\d+) (?=(?:and )?(?:minus |negative )?(?:\d+|one) over (?:under |square )?root\b)/gi, '$1, ');
  // the speaker's "i" written small: only before a verb or after a joining word, never beside math
  if (/\bi\b/.test(t) && !/\bI\b/.test(t)) {
    const MATHY = '(?! (?:squared|cubed|times|plus|minus|equals?|hat|sub|over|theta|omega|pi|x|y|z|t|j|k|to the|is equal|is the (?:imaginary|square))\\b)';
    t = t.replace(new RegExp(`\\bi(?= (?:${I_VERB})\\b)${MATHY}`, 'g'), 'I');
    t = t.replace(new RegExp(`\\b(if|when|as|so|and|but|that|what|should|would|could|did|do|can|am|because|then|now|well|how|where|why|since|before|after|while|until|whatever|like|than|here|there|didn't|don't|aren't|wasn't|isn't|haven't|won't|can't|couldn't|shouldn't|wouldn't) i\\b${MATHY}(?! is\\b)`, 'g'), '$1 I');
    t = t.replace(/\bi'(m|ll|ve|d)\b/g, "I'$1");
    t = t.replace(/\b(didn't|don't|aren't|wasn't|isn't|haven't|won't|can't|couldn't|shouldn't|wouldn't|did|do|have|should|could|would|can|am) i\b(?= (?:[a-z] (?:equals?|is)\b|[a-z]{2,}))/g, '$1 I,');
  }
  return t;
}

export function fixChromeText(text) {
  let t = String(text);
  // The free on-device recognizer (and Whisper) write everything in lower case and spell
  // numbers out: "when i read for two hours", "gives me a hundred and four".
  t = spokenStyleText(t);
  // Apple's recognizer hears "with respect to x" as "with back to x" / "puts back to x".
  t = t.replace(/\b(?:with|puts|with a) back to (?=(?:the )?(?:[a-zA-Z]|first|second|third|variable)\b)/gi, 'with respect to ');
  // Decimals written half in words (Apple): "0.one", "3. one", ".one", "+one", ".01".
  const DIGIT = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
  t = t.replace(/(\d)\.\s?(zero|one|two|three|four|five|six|seven|eight|nine)\b/g, (m, d, w) => `${d}.${DIGIT[w]}`);
  t = t.replace(/(^|\s)\.(zero|one|two|three|four|five|six|seven|eight|nine)\b/g, (m, a, w) => `${a}0.${DIGIT[w]}`);
  t = t.replace(/\+(zero|one|two|three|four|five|six|seven|eight|nine)\b/g, (m, w) => `+ ${DIGIT[w]}`);
  // "21" + ".5 joules": Chrome cut a number at its decimal point (round 11).
  t = t.replace(/\b(\d+) \.(\d+)\b/g, '$1.$2');
  t = t.replace(/(^|\s)\.(\d+)\b/g, '$10.$2');
  // Spellings of epsilon that are no English word: "Esilon", "epsalon", "subsalon".
  t = t.replace(/\b(?:e|ep|eb|ab|sub|ebb)s[aeiu]l[aou]n\b/gi, 'epsilon');
  // A derivative said with "by": "d squared y by d x squared", "partial f by partial x",
  // "del f by del x". The grammar reads the "over" wording, so "by" becomes "over" when it
  // stands between a derivative's top and bottom. Not after "multiply" / "divide", where
  // "d by d x" is arithmetic on a quantity called d.
  t = t.replace(DERIVATIVE_BY, (m, verb, top, bottom) => {
    if (verb) return m;
    const partial = (w) => w.replace(/\bdel\b/gi, 'partial');
    return `${partial(top)} over ${partial(bottom)}`;
  });
  // "times this quantity | one over two x plus one over two": "this quantity" points at the
  // board; only "the quantity ..." opens a group.
  t = t.replace(/\b(this|that|which|same|whole|some|each|any|other|another) quantity\b(?! (?:squared|cubed|to the|over|times|plus|minus))/gi, '$1 zqwordqty');
  // Real Chrome (loop, 22 Dec): "so when I integrate this", "then I multiply by 2", "I square
  // both sides": the speaker, not the letter i. "that's an H not a natural log": not "h naught".
  t = t.replace(/\b[Ii] (integrate|multiply|divide|square|cube|differentiate|subtract|add|take|sum|double|halve|factor|simplify|evaluate|plug|substitute|solve|compute)\b/g, (m, v) => `zqwordi ${/^(multiply|divide|add|subtract|square|cube|double|halve|sum)$/.test(v) ? `zqw${v}qz` : v}`);
  t = t.replace(/\b([a-zA-Z]) not (?=(?:a|an|the|just|only|really|quite|exactly|necessarily|always)\b)/g, '$1 zqwordnot ');
  // Real Chrome, arc length: "the square root of DxD t squared plus dy DT squared" is
  // (dx/dt)^2 + (dy/dt)^2; "we have a one half in front" is the number, not a times 1/2.
  t = t.replace(/\bD([xyz])D\b/g, 'd$1 d');
  // (Not under a said integral: the grammar cannot yet place the group there; sent to its thread.)
  if (!/\bintegral\b/i.test(t)) t = t.replace(/\bd ?([xyzrs]) ?d ?([tuxs]) squared\b/gi, (m, a, b) => (a.toLowerCase() === b.toLowerCase() ? m : `open paren d${a.toLowerCase()} over d${b.toLowerCase()} close paren squared`));
  t = t.replace(/\b(have|has|had|get|gets|got|with|by|just|is|was) a (?=(?:one|1) (?:half|third|fourth|quarter|fifth|sixth|eighth|tenth)\b)/gi, '$1 ');
  t = t.replace(/\b[Ii] (?=(?:was|am|had|pulled|wrote|said|did|didn't|don't)\b)/g, 'zqwordi ');
  t = t.replace(/\b(take|takes|took|taking) (a|the) (square|cube) root\b(?= (?:and|so|then|you|we|on|here|there|right|okay)\b|$)/gi, '$1 $2 zqw$3qz zqwrootqz');
  t = t.replace(/\b(\d+)(?:st|nd|rd|th) degree\b/gi, (m, n) => { const w = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'][+n]; return w ? `zqw${w}qz zqwdegreeqz` : m; });
  t = t.replace(/\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth) degree\b/gi, (m, w) => `zqw${w.toLowerCase()}qz zqwdegreeqz`);
  t = t.replace(/\bevaluated a (?=(?:pi|\d|[a-z] (?:equals|=))\b)/gi, 'evaluated at ');
  // Real Chrome (round 3, MIT 18.01 / 18.03): "the partial sums", "an improper integral just goes
  // up to n" are talk; "xdot" is x dot; "x dot is negative" is the inequality on the board.
  t = t.replace(/\bpartial (?=(?:sum|sums|fraction|fractions)\b)/gi, 'zqwpartialqz ');
  t = t.replace(/\b(an|the|this|that|of|improper) improper integral(s?)\b(?! (?:of|from|over)\b)/gi, '$1 zqwimproperqz zqwintegral$2qz');
  t = t.replace(/\b([xyz])dot\b/gi, '$1 dot');
  t = t.replace(/\b([xyz]|theta) (dot|double dot|prime|double prime) is (positive|negative)\b/gi, (m, v, d, sgn) => `${v} ${d} is ${sgn.toLowerCase() === 'positive' ? 'greater' : 'less'} than 0`);
  // Real Chrome (round 4, MIT 18.03 / 18.06): "3x3" is 3 by 3; "the exponential of 80" and
  // "e to the 80" are "A t"; "sign in t" is sine n t; "(well|little) plus transform" is Laplace.
  t = t.replace(/\b(\d)x(\d)\b(?! ?(?:squared|cubed|\^))/g, '$1 by $2');
  t = t.replace(/\b(e to the (?:minus |negative )?|exponential (?:of )?(?:minus |negative )?)80\b/gi, '$1a t');
  t = t.replace(/\bsign in ([tx])\b/gi, 'sine n $1');
  t = t.replace(/\b(?:well|little|the plus|la) plus transform(s?)\b/gi, 'Laplace transform$1');
  // Round 5 (MIT 18.06): "A is A2 x 3 matrix" is "a 2 by 3"; "determinative d" and "the terminal
  // of d" are the determinant; "London" is lambda beside math.
  t = t.replace(/\b[Aa](\d) ?[x×] ?(\d)\b(?= matri)/gi, 'zqwaqz $1 by $2');
  t = t.replace(/\b(\d) x (\d)\b(?= matri)/gi, '$1 by $2');
  t = t.replace(/\b(?:determinative|the terminal of|determine and of|0 terminal)\b/gi, 'determinant of');
  if (/\bLondon\b/.test(t) && /\b(squared|minus|plus|equals|trace|determinant|eigen\w*)\b|[=+]/i.test(t)) t = t.replace(/\bLondon\b/g, 'lambda');
  // Round 6 (new lectures, MIT 8.01 / 18.06 Strang): "as a 10,000 times larger" keeps its
  // article; "our transpose are" is R transpose R; "this is one quarter" of the plane is a word;
  // "inside RN" is R n; "and I multiplied by" is the speaker.
  t = t.replace(/\b(as|has|have|is|was|by|get|got) a (?=\d[\d,]* times\b)/gi, '$1 zqwaqz ');
  t = t.replace(/\bour (transposed?)\b/gi, 'R $1').replace(/\b(R transposed?) are\b/g, '$1 R');
  t = t.replace(/\b(this is|that is|that's|in this|out of this|the|a) (?:one )?quarter(?! of (?:[a-z]\b|the (?:way|circle)))\b/gi, (m, a) => `${a} ${/one quarter/i.test(m) ? 'zqwordone ' : ''}zqwquarterqz`);
  if (/\b(vector|space|spaces|subspace|inside|in)\b/i.test(t)) t = t.replace(/\bRN\b/g, 'capital R to the n');
  t = t.replace(/\b(and|then|so|if|when|because|that|what|once) [Ii] (multiplied|divided|added|subtracted|integrated|differentiated)\b/g, (m, c, v) => `${c} zqwordi ${/^(multiplied|divided|added|subtracted|squared)$/.test(v) ? `zqw${v}qz` : v}`);
  t = t.replace(/\bI (?=(?:plotted|tried|found|called|took)\b)/g, 'zqwordi ');
  t = t.replace(/\b(two|2) half (?=(?:spaces|planes|lines)\b)/gi, 'zqwtwoqz zqwhalfqz ');
  // Round 7 (MIT 18.06 lecture 21): "the other one had to be minus one" is the verb, then -1;
  // "one is just three eye more than the other" is 3I; "lambd x" is lambda x.
  t = t.replace(/\b(had|has|have|ought) to be (?=(?:minus|negative)\b)/gi, '$1 to zqwbeqz ');
  t = t.replace(/\b(\d+|two|three|four|five) eye\b(?= (?:more|less|to|from|and|times|\+|plus|minus))/gi, '$1 I');
  t = t.replace(/\blambd\b/gi, 'lambda');
  // Round 8 (MIT 18.02 lecture 9): "have to be a and b not X and Y": "not" is the word (it drew
  // b naught), and "a" beside "and b" is the letter.
  // ("P of not A or B" stays an event.)
  t = t.replace(/(?<!\b[pP] of )\bnot (?=[a-zA-Z] (?:and|or) [a-zA-Z]\b)/g, 'zqwordnot ');
  t = t.replace(/\b(for|be|find|are|is|of|call them|coefficients?|constants?|unknowns?|numbers?) a (and|or) (?=[b-df-hj-z]\b)/g, '$1 A $2 ');
  // Round 9 (MIT 6.041 lecture 15): "T1 crime" is T1 prime; "a person process" is Poisson;
  // "the case arrival" is the k-th arrival.
  t = t.replace(/\b([A-Za-z]\d|[A-Za-z] (?:sub )?\d) crime\b/g, '$1 prime');
  t = t.replace(/\b(a|the|this|that|in a|of a) person (process|processes|distribution|random variable)\b/gi, '$1 Poisson $2');
  t = t.replace(/\bthe case (arrival|success|toss|trial|term|time)\b/gi, 'the kth $1');
  // Round 10 (MIT 6.041 lecture 15): "twice as many", "you double lambda", "there is at least one
  // arrival", "an interval of length delta" are talk; they drew 2, 2 lambda, >= 1 and |delta|.
  t = t.replace(/\btwice (?=as\b)/gi, 'zqwtwiceqz ');
  t = t.replace(/\b(you|we|i|to|they) double (?=[a-z]+\b(?! (?:you|we) get\b))/gi, '$1 zqwdoubleqz ');
  // "n is at least 30 people" says something about n: that one is >=.
  t = t.replace(/(?<!\b(?:[b-zB-Z]|alpha|beta|gamma|delta|epsilon|theta|lambda|mu|sigma|omega|phi|rho) )\b(is|are|was|were|be|have|has|had|get|gets|catch|find|need|needs|with|of|having) at least (one|two|three|four|five|a|\d+) (?=(?!times|plus|minus|over|squared|cubed|half|third|point|percent|and|or|is|to)[a-z]{4,}\b)/gi, '$1 zqwatqz zqwleastqz $2 ');
  t = t.replace(/\bof length (?=(?:[a-z]|\d+(?:\.\d+)?|delta|epsilon|pi|one|two|three|four|five|six|seven|eight|nine|ten)\b(?! (?:plus|minus|times|over|squared)))/gi, 'of zqwlengthqz ');
  // Round 11 (MIT 18.06 lecture 10, 8.01 lecture 15): "rho reduction" is row reduction; "our
  // dimensional" is r dimensional; "the rank is too" is 2; "one half and one V1 squared" is
  // one half m 1 v 1 squared; "21" + ".5 joules" is 21.5; "M2 twice the mass" and "not three" are talk.
  t = t.replace(/\brho (?=(?:reductions?|reduced|space|spaces|echelon|operations?|vectors?|rank|exchanges?|picture)\b)/gi, 'row ');
  t = t.replace(/\bour (?=dimensional\b)/gi, 'r ');
  t = t.replace(/\b(rank|dimension|nullity|answer) is too(?= (?:and|so|but|because|therefore)\b|$)/gi, '$1 is 2');
  t = t.replace(/\b(one[- ]half|a half|half) and (one|two|1|2)(?= [vV] ?(?:\d|one|two|sub)\b)/g, (m, h, n) => `${h} m ${/one|1/.test(n) ? 1 : 2}`);
  // "twice the integral of ...", "twice the square root of x" is a factor of 2, not talk.
  t = t.replace(/\btwice (?=(?:the|that|this|its|what|his|her|my|your)\b(?! (?:(?:double|triple|line|surface|definite|partial|second|first|square|cube|natural|absolute|dot|cross) )?(?:integral|root|sum of|sum from|sine?|cosine|cos|tangent|tan|secant|log|logarithm|derivative|value of|quantity|limit|product of)\b))/gi, 'zqwtwiceqz ');
  // ("x is not 5 and", "f of x is not 0" say what x is: those stay a crossed-out equals sign.)
  t = t.replace(/(?<!\b(?:[b-zB-Z]|alpha|beta|gamma|delta|epsilon|theta|lambda|mu|sigma|omega|phi|rho) is )\bnot (?=(?:one|two|three|four|five|six|seven|eight|nine|ten|\d+)\b(?: (?:and|so|but|or|because|okay)\b|$))/g, 'zqwordnot ');
  // Round 12 (MIT 18.02 lecture 30): "y-axis" drew y minus axis; "parallel to Z axis" and "the same
  // way as in 2D" are talk (drew a parallel sign and a sum); Chrome glues "yzdx"; "f sub x should
  // be 2xy" is f_x = 2xy.
  t = t.replace(/\b([xyztXYZT])-(axis|axes)\b/g, (m, v, w) => `zqw${v.toLowerCase()}qz ${w}`);
  t = t.replace(/\b([xyztXYZT])-(plane|direction|coordinates?|component|intercepts?)\b/g, '$1 $2');
  t = t.replace(/\b(?:(the|a) )?([xyzXYZ]{2})-(plane|coordinates?)\b/g, (m, a, v, w) => `${a ? `zqw${a}qz ` : ''}${v} ${w}`);
  t = t.replace(/\b(line|surface|double|triple) integral integral of\b/gi, '$1 integral of');
  t = t.replace(/\bparallel (?=to (?:the )?(?:[xyzXYZ]|zqw[xyz]qz)[- ]?(?:axis|axes|plane|direction)\b)/gi, 'zqwparallelqz ');
  t = t.replace(/\b(the|that|this|exact) same (?=(?:way|idea|kind|story|method|argument|reason) (?!of\b))/gi, '$1 zqwsameqz ');
  t = t.replace(/\b(\d{0,2})([xyzuvwr]{1,3})d([xyzrt])\b/g, (m, n, v, d) => `${n ? n + ' ' : ''}${v.split('').join(' ')} d${d}`);
  t = t.replace(/\b(?:(?:and|so) )?([a-zA-Z]) sub ([a-zA-Z]) should be\b/g, 'and $1 sub $2 equals').replace(/^and (?=[a-zA-Z] sub [a-zA-Z] equals)/, '');
  // Round 12 (MIT 6.041 lecture 20): "21 and the half" is 21 and a half; "in the range 20 to 30" is
  // talk (drew 20 : 30); "and see what we get" drew c.
  t = t.replace(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten) and the half\b/gi, '$1 and a half');
  t = t.replace(/\b(range|ranges|anywhere from|somewhere from) (\d+(?:\.\d+)?) to (?=\d)/gi, '$1 $2 zqwtoqz ');
  t = t.replace(/\b(and|to|we|you|will|can|let's|let us|just|i) see (?=(?:what|how|that|if|why|whether|where|which)\b)/gi, '$1 zqwseeqz ');
  // Round 13 (MIT 18.02 lecture 3, 18.06 lecture 25, 8.01 lecture 27): Chrome glues "x2x3"; "you one
  // U2" is u1 u2; "if a vector is complex" is the article; "I transpose so" is the speaker; "which
  // I can integrate from" is talk.
  t = t.replace(/\b([xyuvw])(\d)\1(\d)\b/g, '$1$2 $1$3');
  t = t.replace(/\b(call (?:them|it)|coordinates|variables|say|unknowns) ([a-zA-Z]\d) ([a-zA-Z]\d) ([a-zA-Z]\d)\b/g, '$1 $2 comma $3 comma $4');
  t = t.replace(/\byou (one|1) (?=[uU] ?(?:2|two)\b)/g, 'u 1 comma ').replace(/\byou (one|two|three) (?=(?:could be|would be|equals|is equal|=)\b)/g, (m, n) => `u ${{ one: 1, two: 2, three: 3 }[n]} `);
  t = t.replace(/\b(if|when|for|take|pick|given|suppose|multiply) a (?=(?:vector|matrix|number|function|point|scalar) (?!(?:a|b|x|y|v|u)\b))/gi, '$1 zqwaqz ');
  t = t.replace(/\b[Ii] (?=transposed? (?:so|and|it|them|the|both|this|that)\b)/g, 'zqwordi ');
  // (With its bounds said, "we can integrate from 0 to 1 x squared dx" is the integral.)
  t = t.replace(/\b(i|we|you|one) (can|could|will|would|should|must|may|cannot|can't) integrate (?=(?:over|it|this|that|both|out|by|and)\b(?! [a-z] from\b)|from\b(?! (?:minus |negative )?(?:\d+|[a-z]|zero|one|two|three|pi|infinity)\b.{0,30}? to\b))/gi, '$1 $2 zqwintegrateqz ');
  // Round 14 (MIT 6.041 lecture 22, 18.06 lecture 28): "MN verse am" is M inverse A M; "m inverse and
  // mi stay" is M inverse and M, I stay; "the Matrix 2112" is its four entries; "determinary" is
  // determinant; "I can values" is eigenvalues; "the best one is lambda", "between the two", "the
  // four in the four" are talk.
  t = t.replace(/\b([mMsSpP])[nN] verse (am|as|ap|a [mMsSpP])\b/g, (m, l, r) => `${l} inverse A ${r.length === 2 ? r[1].toUpperCase() : r.slice(2)}`);
  t = t.replace(/\b([mM]) inverse and mi (?=stay|still|get|have)/g, '$1 inverse and $1 zqwordi ');
  t = t.replace(/\b(matrix) (\d)(\d)(\d)(\d)\b/gi, '$1 $2 $3 $4 $5');
  t = t.replace(/\bdetermin(?:ary|ate|ent|it)\b/gi, 'determinant');
  t = t.replace(/\b[Ii] can (values?|vectors?)\b/g, 'eigen$1');
  t = t.replace(/\b(best|simplest|nicest|easiest|only|right|wrong|good|important|big|little|new|old) one\b(?! (?:half|third|fourth|quarter|over|plus|minus|times))/gi, '$1 zqwordone');
  t = t.replace(/\b(and|put|with|get|got|have|has) a (?=\d+ (?:down|up|here|there|in|on)\b)/gi, '$1 zqwaqz ');
  t = t.replace(/\bbetween the two\b(?! (?:\w+ )?(?:points|numbers|values|vectors|lines|curves|planes|roots))/gi, 'between the zqwtwoqz');
  t = t.replace(/\b(the (?:\d+|one|two|three|four|five|six|seven|eight|nine)) in the (?=(?:\d+|one|two|three|four|five|six|seven|eight|nine)\b)/gi, '$1 zqwinqz the ');
  t = t.replace(/\b(x|y|theta|n) (equals?|is equal to|equal to|=) (\d+) (theta|x|y) can only (?:be equal to|equal|be) (?=\d)/gi, '$1 $2 $3 then $4 equals ');
  // Round 15 (MIT 8.01 lecture 8, 18.02 lecture 11, 18.06 lecture 14): "all fire equal 30 degrees"
  // and "sign offer" are alpha; "M1 = 1 kilogram and two equals" is M2; "and 2G" is m2 g;
  // "aesthetic friction" is a static; "partial waffle x" is partial w partial x; "the no space",
  // "nose face", "null face" are the null space; "ourthological" is orthogonal.
  t = t.replace(/\ball fire(?= (?:equals?|is|=)\b)/gi, 'alpha').replace(/\b(sign|sine|sin|cosine|cos|co-sign|tangent) (of )?offer\b/gi, '$1 $2alpha');
  t = t.replace(/\b(M ?1 (?:=|equals|is) [^,.]{1,24}?) and (?:two|2) (?=(?:=|equals|is)\b)/g, '$1 and M2 ');
  t = t.replace(/\band ([12]) ?G\b(?= (?:equals|=|is|sign|sine|cosine|times)\b)/g, 'and m $1 g');
  t = t.replace(/\b(take|use) for [gG] ?(10|9\.8\d?)\b/g, '$1 for g equals $2');
  t = t.replace(/\baesthetic (?=friction|coefficient)/gi, 'a static ');
  t = t.replace(/\bpartial waffle ([xyzt])\b/gi, 'partial w partial $1');
  t = t.replace(/\b(?:the no space|(?:the )?nose face|(?:the )?null face|the no face)\b/gi, 'the null space').replace(/\bsub ?phasis\b/gi, 'subspaces').replace(/\bour ?thological\b/gi, 'orthogonal');
  // Round 16 (MIT 18.06 lecture 14, 8.01 lecture 8, 18.02 lecture 27): "a transpose a" is A^T A;
  // "a minimum of friction" drew a min; "maybe integrate over" is the verb; "put hoe" is rho.
  t = t.replace(/\b[aA] transposed? a\b(?! (?:matrix|vector|number|little|bit|lot|few)\b)/g, 'capital A transpose capital A');
  t = t.replace(/\b(a|the|its|their) (minimum|maximum)(?= (?:of|amount|number|value)\b(?! (?:[a-z]|\d+)\b))/gi, (m, a, w) => `zqw${a.toLowerCase()}qz zqw${w.toLowerCase()}qz`);
  t = t.replace(/\b(maybe|then|just|to|need to) integrate over(?= (?:i'll|i’ll|i|and|it|later|or)\b|$)/gi, '$1 zqwintegrateqz zqwoverqz');
  t = t.replace(/\b(put|write|call it|density) (?:hoe|roe)\b/gi, '$1 rho');
  // Round 17 (MIT 18.06 lecture 7, 6.041 lecture 13, 18.02 lecture 7): "rose one and two" is rows;
  // a row read out "one two zero minus 2 0 0 1 2" has a negative entry, not a subtraction; "zero and
  // a minus 2"; "little tea" is t; "a dot product", "the component of a vector in" are the article.
  t = t.replace(/\brose (?=(?:one|two|three|four|\d)\b)/gi, 'rows ');
  t = t.replace(/\b((?:(?:zero|one|two|three|four|five|six|seven|eight|nine|\d) ){2,})minus ((?:zero|one|two|three|four|five|six|seven|eight|nine|\d))(?= (?:zero|one|two|three|four|five|six|seven|eight|nine|\d)\b| [iI]\b|$)/g, '$1negative $2');
  t = t.replace(/\b(and|leave|leaves|get|have|with) a (?:minus|negative) (?=(?:zero|one|two|three|four|five|six|seven|eight|nine|\d)\b)/gi, '$1 negative ');
  t = t.replace(/\blittle tea\b/gi, 'little t');
  // "t equal 1 2 and so on" is the list 1, 2, ... (drew 2 + ...).
  t = t.replace(/\b((?:equals?|=|is|values?) (?:\d+,? ){1,4}\d+),? and so on\b/gi, '$1 comma dot dot dot');
  t = t.replace(/\ba (?=(?:dot|cross|inner|scalar|vector|triple) product\b(?! [b-hj-z]\b))/gi, 'zqwaqz ');
  t = t.replace(/\b(component|projection|length|magnitude|direction|derivative) of a (?=vector (?:in|along|on|onto|is|and|or|with|you|we)\b)/gi, '$1 of zqwaqz ');
  // "the dot product of two vectors" is talk (drew "2 .").
  t = t.replace(/\b(dot|cross|inner) product of (two|2|three|3) (?=[a-z]{4,}\b)/gi, (m, k, n) => `zqw${k.toLowerCase()}qz zqwproductqz of zqw${/2|two/i.test(n) ? 'two' : 'three'}qz `);
  // Round 18 (MIT 18.06 lecture 18, 8.01 lecture 3): "the first row is x roof" drew rho = x (row is
  // the word; "roof" is a hat); "this determined / terminate / the determine it" is determinant;
  // "gives determinant zero"; "taking TS5" is t as 5; "these 6 are numbers".
  t = t.replace(/\b(first|second|third|fourth|last|next|top|bottom|that|this|each|every|same|one|a|new) (row|column) (?=(?:is|equals|has|was|will|of|by|must|should|then|and|times)\b)/gi, (m, a, w) => `${a} zqw${w.toLowerCase()}qz `);
  t = t.replace(/\b([xyzXYZ]) roof\b/g, '$1 hat').replace(/\bzeroof\b/gi, 'z hat');
  t = t.replace(/\b(this|the|that|a) (?:determined|terminate|determine it|determinate)(?= (?:equals|has|is|of|and|times)\b)/gi, '$1 determinant');
  t = t.replace(/\b(gives|has|have|with|get) determinant (zero|0|one|1)\b/gi, (m, v, n) => `${v} zqwdeterminantqz zqw${/0|zero/i.test(n) ? 'zero' : 'one'}qz`);
  t = t.replace(/\b(there's|there are|there is|have|has|with|are) eye (?=(?:lines|of them|customers|states|people|items|balls|jobs)\b)/gi, '$1 i ');
  t = t.replace(/\b(taking|take|with) TS ?(\d+)\b/g, '$1 t equals $2');
  t = t.replace(/\b(these|those) (\d+|two|three|four|five|six|seven|eight|nine) are (?=numbers|vectors|the|all|just|not)\b/gi, '$1 $2 zqwareqz ');
  // Round 19 (MIT 18.06 lectures 18 and 31, 6.041 lecture 13): "its determinant, it's not zero" drew
  // "it's 0" (the "not" was lost); "the same plus a small correction" is talk.
  t = t.replace(/\b(it's|its|it’s|that's|that’s|determinant|determinants) not (?=(?:zero|0|one|1|two|2)\b)/gi, '$1 zqwordnot ');
  t = t.replace(/\bplus a (?=(?:small|little|tiny|slight|big|large|certain|random|constant of|correction|bit|few|lot)\b)/gi, 'zqwplusqz zqwaqz ');
  // Round 20 (MIT 8.01 lecture 3, 18.02 lecture 19, 18.06 lecture 7): "xero" is x zero; "the North
  // space" is the null space; "fatal goes from" is theta and "defaita" d theta (accented lecturer).
  t = t.replace(/\bxero\b(?= (?:\d|zero|is|equals|=))/gi, 'x zero is').replace(/\bx zero is (?:is|equals|=) /gi, 'x zero is ');
  t = t.replace(/\b(?:the )?north space\b/gi, 'the null space');
  t = t.replace(/\b(?:where |and |when )?fatal (?=(?:goes|is|equals|from|between|ranges)\b)/gi, (m) => m.replace(/fatal/i, 'theta'));
  t = t.replace(/\bdefaita\b/gi, 'd theta');
  // Round 21 (MIT 8.04 lecture 12, 18.650 lecture 7): "how likely am I" drew i; "position exit
  // time T" is position x at time t; "eggs bore" is x bar; "minus a little buffer" is talk; "is it
  // 11 is it 10" is two questions, not an equation.
  t = t.replace(/\b(am|do|can|should|could|would|will|did|have|if|when|so|and|then|must|may|shall) [iI] (?=(?:not|get|find|know|need|want|mean|draw|have|say|think|see|take|go|do|put|call|make|use|just|really|actually)\b)/g, '$1 zqwordi ');
  t = t.replace(/\bam [iI] (?=to\b)/g, 'am zqwordi ');
  t = t.replace(/\b(position|point|location) exit (?=time\b)/gi, '$1 x at ');
  t = t.replace(/\beggs? (?:bore|bar|boar)\b/gi, 'x bar');
  t = t.replace(/\bminus a (?=(?:small|little|tiny|slight|certain|bit|few|buffer|correction|margin)\b)/gi, 'zqwminusqz zqwaqz ');
  t = t.replace(/\bis it (\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten) is it (?=\d|one|two|three|four|five|six|seven|eight|nine|ten)/gi, 'zqwisqz it $1 zqwisqz it ');
  // Round 22 (MIT 18.650 lectures 12 and 15, 8.04 lecture 3): "sigma hats" is sigma hat; "data had
  // J" is theta hat j; "newhattan sigma hats" is mu hat and sigma hat; "and are uncertainty" is our.
  t = t.replace(/\b(sigma|theta|beta|mu|lambda|alpha|[a-zA-Z]) hats\b/g, '$1 hat');
  t = t.replace(/\bnewhattan (?=sigma)/gi, 'mu hat and ').replace(/\bto new and sigma\b/gi, 'to mu and sigma');
  t = t.replace(/\bdata had (?=(?:[a-zA-Z]|minus|divided|is|equals|over|sub)\b)/gi, 'theta hat ');
  t = t.replace(/\band are (?=(?:uncertainty|confidence|estimate|estimator|measurement|guess)\b)/gi, 'and zqwourqz ');
  // Round 23 (MIT 8.04 lecture 16, 18.650 lecture 12): "a max state", "a min state", "a QQ plot",
  // "putting a dot every time" are talk (drew a max, aqq, a with a dot).
  t = t.replace(/\b(a|the|its|this|that) (max|min|maximum|minimum)(?= (?:state|states|value|values|point|points|number|amount|height|speed|velocity|level|size)\b(?! of\b))/gi, (m, a, w) => `zqw${a.toLowerCase()}qz zqw${w.toLowerCase()}qz`);
  t = t.replace(/\b(?:(a|the|an) )?QQ ?L? (?=plots?\b)/gi, (m, a) => `${a ? `zqw${a.toLowerCase()}qz ` : ''}zqwqqqz `);
  t = t.replace(/\b(putting|put|draw|drawing|place|placing|with|is) a dot (?=(?:every|each|here|there|on|at|for|where|when|and|in)\b)/gi, '$1 zqwaqz zqwdotqz ');
  // Round 24 (MIT 8.04 lecture 16): "h bar squared l l plus 1" is l(l + 1); "theten fine" is theta
  // and phi; "dd5" after "upon i" is d d phi.
  t = t.replace(/\b(squared|times|is|equals|get) ([lLjJ]) ?\2 plus (?:1|one)\b/g, '$1 $2 times the quantity $2 plus 1');
  t = t.replace(/\b(?:theten|theta and|theta in) (?:fine|fee|fi|fie)\b/gi, 'theta and phi');
  t = t.replace(/\b(upon [iI]|over [iI]) ?(?:dd|d d) ?5\b/g, '$1 d d phi');
  // Round 25 (MIT 18.02 lecture 15, 18.06 lecture 3): "find the minimum of a maximum of a function"
  // (minimum or maximum) is talk; "a one B1" is the block product A1 B1; "gradient of f is actually
  // proportional to" loses its filler word.
  t = t.replace(/\b(the|a) (minimum|min) (?:of a|or a|or|and|a) (maximum|max)\b(?= of (?:a|the|this|that|some|our) )/gi, (m, a) => `zqw${a.toLowerCase()}qz zqwminimumqz zqworqz zqwmaximumqz`);
  t = t.replace(/\b[aA] (?:one|1) ?B ?(?:one|1)\b/g, 'capital A sub 1 capital B sub 1').replace(/\b[aA] ?(?:two|2) ?B ?(?:three|3)\b/g, 'capital A sub 2 capital B sub 3');
  t = t.replace(/\b(is|are) (?:actually|just|really|basically) (?=proportional to\b)/gi, '$1 ');
  // Round 26 (MIT 18.06 lecture 22, 18.02 lecture 15, 6.041 lecture 7): "S in verse as" is S inverse
  // A S; "partial hustle x" is partial h partial x; "a sum of 0 1 random variables" is zero-one.
  t = t.replace(/\b([sSmMpP]) in ?verse (as|am|ap)\b/g, (m, l, r) => `${l.toUpperCase()} inverse A ${r[1].toUpperCase()}`);
  t = t.replace(/\bpartial hustle ([xyzt])\b/gi, 'partial h partial $1');
  t = t.replace(/\b(?:0|zero) (?:1|one) (?=random variables?\b)/gi, 'zqwzeroqz zqwoneqz ');
  // Round 27 (MIT 8.01 lecture 17, 18.06 lecture 22): "we have a minus sign there" drew a - sin;
  // "lamborgh spread" is lambda squared.
  t = t.replace(/\b(a|the|this|that|another|one|extra) (minus|plus|negative|positive|equals|equal) sign\b(?! (?:of|[a-z]\b|\d|theta|alpha|omega|pi|phi)\b)/gi, (m, a, w) => `zqw${a.toLowerCase()}qz zqw${w.toLowerCase()}qz zqwsignqz`);
  t = t.replace(/\blamb(?:orgh|da) spread\b/gi, 'lambda squared');
  // Round 28 (MIT 18.06 lecture 9): "a basis for R3", "the space are 3", "a basis for our 3" is
  // R^3 (drew r_3 or a bare 3); "this is a vector in the null space" is the article.
  t = t.replace(/\b((?:basis|bases) (?:for|of)|(?:the|given|whole|sub)? ?space|subspace of|span(?:s)?(?: all of)?|all of) (?:R ?|are |our |or )([2-9])\b(?!\.\d| (?:dimensions?|vectors?|by|times|of|or|and \d)\b)/gi, '$1 capital R to the $2');
  t = t.replace(/\ba (?=vectors? (?:in|of|from) (?:the|a|that|this|my|our) (?:null ?space|column space|row space|subspace|plane|space)\b)/gi, 'zqwaqz ');
  // High school set (grammar thread, 23 Dec): "in step 4 he wrote N equals 11" drew 4 root n
  // ("wrote" heard as root); "either in minus 11 equals zero or in plus nine equals zero" is n.
  t = t.replace(/\b(he|she|i|we|you|they|who|teacher|student|already|just|also) wrote\b/gi, '$1 zqwwroteqz');
  t = t.replace(/\b(either|or|so|and|when|if|then|means|gives) in (?=(?:plus|minus) (?:\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten) (?:equals?|is|=) (?:zero|0)\b)/gi, '$1 n ');
  // Round 29 (MIT 8.01 lecture 11, 18.02 lecture 23, 6.041 lecture 10, 8.04 lecture 10): "you would
  // a plus the kinetic energy at a", "you at C plus kinetic energy" is U at; "DIY and DX" is dy
  // and dx; "relate to the two" lost its words; the name Ben drew BeN; "U.S" drew u, s.
  t = t.replace(/\byou (?:would|at) ([a-d])(?= (?:plus|and) (?:the )?(?:kinetic|potential) energy\b)/gi, (m, l) => `U at ${l.toUpperCase()}`);
  t = t.replace(/\byou would be(?= plus (?:the )?(?:kinetic|potential) energy\b)/gi, 'U at B');
  t = t.replace(/\bDIY(?= and d[xyz]\b)/gi, 'dy');
  t = t.replace(/\b(relate|relates|related|compare|compares|compared|combine|connect|connects|equate|belongs?|refers?|applies|apply|comes?|goes|go|back|down|up|added|add) to the two\b(?! (?:thirds?|halves|fifths?|x|y|z|n|k|pi|theta|power|minus|plus|times)\b)/gi, '$1 zqwtoqz zqwtheqz zqwtwoqz');
  t = t.replace(/\b(relate|compare|combine|connect|equate) the two\b(?! (?:thirds?|halves|fifths?|x|y|z|n|k|pi|theta)\b)/gi, '$1 zqwtheqz zqwtwoqz');
  t = t.replace(/\bBen\b(?= (?:and|is|was|said|says|has|will|can)\b)|(?<=\b(?:say|said|call|called|named|name is|thank|thanks|hi|hello|ask|asked) )Ben\b/g, 'zqwbenqz');
  t = t.replace(/\bU\.S\.?(?= )/g, 'zqwusqz');
  // Round 30 (MIT 18.650 lecture 11, 18.06 lecture 20, 8.04 lecture 10): "change over time" drew
  // a fraction; "p-value" drew p minus value; "a three-step question" drew a_3; "a big x and a
  // small x" is the article; "CDF of N01" is N(0, 1); "determinative a" is the determinant of A.
  t = t.replace(/\b(change|changes|changed|changing|vary|varies|varied|evolve|evolves|constant|conserved|grow|grows|decay|decays|happen|happens) over (time|there|here)\b(?! (?:equals?|is|=|squared|times)\b)/gi, '$1 zqwoverqz zqw$2qz');
  t = t.replace(/\b([pztf])-(values?)\b/gi, '$1 $2');
  t = t.replace(/\ba (one|two|three|four|five|six|\d)[- ](step|part|stage|term|point|way|sided|tailed|body|level|state|minute|hour|day|year) (?=[a-z]{3,}\b)/gi, (m, n, w) => `zqwaqz ${/\d/.test(n) ? n : 'zqw' + n.toLowerCase() + 'qz'} zqw${w.toLowerCase()}qz `);
  t = t.replace(/\b(is|was|write|wrote|draw|have|has|get|got|with|use|need) a (?=(?:big|small|little|capital|lowercase|lower case|upper case) [a-z]\b)/gi, '$1 zqwaqz ');
  t = t.replace(/\b(CDF|PDF|density|distribution|quantiles?|draw|drawn|sample|samples) (of|from|for) (?:a |an |the )?N ?01\b/g, '$1 $2 capital N of 0 comma 1');
  t = t.replace(/\b(?:the )?(?:de)?terminative (?=(?:of )?[a-z]\b)/gi, 'determinant of ').replace(/\bdeterminant of of\b/gi, 'determinant of');
  t = t.replace(/\b8182(?= and b ?1 ?b ?2\b)/gi, 'a1 a2');
  // Round 31 (MIT 18.06 lecture 20, 8.01 lecture 14, 6.041 lecture 10, 18.650 lecture 11): "about a
  // plus or minus sign"; "property three a was a factor t in a row" drew 3a = a!t; "10 to 10 square meters", "four times 20 to 26 joules", "x 10 to the 26
  // Watts" are powers of ten; "from -224" is from -2 to 4; "from 3 to 9:00"; "for all tea" is t;
  // "this end goes to infinity" is n.
  t = t.replace(/\b(a|the) plus or minus sign\b/gi, (m, a) => `zqw${a.toLowerCase()}qz zqwplusqz zqworqz zqwminusqz zqwsignqz`);
  t = t.replace(/\b(property|properties|rule|part|step|case|question|problem|exercise) (one|two|three|four|five|six|seven|eight|nine|\d+) ?([a-d])\b(?! (?:squared|cubed|times|plus|minus|over|equals)\b)/gi, (m, w, n, l) => `${w} ${/\d/.test(n) ? n : 'zqw' + n.toLowerCase() + 'qz'} zqw${l.toLowerCase()}qz`);
  t = t.replace(/\b(a|the|common|some|that|this|by a|extra) factor (?=(?:of )?(?:[a-z]|\d+|one|two|three|four|ten)\b(?! factorial\b))/gi, (m, a) => `${a.split(' ').map((x) => 'zqw' + x.toLowerCase() + 'qz').join(' ')} zqwfactorqz `);
  t = t.replace(/\bin a row\b/gi, 'in zqwaqz zqwrowqz');
  // ("10 to 20 meters", "between 10 to 15 joules" are ranges: a power needs "times" or "x" before it, or a small number after it.)
  t = t.replace(/(?<!\b(?:from|between) )(?:(?<=\b(?:times|x) )10 to (\d{1,2})|\b10 to (\d|10))(?= (?:square|cubic|joules?|watts?|meters?|kilograms?|kilometers?|seconds?|newtons?|years?|atoms|molecules|kelvin|hertz)\b)/gi, (m, a, b) => `10 to the ${a || b}`);
  t = t.replace(/\b(times|x) 20 to (\d{1,2})(?= (?:joules?|watts?|meters?|kilograms?|kilometers?|seconds?|newtons?|years?|atoms|molecules)\b)/gi, 'times 10 to the $2');
  t = t.replace(/(^|\d )x (?=10 to the (?:minus |negative )?\d)/gi, '$1times ');
  t = t.replace(/\b(range\b[a-z ]{0,30}\bfrom) -(\d)2(\d)\b(?!\.)/gi, (m, a, x, y) => (+y > -x ? `${a} minus ${x} to ${y}` : m));
  t = t.replace(/\b(from (?:minus |negative |-)?\d+ to \d{1,2}):00\b/gi, '$1');
  t = t.replace(/\b(for all|for any|for every|for each|and all|and any|all the|depends on|function of|fixed|fix) (tea|teas)\b/gi, (m, a, w) => `${a} ${/s$/i.test(w) ? 'zqwtqz zqwvaluesqz' : 't'}`);
  t = t.replace(/\b(this|the|as|when|that) end (?=(?:goes|tends|going|go) to infinity\b)/gi, '$1 n ');
  // High school classes (lecture thread's tuning set, 23 Dec): in a u-substitution "you" is u
  // ("you is equal to x cubed", "do you over you", "in terms of you", "you squared"); "the tad
  // of", "second squared of x", "the R tangent of 2x", "3 squared of two" (3 square root of 2).
  t = t.replace(/\byou(?= (?:is equal to|equals|equal to|is equals) )/gi, 'u');
  t = t.replace(/\b(what is|what's|where is|where's|set|let|call) you (?=equal\b)/gi, '$1 u ');
  t = t.replace(/\b(?:do you|d ?u) over you\b(?! (?:guys|all|know|can|have|are|will|get|see|just|to)\b)/gi, 'du over u');
  t = t.replace(/\bin terms of you\b(?! (?:guys|all|know|can|have|are|will|get|see|just|and me)\b)/gi, 'in terms of u');
  t = t.replace(/\b(plus|minus|over|times|of|is|equals|to) you (?=(?:squared|cubed|d ?u)\b)/gi, '$1 u ');
  t = t.replace(/\b(natural log|log|ln|sine|cosine|tangent|square root) of you\b(?! (?:guys|all|know|can|have|are|will|get|see|just)\b)/gi, '$1 of u');
  t = t.replace(/\bthe tad of\b/gi, 'the tan of');
  t = t.replace(/\bsecond squared(?= (?:of )?(?:[a-z]|theta|\d+ ?[a-z])\b)/gi, 'secant squared');
  t = t.replace(/\b(?:the )?R tangent(?= of\b)/g, 'arctangent');
  t = t.replace(/\b(\d|two|three|four|five|six) squared (?:of|to) (two|three|five|six|seven|2|3|5|6|7)\b(?! (?:thirds?|x|y|percent|times|the|power)\b)/gi, '$1 square root of $2');
  // Round 32 (MIT 18.06 lecture 12, 8.01 lecture 13, 6.041 lecture 16): "tell me a vector in it"
  // is the article; "so are 4 subspaces" drew = 4; "this one is our minus r cosine theta" is r;
  // "at time and minus 1" is n; "current law KCL" drew the salt KCl.
  t = t.replace(/\b(tell me|give me|find|pick|choose|take|need|want|get|is|there is|there's) a (?=vectors? (?:in|of|from) (?:it|there|that|here)\b)/gi, '$1 zqwaqz ');
  t = t.replace(/\b(?:are|our) (4|four|two|2|three|3) ((?:fundamental |main |basic )?(?:subspaces|spaces|cases|equations|laws|unknowns|vectors|columns|rows))\b/gi, (m, n, w) => `zqwourqz ${/\d/.test(n) ? ({ 2: 'zqwtwoqz', 3: 'zqwthreeqz', 4: 'zqwfourqz' })[n] : 'zqw' + n.toLowerCase() + 'qz'} ${w}`);
  t = t.replace(/\b(is|equals|equal to|=) our (?=(?:minus|plus) r\b)/gi, '$1 r ');
  t = t.replace(/\b(time|step|stage) and (?=(?:minus|plus) (?:one|1)\b)/gi, '$1 n ');
  if (/\b(?:kirchhoff|kirkoff|kirchoff|current law|circuit)/i.test(t)) t = t.replace(/\bK[CV]L\b/g, (m) => `zqw${m.toLowerCase()}qz`);
  // Round 33 (MIT 18.650 lecture 13): "x tilde" as Chrome writes it ("x Tilda", "xtlder", "xtld",
  // "ext tilde", "exhale the which is"), "atilda", "at tilde and B".
  t = t.replace(/\b([a-z]) tilda\b/gi, '$1 tilde').replace(/\bxtl(?:der|d|de)\b/gi, 'x tilde').replace(/\bext tilde\b/gi, 'x tilde');
  t = t.replace(/\bexhale the(?= which is\b)/gi, 'x tilde');
  // "10 times higher, more 15 times higher than this ceiling" drew 10 rho (8.01 lecture 13).
  t = t.replace(/\b(\d+(?:\.\d+)?|two|three|four|five|six|seven|eight|nine|ten|a hundred|a thousand|many) times (higher|lower|bigger|smaller|larger|faster|slower|heavier|lighter|longer|shorter|stronger|weaker|brighter|hotter|colder|further|farther|closer|wider|thicker|thinner)\b/gi, '$1 zqwtimesqz zqw$2qz');
  t = t.replace(/\batilda\b/gi, 'a tilde').replace(/\bat tilde(?= (?:and|plus|minus|times|equals|is)\b)/gi, 'a tilde');
  // Round 34 (MIT 6.041 lecture 16, 8.04 lecture 14): "at even times you will be here" drew a u and
  // lost "times"; "R1 one of n is 1" is r sub 11 of n; "defy Decay" is d phi d k; "H bar d5d".
  t = t.replace(/\btimes (you|we|they|it|he|she|people|students) (?=(?:will|would|get|got|can|could|are|were|have|had|should|might|may|do|did|see|find|need|want|know|end|go|just|also|actually|ll|re|ve)\b)/gi, (m, w) => `zqwtimesqz zqw${w.toLowerCase()}qz `);
  t = t.replace(/\b([rp]) ?(\d) (one|two|three) (?=of n\b)/gi, (m, l, a, b) => `${l} sub ${a}${({ one: 1, two: 2, three: 3 })[b.toLowerCase()]} `);
  t = t.replace(/\bdefy decay\b/gi, 'd phi d k').replace(/\bdefy the (?=omega\b)/gi, 'd phi d ');
  t = t.replace(/\b(h bar) d5d\b/gi, '$1 d phi d');
  // Round 35, high school lessons (homework hotline, trigonometry class): "four times three plus
  // you said five times B" drew + u; "1.03 06" is 1.0306; "50 2 divided by 2" is 52; calculator
  // talk "do second tangent" drew sec tan; "17 18 22 15 17 and so on" drew 17 + ...
  t = t.replace(/\b(plus|minus|times|over|equals|and|then) you (?=(?:said|say|told|wrote|write|see|saw|gave|give|put|set|want|wanted|asked|mean|meant|think|thought|know)\b)/gi, (m, a) => `${a} zqwyouqz `);
  t = t.replace(/\b(if|when|so|and|then|because|once|now|before|after) I (?=(?:cross multiply|multiply|divide|add|subtract|plug|take|find|square|factor|distribute|simplify|solve|cancel|move)\b)/g, '$1 zqwordi ');
  t = t.replace(/\b(\d+\.\d{2}) (0\d|\d0)\b(?! (?:percent|degrees|times|plus|minus)\b)/g, '$1$2');
  t = t.replace(/\b([2-9])0 ([1-9]) (?=(?:divided by|over) \d)/g, '$1$2 ');
  t = t.replace(/\b(do|press|hit|push|use|the|your|a|and) second (tangent|tan|sine|sin|cosine|cos)\b(?! (?:squared|of|theta|x)\b)/gi, (m, a, f) => `${a} zqwsecondqz zqw${f.toLowerCase()}qz`);
  t = t.replace(/\b((?:\d+ ){3,}\d+),? and so on\b/g, '$1 zqwandqz zqwsoqz zqwonqz');
  // Round 36, high school lessons (one-step equations, trig equations): "when a number is multiplied
  // by a variable" lost "multiplied by"; "negative 8 be careful" drew -8b; "a negative divided by a
  // negative" is talk; "8 goes into 32 4 times"; "seconnects", "secon X", "6 sec and x" are secant x.
  t = t.replace(/\b(multiplied by|divided by|times|added to|subtracted from|next to|in front of|attached to) a (?=(?:variable|number|constant|fraction|negative|positive|coefficient|letter|decimal|whole number|term)\b)/gi, (m, a) => `${a.split(' ').map((x) => 'zqw' + x.toLowerCase() + 'qz').join(' ')} zqwaqz `);
  t = t.replace(/\bbe careful\b/gi, 'zqwbeqz careful');
  t = t.replace(/\ba (negative|positive) (divided by|times|plus|minus|and|multiplied by) a (negative|positive)\b(?! (?:\d|[a-z]\b))/gi, (m, a, op, b) => `zqwaqz zqw${a.toLowerCase()}qz ${op.split(' ').map((x) => 'zqw' + x.toLowerCase() + 'qz').join(' ')} zqwaqz zqw${b.toLowerCase()}qz`);
  t = t.replace(/\b(\d+) (goes|go|going) into (\d+) (\d|one|two|three|four|five|six|seven|eight|nine|ten) times\b/gi, (m, a, g, b, n) => `${a} ${g} into ${b}, ${n} zqwtimesqz`);
  t = t.replace(/\bseconnects\b/gi, 'secant x').replace(/\bsecon x\b/gi, 'secant x').replace(/\bC?(\d) sec and x\b/g, '$1 secant x');
  // Round 37, high school lessons (perimeter of a square, right triangles): "what can you tell me
  // about a square", "all the sides are congruent in a square" drew a squared; "to find angle a
  // sine cosine or tangent" is a list of names; "38 minus 2x 16 minus 5x 15x plus 4" is a list of sides.
  t = t.replace(/\b(about|in|of|for|inside|on|draw|have|has|like|is|called) a square\b(?= (?:what|the|all|has|have|is|are|with|side|sides|site|you|we|because|so|or|that|which|then|there|here|it)\b|$)/gi, '$1 zqwaqz zqwsquareqz');
  t = t.replace(/\b(area|perimeter|sides?|diagonals?|corners?|shape|angles?|picture|length) of a square\b(?! (?:plus|minus|times|over|root)\b)/gi, '$1 of zqwaqz zqwsquareqz');
  t = t.replace(/\b(sine|sign|sin),? (cosine|cos),? (or|and) (tangent|tan)\b(?! (?:of|x|theta|squared)\b)/gi, 'zqwsineqz, zqwcosineqz $3 zqwtangentqz');
  t = t.replace(/\b(\d+ ?x) (?=\d+ ?x? (?:plus|minus) \d)/gi, '$1, ');
  // Round 38, high school lessons (long division, calculator keys): "86 are you at the same point"
  // drew 86r; "yep" drew y e p; "one takes the 3 to the nine" is talk; "say a four I press 4 cubed".
  t = t.replace(/\b(\d+) are you\b/gi, '$1 zqwareqz zqwyouqz');
  t = t.replace(/\bI (?=(?:press|pressed|hit|type|typed|enter|entered|punch|push|pushed|click|clear)\b)/g, 'zqwordi ');
  t = t.replace(/\b(yep|yup|nope|yeah|nah|yay|oops|hmm|wow)\b/gi, (m) => `zqw${m.toLowerCase()}qz`);
  t = t.replace(/\b(takes|take|took|sends|send|brings|bring|turns|turn|changes|change) the (\d+|one|two|three|four|five|six|seven|eight|nine|ten) (back )?to the (\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b(?! (?:power|th)\b)/gi, (m, v, a, back, b) => `${v} zqwtheqz ${a} ${back ? 'zqwbackqz ' : ''}zqwtoqz zqwtheqz ${b}`);
  t = t.replace(/\b(have|say|with|enter|press|type|put in|see) a (?=(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten) (?:I|you|we|on|and|in|then|there|here)\b)/g, '$1 zqwaqz ');
  // Round 40, high school lessons (proportions, negative exponents): "120 ratio 24 equals 10
  // ratiox" drew a root ("ratio" said for the colon); "in a second"; "I cross the centimeter";
  // "inch over in should cancel"; "from a negative to a positive".
  t = t.replace(/\bratiox\b/gi, 'ratio x').replace(/\bratio(s)?\b(?! (?:of|is|between|test|table)\b)/gi, (m, pl, at, all) => {
    // a proportion read aloud ("120 ratio 24 equals 10 ratio x") goes to the grammar (v1.48)
    const val = '(?:\\$?\\d[\\d.,]*|[a-z])';
    const prop = new RegExp(`\\b${val} ratio ${val} (?:equals?|=|is equal to|is the same as|as) ${val} ratio ${val}\\b`, 'gi');
    for (const hit of all.matchAll(prop)) if (at >= hit.index && at < hit.index + hit[0].length) return m;
    return pl ? 'zqwratiosqz' : 'zqwratioqz';
  });
  t = t.replace(/\b(in|for|wait|just|take|give me|about) a (second|minute|moment|bit|while|sec)\b(?! (?:squared|of arc)\b)/gi, (m, a, w) => `${a} zqwaqz zqw${w.toLowerCase()}qz`);
  t = t.replace(/\b(if|when|so|and|then|because|once|now|before|after|remember|see|here) I (?=(?:cross|crossed|cancel|canceled|cancelled|put|wrote|said|did|got|get|have|had|know|want|need|see|saw|go|went|do|keep|kept|look|called|call)\b)/g, '$1 zqwordi ');
  t = t.replace(/\b(inch|inches) over (?:in|n|an)\b(?= (?:should|would|will|cancel|cancels|and|so)\b)/gi, '$1 over inch');
  t = t.replace(/\bfrom a (negative|positive) to a (negative|positive)\b/gi, 'from zqwaqz zqw$1qz zqwtoqz zqwaqz zqw$2qz');
  // Round 41, high school lessons (graphs of inverses): "4 squared to 4 is 2" is 4, square root of
  // 4 is 2; "symmetry to the line Y equals X" drew ln y = x.
  t = t.replace(/\b(\d+) squared to (\d+|one) is\b/gi, (m, a, b) => (b === a || (a === '1' && /^one$/i.test(b)) ? `${a}, square root of ${a} is` : m));
  t = t.replace(/\b(to|about|across|over|in|on|along|with|of|draw|dot in) the line (?=[xy] (?:equals?|=|is)\b)/gi, '$1 zqwtheqz zqwlineqz ');
  // Round 42, grade school and Algebra 1 lessons: "put a square around 6y" drew a^2; "you want a
  // third one" drew 1/3; "here is one other question" drew = 1; "equivalent to the 100 62 x to the
  // fourth" is 162; "partial add ins" are addends; EOC and FSA are test names.
  t = t.replace(/\b(a|the|this|that) (square|circle|box) (around|round|up)\b/gi, (m, a, sh, r) => `${/^a$/i.test(a) ? 'zqwaqz' : `zqw${a.toLowerCase()}qz`} zqw${sh.toLowerCase()}qz ${r}`);
  t = t.replace(/\ba (third|fourth|fifth|second) (one|point|solution|term|question|way|time)\b/gi, (m, o, n) => `zqwaqz zqw${o.toLowerCase()}qz zqw${n.toLowerCase()}qz`);
  t = t.replace(/\b(?:(here|there|this) is )?(one|1) (other|another|more) (question|problem|example|thing|point|way|time|one)\b/gi, (m, h, o, a, n) => `${h ? `zqw${h.toLowerCase()}qz zqwisqz ` : ''}zqwoneqz zqw${a.toLowerCase()}qz zqw${n.toLowerCase()}qz`);
  t = t.replace(/\b(?:to|is|of) the 100 (\d\d)(?= ?[a-z]\b)/gi, (m, d) => m.replace(/the 100 \d\d/i, `1${d}`));
  t = t.replace(/\badd ins\b/gi, 'zqwaddendsqz');
  t = t.replace(/\b(eoc|fsa|fcat)\b/gi, (m) => `zqw${m.toLowerCase()}qz`);
  // Round 43, trigonometry and Algebra 1 lessons: "difference between two square factoring" drew
  // 2^2; "that's a negative one right there so a negative X plus 6" drew a, -1.
  t = t.replace(/\bdifference (between|of) (?:two|2) (squares?|cubes?)\b/gi, (m, b, sq) => `difference zqw${b.toLowerCase()}qz zqwtwoqz zqw${sq.toLowerCase()}qz`);
  // a line that ends on "... and see" (the sentence goes on in the next piece) is not the letter c
  t = t.replace(/\b(and|to|let's|lets|we'll|you'll|you|we|can) see$/i, '$1 zqwseeqz');
  t = t.replace(/\b(that's|thats|that is|it's|its|which is|so|with|get|got|have|has|had|becomes?) a (?=(?:negative|positive) (?:one|two|three|\d+[a-z]?|[xynt])\b)/gi, '$1 zqwaqz ');
  // Round 44, middle school homework hotline: "two will go into 10 five times" drew 10 phi;
  // "t-shirt" drew t minus; "on TV" drew tv; "my partner Mr Hannah" drew m r.
  t = t.replace(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten) (will go|would go|can go|goes|go|going) into (\d+) (\d|one|two|three|four|five|six|seven|eight|nine|ten) times\b/gi, (m, a, g, b, n) => `${a} ${g} into ${b}, ${n} zqwtimesqz`);
  t = t.replace(/\bt[- ]shirts?\b/gi, (m) => `zqwt${/s$/i.test(m) ? 'shirts' : 'shirt'}qz`);
  t = t.replace(/\b(on|the|a|your|my|watch(?:ing)?) TV\b/g, '$1 zqwtvqz');
  t = t.replace(/\b(Mr|Mrs|Ms|Dr)\.? (?=[A-Z][a-z]{2,})/g, (m, h) => `zqw${h.toLowerCase()}qz `);
  // Round 45, middle school lessons: "piece of k" is cake; "then x out from left to right" is
  // crossing out; "from here to here is three pi" lost its words; "75 and 5100 divided by 9" is
  // 75 and 51 hundredths.
  t = t.replace(/\bpiece of k\b/gi, 'piece of zqwcakeqz');
  t = t.replace(/\b(then|and|to|can|could|just|you|we|I) x (out|off)\b(?! of\b)/gi, '$1 zqwxqz $2');
  t = t.replace(/\bfrom here to (here|there) is\b/gi, 'from zqwhereqz to zqw$1qz zqwisqz');
  t = t.replace(/\b(\d{1,3}) and (\d\d)00(?= (?:divided|times|plus|minus|right)\b|$)/gi, '$1.$2');
  // Round 46, Algebra 1 lessons: "pre algebra" drew p r e; "as a percent" drew a%; "m&n" is m
  // and n; "for number 70 y = -5x" joined 70 and y; "0.07 or 700" is 7 hundredths; "this is
  // about this" drew an approximately sign.
  t = t.replace(/\bpre[- ](?=algebra|calculus|calc\b|test|requisite)/gi, 'zqwpreqz ');
  t = t.replace(/\b(as|is|it's|its|to|into|by|write|find|what) a (percent|percentage|decimal|fraction)\b/gi, (m, v, n) => `${v} zqwaqz zqw${n.toLowerCase()}qz`);
  t = t.replace(/\b([a-z])&([a-z])\b/gi, '$1 and $2');
  t = t.replace(/\b(number|question|problem) (\d{1,3}) (?=[a-z] (?:equals?\b|=|is equal\b))/gi, (m, n, d) => `zqw${n.toLowerCase()}qz ${d}, `);
  t = t.replace(/\b(0?\.0(\d)) or \2 ?00\b/g, '$1 or $2 zqwhundredthsqz');
  t = t.replace(/\b(this|that|it) is about (?=this|that|why|how|what|the\b|a\b)/gi, '$1 zqwisqz zqwaboutqz ');
  // Round 47, exponent rules and carbon dating lessons: "anything to the power of 0" drew a bare
  // 0; "raised to a power" drew a; "San Francisco" drew s a n; "all of our x values" drew R x.
  t = t.replace(/\b(anything|something|any number|everything) to the power (?:of )?(0|zero|one|1)\b/gi, (m, w, n) => `${w} zqwtoqz zqwtheqz zqwpowerqz zqwofqz zqw${/^(0|zero)$/i.test(n) ? 'zero' : 'one'}qz`);
  t = t.replace(/\b(to|with|has|have|is|by) a (power|exponent|base)\b(?! of\b)/gi, (m, v, n) => `${v} zqwaqz zqw${n.toLowerCase()}qz`);
  t = t.replace(/\bSan (Francisco|Diego|Jose|Antonio)\b/gi, (m, c) => `zqwsanqz zqw${c.toLowerCase()}qz`);
  t = t.replace(/\b(of|all|get|put|move) our (?=[xyn](?:'s| values?| terms?)?\b)/gi, '$1 zqwourqz ');
  // Round 48, middle school lessons: "cutting the number in half" drew 1/2; dollar amounts read
  // from a table came as "$32.48.64".
  t = t.replace(/\b(in|by) half\b(?! of\b)/gi, '$1 zqwhalfqz');
  t = t.replace(/\$(\d{1,3})\.(\d\d)\.(\d\d)\b/g, '$$$1, $$$2, $$$3');
  // Round 49, Algebra 1 and middle school lessons: "eight ten and 12 are divisible" drew 12r;
  // "combine these two terms negative 105 and" drew 2(-105); "negative times negative is
  // positive 7" drew a lone minus sign.
  t = t.replace(/\b(\d+) are (?=divisible|even|odd|prime|multiples|factors|equal|both|all|not|the same|one times|\d+ times)\b/gi, '$1 zqwareqz ');
  t = t.replace(/\b(these|those|the|my|our) (two|2|three|3) (terms|numbers|values|fractions|factors|expressions|sides) (?=(?:negative |minus )?\d)/gi, (m, d, n, w) => `zqw${d.toLowerCase()}qz zqw${{ 2: 'two', 3: 'three' }[n] || n.toLowerCase()}qz zqw${w.toLowerCase()}qz, `);
  t = t.replace(/\b(a )?(negative|positive) (times|divided by) (a )?(negative|positive) is (a |positive |negative )?(?=positive|negative|\d)/gi, (m, a1, s1, op, a2, s2, a3) => `zqw${s1.toLowerCase()}qz zqw${op.toLowerCase().replace(/ /g, 'qz zqw')}qz zqw${s2.toLowerCase()}qz zqwisqz ${a3 && !/^a /i.test(a3) ? `zqw${a3.trim().toLowerCase()}qz, ` : ''}`);
  // Round 50, trigonometry and college algebra lessons: "pi Force", "three Pi 4S", "seven Pi
  // fours", "Pie by fours" are pi fourths; "pihabs" is pi halves; "art tangent"; "if this had
  // been a plus 3" drew a + 3; "second key" on the calculator drew seconds.
  t = t.replace(/\b(pi|pie) (?:force|fours|4s|by fours|by 4s)\b/gi, 'pi over 4');
  t = t.replace(/\bpihabs\b/gi, 'pi halves');
  // a list of angles read off a table: "three pi fourths pi fourths three pi halves seven pi fourths"
  t = t.replace(/\b(pi (?:over (?:4|2|3|6)|halves|fourths|thirds|sixths)) (?=(?:(?:\d+|three|five|seven|nine|eleven) )?pi (?:over \d\b|halves|fourths|thirds|sixths))/gi, '$1, ');
  t = t.replace(/\bart tangent\b/gi, 'arctangent');
  t = t.replace(/\b(had been|has been|would be|been|was) a (?=(?:plus|minus) \d)/gi, '$1 zqwaqz ');
  t = t.replace(/\b(second|2nd) key\b/gi, 'zqwsecondqz zqwkeyqz');
  // Round 51, talk between problems on a homework show (a teacher praising a student): "I see
  // him as a composer" drew a sum sign, "I have him as a student" drew mu, "AP music theory",
  // "half an hour", "three to four hours" drew 3 : 4, "and be really successful" drew b,
  // "Muhammad and I are talking" drew i.
  t = t.replace(/\b(see|saw|have|had|give|gave|tell|told|ask|asked|let|help|with|for|to|about|like|know) (him|her|them)\b/gi, (m, v, h) => `zqw${v.toLowerCase()}qz zqw${h.toLowerCase()}qz`);
  t = t.replace(/\bAP (?=music|calculus|calc\b|statistics|stats\b|physics|chemistry|biology|class|classes|exam|test|course|courses|students?)/g, 'zqwapqz ');
  t = t.replace(/\bhalf (an|a) (hour|minute|second|day|mile|inch|year|cup|dozen)\b/gi, (m, a, n) => `zqwhalfqz zqw${a.toLowerCase()}qz zqw${n.toLowerCase()}qz`);
  t = t.replace(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten) to (\d+|two|three|four|five|six|seven|eight|nine|ten) (?=hours|minutes|days|weeks|months|years|times a\b|people|students)/gi, '$1 zqwtoqz $2 ');
  t = t.replace(/\b(and|to|will|would|can|could|should|must|might|gonna) be (?=really|very|more|less|able|careful|sure|successful|ready|good|easy|hard|fine|done)\b/gi, '$1 zqwbeqz ');
  t = t.replace(/\b([A-Z][a-z]+) and I (?=are|were|will|have|can|did|do)\b/g, '$1 and zqwordi ');
  // Round 52, trigonometry and factoring lessons: "the sis of 330" is cis; "23 pi 24s" is 23 pi
  // over 24; "2 and negative 2 is a 0 pair" drew a_0; "the xi's" are the x's.
  t = t.replace(/\b(?:the )?(?:sis|cis|cyst|assists) of (?:what is that )?(?=\d|theta|x\b|pi\b|negative)/gi, 'cis of ');
  t = t.replace(/\bpi (\d{1,2})s\b/gi, 'pi over $1');
  t = t.replace(/\ba (0|zero) (pair|pairs)\b/gi, 'zqwaqz zqwzeroqz zqw$2qz');
  t = t.replace(/\bxi's\b/gi, "x's");
  // Round 53, word problems: "a one-time fee of $250" drew phi (the grammar reads fee as phi).
  t = t.replace(/\b((?:one[- ]time|monthly|membership|entry|flat|late|annual|yearly|sign[- ]up|delivery|rental) )fees?\b|\bfee(?= (?:of|is|was) \$?\d)/gi, (m, pre) => `${pre || ''}zqwfeeqz`);
  // Round 54, trigonometry lessons: "Pi 15th" is pi over 15; "negative 3pi fifths"; "non divided
  // by 1.8" is nine; "sine of two t is a double angle" drew a_2; "minus tells you to the right
  // plus tells you to the left" lost its words.
  t = t.replace(/\b(\d)pi\b/gi, '$1 pi');
  t = t.replace(/\bpie (?=fifths|thirds|fourths|halves|sixths|eighths)/gi, 'pi ');
  t = t.replace(/\b(pi|pie) (\d{1,2})(?:th|ths)\b/gi, 'pi over $2');
  t = t.replace(/\bnon (?=divided by \d)/gi, '9 ');
  t = t.replace(/\b(is|it's|its|use|using|have|with|for) a (double|half) angle\b/gi, (m, v, d) => `${v} zqwaqz zqw${d.toLowerCase()}qz zqwangleqz`);
  t = t.replace(/\b(minus|plus|negative|positive) tells you (to the (?:right|left)|(?:up|down|left|right))\b/gi, (m, sgn, dir) => `zqw${sgn.toLowerCase()}qz zqwtellsqz zqwyouqz ${dir.split(' ').map((w) => `zqw${w.toLowerCase()}qz`).join(' ')}`);
  // Round 55, proportional relationships and rational functions: "your graph will never cross a
  // vertical asymptote" lost "cross" and drew a; "what can x not be" drew x_0; "I bought two
  // tickets" drew i beta; "precal".
  t = t.replace(/\b(cross|crosses|crossing|touch|touches) (a|the) (?=vertical|horizontal|slant|oblique|x[- ]axis|y[- ]axis|line|graph|asymptote)/gi, (m, v, a) => `zqw${v.toLowerCase()}qz ${/^a$/i.test(a) ? 'zqwaqz' : 'zqwtheqz'} `);
  t = t.replace(/\b([xyn]) not (?=be\b|equal\b)/gi, '$1 zqwordnot ');
  t = t.replace(/\bI (?=(?:bought|spent|paid|sold|earned|saved|walked|drove|ran|ate|read for) )/g, 'zqwordi ');
  t = t.replace(/\bpre ?calc?\b/gi, 'zqwprecalcqz');
  // Round 56, proportional tables and rational functions: "x's and Wise" are x's and y's; "ex
  // intercept"; "what am I going to put here" drew i; "Mr hand" drew m r.
  t = t.replace(/\bx's and wise\b/gi, "x's and y's");
  t = t.replace(/\bex[- ](?=intercepts?\b|axis\b|values?\b|coordinates?\b)/gi, 'x ');
  t = t.replace(/\b(am|should|shall) I\b/g, '$1 zqwordi');
  t = t.replace(/\b(Mr|Mrs|Ms)\.? (?!squared|cubed|over|plus|minus|times|equals|is|to|divided|omega|theta|sub|and|or)(?=[a-z]{3,}\b)/g, (m, h) => `zqw${h.toLowerCase()}qz `);
  // Round 57, homework show talk: "look at this table and see is this relationship" drew c;
  // "and be the winners" drew b; "the same PC"; a web address ending ". org".
  t = t.replace(/\b(and|to|we'll|you'll|can) see (?=is (?:this|that|it|there)|if|what|how|whether|which|who|why|where)\b/gi, '$1 zqwseeqz ');
  t = t.replace(/\b(and|to|will|would|can|could|should|must|might|gonna) be (?=the (?:winners?|same|first|last|best|one)|a (?:winner|good|great|little))\b/gi, '$1 zqwbeqz ');
  t = t.replace(/\b(a|the|same|my|your|new) PC\b/g, '$1 zqwpcqz');
  t = t.replace(/\.\s?(org|com|edu|net)\b/gi, ' zqwdotqz zqw$1qz');
  // Round 8 (MIT 8.01 lecture 22): "our 0 equals 9000 kilometers" is r naught; "almost infinity
  // not quite" keeps its "not"; "I will be more specific" is the speaker.
  t = t.replace(/\bour (0|zero|naught|not)\b(?= (?:equals|=|is|was|of)\b)/gi, 'r naught');
  t = t.replace(/\bnot (?=(?:quite|really|exactly|necessarily|always|only|even|yet|very|so|too|that)\b)/g, 'zqwordnot ');
  // ("x to the i would be", "a sub i will be", "i will equal v over r" are the letter.)
  t = t.replace(/(?<!\b(?:the|sub|index|current|each|every|sum over) )\b[Ii] (?=(?:will|would|could|should|need|want|can|cannot|can't|won't|must|may|might)\b(?! (?:equal|be equal)\b))/g, 'zqwordi ');
  // "Linda squared minus trace of a Linda" is lambda (MIT 18.03), when the sentence has math in it.
  if (/\bL[iy]nda\b/.test(t) && /\b(squared|minus|plus|equals|trace|determinant|times|eigen\w*|matrix)\b|[=+]/i.test(t)) t = t.replace(/\bL[iy]nda\b/g, 'lambda');
  t = t.replace(/\begg and (value|vector)(s?)\b/gi, 'eigen$1$2');
  // Real Chrome writes "start at 1 and end at 5" as clock times ("1:00", "5:00").
  t = t.replace(/\b(\d{1,2}):00\b(?! ?(?:a\.?m|p\.?m|o'clock)\b)/gi, '$1');
  // The article before a number or a root is a word: "we get a root 3", "that's a pi over 2",
  // "I get a 2 to the k", "pulled out a factor of two", "times an x squared", "times a constant".
  // "root 3 over 2 times 2 we get a root 3": a product and its result; the grammar writes the equals sign.
  t = t.replace(/\b(times (?:\d+|[a-z])) we get a (?=(?:(?:square |cube )?root|pi over|\d)\b)/gi, '$1 we get ');
  t = t.replace(/\b(get|gets|got|have|has|take|takes|that's|it's|out|is just|with) a (?=(?:(?:square |cube )?root|pi over|factor of|\d+ to the)\b)/gi, '$1 zqwaqz ');
  t = t.replace(/\bfactor of (?=(?:\d+|one|two|three|four|five|six|ten|[a-z])\b)/gi, 'zqwfactorqz zqwofqz ');
  t = t.replace(/\b(times|by|have|get|or) a constant\b(?! (?:c|k|of)\b)/gi, '$1 zqwaqz zqwconstantqz');
  t = t.replace(/\b(\w+) degree (?=(?:term|terms|polynomial|polynomials|equation)\b)/gi, '$1 zqwdegreeqz ');
  // Real Chrome: "OnePlus x" is 1 plus x; "cuz" is a word; "tangent to the line y equals x"
  // is talk about a tangent line, not tan of ln y.
  t = t.replace(/\bOne ?Plus\b/g, '1 plus').replace(/\bcuz\b/gi, 'zqwcuzqz');
  t = t.replace(/\btangent (?=(?:to|at|line|lines|plane|planes|vector|vectors|space)\b)/gi, 'zqwtangentqz ');
  // Real Chrome (loop, 22 Dec, MIT 18.01 / 18.02): "DUI" is dy; "and some x minus M sub y" is
  // N sub x minus M sub y (Green's theorem); "the limit I felt the X goes to 0" is "as delta x".
  t = t.replace(/\bDUI\b/g, 'dy');
  t = t.replace(/\band some ([xyz]) (minus|plus|-|\+) ([a-zA-Z]) sub ([xyz])\b/gi, 'N sub $1 $2 $3 sub $4');
  t = t.replace(/\band some ([xyz]) (minus|-) M\b/g, 'N sub $1 minus M');
  t = t.replace(/\b(?:I|as|a|is) felt the ([xyth])\b(?= (?:goes|go|going|approaches|tends)\b)/gi, 'as delta $1');
  // The difference quotient: "f of x plus delta x minus f of x" is f(x + delta x) - f(x).
  t = t.replace(/\b([fgh]) of ([xyt]) (?:plus|\+) (delta \2|h) (?:minus|-) \1 of \2\b(?= (?:the )?(?:whole |entire )?(?:quantity|thing)\b| all over\b)/gi, '$1 of open paren $2 plus $3 close paren minus $1 of $2');
  // "the integral representation of the volume": talk about an integral, not one to draw.
  t = t.replace(/\b(integral|derivative|limit|sum) (?=(?:representation|form|formula|sign|symbol|notation|version|test|rule|definition)\b)/gi, (m, w) => `zqw${w.toLowerCase()}qz `);
  // Real Chrome (loop, 22 Dec): "two ah ^ 3 / 3" is 2ah^3/3: "ah" before a power is the
  // letters a h. "MDX + n d y" is M dx + N dy. "*" is times.
  t = t.replace(/\bah (?=\^|squared\b|cubed\b|to the\b)/gi, 'a h ');
  t = t.replace(/\b([MNPQFG])D([XYZTU])\b/g, (m, a, v) => `${a} d${v.toLowerCase()}`);
  t = t.replace(/(\S) \* (?=\S)/g, '$1 times ');
  // "the integral over this closed curve C of ...": the curve is the integral's, not a function.
  t = t.replace(/\bintegral (?:over|around|along) (?:this|the|that|a|our) (closed )?(?:curve|path|loop|contour|boundary) ([a-zA-Z]) of\b/gi, (m, closed, c) => `${closed ? 'closed ' : ''}integral over ${c.toUpperCase()} of`);
  // Chrome writes a spoken "times" as the sign: "F prime of C × B - a". Between letters it
  // is read as the word, so the product is grouped the way the spoken one is ((b - a), no
  // cross). Plain arithmetic (3 × 4), sizes (2 × 2) and talk about vectors (u × v is a cross
  // product there) keep the sign.
  t = t.replace(/\b(\d+) × (\d+)(?= (?:\w+ )?(?:matrix|matrices|grid|array|table|determinant|system|block)\b)/gi, '$1 by $2');
  if (!/\b(?:cross|vectors?|curl|torque|normal)\b/i.test(t) && !/^\s*\w+ × \w+\s*$/.test(t)) t = t.replace(/(\S+) × (?=(\S+))/g, (m, a, b) => (/^\d+$/.test(a) && /^\d+$/.test(b) ? m : `${a} times `));
  // Letters run together by the recognizer: "XQ" / "x Q" = x cubed, "EVX" = e to the x,
  // "F ofX", "FX" = f of x.
  t = t.replace(/\b[xX] ?Q\b(?! (?:of|sub)\b)/g, 'x cubed').replace(/\bXq\b/g, 'x cubed').replace(/\bE[VT]X\b/g, 'e to the x');
  t = t.replace(/\bof([A-Z])\b/g, 'of $1').replace(/\b([FGH])([XT])\b/g, '$1 of $2');
  // Letters and digits run together (physics lectures): "M1A1" = m 1 a 1, "m1g" = m 1 g, "v1x" = v 1 x.
  // Two letter-digit pairs, or one followed by a letter; single "v0", "F1" are already read as v_0, F_1.
  t = t.replace(/\b(?:[a-zA-Z]\d){2,}[a-zA-Z]?\b|\b[a-zA-Z]\d[a-zA-Z]\b/g, (m) => (/^[a-z]\d[a-z]$/i.test(m) && /^(mp3|mp4|h2o|co2|no2|so2|o2s|b2b|p2p|a1c|i5s|g4s)$/i.test(m) ? m : m.split('').join(' ')));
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
  // Chrome's British recognizer (listener.js) writes "to infinity" as "2 infinity" ("from R2 infinity",
  // "are 1 2 infinity"), "2 times 3" as "2 x 3" and "z of t" as "Z oft"; "piy" is pi y.
  t = t.replace(/\b([a-z]|\d+) ?2 (?=infinity\b)/gi, '$1 to ');
  t = t.replace(/\b(\d+) x (?=\d+\b(?! (?:\w+ )?(?:matrix|matrices|grid|array|table|determinant|system|block)\b))/g, '$1 times ');
  t = t.replace(/\b([a-z]) oft\b/gi, '$1 of t').replace(/\bpi([xyrh])\b/g, 'pi $1');
  // "cosx", "sinx", "secx": a function name fused with its variable.
  t = t.replace(/\b(sin|cos|tan|sec|csc|cot|ln|log)([xyzuvwtab])\b/gi, (m, f, v) => (/^(cost|cosh|sinh|tanh|login|logs|loge)$/i.test(m) ? m : `${f} ${v}`));
  // "2/5 M R squared", "3/2 k T": a fraction written before letters is their coefficient (\frac{2}{5}MR^2), not 2 over 5MR^2
  t = t.replace(/\b(\d)\/(\d{1,2})(?= (?:[a-zA-Z]|alpha|beta|gamma|theta|lambda|mu|rho|sigma|omega|pi|tau)\b(?! (?:over|divided)\b))/g, (m, a, b) => (COEF_FRACTIONS[b] ? `${NUM_WORDS[a]} ${COEF_FRACTIONS[b][a === '1' ? 0 : 1]}` : m));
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
  // Chemistry: "H 3 O plus plus O H minus" is a charge then an addition, keep both
  // (two or more spelled letters, or an element name, right before; a species after).
  const chemBefore = (x) => (x.match(/(?:\b[A-Za-z]\b|\b\d+\b|\s)+$/) || [''])[0].match(/\b[A-Za-z]\b/g)?.length >= 2
    || /\b(?:sodium|potassium|lithium|silver|hydrogen|zinc|copper|iron|calcium|magnesium|aluminum|barium|lead)(?: (?:\d|one|two|three))?$/i.test(x);
  t = t.replace(/\b(\w{2,6})( \1\b)+/gi, (m, word, rep, off, whole) => (/^(dot|prime|that|had|very|long)$/i.test(word)
    // "mu mu zero", "kappa kappa naught": a constant times its vacuum value (permeability, permittivity)
    // "4 minus x square square root": x squared, then the root said after its content
    || (/^square$/i.test(word) && m.split(' ').length === 2 && /^ +root\b/i.test(whole.slice(off + m.length)) && /(?:\b[A-Za-z]|\d) $/.test(whole.slice(0, off)))
    || (/^(mu|epsilon|kappa)$/i.test(word) && rep && m.split(' ').length === 2 && /^ +(zero|naught|nought|not|sub (zero|0|naught)|0)\b/i.test(whole.slice(off + m.length)))
    // "e to the minus lambda lambda to the k": the power, then the same letter raised (Poisson)
    || (m.split(' ').length === 2 && /\bto the (?:minus|negative) $/i.test(whole.slice(0, off)) && /^ +to the\b/i.test(whole.slice(off + m.length)))
    || (/^(plus|minus)$/i.test(word) && /^ +(?:\d+ )?[A-Za-z]/.test(whole.slice(off + m.length))
      && (chemBefore(whole.slice(0, off).trimEnd()) || (/\b[A-Za-z]$/.test(whole.slice(0, off).trimEnd()) && /^ +(?:\d+ )?[A-Za-z] [A-Za-z]\b/.test(whole.slice(off + m.length))))) ? m : word));
  const w = t.split(/\s+/);
  for (let i = 0; i < w.length; i++) {
    const lw = w[i].toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(LETTER_WORDS, lw)) continue;
    const prev = (w[i - 1] || '').toLowerCase(), next = (w[i + 1] || '').toLowerCase();
    // "to" only counts as math in "x to the ..." ("I want you to try" stays words).
    const after = next === 'to' ? (w[i + 2] || '').toLowerCase() === 'the' : MATH_AFTER.test(next);
    // "you" is far more often the word than the letter u ("add those up and you
    // get", "if you knew"), so it needs math right after it.
    // "e to the ex", "ex square plus why square", "from are to infinity": no English reading.
    const power = prev === 'the' && (w[i - 2] || '').toLowerCase() === 'to' && /^([a-z]|\d+|ex|why|pi)$/i.test(w[i - 3] || '') && /^(ex|why|tea|eye|are|bee)$/.test(lw);
    const squared = /^(square|cube)$/.test(next) && lw === 'ex';
    const bound = lw === 'are' && prev === 'from' && next === 'to';
    const moving = (lw === 'ex' || lw === 'why') && X_AFTER.test(next);
    // "times are tough": an operator word that opens the sentence has nothing to multiply.
    const opener = i === 1 && /^(times|plus|minus|over|and|of)$/.test(prev);
    // "separate times are independent", "the arrival times are random": times as a noun (round 9).
    const noun = lw === 'are' && prev === 'times' && /^(separate|different|these|those|the|many|some|all|several|other|both|most|what|which|arrival|interarrival|waiting|service|such|whose|their|our|two|three)$/i.test(w[i - 2] || '') && !/^(the|to|\d+|[a-z])$/i.test(next);
    if ((lw !== 'you' && MATH_BEFORE.test(prev) && !opener && !noun) || after || power || squared || bound || moving) w[i] = LETTER_WORDS[lw];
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
  stickyJoin: true,    // a phrase that started on the open line stays there while it grows (no jump to its own line)
  unsureEnd: true,     // a tentative line ending on a bare number, "a" / "I", a piece of a word or an empty formula keeps it as a word until the next word decides (holdUnsureEnd)
  maxOpenChars: 0,     // 250 = decide by the length of the open line alone (a growing phrase never jumps to its own line); 0 = old rule. Off: at 250 the held-out long-form test fell 56.1 to 53.0% and formula redraws rose (PR 59 review, 22 Dec 2026)
  fillIn: true,        // fill in parts speakers skip (dx)
  decide: true,        // context decisions: formula or talk about math (decide.js)
  revise: true,        // go back over recent lines when the lecture has said a math word clearly elsewhere (revise.js)
  hear: true,          // odd words in a line with math: try sound-alike math words, keep what completes the formula (hear.js)
  topicWords: true,    // names the lecture's topic uses (determinant, eigenvalues, Laplace transform) heard as everyday words (topic-words.js)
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
  clear() { this.rehearSession?.clear(); this.readMemo = null; this.lines = []; this.open = null; this.hearHead = null; this.hearFixes = null; this.hearTried = null; this.hearCache = null; this.repairCache = null; }

  // Apple's recognizer ends every piece with a full stop or a question mark. The rules were written
  // for text without one (Chrome's), and many look for the end of the line ("60 hertz", "x from 0
  // to 8"): the mark is set aside while the line is read and put back after it.
  convert(text, opts = {}) {
    const m = /^([\s\S]*[A-Za-z\d)])\s*([.?!])\s*$/.exec(String(text || ''));
    if (!m) return this.convertLine(text, opts);
    const segs = this.convertLine(m[1], opts);
    const last = segs[segs.length - 1];
    if (last && last.type === 'text') return [...segs.slice(0, -1), { ...last, text: last.text.replace(/\s+$/, '') + m[2] }];
    return [...segs, { type: 'text', text: m[2] }];
  }

  convertLine(text, { final = true, excludeOpen = false, before = null, rules = true, learned = true, caseMemo = null } = {}) {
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
    // Names of the lecture's topic heard as everyday words ("egg in values"): put back first,
    // so every later step reads the right word (src/lib/topic-words.js).
    if (this.opts.topicWords && rules) text = hearTopicWords(text, { contextText: past.slice(-40).map((l) => l.text).join(' ') }).text;
    // Misheard math words first (src/lib/mishear.js: known pairs and sound-alikes,
    // each checked against what the converter can read).
    const read = (t) => this.readMath(protectContractions(normalizeTranscript(t)), final, past, context);
    let said = normalizeTranscript(this.opts.repairMisheard && rules ? this.repair(text, read) : text);
    const toSegments = (t) => {
      const decided = this.opts.decide ? decideText(t, { contextText, contextSegments: decideContext }) : t;
      let out = restoreContractions(this.readMath(protectContractions(decided), final, past, context)).map(restoreHyphen);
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
    return applyCapitals(done, text, { pastTexts: recent.map((l) => l.text), pastLatex: recent.flatMap((l) => l.segments.filter((x) => x.type === 'math').map((x) => x.latex)), memo: caseMemo,
      // capital M / N of a limit definition stay capital for the rest of that stretch of the lecture
      bound: this.boundFor(before),
      shownBefore: past.slice(-40).flatMap((l) => l.segments.filter((x) => x.type === 'math' && /[MN]/.test(x.latex)).map((x) => x.latex)) });
  }

  // The converter is asked the same words many times while a line grows (each
  // tentative result re-reads the line, and the misheard-word checks try the
  // same phrases again), so its answers are remembered for as long as the
  // lines before stay as they are. The answers are frozen: nothing can change them.
  readMath(text, final, past, context) {
    const m = this.readMemo;
    const last = past.slice(-3);
    const same = m && m.converter === this.converter && m.last.length === last.length && m.last.every((seg, i) => seg === last[i].segments);
    if (!same) this.readMemo = { converter: this.converter, last: last.map((l) => l.segments), answers: new Map() };
    const answers = this.readMemo.answers;
    const key = `${final ? 'F' : 'I'}${text}`;
    let out = answers.get(key);
    if (!out) {
      out = deepFreeze(safeConvert(this.converter, text, { final, context }));
      if (answers.size > 600) answers.clear();
      answers.set(key, out);
    }
    return out.slice();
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
    const fresh = this.hearHead !== head || !this.hearFixes;
    if (fresh) { this.hearHead = head; this.hearFixes = new Map(); this.hearTried = new Set(); }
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
    // A long line that arrives whole (no tentative results before it): its earlier words were never
    // looked at, so look at them now, a window at a time.
    if (final && fresh && start > 0) {
      for (let from = 0; from < start; from += HEAR_WINDOW - 4) {
        const piece = words.slice(from, from + HEAR_WINDOW).join(' ');
        for (const r of hearWithContext(piece, { convert: toSegments, contextText }).repairs) {
          const f = r.from.toLowerCase().split(' ');
          for (let i = from; i + f.length <= Math.min(words.length, from + HEAR_WINDOW); i++) {
            if (this.hearFixes.has(i) || !f.every((w, k) => words[i + k].toLowerCase() === w)) continue;
            // a window cut out of the middle of a line can mislead: keep the repair only if the whole line reads better with it
            const whole = [...words.slice(0, i), r.to, ...words.slice(i + f.length)].join(' ');
            const was = hearQuality(toSegments(said)), now = hearQuality(toSegments(whole));
            if (now.score > was.score && now.pieces <= Math.max(1, was.pieces)) this.hearFixes.set(i, { from: f, to: r.to });
            break;
          }
        }
      }
    }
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
    // "times an x squared": the article, not the letter n (real Chrome, 22 Dec).
    const articles = String(text).replace(/\b(times|have|get|gets|took|take|or) an (?=[a-z] (?:squared|cubed|to the)\b)/gi, '$1 zqwanqz ');
    const fixed = repairMisheard(articles.replace(/\bco[- ]sign\b/gi, 'cosine'), read);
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

  // Capital M / N settled by a limit definition (capitals.js boundCapitals): the set for
  // the stretch of lecture a line belongs to. A new set starts 40 lines after the last use.
  boundFor(before) {
    const at = before ? this.lines.indexOf(before) : this.lines.length;
    const i = at < 0 ? this.lines.length : at;
    if (!this.boundSets) this.boundSets = [];
    let set = this.boundSets.find((b) => Math.abs(i - b.at) <= 40);
    if (!set) { set = { at: i, letters: new Set() }; this.boundSets.push(set); }
    else if (i > set.at) set.at = i;
    return set.letters;
  }

  // Going back (src/lib/revise.js): read the recent lines again with the math
  // words this lecture has said clearly, earlier or later. Returns the lines
  // whose formulas changed, so the caller can redraw them. Cheap: no model.
  revise({ last = 60 } = {}) {
    if (!this.opts.revise || this.lines.length < 2) return [];
    const vocab = lectureVocabulary(this.lines.map((l) => l.text));
    const changed = [];
    // A line is read again only when the lecture's math words changed since it was last
    // checked (or its own text did): over a two-hour class this kept growing otherwise.
    const sig = `${[...vocab.words.keys()].sort().join(' ')}|${[...vocab.cubed].sort().join('')}|${[...vocab.squared].sort().join('')}`;
    for (const line of (vocab.words.size || vocab.cubed.size ? this.lines.slice(-last) : [])) {
      if (line.revisedWith === sig && line.revisedText === line.text) continue;
      line.revisedWith = sig; line.revisedText = line.text;
      const convert = (t) => this.convert(t, { before: line, final: false, learned: false });
      const out = reviseText(line.text, vocab, { convert });
      if (!out.swaps.length) continue;
      line.text = out.text; line.revisedText = out.text;
      line.revised = [...(line.revised || []), ...out.swaps];
      const segs = this.convert(line.text, { before: line, learned: false, caseMemo: line.caseMemo });
      const key = mathOf(segs);
      line.segments = segs;
      if (key === line.versions[line.versions.length - 1]) continue;
      line.versions.push(key);
      changed.push(line);
    }
    // The letter's case became known later ("we pick M" after "what happens to m"):
    // earlier lines of the same stretch are drawn again with the board's capital.
    for (const line of this.lines.slice(-12)) {
      if (changed.includes(line) || !/(?<![a-zA-Z\\])[mn](?![a-zA-Z])/.test(mathOf(line.segments))) continue;
      if (!this.boundFor(line).size) continue;
      const segs = this.convert(line.text, { before: line, learned: false, caseMemo: line.caseMemo });
      const key = mathOf(segs);
      if (key === line.versions[line.versions.length - 1]) continue;
      line.segments = segs;
      line.versions.push(key);
      changed.push(line);
    }
    return changed;
  }

  // A pause right after a word that joins two things ("10 choose | 3", "P of A given | B",
  // "a union | b"). No word list: the open line must end on a word the converter could not
  // use, and that word must become part of a formula once the next piece's first words
  // follow it. "that is what we are given | y equals 2 x" stays two lines, because "given"
  // is still a plain word after joining. "a dot | b" is the one named case: alone, "a dot"
  // reads as a letter with a dot over it, so nothing is left over to notice.
  pausedOnOperator(o, text) {
    const head = String(text).trim().split(/\s+/);
    if (!/^([a-zA-Z]|\d+(\.\d+)?)$/.test(head[0]) && !MATH_NEXT.test(head[0])) return false;
    const openText = String(o.text).trim();
    if (/\b[a-zA-Z] dot$/.test(openText)) return true;
    const m = /\S+\s+([a-zA-Z]{3,12})$/.exec(openText);
    if (!m) return false;
    const word = new RegExp(`\\b${m[1]}\\b`, 'i');
    const last = o.segments[o.segments.length - 1];
    if (!last || last.type !== 'text' || !word.test(last.text)) return false;
    const junction = `${openText.split(/\s+/).slice(-4).join(' ')} ${head.slice(0, 3).join(' ')}`;
    if (this.junctionMemo?.key !== junction) {
      const segs = safeConvert(this.converter, protectContractions(normalizeTranscript(junction)), { final: true, context: [] });
      this.junctionMemo = { key: junction, joins: segs.some((x) => x.type === 'math') && !segs.some((x) => x.type === 'text' && word.test(x.text)) };
    }
    return this.junctionMemo.joins;
  }

  // Would a piece that starts at startMs join the open line? Returns the joined
  // text, or null for a new line. Shared by pushFinal and preview so the
  // tentative caption lands where the final one will.
  joinWith(text, atMs, startMs = atMs) {
    const o = this.open;
    if (!o) return null;
    // "sorry, x cubed" after a pause corrects the formula before it: same line.
    const corrects = (startsWithCorrection(text) || endsWithCorrectionCue(o.text)) && o.segments.some((x) => x.type === 'math');
    const midFormula = endsMidFormula(o.text) || startsMidFormula(text) || awaitsIntegrand(o.segments, text) || splitsMathName(o.text, text) || corrects || limitsCarryOn(o.text, text) || this.pausedOnOperator(o, text);
    const gapLimit = midFormula ? this.opts.danglingJoinMs : this.opts.joinGapMs;
    const maxChars = midFormula ? this.opts.maxLineChars * 2 : this.opts.maxLineChars;
    // Apple's recognizer ends a piece with a period even mid-formula ("G prime
    // of x 0." then "times x minus x 0"): a piece that carries the formula on
    // still joins, without the period.
    // "... with the 1st integral being from 0 to one." then "The 2nd from 2 to 4, and the 3rd from 3 to 5.":
    // the limits of the integral on the open line, said in a new sentence, belong to it.
    const moreLimits = limitsCarryOn(o.text, text);
    const carriesOn = /\.$/.test(o.text) && (carriesOnAfterPeriod(text) || corrects || moreLimits);
    // Does the phrase fit on the open line? Decided ONCE per phrase, when its first words
    // arrive, and kept while it grows: before, a growing phrase started on the old line and
    // jumped to its own line when the two together passed the limit (19 jumps in 17 minutes
    // with the UK recognizer's long phrases, 22 Dec 2026). A phrase that arrives whole (no
    // tentative words, as in the benches) is judged as before.
    const key = `${o.id}:${startMs}`;
    let fits;
    if (this.opts.stickyJoin && this.fitMemo && this.fitMemo.key === key) {
      fits = this.fitMemo.fits && o.text.length + text.length < this.opts.maxLineChars * 3;
    } else {
      fits = this.opts.maxOpenChars
        ? o.text.length < this.opts.maxOpenChars * (midFormula ? 2 : 1) && o.text.length + text.length < this.opts.maxLineChars * 3
        : o.text.length + text.length < maxChars;
      this.fitMemo = { key, fits };
    }
    const joinable = Math.min(startMs, atMs) - o.endMs < gapLimit
      && fits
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
    const wait = (segments, t) => (this.opts.unsureEnd ? holdUnsureEnd(segments, t) : segments);
    if (joined) return { lineId: this.open.id, isNew: false, text: joined, segments: wait(this.convert(joined, { final: false, excludeOpen: true, caseMemo: new Map(this.open.caseMemo || []) }), joined) };
    return { lineId: this.lines.length + 1, isNew: true, text, segments: wait(this.convert(text, { final: false }), text) };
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

// The open line has an integral with a limit already said after it ("from 0 to 1"), and the next
// piece goes on with the limits of another of its integral signs: "the 2nd from 2 to 4", "and the
// inner one from 0 to x".
export function limitsCarryOn(openText, nextText) {
  const o = String(openText);
  if (!/\bintegra/i.test(o) || !/\bfrom\b[^.]* to\b/i.test(o.slice(o.search(/\bintegra/i)))) return false;
  return /^(?:and )?(?:then )?(?:the )?(?:1st|2nd|3rd|first|second|third|inner|outer|middle|inside|outside|last|innermost|outermost)(?: integral| one)?(?: (?:is|being|goes|going|runs))? from \S+ (?:\S+ ){0,3}?to\b/i.test(String(nextText).trim());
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
  const back = (t) => t.replace(/zqcontract(im|ill|id|ive)/g, (_, w) => `I\u2019${w.slice(1)}`).replace(/zqwordone/g, 'one').replace(/zqwordqty/g, 'quantity').replace(/zqwordi\b/g, 'I').replace(/zqwsanqz zqw([a-z]+)qz/g, (_, c) => 'San ' + c[0].toUpperCase() + c.slice(1)).replace(/zqwapqz/g, 'AP').replace(/zqwpcqz/g, 'PC').replace(/ ?zqwdotqz zqw([a-z]+)qz/g, '.$1').replace(/zqwtvqz/g, 'TV').replace(/zqw(mrs?|ms|dr)qz/g, (_, h) => h[0].toUpperCase() + h.slice(1) + '.').replace(/zqwtshirt(s?)qz/g, 'T-shirt$1').replace(/zqw(eoc|fsa|fcat)qz/g, (_, h) => h.toUpperCase()).replace(/zqw([a-z]+)qz/g, '$1').replace(/zqwordnot/g, 'not');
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
    const listed2 = latex.match(/^\s*\\infty\s*,\s*(?:\\quad\s*)?([a-zA-Z]|[a-zA-Z]\s*(?:[<>=]|\\[gln]eq?)\s*[^,]+)\s*$/);
    if (talk && listed2) return [{ type: 'text', text: 'infinity ' }, { ...s, latex: listed2[1], spoken: listed2[1] }];
    if (talk && listed) return [{ ...s, latex: listed[1], spoken: listed[1] }, { type: 'text', text: ' and infinity' }];
    // A bare operator name is the word, not a formula ("has its minimum", "and so on" drawn
    // as \min and three dots; real Chrome, 22 Dec).
    const bare = latex.match(/^\s*\\(min|max|lim|sup|inf|det|gcd|ldots|cdots|dots|arg|deg|dim|ker)\s*$/) || (/^\s*\\operatorname\{tr\}\s*$/.test(latex) ? [latex, 'tr'] : null) || latex.match(/^\s*\\operatorname\{(rank|span|nullity)\}\s*$/);
    // "square root" said alone before a pause: the words, not an empty root sign (round 22).
    if (/^\s*\\sqrt\{\s*\}\s*$/.test(latex)) return { type: 'text', text: 'square root' };
    // "div and curl of this field": a lone curl or div sign with nothing after it is the word (round 32).
    if (/^\s*\\nabla\s*\\times\s*$/.test(latex) && !/\b(?:del|nabla)\b/i.test(s.spoken || '')) return { type: 'text', text: /^[a-z ]+$/i.test((s.spoken || '').trim()) ? s.spoken : 'curl' };
    if (/^\s*\\nabla\s*\\cdot\s*$/.test(latex) && !/\b(?:del|nabla)\b/i.test(s.spoken || '')) return { type: 'text', text: /^[a-z ]+$/i.test((s.spoken || '').trim()) ? s.spoken : 'div' };
    if (bare && talk) {
      const WORDS = { min: 'minimum', max: 'maximum', lim: 'limit', sup: 'supremum', inf: 'infimum', det: 'determinant', tr: 'trace', gcd: 'gcd', ldots: 'and so on', cdots: 'and so on', dots: 'and so on', arg: 'argument', deg: 'degree', dim: 'dimension', ker: 'kernel' };
      return { type: 'text', text: /^[a-z ,']+$/i.test((s.spoken || '').trim()) ? s.spoken : WORDS[bare[1]] };
    }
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

// A tentative line can end on something that cannot be judged until the next
// word comes: a bare number or "a" / "I" ("these 2 ... integrals", "this is a
// ... pretty easy integral"), a piece of a word the recognizer has not finished
// ("lar" before "larger", read as l·a·r), or a formula with nothing in it yet
// (a square root of nothing). Drawn as a formula it sits there, sometimes for
// seconds, and then turns back into a word. So in a tentative line such an end
// stays the word it was heard as; the next word, or the final result, decides.
// Nothing is held back and final lines are not touched.
export function holdUnsureEnd(segments, text) {
  const n = segments.length;
  const last = segments[n - 1];
  if (!last || last.type !== 'math') return segments;
  const word = String(text).trim().split(/\s+/).pop() || '';
  const latex = String(last.latex || '').trim();
  let as = null;
  if (/^\d+$/.test(latex) && /^(\d+|[a-z]+)$/.test(word)) as = word;
  else if (/^[ai]$/.test(latex) && /^[aAI]$/.test(word)) as = word;
  else if (/^[a-z]{2,}$/.test(latex) && word === latex) as = word;
  else if (/\{\}/.test(latex) && last.spoken) as = last.spoken;
  if (as == null) return segments;
  const out = segments.slice(0, n - 1);
  const before = out[out.length - 1];
  if (before && before.type === 'text') out[out.length - 1] = { ...before, text: `${before.text.replace(/\s+$/, '')} ${as}` };
  else out.push({ type: 'text', text: out.length ? ` ${as}` : as });
  return out;
}

function deepFreeze(x) {
  if (x && typeof x === 'object' && !Object.isFrozen(x)) { Object.freeze(x); for (const v of Object.values(x)) deepFreeze(v); }
  return x;
}

function mathOf(segments) {
  return segments.filter((s) => s.type === 'math').map((s) => s.latex).join(' ; ');
}
