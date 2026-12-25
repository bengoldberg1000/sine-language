// Topic words: names of math things the recognizer misses with accented speakers.
//
// Chrome writes "eigenvalues" as "egg in values" and "Laplace transform" as
// "little plus transform" (MIT 18.03 / 18.06 recitations, 22 Dec 2026). Instead
// of a rule per mishearing, each topic has a list of its own names. A name is put
// back when
//  - the lecture is on that topic (names of the topic were already heard clearly),
//  - one to three words run together sound like the name (consonant sounds, hear.js),
//  - and those words are odd in a math lecture (not in COMMON), or stand where only
//    the name fits ("determine of A": see `around`).
// A sound that only nearly fits also needs the name's usual company (`around`).
// Pure functions. Cases: tools/topic-words.mjs.
import { soundKey, soundDistance } from './hear.js';

// after / before: what usually stands next to the name.
const OBJECT = '(?:of )?(?:the )?(?:matrix|[a-z]|this|that)\\b';
const TOPICS = {
  linear: {
    determinant: { after: `(?:of |${OBJECT}|is )` }, determinants: {},
    eigenvalue: {}, eigenvalues: {}, eigenvector: {}, eigenvectors: {},
    transpose: { before: '\\b[a-z]|the' }, inverse: { before: '\\b[a-z]|the' },
    matrix: { before: 'the|a|this|by \\w+' }, matrices: {}, 'null space': { before: 'the' }, 'column space': { before: 'the' }, 'row space': { before: 'the' },
    'linear combination': { before: 'a|the' }, 'skew symmetric': {}, orthogonal: {}, orthonormal: {}, subspace: { before: 'a|the' },
    diagonal: { before: 'the|a' }, projection: { before: 'the|a' }, lambda: { math: true },
  },
  equations: {
    'laplace transform': {}, homogeneous: {}, 'impulse response': {}, 'delta function': {}, 'step function': {}, 'characteristic equation': {}, 'characteristic polynomial': {},
    convolution: {}, 'fourier series': {}, exponential: {}, eigenvalue: {}, eigenvalues: {}, eigenvector: {}, eigenvectors: {}, determinant: { after: OBJECT }, lambda: { math: true },
    'differential equation': {}, 'initial condition': {}, 'initial conditions': {},
  },
  calculus: {
    derivative: { before: 'the|a|second|first|partial' }, antiderivative: {}, integrand: {}, 'integral': { before: 'the|an|double|triple' }, logarithm: {}, substitution: {}, 'riemann sum': {}, 'riemann sums': {},
    'chain rule': { before: 'the' }, 'product rule': { before: 'the' }, asymptote: {}, continuous: {}, differentiable: {}, exponential: {},
  },
  vectors: {
    gradient: { before: 'the' }, divergence: { before: 'the' }, jacobian: {}, 'lagrange multiplier': {}, 'lagrange multipliers': {}, 'cross product': { before: 'the|a' }, 'dot product': { before: 'the|a' },
    'partial derivative': {}, 'partial derivatives': {}, 'line integral': {}, 'polar coordinates': {}, 'spherical coordinates': {}, 'cylindrical coordinates': {}, perpendicular: {},
  },
  chance: {
    probability: { before: 'the|a' }, probabilities: {}, variance: { before: 'the|a', after: 'of' }, covariance: {}, expectation: {}, 'expected value': {}, 'random variable': {}, 'random variables': {},
    bernoulli: {}, poisson: {}, binomial: {}, gaussian: {}, likelihood: {}, estimator: {}, 'standard deviation': {}, 'confidence interval': {}, exponential: {},
  },
};
// Words that say the topic without being repaired themselves.
const SIGNS = {
  linear: 'vector vectors column columns row rows matrix matrices basis rank pivot elimination symmetric independent trace null subspace'.split(' '),
  equations: 'laplace fourier homogeneous impulse exponential damping oscillation initial constant coefficients exponentials'.split(' '),
  calculus: 'integral integrate derivative limit tangent slope substitution curve antiderivative differentiate series converges'.split(' '),
  vectors: 'gradient flux curl divergence partial partials surface polar region parametrize vector'.split(' '),
  chance: 'probability random variance distribution density event events independent sample expectation theta'.split(' '),
};

// Words heard in several math lectures (word counts of tuning lectures only): said, not misheard.
const COMMON = new Set((
  'able about actually add after again ago ahead all almost along already also always am amount an analogy and angle another answer any anything anyway'
  + ' apply approximately approximation arc are area around as ask asked associated at average away ax axis back backwards bar base basic basically be'
  + ' beautiful because become becomes been before being believe below best better between big bigger bit board both bottom bound bounds box bunch but by'
  + ' calculate calculating calculation calculus call called can cancel cannot capital careful case cases center certain certainly chain chance change'
  + ' changed changes check choose circle claim class clear clearly close closed closer coefficient column combination combine come comes coming complete'
  + ' completely complicated component components computations compute computer computing condition consider constant continuous convention convincing'
  + ' coordinates correct correctly corresponding corresponds cos cosine could couple course cover cubed current curve curves da data define defined'
  + ' definite definition delta density depending depends derivative derivatives derive derived describe described determinant diagram did difference'
  + ' different differential differentiate differentiation dimensional dimensions direction directly discrete distance distribution divide divided do does'
  + ' doing done dot double down dr draw ds dt du dx dy dz each easier easy eigenvalues eight either element else end enough entire entries entry equal'
  + ' equally equals equation equations error essentially estimate evaluate evaluated evaluating even event ever every everybody everything everywhere'
  + ' exactly exam example examples except exercise expected experiment exponential express expression extra extremely fact factor fairly fall falls far'
  + ' fast few field figure finally find finding fine first five fix fixed following for force forget form formula formulas found four fourth fraction'
  + ' freshman from front function functions fundamental further general generic get gets getting give given gives go goes going gone gonna good got'
  + ' gradient graph great guess guy guys had half halves hand handle happen happened happening happens happy hard has have having height help here higher'
  + ' hope hopefully how idea identify if important in indeed independent individual infinity information initial inner input inside instance instead'
  + ' integers integral integrals integrate integrates integrating integration interested interesting interpretation interval into introduced intuition'
  + ' inverse is it its itself just keep kind know knowing known lambda large larger last later law learned least leave lecture left length less let level'
  + ' lie life like likely limit line linear little log long look looking looks lose lot lower made main make makes making many mass material matrices'
  + ' matrix matter maximum may maybe me mean meaning means measure measures measuring mentioned method methods might mind minimum minus minute minutes'
  + ' mistake model moment more most move moving much multiple multiply multiplying must my name namely natural need negative never new next nice no non'
  + ' normal not notation nothing notice notion now number numbers numerical object observe obvious obviously odd of off often oh ok okay on once one only'
  + ' operation operator opposite or order origin original other otherwise our ourselves out outside over parameter parameterize part partial particular'
  + ' parts path people per perfectly physics pi picture piece pieces place places plane plug plus pmf pmfs point points polar polynomial portion position'
  + ' positive possible potential power powerful practice prefer pretty previous prime probabilities probability probably problem procedure product'
  + ' properties property prove pull put putting quantity quarter question questions quickly quite radius random range rather read real really reason'
  + ' reasonable recitation rectangle region related remember remind remove repeat respect rest rewrite rho right room root roots roughly row rule run said'
  + ' same sample saw say saying says second see seeing seems seen sense separately series set sets setting seven should show shows side sign similar'
  + ' similarly simple simpler simplified simplifies simplify simply since sine single sitting situation six sixth size slice slides slightly slope small'
  + ' smaller so solution solutions solve some somebody something sometimes somewhere sorry sort space special square squared standard start started'
  + ' statement step steps still straightforward strange stuff sub substitute substitution subtract such sum summation sums suppose supposed sure surface'
  + ' switch symmetric symmetry system take taken takes taking talk talking tangent tell tells term terms th than thank that the their them then theorem'
  + ' there therefore these theta they thing things think third this those thought three through time times to today together told too took tool top total'
  + ' transform transpose trick trig trouble true try trying turn turns two type ultimately under understand uniform unit up upper us use used useful uses'
  + ' using usual usually value values variable variables various varying vector vectors very view volume want wanted was way ways we weeks welcome well'
  + ' were what whatever when whenever where whereas whether which while whole why will with without words work works worry would write writing written'
  + ' wrong wrote xy yeah yes yet you your yourself zero'
).split(' '));

// 23 Dec: ordinary words swapped for a topic word on correct transcripts ("polar coordinate" -> gradient, "a function of meters" -> matrices,
// "will remain same" -> riemann sum). Added: every word heard in two or more of the 46 tuning lectures (tuning-2, -3, -4, -hs), and "remain".
for (const w of (
  'aap aapke above absolute absolutely accept according across actual added adding addition adjacent against agree algebra allowed allows alright alrighty'
  + ' aluminum amare amplitude anymore anyone apart apne applicable application applying appreciate approach arent argument arrived arrow arthur asking'
  + ' assignment assume assuming assumption attention automatically available aware bad ball basis batteries beautifully became beginning behavior behind'
  + ' bell bernoulli beta biggest bill binomial block book boring bounded bracket brackets break breaking bring brought build business button bye calculated'
  + ' calculator caller calling came camera canceling cant cap captures car care carefully carry cause celsius cents challenge changing chapter charge'
  + ' charged charges chart choice choices chosen chris chunk city classical clean clever code coin collect comfortable comma common compare computation'
  + ' concept concepts conceptually concerned confuse confused consecutive construct contains continue cool coordinate copying correspond cost couldnt count'
  + ' covered covering create creates cross crosses cube cut dandy day deal dear decide decimal decision definitely degree degrees demonstrated denominator'
  + ' denominators depend derivation detail details determine determined determines developed deviation device dice didnt differ dimensionless direct'
  + ' disappears discuss discussed distributive division doesnt domain dont drawing dummy dynamics earlier easily east edges effect electric eliminate'
  + ' elimination energy engineering enter entered environmental epsilon equilateral equivalent eraser etc eventually everyone exact excellent excited'
  + ' excuse expand expectations explain exponent exponents extended extreme face factored fair false familiar family famous fancy fashion favorite feel'
  + ' fifth fifths figured fill final finish flat flip follow follows forgot formal formally forth forward forwards frequencies friend friends full fun'
  + ' funny future game gas gave generate geometrical giving gotta gotten grade graphical graphing greater ground guarantee guessing hai halfway ham handy'
  + ' hannah harder hasnt havent head heads hear heard hello helping hence hes hey high him hint his hit hmm hold home homework homogeneous horizontal'
  + ' horizontally horrible hours however huge huh hum hundred hypotenuse ice ignore ill image imagine immediately improvement include includes including'
  + ' increase independence inequality integrated intercept intercepts interpret intersect introduce intuitive involving iron irrelevant isnt isolate issue'
  + ' itll ive job jump kappa kar karenghe karna karthi key kha kids killing knew kuham kya lab land laplace largest learn leg lesson letter light likewise'
  + ' list live living location logarithm longer looked loud love lucky maggie magic magnetic magnitude maintain man marco match matches math mathematical'
  + ' mathematicians mathematics meant measurement measurements mechanics mein memorize mess messy metal meters middle mirror miss missing mode money motion'
  + ' moved multiplication multiplied myself naught necessarily needed night nikal nine none norm nose note notes noticed numerator observation observations'
  + ' obtain obtained obtaining occur onto oops options orbit ordered orthogonal outcome outcomes overall own oxide paas page pair pairs paper parallel'
  + ' parentheses particle particles pass passes passing past pattern pay paying pemdas percentage perfect perhaps period perpendicular person phone'
  + ' physical physically physicist pick pie play please plot plugging population possibilities possibility possibly practical predict price prism proceed'
  + ' process produce producing project proof proportional proved purchase pythagoras pythagorean quadrant quadratic quick radical radicals raise raised'
  + ' rate ratio rational ratios ready realize recall reciprocal recommend rectangular red regular relation relationship relative relevant remain remained'
  + ' remaining remains remembering replace replacing represent represents required result resulting results return reverse reversed review rid righty rise'
  + ' rotate rotation round satisfy save scalar scale screen secant section seem select selected semi send separate seventh shape she shes shift short'
  + ' shouldnt showed showing simultaneously sin sir sit sits slide sloppy slow slowly smallest solid solved solving somehow soon speak speaking speed spent'
  + ' sphere split stand standardized stands star starting state stated states statistical statistics stay stays stick stop stored straight stuck student'
  + ' students substituted substituting subtracting suddenly super symbol table tables talked tan teacher techniques temperature ten test tests thatd thatll'
  + ' theory theyll theyre theyve thinking though thousand throw thus toss tosses towards track trade treat tree trial triangle triangles tried trivial'
  + ' tuesday twelve twice typically underneath understanding unknown unless until upside utility variance variation velocities velocity versa versus'
  + ' vertical vertically vice video visual wait wasnt watch watching water wed week went werent weve white who whos whose width wind wise within women'
  + ' wonderful wont word worked working wouldnt yay years yellow youd youll youre youve'
).split(' ')) COMMON.add(w);

// Math words of their own that sound like a name in the lists.
for (const w of 'subset subsets project projects probable probably vary converge converges linearly differential differentials differentially transposed inverses inverted integrated integrates orthogonally eigen eigenspace eigenfunction eigenfunctions determine determined determines'.split(' ')) COMMON.add(w);

const LIST = Object.entries(TOPICS).flatMap(([topic, terms]) => Object.entries(terms).map(([term, o]) => ({
  term, topic, key: soundKey((term === 'lambda' ? 'lamda' : term).replace(/ /g, '')), words: term.split(' ').length, math: Boolean(o.math), joined: term.replace(/ /g, ''),
  after: o.after ? new RegExp(`^(?:${o.after})`, 'i') : null, before: o.before ? new RegExp(`(?:^|\\s)(?:${o.before})$`, 'i') : null,
})));
const TERM_WORDS = new Set(LIST.flatMap((t) => t.term.split(' ')));
const plain = (w) => String(w || '').toLowerCase().replace(/[^a-z']/g, '');
const known = (w) => !w || w.length < 2 || COMMON.has(w) || TERM_WORDS.has(w) || COMMON.has(w.replace(/s$/, '')) || TERM_WORDS.has(w.replace(/s$/, '')) || /'/.test(w);
const SYLLABLES = new Map();
const syllables = (w) => {
  let n = SYLLABLES.get(w);
  if (n === undefined) {
    n = (w.toLowerCase().replace(/e\b/, '').match(/[aeiouy]+/g) || []).length;
    if (SYLLABLES.size > 20000) SYLLABLES.clear();
    SYLLABLES.set(w, n);
  }
  return n;
};

// Which topics the lecture is on: at least two different signs.
const OWN = Object.entries(SIGNS).map(([topic, signs]) => [topic, new Set([...signs, ...Object.keys(TOPICS[topic]).filter((t) => !t.includes(' '))])]);
// The signs of each topic heard in a text. The lecture so far is the same text
// for every tentative result of a line, so the last few answers are kept.
const SIGNS_HEARD = new Map();
function signsHeard(text) {
  const asked = String(text || '');
  let heard = SIGNS_HEARD.get(asked);
  if (heard) return heard;
  const words = asked.toLowerCase().match(/[a-z]+/g) || [];
  heard = OWN.map(([, own]) => new Set(words.filter((w) => own.has(w))));
  if (SIGNS_HEARD.size >= 6) SIGNS_HEARD.delete(SIGNS_HEARD.keys().next().value);
  SIGNS_HEARD.set(asked, heard);
  return heard;
}
// texts: one text or several parts of one (counted together).
export function lectureTopics(...texts) {
  const parts = texts.map(signsHeard);
  const on = new Set();
  OWN.forEach(([topic], k) => {
    const hits = new Set();
    for (const p of parts) for (const w of p[k]) hits.add(w);
    if (hits.size >= 2) on.add(topic);
  });
  return on;
}
const TERMS_FOR = new Map();
function termsFor(topics) {
  const asked = [...topics].sort().join(' ');
  let terms = TERMS_FOR.get(asked);
  if (!terms) {
    terms = LIST.filter((t, i) => topics.has(t.topic) && LIST.findIndex((o) => o.term === t.term && topics.has(o.topic)) === i);
    TERMS_FOR.set(asked, terms);
  }
  return terms;
}

// text -> { text, repairs }. contextText: what the lecture said before (and this line).
export function hearTopicWords(text, { contextText = '' } = {}) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const repairs = [];
  const topics = lectureTopics(contextText, text);
  if (!topics.size) return { text, repairs };
  const terms = termsFor(topics);
  const out = [];
  for (let i = 0; i < words.length; i++) {
    let best = null;
    for (let n = Math.min(3, words.length - i); n >= 1; n--) {
      const heard = words.slice(i, i + n).map(plain);
      if (heard.some((w, k) => !w || /\d/.test(words[i + k]))) continue;
      // A small word at the start ("the terminate") stays, unless the name is heard across it.
      const joined = heard.join('');
      const odd = heard.some((w) => !known(w));
      const key = soundKey(joined);
      if (key.length < 3) continue;
      const one = n === 1 && joined.length >= 4;
      for (const t of terms) {
        if (joined === t.joined || heard.includes(t.term)) { best = null; n = 0; break; }
        if (t.math && !one) continue;
        if (Math.abs(syllables(joined) - syllables(t.joined)) > 1) continue;
        if (key[0] !== t.key[0] && soundDistance(key[0], t.key[0]) > 0.5) continue;
        const dist = soundDistance(key, t.key), rel = dist / t.key.length;
        if (rel > 0.2 || (t.key.length <= 3 && dist > 0.5)) continue;
        const left = words.slice(Math.max(0, i - 3), i).join(' '), right = words.slice(i + n).join(' ');
        const company = Boolean((t.after && t.after.test(right)) || (t.before && t.before.test(left)));
        if (odd ? dist > 0 && !(company || rel <= 0.1) && !t.math : !(dist <= 1 && t.after && t.after.test(right) && (/^of /i.test(right) || (/\b(?:the|this)$/i.test(left) && /^(?:is|equals?)\b/i.test(right))))) continue;
        // a symbol (lambda) needs math beside it
        if (t.math && !/^(?:squared?|cubed?|plus|minus|times|equals?|is equal|[-+=]|\d|sub|[tx]\b|i\b)/i.test(right) && !/(?:plus|minus|times|equals?|[-+=]|\d|the|to the)$/i.test(left)) continue;
        const score = rel + (n - t.words) * 0.02;
        if (!best || score < best.score) best = { t, n, score };
      }
    }
    if (best) {
      const from = words.slice(i, i + best.n).join(' ');
      repairs.push({ from, to: best.t.term });
      out.push(best.t.term);
      i += best.n - 1;
    } else out.push(words[i]);
  }
  return repairs.length ? { text: out.join(' '), repairs } : { text, repairs };
}
