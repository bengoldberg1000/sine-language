// Math for All: spoken-math grammar, v1.40 (23 Dec 2026)
// Turns a spoken-math transcript ("one over x plus two", "integral from zero
// to x of t squared dt") into LaTeX. Deterministic, no network, no eval, no
// DOM, so it runs inside a Chrome extension under the default CSP.
//
// Public API
//   spokenToLatex(text, options?) -> { latex, confidence, alternatives, notes }
//   convert(transcript, options?) -> [{type:'text', text} | {type:'math', latex, spoken, confidence, alternatives}]
//   default export: { id: 'grammar', name, convert }
//
// The rules are numbered R1..R26 (R21 statistics and probability, R22 linear algebra, R26 every area: docs/all-math-map.md). Each one is described in docs/RULES.md, and
// each can be switched off with options.disable = ['R3', ...] for ablation.
import { chemRewrite, chemLetters } from './chemistry.js';

import { physRewrite } from './physics.js'; // physics quantities (word subscripts, emf, d Phi_B/dt): R27

/* ----------------------------------------------------------------------- */
/* Lexicon                                                                  */
/* ----------------------------------------------------------------------- */

const GREEK = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta', 'iota', 'kappa',
  'lambda', 'mu', 'nu', 'xi', 'omicron', 'pi', 'rho', 'sigma', 'tau', 'upsilon', 'phi', 'chi', 'psi', 'omega'];
const GREEK_CAP_OK = new Set(['gamma', 'delta', 'theta', 'lambda', 'xi', 'pi', 'sigma', 'upsilon', 'phi', 'psi', 'omega']);
// v1.23: Greek letters that name functions on the board: phi(n), psi(x, t), Gamma(n), Theta(n^2), sigma(n), mu(t), rho(x).
const GREEK_FN = new Set(['\\phi', '\\Phi', '\\psi', '\\Psi', '\\gamma', '\\Gamma', '\\theta', '\\Theta', '\\sigma', '\\mu', '\\rho', '\\chi', '\\omega', '\\Omega', '\\delta', '\\zeta', '\\eta', '\\tau', '\\pi_1']);
const GREEK_ALIAS = { lamda: 'lambda', lamba: 'lambda', thida: 'theta', fi: 'phi', fee: 'phi', sie: 'psi', ksi: 'xi', epsilun: 'epsilon' };

const FUNCS = {
  sine: '\\sin', sin: '\\sin', sign: null, cosine: '\\cos', cos: '\\cos', cosign: '\\cos', tangent: '\\tan', tan: '\\tan',
  secant: '\\sec', sec: '\\sec', cosecant: '\\csc', csc: '\\csc', cosec: '\\csc', cotangent: '\\cot', cot: '\\cot',
  arcsine: '\\arcsin', arcsin: '\\arcsin', arccosine: '\\arccos', arccos: '\\arccos', arctangent: '\\arctan', arctan: '\\arctan',
  sinh: '\\sinh', cis: '\\operatorname{cis}', cosh: '\\cosh', tanh: '\\tanh', ln: '\\ln', log: '\\log', logarithm: '\\log', exp: '\\exp',
  sup: '\\sup', inf: '\\inf', det: '\\det', determinant: '\\det', dim: '\\dim', dimension: '\\dim', max: '\\max', maximum: '\\max', min: '\\min', minimum: '\\min',
  trace: '\\operatorname{tr}', rank: '\\operatorname{rank}', gcd: '\\gcd', arg: '\\arg', ker: '\\ker', span: '\\operatorname{span}',
};

const NUM_WORDS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const SCALE_WORDS = { hundred: 100, thousand: 1000, million: 1e6 };
const ORDINALS = { second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
  eleventh: 11, twelfth: 12, '2nd': 2, '3rd': 3, '4th': 4, '5th': 5, '6th': 6, '7th': 7, '8th': 8, '9th': 9, '10th': 10,
  nth: 'n', kth: 'k', mth: 'm', ith: 'i', jth: 'j', pth: 'p', rth: 'r', tth: 't' };
const FRACTION_DEN = { half: 2, halves: 2, third: 3, thirds: 3, fourth: 4, fourths: 4, quarter: 4, quarters: 4, fifth: 5,
  fifths: 5, sixth: 6, sixths: 6, seventh: 7, sevenths: 7, eighth: 8, eighths: 8, ninth: 9, ninths: 9, tenth: 10, tenths: 10,
  elevenths: 11, twelfth: 12, twelfths: 12, fifteenths: 15, sixteenth: 16, sixteenths: 16, twentieth: 20, twentieths: 20, hundredth: 100, hundredths: 100,
  thousandth: 1000, thousandths: 1000 };

// Common English words that must never be split into single-letter variables.
const ENGLISH = new Set(('yep yup nah huh ooh aha hey wow yay oof hai hain aap mei yeh kya bhi aur tha thi a an and are as at be been but by can do does done for from get gets got go goes had has have he her '
  + 'here him his how i if in into is it its just let me more most my no not now of off ok okay on one or our out over own put '
  + 'say says see she so some than that the them then there these they this those to too two up us was way we well were what '
  + 'when where which who why will with yes yet you your may all any also back both call come each even ever find first from gave give '
  + 'good great just keep kind know last left like look made make many much must need new next only other part same side sort '
  + 'step such sure take term time true very want work zero plus minus times over equal equals squared cubed root sum sub prime '
  + 'dot bar hat cross mod per end top row rows col null half free form line plug use used act add ago age ah aha um uh hmm oh '
  + 'yeah right okay alright am why who whom whose ever every into onto upon been being let lets put set get got thing things '
  + 'case cases did say said tell told call called try tried trying going gonna wanna got able about above after again against '
  + 'along already although always among another around away because before behind below beneath beside between beyond '
  + 'cannot could down during either else enough few further hence however inside instead itself least less little long many '
  + 'maybe might mine near neither never nothing often once outside perhaps quite rather really shall should since still such '
  + 'though through thus together toward towards under unless until upon usually whether while within without would yet '
  + 'number numbers value values function functions equation equations matrix vector vectors answer point points area volume '
  + 'length rate derivative integral limit series graph slope curve region space base basis order degree degrees step steps '
  + 'solution solutions problem problems example examples formula formulas constant constants variable variables '
  + 'bit lot yet own per via far few old run sit job low key fix mix add map cut ago due met odd red sat saw won ask big '
  + 'boy day eat end eye fun guy hit hot law let lie man men non nor pay ran see set six sun ten try war yes zip box '
  + 'net sum two top tip tie toy row eve ever even oops wow huh ugh ooh shh hey bye arc hi let be '
  + 'act air aim apt arm art ash ate bad bag ban bat bay bed bee beg bet bid bin bow bug bun bus buy cab cap car cat cop cow cry cub cup '
  + 'dad dam dew die dig dip dog dry dug dye ear egg ego elf era fan fat fed fee fig fin fir fit flu fly foe fog fox fry fur gap gas gel '
  + 'gem gig god gum gun gut gym ham hay hen hid hip hog hop hug hum hut ice icy ill ink inn ivy jam jar jaw jet jog joy jug kid kin kit '
  + 'lab lad lag lap lay led leg lid lip lit mad mat mob mom mop mud mug nap nod nun nut oak oar oat oil opt owe owl pad pal pan pat paw '
  + 'pea peg pen pet pig pin pit pod pop pot pro pub pup rag rap rat raw ray rib rid rig rim rip rob rod rot rub rug rum rye sad sag sap '
  + 'sea sew shy sip sir ski sky sly sob son sow soy spa spy tab tag tap tar tax tea tin toe ton tow tub tug urn van vat vet vow wag wax '
  + 'web wed wet wig win wit woe yam yen zoo coin toss card dice pdf cdf pmf var cov').split(/\s+/));

// Empty words a formula may be drawn across without showing them (R30). Every other plain word is shown.
const SILENT_WORDS = new Set(['so', 'the', 'just', 'then', 'now', 'well', 'okay', 'ok', 'right', 'here', 'like', 'again', 'actually', 'really', 'simply', 'literally', 'um', 'uh', 'uhm', 'umm', 'er', 'erm', 'hmm']);
// Words that are dropped when they sit between two pieces of math (they carry no math).
const FILLER = new Set(['just', 'again', 'also', 'then', 'actually', 'simply', 'really', 'basically', 'um', 'uh', 'uhm', 'umm',
  'er', 'erm', 'hmm', 'like', 'well', 'now', 'here', 'still', 'exactly', 'precisely', 'obviously', 'clearly', 'sorry', 'right',
  'okay', 'ok', 'so', 'remember', 'recall', 'certainly', 'only', 'literally', 'indeed', 'the']);

// v1.23 (R26): one table for the notation of every area (see docs/all-math-map.md). Each named
// operator is said "the NAME of X"; open/close are written around X. strict: X must be one letter
// or symbol ("the order of G", not "the order of integration").
const AREA_REL = [
  ['\\cong', ['is isomorphic to', 'isomorphic to', 'is homeomorphic to', 'homeomorphic to']],
  ['\\leq', ['is a subgroup of', 'a subgroup of']], ['\\trianglelefteq', ['is a normal subgroup of', 'a normal subgroup of']],
  ['\\to', ['converges to', 'converge to', 'converging to']], ['\\mid', ['divides']], ['\\nmid', ['does not divide', "doesn't divide"]],
  ['\\notin', ['is not an element of', 'is not a member of', 'is not in']], ['\\equiv', ['is logically equivalent to', 'logically equivalent to']],
];
const AREA_WRAP = [
  [['reciprocal'], '\\frac{1}{', '}'], [['ceiling'], '\\lceil ', ' \\rceil'], [['floor'], '\\lfloor ', ' \\rfloor'],
  [['complement'], '', '^c', { post: true }], [['power set'], '\\mathcal{P}(', ')'],
  [['cardinality'], '|', '|'], [['size', 'order'], '|', '|', { strict: true }],
  [['conjugate', 'complex conjugate'], '\\bar{', '}'], [['real part'], '\\operatorname{Re}(', ')'], [['imaginary part'], '\\operatorname{Im}(', ')'],
  [['image'], '\\operatorname{im} ', '', { strict: true }], [['supremum', 'sup'], '\\sup ', ''], [['infimum', 'inf'], '\\inf ', ''],
  [['expectation value'], '\\langle ', ' \\rangle'], [['laplace transform'], '\\mathcal{L}\\{', '\\}'], [['fourier transform'], '\\mathcal{F}\\{', '\\}'],
];
const AREA_BINOF = [['\\cup', ['union']], ['\\cap', ['intersection']], ['\\times', ['cartesian product']], ['\\oplus', ['direct sum']], ['\\otimes', ['tensor product']]];
const AREA_PHRASES = [
  ...AREA_REL.flatMap(([v, ps]) => ps.map(p => [p, { t: 'REL', v }])),
  ...AREA_WRAP.flatMap(([names, open, close, o = {}]) => names.flatMap(n => [`the ${n} of`, `${n} of`].map(p => [p, { t: 'WRAP', open, close, ...o }]))),
  ...AREA_BINOF.flatMap(([v, names]) => names.flatMap(n => [`the ${n} of`, `${n} of`].map(p => [p, { t: 'BINOF', v }]))),
  ['the greatest common divisor of', { t: 'FUNC', v: '\\gcd', of: true }], ['greatest common divisor of', { t: 'FUNC', v: '\\gcd', of: true }],
  ['the least common multiple of', { t: 'FUNC', v: '\\operatorname{lcm}', of: true }], ['least common multiple of', { t: 'FUNC', v: '\\operatorname{lcm}', of: true }],
  ['lcm', { t: 'FUNC', v: '\\operatorname{lcm}' }], ['the modulus of', { t: 'ABS' }], ['modulus of', { t: 'ABS' }],
  ['the limit superior of', { t: 'LIM', v: '\\limsup', of: true }], ['limit superior of', { t: 'LIM', v: '\\limsup', of: true }], ['lim sup', { t: 'LIM', v: '\\limsup' }], ['limsup', { t: 'LIM', v: '\\limsup' }],
  ['the limit inferior of', { t: 'LIM', v: '\\liminf', of: true }], ['limit inferior of', { t: 'LIM', v: '\\liminf', of: true }], ['lim inf', { t: 'LIM', v: '\\liminf' }], ['liminf', { t: 'LIM', v: '\\liminf' }],
];

// Multi-word phrases, longest match first. Each maps to a token spec.
// t: token type. v: value.
const PHRASES = [
  // relations (R9)
  ['is not equal to', { t: 'REL', v: '\\neq' }], ['does not equal', { t: 'REL', v: '\\neq' }], ['not equal to', { t: 'REL', v: '\\neq' }],
  ['is not equal', { t: 'REL', v: '\\neq' }], ['not equals', { t: 'REL', v: '\\neq' }],
  ['is less than or equal to', { t: 'REL', v: '\\leq' }], ['less than or equal to', { t: 'REL', v: '\\leq' }],
  ['is greater than or equal to', { t: 'REL', v: '\\geq' }], ['greater than or equal to', { t: 'REL', v: '\\geq' }],
  ['is less than', { t: 'REL', v: '<' }], ['less than', { t: 'REL', v: '<' }], ['is smaller than', { t: 'REL', v: '<' }], ['smaller than', { t: 'REL', v: '<' }],
  ['is greater than', { t: 'REL', v: '>' }], ['greater than', { t: 'REL', v: '>' }], ['is bigger than', { t: 'REL', v: '>' }], ['bigger than', { t: 'REL', v: '>' }], ['is larger than', { t: 'REL', v: '>' }], ['larger than', { t: 'REL', v: '>' }], ['is smaller than or equal to', { t: 'REL', v: '\\leq' }], ['smaller than or equal to', { t: 'REL', v: '\\leq' }], ['is larger than or equal to', { t: 'REL', v: '\\geq' }], ['larger than or equal to', { t: 'REL', v: '\\geq' }], ['is bigger than or equal to', { t: 'REL', v: '\\geq' }], ['bigger than or equal to', { t: 'REL', v: '\\geq' }],
  ['is at most', { t: 'REL', v: '\\leq' }], ['is at least', { t: 'REL', v: '\\geq' }],
  ['is approximately equal to', { t: 'REL', v: '\\approx' }], ['approximately equal to', { t: 'REL', v: '\\approx' }],
  ['is approximately', { t: 'REL', v: '\\approx' }], ['approximately', { t: 'REL', v: '\\approx' }], ['is roughly', { t: 'REL', v: '\\approx' }],
  ['is about', { t: 'REL', v: '\\approx' }], ['is similar to', { t: 'REL', v: '\\sim' }],
  ['is proportional to', { t: 'REL', v: '\\propto' }], ['proportional to', { t: 'REL', v: '\\propto' }],
  ['is equivalent to', { t: 'REL', v: '\\equiv' }], ['equivalent to', { t: 'REL', v: '\\equiv' }], ['is congruent to', { t: 'REL', v: '\\equiv' }],
  ['is identically equal to', { t: 'REL', v: '\\equiv' }], ['is defined as', { t: 'REL', v: ':=' }], ['is defined to be', { t: 'REL', v: ':=' }], ['defined as', { t: 'REL', v: ':=' }],
  ['which is', { t: 'REL', v: '=' }], ['which is just', { t: 'REL', v: '=' }], ['which is equal to', { t: 'REL', v: '=' }],
  ['which equals', { t: 'REL', v: '=' }], ['which gives', { t: 'REL', v: '=' }], ['which becomes', { t: 'REL', v: '=' }], ['which is just equal to', { t: 'REL', v: '=' }],
  ['that is', { t: 'REL', v: '=', weak: true }], ["that's", { t: 'REL', v: '=', weak: true }], ["that's just", { t: 'REL', v: '=', weak: true }], ["which's", { t: 'REL', v: '=' }],
  ["it's", { t: 'REL', v: '=', weak: true }], ["it's just", { t: 'REL', v: '=', weak: true }], ["it's going to be", { t: 'REL', v: '=', weak: true }],
  ["it's gonna be", { t: 'REL', v: '=', weak: true }], ["it's equal to", { t: 'REL', v: '=' }], ["it's just going to be", { t: 'REL', v: '=', weak: true }],
  ['is the same thing as', { t: 'REL', v: '=' }], ['the same thing as', { t: 'REL', v: '=' }], ['the same as', { t: 'REL', v: '=' }],
  ['which is less than', { t: 'REL', v: '<' }], ['which is greater than', { t: 'REL', v: '>' }], ['which is less than or equal to', { t: 'REL', v: '\\leq' }], ['which is greater than or equal to', { t: 'REL', v: '\\geq' }],
  ['is just equal to', { t: 'REL', v: '=' }], ['is also equal to', { t: 'REL', v: '=' }], ['is equal to', { t: 'REL', v: '=' }], ['is going to be less than', { t: 'REL', v: '<' }], ['is always going to be less than', { t: 'REL', v: '<' }], ['is going to be greater than', { t: 'REL', v: '>' }], ['is always going to be greater than', { t: 'REL', v: '>' }], ['are equal to', { t: 'REL', v: '=' }],
  ['is equals', { t: 'REL', v: '=' }], ['equal to', { t: 'REL', v: '=' }], ['equals', { t: 'REL', v: '=' }], ['equal', { t: 'REL', v: '=' }],
  ['is going to be equal to', { t: 'REL', v: '=' }], ['is going to be', { t: 'REL', v: '=' }], ['is gonna be', { t: 'REL', v: '=' }],
  ['will be', { t: 'REL', v: '=', weak: true }], ['becomes', { t: 'REL', v: '=' }], ['is the same as', { t: 'REL', v: '=' }],
  ['is', { t: 'REL', v: '=', weak: true }], ['are', { t: 'REL', v: '=', weak: true }], ['was', { t: 'REL', v: '=', weak: true }],
  ['gives', { t: 'REL', v: '=', weak: true }], ['gives us', { t: 'REL', v: '=', weak: true }], ['gives you', { t: 'REL', v: '=', weak: true }],
  ['goes to', { t: 'REL', v: '\\to' }], ['go to', { t: 'REL', v: '\\to' }], ['going to', { t: 'REL', v: '\\to' }], ['approaches', { t: 'REL', v: '\\to' }],
  ['approaching', { t: 'REL', v: '\\to' }], ['tends to', { t: 'REL', v: '\\to' }], ['tends toward', { t: 'REL', v: '\\to' }],
  ['tends towards', { t: 'REL', v: '\\to' }], ['nears', { t: 'REL', v: '\\to' }], ['maps to', { t: 'REL', v: '\\mapsto' }], ['arrow', { t: 'REL', v: '\\to' }],
  ['implies', { t: 'REL', v: '\\Rightarrow' }], ['which implies', { t: 'REL', v: '\\Rightarrow' }], ['if and only if', { t: 'REL', v: '\\iff' }], ['iff', { t: 'REL', v: '\\iff' }],
  ['is an element of', { t: 'REL', v: '\\in' }], ['is a member of', { t: 'REL', v: '\\in' }], ['an element of', { t: 'REL', v: '\\in' }],
  ['element of', { t: 'REL', v: '\\in' }], ['belongs to', { t: 'REL', v: '\\in' }], ['belong to', { t: 'REL', v: '\\in' }], ['is in', { t: 'REL', v: '\\in' }],
  ['in', { t: 'REL', v: '\\in', weak: true }],
  ['is not in', { t: 'REL', v: '\\notin' }], ['not in', { t: 'REL', v: '\\notin' }], ['does not belong to', { t: 'REL', v: '\\notin' }], ['not an element of', { t: 'REL', v: '\\notin' }],
  ['is a subset of', { t: 'REL', v: '\\subset' }], ['a subset of', { t: 'REL', v: '\\subset' }], ['subset of', { t: 'REL', v: '\\subset' }], ['subset', { t: 'REL', v: '\\subset' }],
  ['subset or equal to', { t: 'REL', v: '\\subseteq' }], ['subset equal', { t: 'REL', v: '\\subseteq' }], ['is contained in', { t: 'REL', v: '\\subseteq' }],
  ['is perpendicular to', { t: 'REL', v: '\\perp' }], ['perpendicular to', { t: 'REL', v: '\\perp' }], ['is parallel to', { t: 'REL', v: '\\parallel' }], ['parallel to', { t: 'REL', v: '\\parallel' }],
  ['tilde', { t: 'POST', v: 'tilde' }],
  // statistics and probability (R21)
  ['choose', { t: 'CHOOSE' }], ['complement', { t: 'POST', v: '^c' }], ['given', { t: 'REL', v: '\\mid', given: true }],
  ['the probability of', { t: 'VAR', v: 'P', statFn: 'P', ofAfter: true }], ['probability of', { t: 'VAR', v: 'P', statFn: 'P', ofAfter: true }],
  ['the expected value of', { t: 'VAR', v: 'E', statFn: 'E', ofAfter: true }], ['expected value of', { t: 'VAR', v: 'E', statFn: 'E', ofAfter: true }],
  ['the expected value of our random variable', { t: 'VAR', v: 'E', statFn: 'E', ofAfter: true }], ['the expected value of the random variable', { t: 'VAR', v: 'E', statFn: 'E', ofAfter: true }],
  ['the expectation of', { t: 'VAR', v: 'E', statFn: 'E', ofAfter: true }],
  ['the variance of', { t: 'VAR', v: '\\mathrm{Var}', statFn: 'Var', ofAfter: true }], ['variance of', { t: 'VAR', v: '\\mathrm{Var}', statFn: 'Var', ofAfter: true }],
  ['the covariance of', { t: 'VAR', v: '\\mathrm{Cov}', statFn: 'Cov', ofAfter: true }], ['covariance of', { t: 'VAR', v: '\\mathrm{Cov}', statFn: 'Cov', ofAfter: true }],
  ['can be rewritten as', { t: 'REL', v: '=' }], ['can be written as', { t: 'REL', v: '=' }], ['could be rewritten as', { t: 'REL', v: '=' }], ['could be written as', { t: 'REL', v: '=' }],
  ['divided also by', { t: 'OVER', v: 'div' }], ['colon', { t: 'COMMA', colon: true }],
  // linear algebra (R22)
  ['is a subspace of', { t: 'REL', v: '\\subset' }], ['a subspace of', { t: 'REL', v: '\\subset' }], ['is not', { t: 'REL', v: '\\neq', weak: true }],
  ['the null space of', { t: 'VAR', v: 'N', letter: true, capital: true, ofAfter: true }], ['the nullspace of', { t: 'VAR', v: 'N', letter: true, capital: true, ofAfter: true }],
  ['the column space of', { t: 'VAR', v: 'C', letter: true, capital: true, ofAfter: true }],
  ['the kernel of', { t: 'FUNC', v: '\\ker', of: true }], ['kernel of', { t: 'FUNC', v: '\\ker', of: true }], ['perp', { t: 'POST', v: '^\\perp' }],
  ['the cross product of', { t: 'DOTPROD', v: '\\times' }], ['cross product of', { t: 'DOTPROD', v: '\\times' }],
  // operators (R4)
  ['plus or minus', { t: 'OP', v: '\\pm' }], ['minus or plus', { t: 'OP', v: '\\mp' }], 
  ['plus', { t: 'OP', v: '+' }], ['and', { t: 'AND' }], ['minus', { t: 'OP', v: '-' }], ['negative', { t: 'NEG' }], ['the negative of', { t: 'NEG' }],
  ['multiplied by', { t: 'OP', v: '*' }], ['times', { t: 'OP', v: '*' }], ['multiply by', { t: 'OP', v: '*' }],
  ['dot product with', { t: 'OP', v: '\\cdot' }], ['dot product of', { t: 'DOTPROD' }], ['dotted with', { t: 'OP', v: '\\cdot' }],
  ['dot product', { t: 'OP', v: '\\cdot' }], ['dot dot dot', { t: 'ELLIPSIS' }], ['and so on', { t: 'ELLIPSIS' }], ['and so forth', { t: 'ELLIPSIS' }],
  ['all the way up to', { t: 'ELLIPSIS' }], ['all the way to', { t: 'ELLIPSIS' }], ['et cetera', { t: 'ELLIPSIS' }], ['etc', { t: 'ELLIPSIS' }],
  ['cross product with', { t: 'OP', v: '\\times' }], ['crossed with', { t: 'OP', v: '\\times' }], ['cross', { t: 'OP', v: '\\times' }],
  ['all over', { t: 'ALLOVER' }], ['all quantity over', { t: 'ALLOVER' }], ['whole quantity over', { t: 'ALLOVER' }], ['the whole quantity over', { t: 'ALLOVER' }],
  ['whole thing over', { t: 'ALLOVER' }], ['the whole thing over', { t: 'ALLOVER' }], ['all of this over', { t: 'ALLOVER' }], ['all of it over', { t: 'ALLOVER' }],
  ['over the region', { t: 'REGION' }], ['over the curve', { t: 'REGION' }], ['along the curve', { t: 'REGION' }], ['over the surface', { t: 'REGION' }], ['over the domain', { t: 'REGION' }], ['all of that over', { t: 'ALLOVER' }], ['all that over', { t: 'ALLOVER' }], ['all divided by', { t: 'ALLOVER' }], ['divided by', { t: 'OVER', v: 'div' }], ['over', { t: 'OVER' }], ['slash', { t: 'OVER' }],
  ['modulo', { t: 'OP', v: '\\bmod' }], ['mod', { t: 'OP', v: '\\bmod' }],
  ['union', { t: 'OP', v: '\\cup' }], ['intersect', { t: 'OP', v: '\\cap' }], ['intersection', { t: 'OP', v: '\\cap' }], ['intersected with', { t: 'OP', v: '\\cap' }],
  ['composed with', { t: 'OP', v: '\\circ' }], ['wedge', { t: 'OP', v: '\\wedge' }], ['set minus', { t: 'OP', v: '\\setminus' }],
  ['superscript', { t: 'POW' }], ['positive', { t: 'POS' }], ['up arrow', { t: 'POST', v: '^\\uparrow' }], ['down arrow', { t: 'POST', v: '_\\downarrow' }],
  ['the inner product of', { t: 'INNER' }], ['inner product of', { t: 'INNER' }], ['tensor', { t: 'OP', v: '\\otimes' }], ['direct sum', { t: 'OP', v: '\\oplus' }],
  // powers (R3)
  ['raised to the power of', { t: 'POW' }], ['raised to the power', { t: 'POW' }], ['raised to the', { t: 'POW' }], ['raised to', { t: 'POW' }],
  ['to the power of', { t: 'POW' }], ['to the power', { t: 'POW' }], ['zqcaret', { t: 'POW', caret: true }], ['to the', { t: 'POW' }], ['caret', { t: 'POW' }], ['power of', { t: 'POW' }],
  ['th power', { t: 'POWEND' }], ['power', { t: 'POWEND' }],
  ['squared', { t: 'POST', v: '^2' }], ['square', { t: 'POST', v: '^2', weak: true }], ['cubed', { t: 'POST', v: '^3' }], ['cube', { t: 'POST', v: '^3', weak: true }],
  ['to the n', null],
  // postfix (R7)
  ['triple prime', { t: 'POST', v: "'''" }], ['double prime', { t: 'POST', v: "''" }], ['prime prime', { t: 'POST', v: "''" }], ['prime', { t: 'POST', v: "'" }],
  ['factorial', { t: 'POST', v: '!' }], ['inverse', { t: 'POST', v: '^{-1}' }], ['transpose', { t: 'POST', v: '^T' }], ['transposed', { t: 'POST', v: '^T' }],
  ['star', { t: 'POST', v: '^*' }], ['dagger', { t: 'POST', v: '^\\dagger' }], ['bar', { t: 'POST', v: 'bar' }], ['hat', { t: 'POST', v: 'hat' }],
  ['double dot', { t: 'POST', v: 'ddot' }], ['dot dot', { t: 'POST', v: 'ddot' }], ['dot', { t: 'DOT' }],
  ['vector', { t: 'POST', v: 'vec', weak: true }], ['degrees', { t: 'POST', v: '^\\circ' }], ['degree', { t: 'POST', v: '^\\circ', weak: true }],
  ['percent', { t: 'POST', v: '\\%' }], ['is no more than', { t: 'REL', v: '\\le' }], ['no more than', { t: 'REL', v: '\\le' }], ['is at most', { t: 'REL', v: '\\le' }],
  ['is no less than', { t: 'REL', v: '\\ge' }], ['no less than', { t: 'REL', v: '\\ge' }], ['is at least', { t: 'REL', v: '\\ge' }],
  ['subscript', { t: 'SUB' }], ['sub', { t: 'SUB' }], ['underscore', { t: 'SUB' }], ['naught', { t: 'POST', v: '_0' }], ['nought', { t: 'POST', v: '_0' }],
  ['not', { t: 'POST', v: '_0', weak: true }],
  // grouping (R2)
  ['the quantity', { t: 'QTY' }], ['quantity', { t: 'QTY' }], ['open quantity', { t: 'QTY' }],
  ['end quantity', { t: 'RPAR' }], ['close quantity', { t: 'RPAR' }], ['end of quantity', { t: 'RPAR' }],
  ['open parenthesis', { t: 'LPAR' }], ['open parentheses', { t: 'LPAR' }], ['open paren', { t: 'LPAR' }], ['left parenthesis', { t: 'LPAR' }],
  ['open bracket', { t: 'LPAR', v: '[' }], ['left bracket', { t: 'LPAR', v: '[' }], ['open brace', { t: 'LPAR', v: '\\{' }],
  ['close parenthesis', { t: 'RPAR' }], ['close parentheses', { t: 'RPAR' }], ['close paren', { t: 'RPAR' }], ['right parenthesis', { t: 'RPAR' }],
  ['closed parenthesis', { t: 'RPAR' }], ['closed parentheses', { t: 'RPAR' }],
  ['close bracket', { t: 'RPAR', v: ']' }], ['right bracket', { t: 'RPAR', v: ']' }], ['close brace', { t: 'RPAR', v: '\\}' }],
  ['parenthesis', { t: 'PAREN' }], ['parentheses', { t: 'PAREN' }], ['paren', { t: 'PAREN' }], ['in parentheses', null],
  ['end absolute value', { t: 'ABSEND' }], ['end of absolute value', { t: 'ABSEND' }], ['close absolute value', { t: 'ABSEND' }], ['end abs', { t: 'ABSEND' }],
  ['the absolute value of', { t: 'ABS' }], ['absolute value of', { t: 'ABS' }], ['absolute value', { t: 'ABS' }], ['absolute', { t: 'ABS' }], ['abs', { t: 'ABS' }],
  ['the length of', { t: 'ABS' }], ['length of', { t: 'ABS' }], ['length', { t: 'ABS', weak: true }],
  ['the norm of', { t: 'NORM' }], ['norm of', { t: 'NORM' }], ['the magnitude of', { t: 'ABS' }], ['magnitude of', { t: 'ABS' }],
  // roots (R6)
  ['the square root of', { t: 'SQRT' }], ['square root of', { t: 'SQRT' }], ['square root', { t: 'SQRT' }], ['root of', { t: 'SQRT' }], ['root', { t: 'SQRT' }], ['sqrt', { t: 'SQRT' }],
  ['the cube root of', { t: 'SQRT', v: '3' }], ['cube root of', { t: 'SQRT', v: '3' }], ['cube root', { t: 'SQRT', v: '3' }], ['the cubed root of', { t: 'SQRT', v: '3' }], ['cubed root of', { t: 'SQRT', v: '3' }], ['cubed root', { t: 'SQRT', v: '3' }],
  ['the nth root of', { t: 'SQRT', v: 'n' }], ['nth root of', { t: 'SQRT', v: 'n' }], ['fourth root of', { t: 'SQRT', v: '4' }],
  // calculus (R10, R11)
  ['the double integral', { t: 'INT', v: '\\iint' }], ['double integral', { t: 'INT', v: '\\iint' }], ['the triple integral', { t: 'INT', v: '\\iiint' }],
  ['triple integral', { t: 'INT', v: '\\iiint' }], ['the line integral', { t: 'INT', v: '\\int' }], ['line integral', { t: 'INT', v: '\\int' }],
  ['contour integral', { t: 'INT', v: '\\oint' }], ['closed integral', { t: 'INT', v: '\\oint' }], ['the closed line integral', { t: 'INT', v: '\\oint' }], ['closed line integral', { t: 'INT', v: '\\oint' }], ['the closed integral', { t: 'INT', v: '\\oint' }],
  ['the integral', { t: 'INT', v: '\\int' }], ['integral', { t: 'INT', v: '\\int' }], ['the integral of', { t: 'INT', v: '\\int', of: true }],
  ['integral of', { t: 'INT', v: '\\int', of: true }], ['integrate', { t: 'INT', v: '\\int' }], ['antiderivative of', { t: 'INT', v: '\\int', of: true }],
  ['the sum', { t: 'BIGOP', v: '\\sum' }], ['sum', { t: 'BIGOP', v: '\\sum' }], ['summation', { t: 'BIGOP', v: '\\sum' }], ['the summation', { t: 'BIGOP', v: '\\sum' }],
  ['the product from', { t: 'BIGOP', v: '\\prod', from: true }], ['product from', { t: 'BIGOP', v: '\\prod', from: true }],
  ['the product over', { t: 'BIGOP', v: '\\prod', over: true }], ['product over', { t: 'BIGOP', v: '\\prod', over: true }],
  ['the union over', { t: 'BIGOP', v: '\\bigcup', over: true }], ['union over', { t: 'BIGOP', v: '\\bigcup', over: true }],
  ['the union from', { t: 'BIGOP', v: '\\bigcup', from: true }], ['union from', { t: 'BIGOP', v: '\\bigcup', from: true }],
  ['the limit', { t: 'LIM' }], ['limit', { t: 'LIM' }], ['lim', { t: 'LIM' }], ['the limit of', { t: 'LIM', of: true }], ['limit of', { t: 'LIM', of: true }],
  ['from', { t: 'FROM' }], ['to', { t: 'TO' }], ['ratioto', { t: 'TO' }], ['of', { t: 'OF' }], ['as', { t: 'AS' }], ['between', { t: 'FROM' }], ['until', { t: 'TO' }], ['up to', { t: 'TO' }],
  ['with respect to', { t: 'WRT' }], ['respect to', { t: 'WRT' }], ['evaluated at', { t: 'EVAL' }], ['which happens to be', { t: 'REL', v: '=' }], ['happens to be', { t: 'REL', v: '=' }], ['evaluated from', { t: 'EVAL', from: true }], ['evaluated between', { t: 'EVAL', from: true }],
  ['the derivative of', { t: 'DERIV' }], ['derivative of', { t: 'DERIV' }], ['the derivative', { t: 'DERIV' }], ['derivative', { t: 'DERIV', weak: true }],
  ['the partial derivative of', { t: 'PDERIV' }], ['partial derivative of', { t: 'PDERIV' }],
  ['partial', { t: 'PARTIAL' }], ['the partial', { t: 'PARTIAL' }], ['partial of', { t: 'PARTIAL' }], ['partial d', { t: 'PARTIAL' }], ['curly d', { t: 'PARTIAL' }],
  ['the gradient of', { t: 'PREFIX', v: '\\nabla ' }], ['gradient of', { t: 'PREFIX', v: '\\nabla ' }], ['gradient', { t: 'PREFIX', v: '\\nabla ' }],
  ['grad', { t: 'PREFIX', v: '\\nabla ' }], ['nabla', { t: 'PREFIX', v: '\\nabla ' }], ['del', { t: 'PREFIX', v: '\\nabla ' }],
  ['the divergence of', { t: 'PREFIX', v: '\\nabla \\cdot ' }], ['divergence of', { t: 'PREFIX', v: '\\nabla \\cdot ' }],
  ['the curl of', { t: 'PREFIX', v: '\\nabla \\times ' }], ['curl of', { t: 'PREFIX', v: '\\nabla \\times ' }], ['the laplacian of', { t: 'PREFIX', v: '\\nabla^2 ' }], ['laplacian of', { t: 'PREFIX', v: '\\nabla^2 ' }],
  // v1.22 (R25): vector calculus said the way 18.02 lectures say it: "curl F", "div F", "del squared u"
  ['curl', { t: 'PREFIX', v: '\\operatorname{curl} ', bare: true }], ['div', { t: 'PREFIX', v: '\\operatorname{div} ', bare: true }],
  ['the curl', { t: 'PREFIX', v: '\\operatorname{curl} ', bare: true }], ['the div', { t: 'PREFIX', v: '\\operatorname{div} ', bare: true }],
  ['del squared', { t: 'PREFIX', v: '\\nabla^2 ' }], ['nabla squared', { t: 'PREFIX', v: '\\nabla^2 ' }], ['del square', { t: 'PREFIX', v: '\\nabla^2 ' }],
  ['the laplacian', { t: 'PREFIX', v: '\\nabla^2 ', bare: true }], ['laplacian', { t: 'PREFIX', v: '\\nabla^2 ', bare: true }],
  ['angle bracket', { t: 'ANGLE' }], ['open angle bracket', { t: 'ANGLE' }], ['close angle bracket', { t: 'ANGLE' }], ['angle brackets', { t: 'ANGLE' }],
  ['natural log of', { t: 'FUNC', v: '\\ln', of: true }], ['the natural log of', { t: 'FUNC', v: '\\ln', of: true }], ['natural log', { t: 'FUNC', v: '\\ln' }],
  ['the natural log', { t: 'FUNC', v: '\\ln' }], ['natural logarithm of', { t: 'FUNC', v: '\\ln', of: true }], ['natural logarithm', { t: 'FUNC', v: '\\ln' }],
  ['log base', { t: 'LOGBASE' }], ['the log of', { t: 'FUNC', v: '\\log', of: true }], ['the log', { t: 'FUNC', v: '\\log' }],
  ['inverse sine', { t: 'FUNC', v: '\\sin', inv: true }], ['inverse sin', { t: 'FUNC', v: '\\sin', inv: true }], ['inverse cosine', { t: 'FUNC', v: '\\cos', inv: true }],
  ['inverse cos', { t: 'FUNC', v: '\\cos', inv: true }], ['inverse tangent', { t: 'FUNC', v: '\\tan', inv: true }], ['inverse tan', { t: 'FUNC', v: '\\tan', inv: true }],
  ['the inverse sine', { t: 'FUNC', v: '\\sin', inv: true }], ['the inverse tangent', { t: 'FUNC', v: '\\tan', inv: true }], ['the inverse cosine', { t: 'FUNC', v: '\\cos', inv: true }],
  ['much less than', { t: 'REL', v: '\\ll' }], ['is much less than', { t: 'REL', v: '\\ll' }], ['much greater than', { t: 'REL', v: '\\gg' }], ['is much greater than', { t: 'REL', v: '\\gg' }],
  ['much bigger than', { t: 'REL', v: '\\gg' }], ['much smaller than', { t: 'REL', v: '\\ll' }],
  ['from the right', { t: 'SIDE', v: '+' }], ['from the left', { t: 'SIDE', v: '-' }], ['from above', { t: 'SIDE', v: '+' }], ['from below', { t: 'SIDE', v: '-' }],
  ['integrating', { t: 'INT', v: '\\int', weak: true }], ["we're integrating", { t: 'INT', v: '\\int', weak: true }], ['we integrate', { t: 'INT', v: '\\int', weak: true }],
  ['with lower limit', { t: 'FROM' }], ['and upper limit', { t: 'TO' }], ['the second derivative of', { t: 'DERIV', order: 2 }], ['second derivative of', { t: 'DERIV', order: 2 }],
  ['the second derivative', { t: 'DERIV', order: 2 }], ['the third derivative of', { t: 'DERIV', order: 3 }],
  ['the third derivative', { t: 'DERIV', order: 3 }], ['third derivative of', { t: 'DERIV', order: 3 }], ['the fourth derivative of', { t: 'DERIV', order: 4 }], ['the fourth derivative', { t: 'DERIV', order: 4 }], ['fourth derivative of', { t: 'DERIV', order: 4 }],
  ['arc sine', { t: 'FUNC', v: '\\arcsin' }], ['arc cosine', { t: 'FUNC', v: '\\arccos' }], ['arc tangent', { t: 'FUNC', v: '\\arctan' }], ['arc tan', { t: 'FUNC', v: '\\arctan' }],
  ['hyperbolic sine', { t: 'FUNC', v: '\\sinh' }], ['hyperbolic cosine', { t: 'FUNC', v: '\\cosh' }], ['hyperbolic tangent', { t: 'FUNC', v: '\\tanh' }],
  ['e to the power of', { t: 'ETHE' }], ['e to the power', { t: 'ETHE' }], ['e raised to the power of', { t: 'ETHE' }], ['e raised to the power', { t: 'ETHE' }], ['e raised to the', { t: 'ETHE' }],
  ['e to the', { t: 'ETHE' }], ['exponential of', { t: 'ETHE' }], ['exponential', { t: 'ETHE' }], ['the exponential of', { t: 'ETHE' }],
  ['equals to', { t: 'REL', v: '=' }],
  // constants (R12)
  ['infinity', { t: 'VAR', v: '\\infty' }], ['infinite', { t: 'VAR', v: '\\infty', weak: true }], ['plus a constant', { t: 'PLUSC' }], ['plus some constant', { t: 'PLUSC' }],
  ['plus the constant', { t: 'PLUSC' }], ['plus constant', { t: 'PLUSC' }], ['plus c', { t: 'PLUSC' }], ['a constant', { t: 'VAR', v: 'C' }],
  ['some constant', { t: 'VAR', v: 'C' }], ['the identity matrix', { t: 'VAR', v: 'I' }], ['the identity', { t: 'VAR', v: 'I' }], ['identity matrix', { t: 'VAR', v: 'I' }],
  ['all real numbers', { t: 'VAR', v: '\\mathbb{R}', set: true }], ['the real numbers', { t: 'VAR', v: '\\mathbb{R}', set: true }], ['real numbers', { t: 'VAR', v: '\\mathbb{R}', set: true }],
  ['the reals', { t: 'VAR', v: '\\mathbb{R}', set: true }], ['the integers', { t: 'VAR', v: '\\mathbb{Z}', set: true }], ['the natural numbers', { t: 'VAR', v: '\\mathbb{N}', set: true }],
  ['the rational numbers', { t: 'VAR', v: '\\mathbb{Q}', set: true }], ['the complex numbers', { t: 'VAR', v: '\\mathbb{C}', set: true }],
  ['empty set', { t: 'VAR', v: '\\emptyset' }], ['the empty set', { t: 'VAR', v: '\\emptyset' }], ['for all', { t: 'PREFIX', v: '\\forall ' }],
  ['there exists', { t: 'PREFIX', v: '\\exists ' }], ['such that', { t: 'REL', v: '\\mid' }], ['in this case', { t: 'FILLER' }],
  ['twice', { t: 'NUM', v: '2' }], ['thrice', { t: 'NUM', v: '3' }], ['double', { t: 'NUM', v: '2', weak: true }],
  ['comma', { t: 'COMMA' }], ['semicolon', { t: 'COMMA' }],
  ['all squared', { t: 'ALLPOST', v: '^2' }], ['all cubed', { t: 'ALLPOST', v: '^3' }],
  // v1.23 (R26): every area of math. Relations said as verbs, named operators "the X of Y" (one shared
  // table, WRAP), operators on two things "the union of A and B" (BINOF), limit superior/inferior.
  ...AREA_PHRASES,
];

const PHRASE_MAP = new Map();
let MAX_PHRASE = 1;
for (const [p, tok] of PHRASES) {
  if (tok === null) continue;
  PHRASE_MAP.set(p, tok);
  MAX_PHRASE = Math.max(MAX_PHRASE, p.split(' ').length);
}

/* ----------------------------------------------------------------------- */
/* Step 1. Text clean-up and word splitting (R1)                            */
/* ----------------------------------------------------------------------- */

// v1.43: a recognizer that spells numbers ("half cos two t into two", "eight over two y you get four over y") gets the same
// reading as one that writes digits: a number word two..twelve beside a math word or a letter becomes its digits before the
// text rules (which look for digits) run. "one" only between math words; plain talk ("the two of them") is untouched.
const NUM_WORD = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const NUM_NEAR = '(?:over|into|by|plus|minus|times|equals|power|squared?|cubed?|root|pi|negative|to the|equal to|sub|from|\\d[\\d.]*|[b-hj-z])';
const TENS = '(?<!\\b(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)[ -])(?<!-)';
const NUM_WORD_RE = new RegExp(`(?<=\\b${NUM_NEAR} )${TENS}(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\\b(?!-)(?! (?:hundred|thousand|million|of (?:them|these|those|the|us)|things|ways|cases|times\\b(?! \\w)))|${TENS}\\b(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?= (?:over|into|by|plus|minus|times|squared?|cubed?|pi|[b-hj-z])\\b)`, 'gi');
const ONE_WORD_RE = /(?<=\b(?:over|into|by|plus|minus|times|equals|power|equal to|from) )one(?= (?:over|into|by|plus|minus|times|to|and|$)| *$)|\bone(?= (?:over|by|plus|minus|times) (?:\d|two|three|four|five|six|seven|eight|nine|ten|[b-hj-z]\b))/gi;
function numberWords(s) {
  // v1.44: Chrome writes a said "one sixth" as 1:6 ("it's 1:6 times the natural log of u"): a fraction when a factor follows
  if (/\d:\d/.test(s)) s = s.replace(/(?<![\d:])\b([1-9]):([2-9]|1[0-2])(?= (?:times(?! as\b)|the (?:natural|integral|square)|ln\b|log\b|sine?\b|cos|pi\b))/gi, '$1 over $2');
  // "the square root of eighty two eighty two": a two-word number said twice in a row is said once
  if (/ty /i.test(s)) s = s.replace(/\b((?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety) (?:one|two|three|four|five|six|seven|eight|nine)) \1\b/gi, '$1');
  if (!/\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/i.test(s)) return s;
  let out = s.replace(ONE_WORD_RE, '1').replace(/\bbetween (zero|one|two|three|four|five|six|seven|eight|nine|ten) and (one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/gi, (m, a, b) => `between ${a.toLowerCase() === 'zero' ? 0 : a.toLowerCase() === 'one' ? 1 : NUM_WORD[a.toLowerCase()]} and ${b.toLowerCase() === 'one' ? 1 : NUM_WORD[b.toLowerCase()]}`);
  for (let pass = 0; pass < 2; pass++) out = out.replace(NUM_WORD_RE, (m, a, b) => String(NUM_WORD[(a || b).toLowerCase()]));
  return out;
}
function cleanText(raw) {
  let s = ' ' + String(raw || '') + ' ';
  s = numberWords(s);
  // v1.58 (iPhone run with the free recognizer, which writes every number as a word and adds its own commas)
  // "f sub x of x zero y zero": the base point, one letter after another each with its zero, is a list of arguments
  if (/\bof [a-z] (?:zero|naught|0) ,? ?[a-z] (?:zero|naught|0)\b/i.test(s)) s = s.replace(/\bof ([a-z]) (?:zero|naught|0) ,? ?(?!\1 )([a-z]) (?:zero|naught|0)(?: ,? ?(?!\1 |\2 )([a-z]) (?:zero|naught|0))?(?! ?\d)(?= |$)/gi, (m, a, b, c) => `of ${a} 0 , ${b} 0${c ? ` , ${c} 0` : ''}`);
  // "n sub h minus one": a said "one" in an index is the number, as the digit already is
  if (/\bsub [a-z] (?:minus|plus) one\b/i.test(s)) s = s.replace(/\b(sub [a-z] (?:minus|plus)) one\b(?! (?:of|more|less|other|thing|way)\b)/gi, '$1 1');
  // "2.4 squared, which is 5.76", "36 over 2y? Well, that's 18 over y": the recognizer's comma or question mark before the
  // words that say "equals" is not a new item
  if (/[,?] (?:well ?,? ?)?(?:which|that['’]s|that is)\b/i.test(s)) s = s.replace(/(?<=(?:\d|\b[a-z]|squared?|cubed|\bpi|\))) ?(?:,|\? (?=well\b)) ?(well ?,? ?)?(?=(?:which (?:is|equals|gives|becomes)|that['’]s|that is)(?: just| equal to| also)* (?:\d|[b-hj-z]\b|one\b|two\b|three\b|four\b|five\b|six\b|seven\b|eight\b|nine\b|ten\b|eleven\b|twelve\b|thirteen\b|fourteen\b|fifteen\b|sixteen\b|seventeen\b|eighteen\b|nineteen\b|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|minus\b|negative\b|cos|sin|the (?:square|cube) root|e to))/gi, (m, w) => (w ? ' well ' : ' '));
  // "1 over mu naught e cross b": a letter that goes into a cross product is not under the fraction bar
  if (/\bover \w+(?: \w+)? [a-z] cross\b/i.test(s)) s = s.replace(/\b((?:1|one) over (?:[a-z]|\d+|mu|epsilon|rho|sigma|pi)(?: (?:naught|zero|not|0|squared))?) (?=[a-z] cross [a-z]\b)/gi, '$1 times ');
  // "g prime of x zero times x minus x zero minus y minus y zero": a letter minus its own base point is one step away from
  // the point, kept together after a minus when the line has such a step for another letter too
  if (/\b([a-z]) minus \1 (?:zero|naught|0|sub (?:zero|0))\b/i.test(s)) {
    const steps = new Set([...s.matchAll(/\b([a-z]) minus \1 (?:zero|naught|0|sub (?:zero|0))(?! ?\d)(?= |$)/gi)].map((m) => m[1].toLowerCase()));
    if (steps.size >= 2) s = s.replace(/(?<=\bminus )([a-z]) minus \1 (zero|naught|0|sub (?:zero|0))(?! ?\d)(?! (?:squared|cubed|to the|over|times)\b)(?= |$)/gi, 'open paren $1 minus $1 $2 close paren');
  }
  // "x to the t will be e to the t log x": a power rewritten to the base e keeps the whole product in the exponent
  if (/\be to the [a-z] (?:log|ln|natural log)\b/i.test(s)) { const s1 = s.replace(/\b([a-z]) to the ([a-z]) (is|equals|is equal to|will be|becomes|is just) e to the \2 (?:times )?(log|ln|natural log)(?: of)? \1\b(?! (?:squared|cubed|to the|plus|minus)\b)/gi, '$1 to the $2 $3 e to the power open paren $2 $4 $1 close paren'); if (s1 !== s) { s = s1; bareExponent = true; } }
  if (/\be to the (?:log|ln|l n|natural log)(?: of)? [a-z] times [a-z]\b/i.test(s)) { const s1 = s.replace(/\b([a-z]) to the ([a-z]) (is|equals|is equal to|will be|becomes|is just) e to the (log|ln|l n|natural log)(?: of)? \1 times \2\b(?! (?:squared|cubed|to the)\b)/gi, '$1 to the $2 $3 e to the power open paren $4 $1 times $2 close paren'); if (s1 !== s) { s = s1; bareExponent = true; } }
  // v1.55: formulas everyone meets, where the words alone group wrongly (mobile test run, 29 Dec)
  // "1 plus 1 over n to the n": the whole sum is raised, (1 + 1/n)^n, when the bottom and the power are the same letter
  if (/\bplus (?:1|one|[a-z]) over [a-z] (?:all )?(?:raised )?to the\b/i.test(s)) s = s.replace(/(?<!\b(?:quantity|paren|parenthesis) )\b(1|one) plus (1|one|[a-z]) over ([a-z]) (?:all )?(?:raised )?to the (?:power (?:of )?)?(\3(?: t)?)(?= (?:th )?(?:power )?(?:equals|is|goes|approaches|converges|as|,|\.|$)| *$)/gi, 'open paren 1 plus $2 over $3 close paren to the $4');
  // "e to the minus lambda lambda to the k (over k factorial)": the letter said twice ends the power
  if (/\be to the (?:minus|negative) (\w+) \1 to the\b/i.test(s)) s = s.replace(/\be to the (?:minus|negative) (lambda|mu|[a-z]) \1 to the ([a-z]) over \2 factorial\b/gi, 'e to the minus $1 times $1 to the $2 all over $2 factorial').replace(/\be to the (?:minus|negative) (lambda|mu|[a-z]) \1 to the\b/gi, 'e to the minus $1 times $1 to the');
  // "1 over a arctan x over a": (1/a) arctan(x/a), when the same letter is under both
  if (/\bover [a-z] (?:arc ?\w+|inverse \w+) (?:of )?[a-z] over\b/i.test(s)) { const s1 = s.replace(/\b(1|one) over ([a-z]) (arc ?(?:tan|tangent|sine?|secant|sec)|inverse (?:tangent|sine|secant)) (?:of )?([a-z]) over \2\b(?! (?:squared|cubed|to the|times|[a-z]\b))/gi, '1 over $2 times $3 of open paren $4 over $2 close paren'); if (s1 !== s) { s = s1; bareFraction = true; } }
  // "lambda 1 x 1": the eigenvector with the same number as its eigenvalue
  if (/\b(?:lambda|mu|sigma) \d [xvu] \d\b/i.test(s)) s = s.replace(/\b(lambda|mu|sigma) (\d) ([xvu]) \2\b(?! ?\d)/gi, '$1 $2 $3 sub $2');
  // v1.34: "taking A to R", "elimination takes A to U", "took I to E": one thing carried to another is an arrow
  if (/\b(?:taking|takes|took|take|sends|sending|sent|carries|carrying|brings|bringing|brought) [a-z] to [a-z]\b/i.test(s)) s = s.replace(/\b(taking|takes|took|take|sends|sending|sent|carries|carrying|brings|bringing|brought) ([a-z]) to ([a-z])\b(?! (?:be|the|a|an|get|find|see|make|do|have|squared|cubed|to|of|sub|prime|over|plus|minus|times|equals)\b)/gi, (m, v, x, y) => (x.toLowerCase() === 'a' && !/^[A-Z]$/.test(x) && /^(?:take|took)$/i.test(v) && false ? m : `${v} ${x} goes to ${y}`));
  // v1.32: Green's theorem as Chrome writes it: "nx minus my dA" is N sub x minus M sub y
  if (/\b[npq]x minus my\b/i.test(s)) s = s.replace(/\b([npq])x minus my(?= d ?[axy]\b)/gi, '$1 sub x minus m sub y');
  // v1.32: the limits everyone meets: "cosine x minus 1 over x", "cos delta x minus 1 divided by delta x", "1 minus cosine x over x squared"
  if (/\b(?:cosine|cos) .{1,14} minus (?:1|one) (?:over|divided by)\b/i.test(s)) s = s.replace(/\b((?:cosine|cos) (?:of )?(?:delta |[23] ?)?(?:[a-z]|theta)) minus (?:1|one) (?:over|divided by) (?=(?:delta )?(?:[a-z]|theta)\b)/gi, 'the quantity $1 minus 1 all over ');
  if (/\b(?:1|one) minus (?:cosine|cos) (?:of )?(?:delta |[23] ?)?(?:[a-z]|theta) (?:over|divided by)\b/i.test(s)) s = s.replace(/(?<!\b(?:plus|minus|times|over) )\b(?:1|one) minus ((?:cosine|cos) (?:of )?(?:delta |[23] ?)?(?:[a-z]|theta)) (?:over|divided by) (?=(?:delta )?(?:[a-z]|theta)\b)/gi, 'the quantity 1 minus $1 all over ');
  // "a square minus x square square root of that": the root said after its content
  if (/\broot of that\b/i.test(s)) s = s.replace(/\b(squared?|cubed) (square root|root) of that\b/gi, '$1 $2');
  // v1.32: "1 over n squared plus 1 square root": a root named after its contents, at the end of the line
  if (/ square root\s*$/i.test(s)) s = s.replace(/\b(over|divided by) ((?:(?:[a-z]|\d+|squared?|cubed|plus|minus) ?)+) square root(\s*)$/i, '$1 the square root of $2$3').replace(/^(\s*)((?:(?:[a-z]|\d+|squared?|cubed|plus|minus) )+)square root(\s*)$/i, '$1the square root of $2$3');
  s = s.replace(/([A-Za-z])\s*×\s*([A-Za-z])(?![A-Za-z])/g, '$1 cross $2').replace(/\|\|([^|]+)\|\|/g, ' norm of $1 end abs ');
  s = s.replace(/[−–—]/g, '-').replace(/[×]/g, ' times ').replace(/[÷]/g, ' divided by ')
    .replace(/²/g, ' squared ').replace(/³/g, ' cubed ').replace(/√/g, ' square root of ').replace(/π/g, ' pi ')
    .replace(/θ/g, ' theta ').replace(/∞/g, ' infinity ').replace(/±/g, ' plus or minus ').replace(/≤/g, ' less than or equal to ')
    .replace(/≥/g, ' greater than or equal to ').replace(/≠/g, ' not equal to ').replace(/≈/g, ' approximately equal to ')
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
  // symbols Chrome sometimes writes for statistics: x̄, p̂, μ, σ, P(A|B)
  s = s.replace(/([a-zA-Z])\u0304/g, ' $1 bar ').replace(/([a-zA-Z])\u0302/g, ' $1 hat ').replace(/μ/g, ' mu ').replace(/σ/g, ' sigma ').replace(/α/g, ' alpha ')
    .replace(/β/g, ' beta ').replace(/λ/g, ' lambda ').replace(/ρ/g, ' rho ').replace(/[∑Σ]/g, ' sum ').replace(/∩/g, ' intersect ').replace(/∪/g, ' union ')
    .replace(/([A-Za-z])\s*\|\s*([A-Za-z])/g, '$1 given $2');
  // the caption pipeline protects "the one" (the word) as zqwordone; "to the one third" is still a number
  s = s.replace(/\bzqwordone(?=\s+(half|halves|thirds?|fourths?|quarters?|fifths?|sixths?|sevenths?|eighths?|ninths?|tenths?)\b)/gi, 'one');
  // "the sum of the xi's", "p theta of xi" next to x1 ... xn: the sample x_i, not the Greek letter
  if (/\bsum\b|\bx ?(1|n)\b|\bx sub\b/i.test(s)) s = s.replace(/\b(the )?xi'?s\b/gi, 'x i').replace(/\bxi\b/gi, 'x i').replace(/\bxn bar\b/gi, 'x bar sub n');
  // speech-to-text spellings: "Ellen of y" is ln, "get our tangent" is arctangent
  s = s.replace(/\bellen(?= (of|absolute|the absolute|[a-z]\b|\d))/gi, 'ln').replace(/\bour (tangent|tan)\b(?! (line|plane|space|vector)s?\b)/gi, 'arc tangent');
  // numbers with thousands separators: 1,000 -> 1000
  s = s.replace(/(\d),(\d{3})(?!\d)/g, '$1$2');
  // symbols
  s = s.replace(/d\/d([a-z])/gi, ' d over d$1 ');
  s = s.replace(/(^|[^\w.])(\d+)\/(\d+)(?![\w.])/g, '$1 fracq$2q$3 ');
  s = s.replace(/(^|[^\w.:])(\d+)\s*:\s*(\d+)(?![\w.:])/g, '$1$2 ratioto $3'); // typed ratio 3:4
  s = s.replace(/(\d)\s*%/g, '$1 percent ').replace(/(\d)\s*°/g, '$1 degrees ');
  s = s.replace(/<=/g, ' less than or equal to ').replace(/>=/g, ' greater than or equal to ').replace(/!=/g, ' not equal to ');
  s = s.replace(/=/g, ' equals ').replace(/\+/g, ' plus ').replace(/\*/g, ' times ').replace(/\//g, ' over ').replace(/\^/g, ' zqcaret ')
    .replace(/</g, ' less than ').replace(/>/g, ' greater than ').replace(/(^|[^a-z])([a-z])('+)(?![a-z])/gi, (m, pre, c, q) => pre + c + ' prime'.repeat(q.length))
    .replace(/_\{?(\w+)\}?/g, ' sub $1 ').replace(/[()]/g, m => (m === '(' ? ' open paren ' : ' close paren '))
    .replace(/[\[\]{}]/g, ' ');
  // hyphens: number-word compounds join, math hyphens become minus, other hyphens become spaces
  s = s.replace(/(\S*?)-(\S*)/g, (m, a, b) => {
    const al = a.toLowerCase(); const bl = b.toLowerCase();
    if (al in NUM_WORDS && (bl in NUM_WORDS || bl in FRACTION_DEN || bl in ORDINALS)) return a + ' ' + b;
    if (/^[a-z]$/i.test(a) && /^th$/i.test(b)) return a + 'th';
    if (a === '' || /^(\d+(\.\d+)?|[a-z])$/i.test(al) || /^(\d+(\.\d+)?|[a-z]|\d+[a-z]+)$/i.test(bl.replace(/[.,;:!?]$/, ''))) return a + ' minus ' + b;
    return a + ' ' + b;
  });
  // sentence punctuation: periods/commas/semicolons that are not decimal points become separators
  s = s.replace(/(\d)\.(\d)/g, '$1\u0000$2').replace(/([.;:!?]+)/g, ' $1 ').replace(/\u0000/g, '.').replace(/,/g, ' , ');
  s = s.replace(/"/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  // v1.20, as Apple's speech service writes it: "the partial derivative, respect to y" (the "with" is
  // lost, a comma is put in) and "f of x, y, minus z" (commas between the arguments)
  s = s.replace(/(?<!\bwith) ,? ?\brespect to (?=[a-z]\b)/gi, ' with respect to ')
    .replace(/\b((?:capital )?[fgh]) of (x|u|s|r) , (y|v|t|theta)(?= *$| [.,]| ,? ?(?:minus|plus)\b| ,? ?z\b)/gi, '$1 of $2 $3')
    .replace(/\b((?:capital )?[fgh]) of (x) (y) , (z)\b/gi, '$1 of $2 $3 $4').replace(/\b((?:capital )?[fgh] of (?:x|u|s|r) (?:y|v|t|theta)) , (?=(?:minus|plus)\b)/gi, '$1 ');
  // v1.21: arguments that carry the same index, "f sub x of x 0, y 0 times ...": one argument list
  s = s.replace(/\b((?:capital )?[fgh](?: sub [a-z])?) of (x|u|s|r) ?(0|1|2|naught|zero|sub [0-9a-z]) (?:,|comma) (y|v|t|theta) ?\3(?: (?:,|comma) (z|w) ?\3)?(?! ?of\b)/gi,
    (m, f, a, i, b, c) => { const j = /^\d$/.test(i) ? i : ' ' + i; return `${f} of ${a}${j} ${b}${j}${c ? ` ${c}${j}` : ''}`; });
  // arguments that are themselves functions of one variable, "f of x of t, y of t, z of t" (with
  // commas, the word "comma", or nothing between them): they stay inside the parentheses
  s = s.replace(/\b((?:capital )?[fgh](?: sub [a-z])?) of (x|u|r) of ([a-z]|theta)(?: ,| comma)? (y|v|s) of \3(?:(?: ,| comma)? (z|w) of \3)?(?! ?of\b)/gi,
    (m, f, a, t, b, c) => `${f} of open paren ${a} of ${t} , ${b} of ${t}${c ? ` , ${c} of ${t}` : ''} close paren`);
  if (wordingOn) s = wordingText(s);
  s = areaText(s);
  return frameOperator(frameIntegral(splitBounds(s)));
}
let wordingOn = true; // R28 (set per call in convert)
let bareFraction = false; // v1.58: arctan of a fraction grouped by a text rule is drawn as the board has it, without brackets
let bareExponent = false; // v1.58: an exponent grouped by a text rule is drawn without its brackets


// v1.23 (R26): wordings of every area that become the standard spoken form before the lexer.
const GREEK_RE = GREEK.join('|');
function areaText(s) {
  const one = `(?:[A-Za-z]|${GREEK_RE})`;
  // quantifiers: "for every epsilon greater than 0", "there is a delta such that"
  s = s.replace(new RegExp(`\\bfor (?:every|each|any) (${one})(?= (?:greater|bigger|less|smaller|in|is|such|there|with|,|not)\\b| *$)`, 'gi'), 'for all $1')
    .replace(new RegExp(`\\bthere (?:exists|exist|is|are) (?:an? |some )?(${one})(?= (?:greater|bigger|less|smaller|such|in|with|so|where|for|that)\\b| *$)`, 'gi'), 'there exists $1');
  // "x is positive", "the set is empty"
  // (only when nothing mathematical follows: "1 over x is negative infinity" stays a value)
  const endOk = '(?= *$| [,.;]| (?:and|or|so|then|for|when|whenever|if|because|since|but|there|we|the|such)\\b)';
  s = s.replace(new RegExp(`\\b(${one}) is (?:strictly )?positive${endOk}`, 'gi'), '$1 is greater than 0').replace(new RegExp(`\\b(${one}) is (?:strictly )?negative${endOk}`, 'gi'), '$1 is less than 0')
    .replace(new RegExp(`\\b(${one}) is (?:nonnegative|non negative)${endOk}`, 'gi'), '$1 is greater than or equal to 0').replace(new RegExp(`\\b(${one}) is empty${endOk}`, 'gi'), '$1 equals the empty set');
  // "X is distributed normal with mean mu and variance sigma squared" -> X ~ N(mu, sigma^2)
  s = s.replace(new RegExp(`\\b(${one}) is (?:distributed |distributed as |)(?:a )?(?:normal|normally distributed|gaussian)(?: distribution)? with mean (.+?) and variance (.+?)(?= *$| ,| \\.)`, 'gi'), '$1 tilde N of $2 comma $3');
  // "the gamma function of n"
  s = s.replace(/\bthe (gamma|zeta|beta) function of\b/gi, 'capital $1 of').replace(/\bthe (?:riemann )?zeta function\b/gi, 'zeta');
  // "d d x of x squared" is d/dx; "d squared y d x squared" is the second derivative
  // v1.50: "partial squared over partial x squared of u": the second partial of a single letter
  if (/\bpartial squared (?:over|by) partial [a-z] squared\b/i.test(s)) s = s.replace(/\bpartial squared (?:over|by) partial ([a-z]) squared(?: of)? ([a-z])(?= (?:is|equals|equal|plus|minus|and)\b| *$|,)/gi, 'partial squared $2 over partial $1 squared');
  // v1.50: the operator alone applied to an expression: "d squared over d x squared of sine x", "d cubed over d x cubed x to the fourth"
  if (/\bd (?:squared|cubed) (?:over|by) d ?[a-z] (?:squared|cubed)\b/i.test(s)) {
    s = s.replace(/\b(?:the (?:second|third) derivative,? )?d (squared|cubed) (?:over|by) d ?([a-z]) \1(?: of)? (?=[a-z0-9])(?!(?:is|equals|equal|and|or|we|you|the|so|then|to|in|on)\b)/gi, (m, pw, v) => `the ${pw.toLowerCase() === 'squared' ? 'second' : 'third'} derivative with respect to ${v} of `);
  }
  s = s.replace(/\bthe second derivative,? (?=d squared [a-z] (?:over )?d [a-z] squared\b)/gi, '').replace(/\bd d ([a-z]|theta|t)(?= of\b)/gi, 'd by d$1').replace(/\bd squared ([a-z]) d ([a-z]) squared\b/gi, 'd squared $1 over d $2 squared');
  // "the integers mod n" is Z/nZ
  s = s.replace(/\bthe integers (?:mod|modulo) ([A-Za-z0-9]+)(?: Z\b)?/gi, 'Z mod $1 Z');
  return s;
}

// v1.24 (R28): everyday formulas said another way become the standard spoken form before the lexer.
// From the any-wording test (tools/stress/wordings.json, dev wordings only). Every rewrite needs
// math on the side(s) it touches, so ordinary talk is left alone.
const mathRun = (t) => { if (!t || !/[a-z0-9]/i.test(t)) return false; const sv = wordingOn; wordingOn = false; try { return !lex(t, {}).some((x) => x.t === 'WORD' || x.t === 'FILLER'); } finally { wordingOn = sv; } };
// the longest run of math words that ends just before word i (at most max words); returns its start
function mathRunBefore(w, i, max = 10) {
  let best = i;
  for (let j = i - 1; j >= Math.max(0, i - max); j--) { if (/^(is|equals|gives|give|get|gets|have|has|write|us|that|,|\.)$/i.test(w[j])) break; if (mathRun(w.slice(j, i).join(' '))) best = j; }
  while (best < i && /^(plus|minus|times|over|of|and|to|the|a)$/i.test(w[best])) best++;
  return best;
}
function postfixGroups(s) {
  const w = s.split(' ');
  const AFTER = /^(squared|cubed|factorial|inverse|transpose|to|raised|times|equals|is|over|plus|minus|all|,|\.)$/i;
  for (let i = 1; i < w.length; i++) {
    let len = 0;
    if (/^in$/i.test(w[i]) && /^(parentheses|parenthesis|parens|brackets)$/i.test(w[i + 1] || '')) len = 2;
    else if (/^all$/i.test(w[i]) && /^(squared|cubed)$/i.test(w[i + 1] || '') && (w.slice(0, i).join(' ').includes('close paren') || /\ball (squared|cubed)\b/i.test(w.slice(i + 2).join(' ')))) len = 1; // "x 2 minus x 1 all squared plus y 2 minus y 1 all squared"
    else if (/^quantity$/i.test(w[i]) && /^([a-z]|\d[\d.]*|[a-z]\d|\d+[a-z])$/i.test(w[i - 1]) && !/^a$/i.test(w[i - 1]) && (i + 1 >= w.length || AFTER.test(w[i + 1]))) len = 1;
    if (!len) continue;
    let start = -1, ops = 0;
    for (let j = i - 1; j >= 0; j--) {
      const x = w[j].toLowerCase();
      if (x === 'paren' && /^close$/i.test(w[j - 1] || '')) { // an earlier group: this one starts after its power and one operator
        let k = j + 1; while (k < i && /^(squared|cubed)$/i.test(w[k])) k++;
        if (k < i && /^(plus|minus|times)$/i.test(w[k])) k++;
        start = k; break;
      }
      if (/^(times|equals|is|of|by|,)$/.test(x) || (x === 'to' && /^equal$/i.test(w[j - 1] || ''))) { start = j + 1; break; }
      if ((x === 'plus' || x === 'minus') && j > 0 && !/^(the|to|of|plus|minus|times|over|equals|is|paren|quantity)$/i.test(w[j - 1]) && ++ops === 2) { start = j + 1; break; }
    }
    if (start < 0) start = mathRunBefore(w, i);
    const body = w.slice(start, i);
    if (len === 1 && /^quantity$/i.test(w[i]) && body.some((x) => /^over$/i.test(x))) continue; // "... over 2 quantity squared": the whole expression (older rule)
    if (body.length < 3 || !body.some((x) => /^(plus|minus)$/i.test(x)) || !mathRun(body.join(' '))) continue;
    w.splice(start, i - start + len, 'open', 'paren', ...body, 'close', 'paren');
    i = start + body.length + 3;
  }
  return w.join(' ');
}
const LETTER_NAMES = { eff: 'f', dee: 'd', zee: 'z', vee: 'v', ess: 's', aitch: 'h', jay: 'j', em: 'm', en: 'n', el: 'l', tee: 't', bee: 'b', cee: 'c', gee: 'g', eh: 'a', ay: 'a' };
const LETTER_NAME_RE = new RegExp(`\\b(?:${Object.keys(LETTER_NAMES).join('|')})\\b`, 'i');
// words people put in the middle of a formula while they think; between a math word and an operator
// word they are not part of what the board shows
// v1.40: "i guess", "i think", "basically" say something (the speaker is unsure): they are shown, not dropped
const MID_FILL = "um|uh|uhm|er|erm|ah|hmm|mm|so|okay so|ok so|okay|ok|like|well|you know|right so|right|let's see|let us see|let me see|kind of|sort of|now|and so|and then";
const MID_FILL_RE = new RegExp(`(?<=(?:^| )(?:[a-z]|\\d[\\d.]*|\\d+[a-z]+|[a-z]\\d|squared|cubed|factorial|prime|pi|infinity|paren|bar|hat|${GREEK_RE}) |(?:^| )all (?=(?:(?:${MID_FILL}) )+over ))(?:(?:${MID_FILL}) )+(?=(?:plus|minus|times|over|equals|divided by|multiplied by|is (?:equal|less|greater|smaller|bigger|at most|at least|strictly|approximately|not equal)|is (?:negative |minus )?(?:\\d|[a-z]\\b|one\\b|zero\\b|two\\b))(?: |$))(?!over (?:here|there|the|to|and|in|on|a|this|that)\\b)`, 'gi');
const LEAD_FILL_RE = new RegExp(`^(?:(?:${MID_FILL}|and|but|then) )+`, 'i');
function wordingText(s0) {
  const N = '(\\d+|[a-z]|ten|two)';
  // a restart: the same two to four words again after "uh" ("the determinant of uh the determinant of a"); only the second start is kept
  let s = /\b(uh|um|uhm|er|erm|ah|hmm)\b/i.test(s0) ? s0.replace(/(?<=^| )((?:[\w.']+ ){2,4})(?:(?:uh|um|uhm|er|erm|ah|hmm) )+\1/gi, '$1') : s0;
  // v1.48: a proportion read with the colon said as "ratio": "120 ratio 24 equals 10 ratio x" is 120/24 = 10/x on the board
  if (/\bratio\b/i.test(s)) s = s.replace(/\b(\d+(?:\.\d+)?|[a-z]) ratio (\d+(?:\.\d+)?|[a-z]) (equals|is equal to|is the same as|as) (\d+(?:\.\d+)?|[a-z]) ratio (\d+(?:\.\d+)?|[a-z])\b/gi, (m, a, b, r, c, d) => `${a} over ${b} equals ${c} over ${d}`);
  if (/\bthe (\w+) the \1\b/i.test(s)) s = s.replace(/\bthe (limit|sum|integral|quantity|derivative|determinant|absolute|square|probability|natural|log|logarithm) the \1\b/gi, 'the $1');
  s = s.replace(MID_FILL_RE, '');
  // v1.36 (round 4 lectures). "5 pi by 3", "sin inverse x by 2": "by" for a fraction (South Asian English), only after pi or inside a function's argument
  if (/\bby\b/i.test(s)) s = s.replace(/\b(pi|pie) by (?=(?:\d+|two|three|four|six)\b(?! by\b))/gi, '$1 over ')
    .replace(/\b((?:\d+ )?pi over \d+) \1\b/gi, '$1') // said twice
    .replace(/\b((?:sin|sine|cos|cosine|tan|tangent|sec|secant|log|ln)(?: inverse)?) (?:of )?([a-z]) by (\d+)\b(?! by\b)/gi, '$1 of open paren $2 over $3 close paren');
  // "2 sin inverse 1 minus 2 sin inverse minus 1": a lone "minus 1" after an inverse function is its argument
  if (/\binverse\b/i.test(s)) s = s.replace(/\b((?:sin|sine|cos|cosine|tan|tangent|sec|secant) inverse) (?:of )?minus (\d+|one)(?= (?!times\b|over\b|pi\b|[a-z]\b|\d)|$)/gi, '$1 of negative $2');
  // "e to the minus as": the letters a s
  if (/\bas\b/i.test(s)) s = s.replace(/\b(to the (?:minus |negative )?)as\b(?= (?:times|over|plus|minus|equals|is|and|f of|\d)|$)/gi, '$1a s');
  // "dt1 equals dt": the differential of t_1
  if (/\bd[a-z]\d\b/i.test(s)) s = s.replace(/\bd([a-z])(\d)\b/gi, 'd $1 sub $2');
  // "the Laplace transform of u of t minus 1 times t squared": the unit step shifted, u(t - 1)
  if (/\b(laplace|step function|heaviside)\b/i.test(s)) s = s.replace(/\bu of t minus (\d+|[a-c])\b(?! (?:squared|cubed|over|to the)\b)/gi, 'u of open paren t minus $1 close paren');
  // v1.38 (round 4, third batch). A recurrence: "n sub h minus 1 plus n sub h minus 2": the same letter with the same letter index twice,
  // each followed by "minus <digit>": the subtraction is in the index
  // v1.42: the same with "plus" ("f sub k plus 2 minus f sub k plus 1 minus f sub k equals 0", Fibonacci; Chrome writes "F K plus 2 minus F K plus 1").
  // A "plus" shift counts only when more of the formula follows it ("x sub n plus 1 equals x sub n plus 2" stays x_n + 2 at the end).
  { const m = s.match(/\b([a-z]) sub ([a-z]) minus \d\b/gi);
    if (m && m.length >= 2 && new Set(m.map((x) => x.toLowerCase().replace(/\d$/, ''))).size === 1 && new Set(m.map((x) => x.slice(-1))).size >= 2)
      s = s.replace(/\b([a-z]) sub ([a-z]) minus (\d)\b/gi, '$1 sub open paren $2 minus $3 close paren');
    else {
      const RE = /\b([a-z])(?: sub)? ([knijm]) (plus|minus) (\d)\b(?= (?:plus|minus|equals|is equal to)\b)/gi;
      const p = [...s.matchAll(RE)].filter((x) => / sub /i.test(x[0]) || !/^[ai]$/i.test(x[1]));
      if (p.length >= 2 && new Set(p.map((x) => (x[1] + x[2]).toLowerCase())).size === 1 && new Set(p.map((x) => x[3] + x[4])).size >= 2)
        s = s.replace(RE, (w, a, k, op, d) => ((a + k).toLowerCase() === (p[0][1] + p[0][2]).toLowerCase() ? `${a} sub open paren ${k} ${op} ${d} close paren` : w));
    } }
  // "y is equal to y c plus y p", "yp double dash": the complementary and particular solutions, and "dash" for prime
  if (/\by ?[cp]\b/i.test(s) && (/\by ?c\b/i.test(s) && /\by ?p\b/i.test(s) || /\by[cp]\b/i.test(s))) {
    s = s.replace(/\by ?([cp])\b(?! (?:of|sub)\b)/gi, 'y sub $1');
    s = s.replace(/\b(y sub [cp]) (double |triple )?dash\b/gi, (m, y, n) => `${y} ${n || ''}prime`); }
  // "D minus 3 into D square plus 1": "into" between two short sums brackets both
  if (/\binto\b/i.test(s)) s = s.replace(/(?<!\b(?:plus|minus|times|into|over|by) )\b([a-z] (?:squared? )?(?:plus|minus) \d+) into ([a-z] (?:squared? )?(?:plus|minus) \d+)\b(?! (?:squared|cubed|over)\b)/gi, 'open paren $1 close paren open paren $2 close paren');
  // v1.37 (round 4, second batch). "x cap is equal to": cap for hat (South Asian English), before a relation or at the end; "A cap B" stays
  if (/\bcap\b/i.test(s)) s = s.replace(/\b([a-z]) cap(?= (?:is|equals|equal|satisfies|which|that|and|plus|minus|times|into|will|would|has|of)\b|$)/gi, '$1 hat');
  // "b dot a 1 divided by a 1 dot a 1": a dot product over a dot product, the whole second product is the denominator
  if (/\bdot\b/i.test(s)) s = s.replace(/\b([a-z](?: \d)? dot [a-z](?: \d)?) (divided by|over) ([a-z](?: \d)? dot [a-z](?: \d)?)\b(?! (?:dot|squared|prime)\b)/gi, '$1 $2 open paren $3 close paren');
  // "minus 2 square plus minus 4 square plus 8 square": in a sum of squares, "plus minus 4 square" is the square of minus 4, and so is the first term
  if (/\bplus (?:minus|negative) \d+ squared?\b/i.test(s)) s = s.replace(/\bplus (?:minus|negative) (\d+) squared?\b/gi, 'plus open paren negative $1 close paren squared')
    .replace(/(^|\b(?:root(?: of)?|equals|equal to|is) )(?:minus|negative) (\d+) squared?(?= plus open paren negative\b)/gi, '$1open paren negative $2 close paren squared');
  // "r minus 1, r inverse": the same thing said two ways
  if (/\binverse\b/i.test(s)) s = s.replace(/\b([a-moq-su-w]) minus (?:1|one) \1 inverse\b/gi, '$1 inverse');
  // "minus 5 c2 I guess": the speaker, not a subscript
  // "plus by dot": a recognizer glues the letters b y; "the time derivative of y" is y dot
  if (/\bby (double )?dot\b/i.test(s)) s = s.replace(/(?<=\b(?:plus|minus|equals|is|and|side) )by (?=(?:double )?dot\b)/gi, 'b y ');
  if (/\btime derivative\b/i.test(s)) s = s.replace(/\b(?:the )?second time derivative of ([a-z]|theta|phi)\b(?! (?:of|sub|squared|prime|dot|over|times|plus|minus)\b)/gi, '$1 double dot')
    .replace(/\b(?:the )?(?:first )?time derivative of ([a-z]|theta|phi)\b(?! (?:of|sub|squared|prime|dot|over|times|plus|minus)\b)/gi, '$1 dot');
  // "root 3 over 2 times 2, we get a root 3": arithmetic, then "we get" and a number, is an equals sign
  if (/\b(we|you) get\b/i.test(s)) s = s.replace(/(\b(?:times|plus|minus|over|divided by) (?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)),? (?:we|you) get (?:a |an )?(?=(?:the )?(?:square )?root \w+\b|negative \w+$|minus \w+$|\d+$|(?:one|two|three|four|five|six|seven|eight|nine|ten)$)/gi, '$1 equals ');
  // letter names a recognizer spells out ("eff of x", "dee y", "plus zee"), "off" for "of" after a function,
  // "won" for "one", "equal" for "equals": only with math on the side that matters. (Spellings held out by
  // tools/stress/misheard.json for testing are left out on purpose.)
  if (LETTER_NAME_RE.test(s)) {
    const w = s.split(' ');
    const B = /^(of|plus|minus|times|over|equals|sub|than|as|partial|quantity|paren|parenthesis|half|from|by|choose|given|dot|cross|mod|negative|d|\d[\d.]*|pi|root|[b-hj-z])$/i;
    const A = /^(squared|cubed|plus|minus|times|over|equals|equal|prime|sub|inverse|transpose|factorial|bar|hat|naught|dot|cross|given|approaches|goes|tends|[b-hj-z])$/i;
    for (let i = 0; i < w.length; i++) {
      const L = LETTER_NAMES[w[i].toLowerCase()]; if (!L) continue;
      const pv = w[i - 1] || '', nx = w[i + 1] || '';
      const after = A.test(nx) || (/^(of|is)$/i.test(nx) && /^([a-z]|\d[\d.]*|less|greater|equal|negative|minus)$/i.test(w[i + 2] || '')) || (/^to$/i.test(nx) && /^the$/i.test(w[i + 2] || ''));
      const before = B.test(pv) && (i === w.length - 1 || after || /^(is|and|,|\.|equals|all|close|in|right|okay)$/i.test(nx));
      if (L === 'a' ? (after && !/^[b-hj-z]$/i.test(nx)) || (/^(of|from|half|times|plus|minus|equals|over)$/i.test(pv) && /^(to|and|[b-hj-z]|minus|plus|times|squared|inverse|,)$/i.test(nx)) : (after || before)) w[i] = L;
    }
    s = w.join(' ');
  }
  // bounds said with their variable on both ends, with or without "from" / "to" / "of":
  // "integral from y equals 2 to y equals 5 of", "integral x equals 1 to x equals 3 integral y equals 2 y equals 5 x over y dy dx"
  if (/\bintegral (?:from )?(?:[a-z]|theta|phi|rho) (?:equals|is) /i.test(s)) {
    const BND = '((?:negative |minus )?(?:\\d[\\d.]*|[a-z]|pi|infinity|zero|one|two)(?: over (?:\\d+|[a-z]))?)';
    s = s.replace(new RegExp(`\\bintegral (?:going )?(?:from )?([a-z]|theta|phi|rho) (?:equals|is) ${BND} (?:(?:up )?to )?\\1 (?:equals|is) ${BND}(?: of)?(?= (?:(?:the|open|negative|minus|integral|quantity|sine|cosine|natural|log|ln|square|e) |\\d|[a-z]\\b|[a-z]\\d)|)`, 'gi'), (m, v, lo, hi, off, all) => `integral from ${lo} to ${hi}${/^ (?:(?:the|open|negative|minus|integral|quantity|sine|cosine|natural|log|ln|square|e) |\d|[a-z]\b|[a-z]\d)/i.test(all.slice(off + m.length)) ? ' of' : ''}`);
  }
  // "evaluated at y equals 2 and y equals 5": the two ends of an evaluation bar
  if (/\bevaluated (?:at|between) [a-z] (?:equals|is) /i.test(s)) s = s.replace(/\bevaluated (?:at|between) ([a-z]) (?:equals|is) (\S+) and \1 (?:equals|is) (\S+)/gi, (m, v, p, q) => (/^\d[\d.]*$/.test(p) && /^\d[\d.]*$/.test(q) && Number(p) > Number(q) ? `evaluated from ${v} equals ${q} to ${v} equals ${p}` : `evaluated from ${v} equals ${p} to ${v} equals ${q}`));
  // "93 force minus 18 ...": "fourths" heard as "force" right after a whole number, an operator or the end after it
  if (/\d force\b/i.test(s)) s = s.replace(/(?<=(?:^| )\d+ )force(?= (?:minus|plus|times|equals|is (?:\d|equal))\b| *$)/gi, 'fourths');
  // "in the numerator we'd have y squared plus 12y plus 36 divided by 2y": everything said for the numerator is the numerator
  if (/\bin the numerator\b/i.test(s)) s = s.replace(/\b(?:and |so |then )?in the numerator (?:we(?:'d| would| will|'ll)? (?:have|get|write|put)|we've got|you(?:'d| would)? (?:have|get)|(?:there )?is|i have|i'll write|goes) ((?:(?!\b(?:divided|over|equals|is|and|then|so|we|you|which|that)\b)[^,.])+?) (?:all )?(?:divided by|over) (?=\S)/gi, (m, num) => (mathRun(num) ? `the quantity ${num} all over ` : m));
  // "... divided by 2y, we integrate that dy": the differential belongs to what was just said
  if (/\bintegrat(?:e|ing) (?:that|this|it|all of that) d[a-z]\b/i.test(s)) s = s.replace(/ (?:and )?(?:then )?(?:we |you |i |we'll |and )?integrat(?:e|ing) (?:that|this|it|all of that) (?=d[a-z]\b)/gi, ' ');
  // "x squared plus a constant divided by one plus cosine x": the constant is part of the numerator
  if (/\bplus (?:a|some|an arbitrary) constant (?:all )?(?:divided by|over)\b/i.test(s)) s = s.replace(/\bplus (?:a|some|an arbitrary) constant (?=(?:all )?(?:divided by|over) )/gi, 'plus c ');
  // "divided divided by": the word said twice
  if (/\bdivided divided\b/i.test(s)) s = s.replace(/\bdivided (?:divided )+by\b/gi, 'divided by');
  // "the log of 1 plus cosine x": nobody takes the log of 1 alone, the sum is the argument
  if (/\b(?:log|logarithm) of (?:1|one) (?:plus|minus) /i.test(s)) s = s.replace(/\b((?:natural )?(?:log|logarithm)) of ((?:1|one) (?:plus|minus) (?:(?:sine|cosine|tangent|e to the) )?(?:\d*[a-z]|\d+)(?: (?:squared|cubed))?)(?= (?!times|over|divided|to the|squared|cubed|of\b)|$)/gi, '$1 of open paren $2 close paren');
  // "95 of the time", "a 95 confidence interval": "percent" was swallowed
  if (/\d (?:of the time|confidence)\b/i.test(s)) s = s.replace(/(?<=(?:^| )\d{2}(?:\.\d+)?) (?=of the time\b|confidence (?:interval|level)s?\b)/gi, ' percent ');
  // a differential equation read out: "1 over x y prime minus 1 over x squared y equals x". The unknown y and
  // its derivative are factors next to the coefficient, not part of its denominator.
  if (/\by (?:double )?prime\b/i.test(s) && /\bover\b/i.test(s)) {
    s = s.replace(/\b(over (?:\d*[a-z]|\d+)(?: (?:squared|cubed))?) (?=y (?:double )?prime\b)/gi, '$1 times ')
      .replace(/\b(over (?:\d*[a-xz]|\d+)(?: (?:squared|cubed))?) y(?= (?:is|equals|plus|minus|,)\b| *$)/gi, '$1 times y');
  }
  // "multiply through by x, x cubed over 2 plus c times x": the instruction is not part of the formula
  if (/\bmultipl(?:y|ying) (?:through|both sides|everything) by\b/i.test(s)) s = s.replace(/\b(multipl(?:y|ying) (?:through|both sides|everything) by (?:\d*[a-z]|\d+)) (?=(?:\d*[a-z]|\d+) (?:squared|cubed|over|plus|minus|times|to the)\b)/gi, '$1 , ');
  // South Asian classroom wording: "A into B" is A times B, "under root 11" is the square root of 11,
  // "raised to power 2 by 3" is the power two thirds
  if (/\binto\b/i.test(s)) s = s.replace(/(?<=(?:^| )(?:\d[\d.]*[a-z]?|[a-z]|d[a-z]|squared?|cubed?|paren|parenthesis|theta|pi|transpose|inverse|hat|bar|prime) )into(?: to)?(?= (?:\d|[a-z]\b|d[a-z]\b|minus |negative |open |the square root|square root|under root|sine?\b|cos\b|cosine\b|log\b|partial\b))/gi,
    (m, off) => (!/\b(?:we|you|i|it|that) (?:get|gets|have|has) \S+ $/i.test(s.slice(0, off)) && /\b(?:plug\w*|put\w*|substitut\w*|divid\w*(?! by\b)|break\w*|broken|split\w*|turn\w*|convert\w*|chang\w*|go|goes|going|get\w*|look\w*|tak\w*|bring\w*|factor\w*|insert\w*|back|fits?|comes?|map\w*|sen[dt]\w*)\b[^,.]{0,40}$/i.test(s.slice(0, off)) ? m : 'times'));
  if (/\bunder root\b/i.test(s)) s = s.replace(/\b(?:over )?under root (?:of )?(\d+|[a-z])\b(?= (?:minus |negative )?\d+ over\b)/gi, (m, n) => `${/^over/i.test(m) ? 'over ' : ''}square root of ${n} ,`).replace(/\bunder root(?: of)?\b/gi, 'square root of');
  if (/\braised to power\b/i.test(s)) s = s.replace(/\braised to power\b/gi, 'raised to the power');
  if (/\bpower (?:minus |negative )?\d+ by \d+\b/i.test(s)) s = s.replace(/\b(power (?:minus |negative )?\d+) by (?=\d+\b)/gi, '$1 over ');
  // a word said twice inside a derivative: "partial w partial partial x" (but "partial partial x of f" is the operator d/dx)
  if (/\bpartial partial\b/i.test(s)) s = s.replace(/(?<=\bpartial [a-z] )partial (?:partial )+(?=[a-z]\b(?! of\b))/gi, 'partial ');
  // "u x norm is equal to x norm": the norm named after its vector
  if (/\bnorm\b/i.test(s) && !/\bnorm of\b/i.test(s)) s = s.replace(/(?<=^|\b(?:equals|is equal to|is|and|then|times|so) )((?:[a-z] ){1,2})norm(?= (?:is|equals|times|squared|,)\b| *$)/gi, (m, v) => `the norm of ${v.trim()} ,`.replace(/ ,$/, ''));
  // "... equals 9, solving for x gives x equals 3", "which gives x equals 2": "gives" before a new equation is not an equals sign (v1.29)
  if (/\b(?:gives|give|giving|yields|get|gets) (?:us |you |me )?[a-z] (?:equals|is equal to)\b/i.test(s)) s = s.replace(/(?:,? ?\b(?:and )?(?:so )?solving (?:this |it |that )?for [a-z])? (?:which |that |this |it )?(?:gives|give|giving|yields|we get|you get|get|gets)(?: us| you| me)? (?=[a-z] (?:equals|is equal to) )/gi, (m, off) => (/(?:^| )(?:\d[\d.]*[a-z]?|[a-z]|squared|cubed|paren|parenthesis)$/i.test(s.slice(0, off)) ? (/solving/i.test(m) ? ' implies ' : ' , ') : m));
  // "the sum from 3 to n plus 1 of ...": a two-term upper limit right before "of" (v1.29)
  if (/\b(?:sum|summation|product) (?:from|for|over|where|as)\b/i.test(s)) s = s.replace(/\b((?:sum|summation|product) (?:from|for|over|where|as) (?:[a-z] (?:equals|is|goes from|going from|running from) )?(?:negative )?(?:\d+|[a-z]) (?:to|up to|through|until) )((?:\d+ ?)?[a-z]|\d+) (plus|minus) (\d+|[a-z])(?= of\b)/gi, '$1open paren $2 $3 $4 close paren');
  // v1.30, from a second recognizer's transcripts (dev clips):
  // "a transpose y being equal to 0 means ..."
  if (/\bbeing equal to\b/i.test(s)) s = s.replace(/\bbeing equal to\b/gi, 'is equal to');
  // "plus i 3 sine pi over 6": the imaginary unit said before its coefficient
  if (/\bi (?:\d+|two|three|four|five|six|seven|eight|nine) (?:sine|cosine|sin|cos)\b/i.test(s)) s = s.replace(/(?<=(?:^|\b(?:plus|minus|equals|is|to) ))i (\d+|two|three|four|five|six|seven|eight|nine) (?=(?:sine|cosine|sin|cos)\b)/gi, '$1 i ');
  // v1.33: "m d squared x over dt squared equals ...": the letter before a second derivative is its coefficient, outside the fraction
  if (/\b[a-z] d squared [a-z] (?:over |by )?d ?[a-z] squared\b/i.test(s)) s = s.replace(/(?<!\b[a-z] )\b([b-hj-z]) (?=d squared [a-z] (?:over |by )?d ?[a-z] squared\b)/gi, (m, c) => (c.toLowerCase() === 'd' ? m : c + ' times '));
  // v1.33: "the second derivative d squared y over dx squared": the name, then the symbol; the name is not applied to the symbol
  if (/\bderivative,? d squared [a-z]\b/i.test(s)) s = s.replace(/\b(?:the )?(?:second |2nd )?derivative,? (?=d squared [a-z] (?:over |by )?d ?[a-z] squared\b)/gi, '');
  // v1.33: "the solution to y double prime plus y equals 0 is y equals ...": "is" between two equations is not a second equals sign
  if (/\b(?:equals|is equal to)\b.* is [a-z] (?:equals|is equal to)\b/i.test(s)) s = s.replace(/(\b(?:equals|is equal to) (?:(?!\b(?:equals|is|and|so|then)\b)\S+ ){1,4})is (?=[a-z] (?:equals|is equal to)\b)/gi, '$1, ');
  // v1.43: "x goes between 1 and 3 and y going between 2 and 5": the same as "x is between 1 and 3"
  if (/\bbetween\b/i.test(s)) s = s.replace(/\b([a-z]|theta|phi|rho) (?:goes|going|go|runs|running|ranges|ranging|varies|varying|lies|lying) between (?=(?:negative |minus )?(?:\d[\d.]*|[a-z]|pi|zero|one)(?: pi)? and (?:negative |minus )?(?:\d|[a-z]\b|pi|infinity|one))/gi, '$1 is between ');
  // "x and y be in r n", "x and y are in r 3": members of a space
  s = s.replace(/\b([a-z]) and ([a-z]) (?:be|are|both|lie|live|both lie|are both) in (?=(?:r|c) (?:n|m|\d|two|three)\b)/gi, '$1 and $2 in ');
  // v1.44 (high school classes as the recognizers heard them).
  // Chrome's formatting: "all over oneplus u squared" (the brand) is "one plus"; "it's 1:6 times the natural log" is one sixth
  s = s.replace(/\boneplus\b/gi, 'one plus');
  // "two e to the u d u": the letters "d u" after an exponent u are the differential, as "du" is
  s = s.replace(/\b(e to the (?:negative |minus )?(?:\d+ ?)?([a-z])) d \2\b(?! (?:squared|cubed|over|d[a-z]\b))/gi, '$1 d$2');
  // v1.41 (high school classes, tuning-hs).
  // "you multiplied 35 by 5", "multiply 3 by 4": times, never a fraction ("multiply through by", "multiply both sides by" are instructions)
  if (/\bmultipl(?:y|ied|ying) /i.test(s)) s = s.replace(/\b(multipl(?:y|ied|ying)) ((?:negative |minus )?(?:\d[\d.]*[a-z]?|[a-z])(?: (?:squared|cubed))?) by (?=(?:negative |minus )?(?:\d|[a-z]\b))/gi, '$1 $2 times ');
  // "negative 7 times positive 5": a said plus sign on a number
  s = s.replace(/\b(times|plus|minus|by|equals|is) positive (?=\d)/gi, '$1 ');
  // "x equals negative of 1"
  s = s.replace(/\bnegative of (?=\d|[a-z]\b)/gi, 'negative ');
  // "16 to the 11 over 12 power", "x to the 2 thirds power": the whole fraction is the exponent
  // "16 to the 11 over 12 how does that compare": a NUMBER to the small fraction a over b (a < b, or b is 2 or 3) with no more math after it
  s = s.replace(/\b(\d+) to the (\d+) over (\d+)(?= (?!power|times|plus|minus|over|x\b|squared|cubed)|$)/gi, (m, base, x, y) => (+x < +y && +y <= 12 && +x >= 1) ? `${base} to the power of open paren ${x} over ${y} close paren` : m);
  s = s.replace(/\bto the (\d+) over (\d+) power\b/gi, 'to the power of open paren $1 over $2 close paren')
    .replace(/\b(to the \d+ (?:halves|thirds|fourths|fifths|sixths|sevenths|eighths|ninths|tenths|twelfths)) power\b/gi, '$1');
  // "like 1 over 3 1 over 9": two number fractions said one after the other are two fractions
  s = s.replace(/\b(\d+ over \d+) (?=\d+ over \d+\b)/gi, '$1 and ').replace(/\b(rise over run) (?=[a-z] over [a-z]\b)/gi, '$1 and ');
  // "8 root 5 8 root 5 plus 2 root 5": the same surd said twice in a row is said once
  s = s.replace(/\b(\d+ root \d+) \1\b/gi, '$1');
  // "integral sine of x squared 2x dx": the inside function's derivative follows the function, it is not in its argument
  s = s.replace(/\b(sine?|cosine|cos|tangent|tan|e to the) (of )?([a-z]) (squared|cubed) (\d+ ?[a-z](?: squared)?) (?=d[a-z]\b)/gi, (m, f, of, v, pw, co) => /^e to/i.test(f) ? `${f} ${v} ${pw} times ${co} ` : `${f} of open paren ${v} ${pw} close paren ${co} `);
  // "parentheses negative 2 comma 0 and parentheses negative 4 comma 0": a said bracket, two numbers with "comma", is a finished point
  if (/\bparenthes[ie]s\b.* comma /i.test(s)) s = s.replace(/(?<!\b(?:open|close|closed|left|right|in) )\bparenthes[ie]s ((?:negative |minus )?\d[\d.]*) comma ((?:negative |minus )?\d[\d.]*)(?! (?:close|closed|right|end|comma|point|\d|over|times|plus|minus|[a-z]\b))/gi, 'open paren $1 comma $2 close paren');
  // "minus the natural of x": the natural log
  s = s.replace(/\b(the )?natural of (?=(?:[a-z]|\d+)\b)/gi, 'natural log of ');
  // "4x squared take away 25", "6 subtract the absolute value of x": minus, between two pieces of math
  if (/\b(?:take away|subtract)\b/i.test(s)) s = s.replace(/(?<=(?:^| )(?:\d[\d.]*[a-z]?|[a-z]|squared|cubed|paren|parenthesis|pi|theta|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve) )(?:take away|subtract)(?= (?:the (?:absolute|square|cube|quantity|natural)|\d[\d.]*[a-z]?|[a-z]\b(?! (?:from|both))|negative|open|sine|cosine|log|ln|pi|theta)\b)(?!(?: \S+){1,5} (?:from|both sides|on both|off)\b)/gi, 'minus');
  // "a approximately equals 130"
  if (/\bapproximately equals?\b/i.test(s)) s = s.replace(/\b(?:is )?approximately equals?\b(?! to\b)/gi, 'is approximately equal to');
  if (/\boff\b/i.test(s)) s = s.replace(/(?<=\b(?:sine?|cosine|cos|tangent|tan|log|ln|root|[fgh]|prime|determinant|det|integral|limit|sum|partial|inverse|square|cube|value|product|derivative|gcd|sub [a-z0-9]) )off(?= (?:the |open |negative |minus )?(?:[a-z]\b|\d|quantity|paren|sine|cosine|pi|theta))/gi, 'of');
  if (/\bwon\b/i.test(s)) s = s.replace(/(?<=\b(?:to|minus|plus|times|over|equals|negative|is|paren|parenthesis|from|[xy]|sub|by) )won(?= (?:plus|minus|times|over|divided|half|third|squared|equals|is|of|to|close|in|all|you get|[xyz])\b| *$| ,)/gi, 'one');
  if (/\bhe (to the|raised to)\b/i.test(s)) s = s.replace(/\bhe (?=(?:to the|raised to(?: the)?) (?:[a-z]\b|\d|minus|negative|power))/gi, 'e ');
  if (/\bequal\b/i.test(s)) s = s.replace(/(?<=\b(?:[a-z]|\d[\d.]*|\d+[a-z]+|squared|cubed|paren|prime) )equal (?=(?:the |negative |minus |open )?(?:[a-z]\b|\d|sine|cosine|pi|square|two\b|one\b|zero\b))(?!to\b|parts\b|sides\b|sign\b)/gi, 'equals ');
  // a letter that ends the formula, then a word that closes the sentence ("... over 2a okay", "F of a right"):
  // the letter is the variable, never an article or a pronoun
  s = s.replace(/(?<=(?:\d ?|\b(?:of|over|times|minus|plus|equals|sub|[a-z]) )[a-z]) (?=(?:okay|ok|right|yeah|yes|alright|all right|good|great|and that's it|and that is it|you see|see)\b[ ,.?!]*$)/i, ' , ')
    .replace(/(?<=(?:\d ?|\b(?:of|over|times|minus|plus|equals|sub) )a) (?=(?:okay|ok|does|which|because|if|when|where|yeah|alright)\b)/gi, ' , ');
  const lead = (LEAD_FILL_RE.exec(s) || [''])[0];
  if (lead) { const rest = s.slice(lead.length); if (rest && !/^(is|are|was|the|a|an|i|we|you|it|that|this)\b/i.test(rest)) { const r = wordingText(rest); return r === rest ? s : lead + r; } }

  const one = `(?:[A-Za-z]|${GREEK_RE})`;
  if (/\b(in (?:parentheses|parenthesis|parens|brackets)|quantity|all (?:squared|cubed))\b/i.test(s)) s = postfixGroups(s);
  // plus or minus
  // ("1 times 1 plus 2 times minus 2 plus minus 3 times 1" is plain arithmetic: plus, then a negative number)
  if (/\b(plus minus|give or take)\b/i.test(s)) s = s.replace(/\bplus minus\b/gi, (m, off) => (/^ (?:the )?(?:square )?root\b/i.test(s.slice(off + m.length)) || /(?:^|\b(?:equals|is|to|are|,) )$/i.test(s.slice(0, off)) || /\b(?:bar|hat|sigma|standard (?:error|deviation)|margin|z star|t star)\b/i.test(s) ? 'plus or minus' : m))
    .replace(/(?<=\b(?:[a-z]|\d[\d.]*|bar|hat) )give or take(?= (?:\d|the square root|square root|root\b|[a-z]\b))/gi, 'plus or minus');
  // logarithms with a base, in any order
  if (/\blog/i.test(s) && /\b(base|sub)\b/i.test(s)) {
    s = s.replace(new RegExp(`\\b(?:the )?log(?:arithm)? of ([\\w.]+(?: [\\w.]+)?) (?:to the |to |with |in )?base ${N}(?= (?:is|equals|plus|minus|times|over)\\b| *$| ,)`, 'gi'), (m, x, b) => (mathRun(x) ? `log base ${b} of ${x}` : m))
      .replace(new RegExp(`\\b(?:the )?logarithm (?:to the |to |with )?base ${N} of\\b`, 'gi'), 'log base $1 of')
      .replace(new RegExp(`\\b(?:the )?base ${N} log(?:arithm)? of\\b`, 'gi'), 'log base $1 of')
      .replace(new RegExp(`\\blog sub ${N} of\\b`, 'gi'), 'log base $1 of');
  }
  // other names for the bars and the root sign
  s = s.replace(/\babs of\b/gi, 'the absolute value of');
  if (/\b(radical|root)\b/i.test(s)) {
    s = s.replace(/\bradical (?=(?:the quantity )?(?:[a-z]\b|\d))/gi, 'the square root of ').replace(/ all under the (?:square )?(?:root|radical)(?: sign)?\b/gi, ' ');
    if (/\bunder (?:a|the) (?:square root|root|radical)\b/i.test(s)) {
      const w = s.split(' '); const i = w.findIndex((x, k) => /^under$/i.test(x) && /^(a|the)$/i.test(w[k + 1] || ''));
      const st = i > 0 ? mathRunBefore(w, i) : i;
      if (i > 0 && st < i - 1) { let e = i + 2; while (e < w.length && /^(square|root|radical|sign)$/i.test(w[e])) e++; s = [...w.slice(0, st), 'the square root of', ...w.slice(st, i), ...w.slice(e)].join(' '); }
    }
  }
  // "and then plus 1", "that equals", "is the fraction", "the product x y"
  s = s.replace(/\band then (?=(?:plus|minus|times) )/gi, '').replace(/(?<=\b(?:[a-z]|\d[\d.]*|squared|cubed) )that (?=(?:equals|is equal to) )/gi, '')
    .replace(/\b(is|equals) the fraction (?=[a-z\d])/gi, '$1 ').replace(/\bof the product (?=[a-z] [a-z]\b)/gi, 'of ');
  // "the ratio of sine x to cosine x" is a fraction
  if (/\bthe ratio of\b/i.test(s)) s = s.replace(/\bthe ratio of ((?:[\w.]+ ){1,6}?)to ((?:[\w.]+ ?){1,6}?)(?= *$| ,| \.| (?:is|equals|and|so|which)\b)/gi, (m, a, b) => (mathRun(a.trim()) && mathRun(b.trim()) && !/^\d+ $/.test(a) ? `${a}over ${b}` : m));
  // "the square of a", "the cube of x"
  if (/\bthe (square|cube) of\b/i.test(s)) s = s.replace(new RegExp(`\\bthe (square|cube) of (${one}|\\d+)(?= (?:plus|minus|is|equals|over|times|and)\\b| *$| ,)`, 'gi'), (m, k, x) => `${x} ${/square/i.test(k) ? 'squared' : 'cubed'}`);
  // v1.56: "the square of negative 3 is 9": the minus sign is inside the square
  if (/\bthe (square|cube) of (?:negative|minus)\b/i.test(s)) s = s.replace(new RegExp(`\\bthe (square|cube) of (?:negative|minus) (${one}|\\d+(?:\\.\\d+)?)(?= (?:plus|minus|is|equals|over|times|and)\\b| *$| ,| \\.)`, 'gi'), (m, k, x) => `open paren negative ${x} close paren ${/square/i.test(k) ? 'squared' : 'cubed'}`);
  // v1.56: "x 2 minus x 1 squared plus y 2 minus y 1 squared" (the distance formula): a difference of the same letter
  // with two different numbers is squared as a whole, when two or more such differences are said, or one under a root.
  // A lone "x 2 minus x 1 squared" stays as said.
  if (/\b([a-z]) ?(?:sub )?\d minus \1 ?(?:sub )?\d (?:squared|cubed)\b/i.test(s)) {
    const DIFF2 = /(?<!\b(?:quantity|paren|parenthesis) )\b([a-z]) ?(?:sub )?(\d) minus \1 ?(?:sub )?(\d) (squared|cubed)\b/gi;
    const hits = [...s.matchAll(DIFF2)].filter((m) => m[2] !== m[3]);
    if (hits.length >= 2 || (hits.length === 1 && /\broot (?:of )?$/i.test(s.slice(0, hits[0].index)))) s = s.replace(DIFF2, (m, v, a, b, pw) => (a === b ? m : `open paren ${v} sub ${a} minus ${v} sub ${b} close paren ${pw}`));
  }
  // "a squared and b squared add up to c squared"
  if (/\b(add up to|sum to)\b/i.test(s)) {
    const w = s.split(' '); const k = w.findIndex((x, q) => /^(add|sum)$/i.test(x) && /^(up|to)$/i.test(w[q + 1] || ''));
    const st2 = k > 0 ? mathRunBefore(w, k, 7) : k; const an = w.slice(Math.max(0, st2), k).findIndex((x) => /^and$/i.test(x));
    // mathRunBefore stops at nothing for "and", so look for the "and" by hand
    let a0 = -1; for (let q = k - 1; q > 0; q--) if (/^and$/i.test(w[q])) { a0 = q; break; }
    if (a0 > 0 && mathRun(w.slice(a0 + 1, k).join(' '))) { const st = mathRunBefore(w, a0, 7); const e = /^up$/i.test(w[k + 1]) ? k + 3 : k + 2;
      if (st < a0 && w[e]) s = [...w.slice(0, st), ...w.slice(st, a0), 'plus', ...w.slice(a0 + 1, k), 'equals', ...w.slice(e)].join(' '); }
  }
  // "you get" between two pieces of math is an equals sign; "if you square 7"
  if (/\byou (get|end up with)\b|\bgives you\b/i.test(s)) {
    s = s.replace(/\bif (?:you|we) square (\d+|[a-z])(?= (?:you|we) get\b)/gi, '$1 squared').replace(/\bif (?:you|we) integrate (?=(?:\d|[b-z]\b|a (?:[a-z]\b|\d)|sine?\b|cosine\b|cos\b|e to\b|one\b|1\b))(?=.* (?:you|we) get\b)/gi, 'the integral of ')
      .replace(/(?<=\b(?:\d[\d.]*|[a-z]|squared|cubed|d[a-z]) )(?:you get|we get|gives you|you end up with) (?=(?:negative |minus )?(?:\d|[b-hj-z]\b|one\b|a (?:half|third)\b))/gi, 'equals ');
  }
  // primes: "f dash of x", "y double dash", "f prime x equals"
  if (/\b(dash|prime)\b/i.test(s)) s = s.replace(/\b([a-z]) double dash\b/gi, '$1 double prime').replace(/\b([fghy]) dash(?= (?:of|plus|minus|equals|is)\b)/gi, '$1 prime')
    .replace(/\b([fgh]) prime ([xt])(?= (?:equals|is)\b)/gi, '$1 prime of $2');
  // second derivative in Leibniz form
  if (/\bd (squared|2|two) [a-z]\b/i.test(s)) s = s.replace(/\bd (?:squared|2|two) ([a-z]) (?:by |over )?d ([a-z]) (?:squared|2|two)\b/gi, 'd squared $1 over d $2 squared');
  if (/\bpartial of\b/i.test(s)) s = s.replace(/\bthe ([b-hj-z]) partial of ([a-z])\b/gi, 'the partial of $2 with respect to $1');
  // "the determinant of the matrix a", "times the vector v"
  if (/\bthe (matrix|vector) [a-z]\b/i.test(s)) s = s.replace(/\b(of|times) the (?:matrix|vector) (?=[a-z] (?:minus|plus|times|equals|is|inverse|transpose)\b|[a-z] *$)/gi, '$1 ');
  // "a to the minus 1 b" is the inverse times b
  if (/\bto the (minus|negative) (1|one)\b/i.test(s)) s = s.replace(/\b([a-df-z]) to the (?:minus|negative) (?:1|one) (?=[a-z]\b(?! (?:squared|cubed|to the)\b))/gi, '$1 inverse ');
  // n! / (k! (n-k)!): the product of factorials is the denominator
  if (/\bfactorial (over|divided by) [a-z] factorial\b/i.test(s)) s = s.replace(/\b(over|divided by) ([a-z]) factorial (?:times )?((?:the quantity|open paren) [a-z] minus \2(?: close paren| close quantity)? factorial)/gi,
    (m, o, k, rest) => `all over open paren ${k} factorial times ${rest.replace(/^the quantity (.*) factorial$/i, 'open paren $1 close paren factorial')} close paren`);
  // comparisons in other words
  if (/\b(below|above|lies in)\b/i.test(s)) s = s.replace(new RegExp(`\\b(${one}) is (below|above) (?=(?:negative |minus )?(?:\\d|point\\b|zero\\b))`, 'gi'), (m, x, k) => `${x} is ${/below/i.test(k) ? 'less' : 'greater'} than `)
    .replace(/\b([a-z]) lies in (?=[a-z] (?:intersect|intersection|union|minus)\b|[a-z] *$)/gi, '$1 is in ');
  // "negative 3 is less than x and x is less than or equal to 5": one chain
  if (/\b(less|greater) than\b.* and /i.test(s)) s = s.replace(/\b((?:less|greater) than(?: or equal to)?) ([a-z]) and \2 (?=is (?:less|greater|at most|at least|strictly)\b)/gi, '$1 $2 ');
  // "pi sixths", "3 pi halves"
  if (/\bpi (halves|thirds|fourths|quarters|fifths|sixths|eighths|twelfths)\b/i.test(s)) s = s.replace(/\bpi (halves|thirds|fourths|quarters|fifths|sixths|eighths|twelfths)\b/gi, (m, d) => `pi over ${{ halves: 2, thirds: 3, fourths: 4, quarters: 4, fifths: 5, sixths: 6, eighths: 8, twelfths: 12 }[d.toLowerCase()]}`);
  // the angle-sum formulas: "sine of a plus b equals sine a cosine b ..."
  if (/\b(sine?|cosine|cos|tangent|tan) of [a-z]+ (plus|minus) [a-z]+ (equals|is)\b/i.test(s)) s = s.replace(/\b(sine?|cosine|cos|tangent|tan) of (a|alpha|x|u|theta) (plus|minus) (b|beta|y|v|phi) (?=(?:equals|is(?: equal to)?) (?:the )?(?:sine?|cosine|cos|tangent|tan|open paren)\b)/gi, '$1 of open paren $2 $3 $4 close paren ');
  // "a and b are congruent mod n"
  if (/\bare congruent\b/i.test(s)) s = s.replace(/\b([a-z]) and ([a-z]) are congruent (?=mod(?:ulo)? )/gi, '$1 is congruent to $2 ');
  return s.replace(/\s+/g, ' ').trim();
}

const INT_NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
function integralWords(s) {
  return s.replace(/\b(1st|2nd|3rd)(?= (?:integral|one|from|limits?|bounds?|goes|going|is|being|runs|,|and|of)\b| ?$)/gi, (m) => ({ '1st': 'first', '2nd': 'second', '3rd': 'third' })[m.toLowerCase()])
    .replace(/\b(from|to) (one|two|three|four|five|six|seven|eight|nine|ten)\b(?= (?:to|for|and|of|the|then)\b| ?[,.]| ?$)/gi, (m, a, n) => `${a} ${INT_NUM[n.toLowerCase()]}`);
}
function unglueDiffs(s) {
  // one word, or two or three words in a row ("yZDZ DXDY"): letters, then differentials
  const DV = 'xyztruvsw';
  const ONE = `[a-z]{0,3}?(?:d[${DV}])+`;
  s = s.replace(new RegExp(`\\b${ONE}(?: ${ONE}){0,2}\\b`, 'gi'), (m) => {
    const parts = m.split(' ').map((w) => new RegExp(`^([a-z]{0,3}?)((?:d[${DV}])+)$`, 'i').exec(w));
    const pairs = parts.reduce((n, x) => n + x[2].length / 2, 0);
    if (pairs < 2 || /^(duds|dvds)$/i.test(m)) return m;
    // every word must look glued: capitals inside it, or nothing but differentials
    if (!parts.every((x) => /[A-Z]/.test(x[0].slice(1)) || (!x[1] && x[2].length >= 4) || (!x[1] && parts.length > 1))) return m;
    if (parts.length === 1 && parts[0][1] && !/[A-Z]/.test(m.slice(1)) && pairs < 3) return m;
    return parts.map((x) => [...x[1].toLowerCase().split(''), ...x[2].toLowerCase().match(/d./g)].join(' ')).join(' ');
  });
  return s;
}
// v1.54 (Apple Speech): the end of an integral spelled letter by letter with commas, "x squared, YZ, Z, Z, D, X, D, Y":
// a run of short letter groups that ends in "D, X" pairs is the letters and the differentials. A multiple integral
// that is then one differential short, with a letter said twice just before them, had its "d" heard as that letter ("y z, z, z, dx dy" = y z dz dx dy).
function spelledDiffs(s) {
  if (!/\bintegra/i.test(s)) return s;
  return s.replace(/(,? ?)\b((?:[A-Za-z]{1,3} ?, ?){2,}(?:[Dd] ?, ?[A-Za-z](?: D[XYZTRUVSW])?|D[XYZTRUVSW]))\b(?! ?, ?[A-Za-z]\b ?,)/g, (m, lead, run, at) => {
    const g = run.split(/ ?, ?| /);
    if (!g.every((x) => /^[A-Z]{1,3}$/.test(x) || /^[a-z]$/.test(x))) return m;
    const out = []; let nd = 0;
    for (let i = 0; i < g.length; i++) {
      if (/^d$/i.test(g[i]) && i + 1 < g.length && /^[xyztruvsw]$/i.test(g[i + 1])) { out.push('d' + g[i + 1].toLowerCase()); nd++; i++; }
      else if (/^D[XYZTRUVSW]$/.test(g[i]) && (nd || i === g.length - 1)) { out.push(g[i].toLowerCase()); nd++; } // "D, X, DY"
      else { if (nd) return m; out.push(...g[i].toLowerCase().split('')); }
    }
    if (nd < 2) return m; // one "d, x" can be a list of names ("the points a, b, c, d, x")
    const need = /\btriple integral\b/i.test(s.slice(0, at)) ? 3 : /\bdouble integral\b/i.test(s.slice(0, at)) ? 2 : 0;
    const k = out.length - nd;
    if (need === nd + 1 && k >= 2 && out[k - 1] === out[k - 2] && /^[xyztruvsw]$/.test(out[k - 1])) out.splice(k - 2, 2, 'd' + out[k - 1]); // "Z, Z" is what was heard for "d z"
    return ' ' + out.join(' ');
  });
}

// v1.16: a double integral whose two pairs of bounds are said one after the other,
// "the double integral from 1 to 2 for the first one and 2 to 3 for the second, of x y dx dy",
// is the iterated integral a teacher writes: first (outer) sign first. Said before the lexer so the
// rest of the grammar sees "the integral from 1 to 2 of the integral from 2 to 3 of ...".
function splitBounds(s) {
  if (!/\bdouble integral\b/i.test(s)) return s;
  const W = '(?!(?:for|on|in|as|and|then|from|to|of|the|first|second|inner|outer|inside|outside)\\b)[\\w.]+';
  const B = `((?:(?:negative|minus) )?${W}(?: ${W}){0,2}?)`;          // a bound: up to three words
  const R = `(?:from )?(?:or )?(?:${B} (?:to|through|2) ${B}|(\\d+)(?: ,)? (\\d+))`; // "1 to 2"; "1 2" when "to" was lost
  const Q1 = '(first|outer|outside)(?: one| zqwordone| integral| 1)?', Q2 = '(second|secant|inner|inside)(?: one| zqwordone| integral| 1)?';
  const HEAD = '\\b(?:the |a )?double integral(?: ,)?(?: (?:going|that goes|which goes|goes))?';
  const pair = (a, b, c, d) => `the integral from ${a} to ${b} of the integral from ${c} to ${d} of `;
  const done = (t) => t.replace(/ of the integral from ((?:(?! of ).)+) of\s*$/, ' the integral from $1').replace(/\s+/g, ' ').trim();
  const pick = (x, y) => (x !== undefined ? x : y);
  // bounds, then which integral they belong to
  let re = new RegExp(`${HEAD} ${R}(?: ,)? (?:for|on|in|as) (?:the )?(?:${Q1}|${Q2})(?: ,)?(?: and)?(?: then)? ${R}(?: ,)? (?:for|on|in|as) (?:the )?(?:${Q1}|${Q2})(?: ,)?(?: of)? ?`, 'i');
  s = s.replace(re, (m, a1, b1, a1n, b1n, f1, s1, a2, b2, a2n, b2n, f2, s2) => {
    if (!((f1 && s2) || (s1 && f2))) return m;
    const x = [pick(a1, a1n), pick(b1, b1n)], y = [pick(a2, a2n), pick(b2, b2n)];
    return f1 ? pair(x[0], x[1], y[0], y[1]) : pair(y[0], y[1], x[0], x[1]);
  });
  // which integral, then its bounds
  re = new RegExp(`${HEAD}(?: with)?(?: the)? ${Q1}(?: (?:going|goes|is|being))? ${R}(?: ,)?(?: and)?(?: then)?(?: the)? ${Q2}(?: (?:going|goes|is|being))? ${R}(?: ,)?(?: of)? ?`, 'i');
  s = s.replace(re, (m, f1, a1, b1, a1n, b1n, s2, a2, b2, a2n, b2n) => pair(pick(a1, a1n), pick(b1, b1n), pick(a2, a2n), pick(b2, b2n)));
  // "the double integral from 1 to 2 and from 2 to 3 of ..."
  re = new RegExp(`${HEAD} from ${B} to ${B}(?: ,)?(?: and(?: then)?(?: from)?| then(?: from)?| from) ${B} to ${B}(?: ,)?(?: of)? ?`, 'i');
  s = s.replace(re, (m, a, b, c, d) => pair(a, b, c, d));
  return done(s);
}

// v1.18: an integral said in any order. The reader collects the pieces wherever they are said
// (every range of integration, the variables, the integrand, the differentials) and puts them
// in the one order the rest of the grammar reads: "the integral from a to b of F dx".
// "integrate F dx where x goes from a to b", "the integral of F dx with bounds a and b",
// "lower limit a, upper limit b", "x between a and b", "with respect to x from a to b" ...
// For two ranges: a range that names its variable goes with that differential; "inner"/"outer"
// by name; otherwise the first range said is the first (outer) sign. Text that already has the
// standard order is returned untouched, and anything that does not fit cleanly is left alone.
const FRAME_RE = new Map(); let frameLast = ['', ''];
function frameIntegral(s0) {
  if (!/\b(integrals?|integrate[sd]?|integrating)\b/i.test(s0)) return s0;
  if (frameLast[0] === s0) return frameLast[1];
  const out = frameIntegral1(s0); frameLast = [s0, out]; return out;
}
function frameIntegral1(s00) {
  if (!/\b(from|between|limits?|bounds?|bottom|interval|starting)\b/i.test(s00)) return s00;
  // v1.53: "the 1st integral from 0 to one, the 2nd from 2 to 4": ordinals and a number word as the recognizer writes them
  let s0 = s00;
  if (/\b(?:1st|2nd|3rd)\b/i.test(s0) || /\bto (?:one|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(s0) || /[\w)] ?[.?!](?:\s|$)/.test(s0)) {
    // "... from 0 to one. The 2nd from 2 to 4": a full stop before the next limit, or after the last, is not part of a limit
    s0 = s0.replace(/([\w)]) ?[.?!](\s*)$/, '$1$2').replace(/([\w)]) ?\. (?=(?:and )?(?:the )?(?:1st|2nd|3rd|first|second|third|inner|outer|middle|inside|outside|last|innermost|outermost)(?: integral| one)?(?: (?:is|being|goes|going|runs))? from\b)/gi, '$1 , ').replace(/\b(1st|2nd|3rd)(?= (?:integral|one|from|limits?|bounds?|goes|going|is|being|runs)\b)/gi, (m) => ({ '1st': 'first', '2nd': 'second', '3rd': 'third' })[m.toLowerCase()])
      .replace(/\b(from (?:negative |minus )?[\w.]+ to )(one|two|three|four|five|six|seven|eight|nine|ten)\b(?! (?:hundred|thousand|of|point))/gi, (m, a, n) => a + ({ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 })[n.toLowerCase()]);
    const out = frameIntegral2(s0);
    return out === s0 ? s00 : out;
  }
  return frameIntegral2(s0);
}
function frameIntegral2(s0) {
  const STOP = 'of|and|to|the|a|an|where|with|for|as|while|then|from|between|is|are|on|at|in|up|lower|upper|limits?|bounds?|integrals?|integrate|integrating|goes|going|runs?|running|ranges?|ranging|we|first|second|third|middle|last|inner|outer|inside|outside|innermost|outermost|bottom|top|interval|starting|ending|taken|respect|equals|zqwordone|d[a-z]|d';
  const W = `(?!(?:${STOP})\\b)[\\w.]+`, NEG = '(?:(?:negative|minus) )?';
  const B = `(${NEG}${W}(?: ${W}){0,3}?)`;
  const ATOM = `(${NEG}(?:\\d[\\d.]*(?: pi)?|pi|infinity|[a-z]))`;
  const V = '([a-z]|theta|phi|rho)';
  const END = '(?= ,| of\\b| and\\b| then\\b| while\\b| where\\b| with\\b| for\\b| on\\b| in\\b| as\\b| d[a-z]\\b| d (?:theta|phi|rho)\\b| the\\b| we\\b| is\\b| *$)';
  const HI = `(?:${B}${END}|${ATOM}(?= |$))`;
  const LEAD = '((?: ,| where| as| with| while| and| for| over| then| when)*)';
  const GO = '( (?:goes|going|runs|running|ranges|ranging|varies|varying|is|being|go|run|range))?';
  const ROLE = '(first|outermost|outer|outside|second|secant|middle|third|last|innermost|inner|inside)';
  const AFTER = `(?: (?:for|on|in|as) (?:the )?${ROLE}(?: one| zqwordone| integral| 1)?)?`;
  const ranges = [], wrt = [];
  let w = ' ' + s0 + ' ';
  const take = (src, fn) => {
    let re = FRAME_RE.get(src); if (!re) { re = new RegExp(src, 'i'); FRAME_RE.set(src, re); }
    for (let guard = 0; guard < 4; guard++) {
      const m = re.exec(w); if (!m) break;
      const r = fn(m); if (!r) break;
      if (r.lo !== undefined) ranges.push({ ...r, at: m.index, before: w.slice(0, m.index) });
      w = w.slice(0, m.index) + ' \u0001' + ' '.repeat(Math.max(0, m[0].length - 3)) + ' ' + w.slice(m.index + m[0].length);
    }
  };
  const hi = (m, i) => (m[i] !== undefined ? m[i] : m[i + 1]);
  // "with respect to x from a to b", "with respect to x between a and b"
  take(`${LEAD} with respect to ${V}(?: first)?${GO} (?:from ${B} (?:up )?to|between ${B} and) ${HI}`, (m) => { wrt.push({ v: m[2], at: m.index }); return { v: m[2], lo: m[4] !== undefined ? m[4] : m[5], hi: hi(m, 6) }; });
  // "the inner integral goes from a to b", "the outside limits a to b", "first from a to b"
  take(`${LEAD} (?:the )?${ROLE}(?: integral| one| zqwordone)?(?: (limits?|bounds?))?${GO}( from)? ${B} (?:up )?to ${HI}`, (m) => ((m[3] || m[5]) ? { role: m[2], lo: m[6], hi: hi(m, 7) } : null));
  // "where x goes from a to b", ", x from a to b", "x between a and b"
  take(`${LEAD} ${V}${GO} from ${B} (?:up )?to ${HI}`, (m) => ((m[1] || m[3] || m[2].length > 1) ? { v: m[2], lo: m[4], hi: hi(m, 5) } : null));
  take(`${LEAD} ${V}(?: is| lies| being)? between ${B} and ${HI}`, (m) => ({ v: m[2], lo: m[3], hi: hi(m, 4) }));
  // "lower limit a and upper limit b", either order
  take(`${LEAD}(?: (?:a|the))? lower (?:limit|bound)(?: is| of| equals)? ${B}(?: ,)?(?: and)?(?: (?:an|the))? upper (?:limit|bound)(?: is| of| equals)? ${HI}`, (m) => ({ lo: m[2], hi: hi(m, 3) }));
  take(`${LEAD}(?: (?:an|the))? upper (?:limit|bound)(?: is| of| equals)? ${B}(?: ,)?(?: and)?(?: (?:a|the))? lower (?:limit|bound)(?: is| of| equals)? ${HI}`, (m) => ({ hi: m[2], lo: hi(m, 3) }));
  // "with bounds a and b", "limits a to b"
  take(`${LEAD}(?: the)? (?:bounds|limits)(?: of| are)? ${B} (?:and|to) ${HI}`, (m) => ({ lo: m[2], hi: hi(m, 3) }));
  // "a on the bottom and b on top"
  take(`${LEAD} ${B} on (?:the )?bottom(?: ,)?(?: and)? ${B} on (?:the )?top`, (m) => ({ lo: m[2], hi: m[3] }));
  // "over the interval from a to b", "on the interval a to b"
  take(`${LEAD} (?:on|over) the interval(?: from)? ${B} to ${HI}`, (m) => ({ lo: m[2], hi: hi(m, 3) }));
  // "starting at a and ending at b"
  take(`${LEAD} starting (?:at|from) ${B}(?: ,)? and (?:ending|stopping|going) (?:at|to) ${HI}`, (m) => ({ lo: m[2], hi: hi(m, 3) }));
  // "from a to b", "going from x equals a up to b", "taken from a to b", "from a to b for the first one"
  take(`${LEAD}( (?:going|taken|running|evaluated|goes|that goes))? from (?:${V} (?:equals|is) )?${B} (?:up )?to (?:${V} (?:equals|is) )?${HI}${AFTER}`, (m) => ({ v: m[3] || m[5], lo: m[4], hi: hi(m, 6), role: m[8], plain: !m[1] && !m[2] && !m[3] && !m[5] && !m[8] }));
  // "between a and b"
  take(`${LEAD} between ${B} and ${HI}`, (m) => ({ lo: m[2], hi: hi(m, 3) }));
  // v1.53: the same range said twice ("the second from 2 to 4 and the second from 2 to 4") counts once
  for (let i = ranges.length - 1; i > 0; i--) { const a = ranges[i], b = ranges[i - 1]; if (a.role && b.role && a.role.toLowerCase() === b.role.toLowerCase() && a.lo === b.lo && a.hi === b.hi) ranges.splice(i, 1); }
  if (!ranges.length || ranges.length > 3) return s0;
  // every range already in the standard place ("the integral from a to b of ..."): nothing to do
  if (ranges.every((r) => r.plain && /\bintegral\s*$/i.test(r.before.replace(/\u0001/g, ''))) && !(ranges.length === 3 && ranges.slice(1).every((r) => /\u0001\s*$/.test(r.before)))) return s0;
  // the order of integration, when it is said in words
  take(`${LEAD} with respect to ${V}(?: first)?`, (m) => { wrt.push({ v: m[2], at: m.index }); return {}; });
  ranges.sort((p, q) => p.at - q.at); wrt.sort((p, q) => p.at - q.at);
  const r = w.replace(/\u0001/g, ' ');
  const heads = r.match(/\b(integrals?|integrate[sd]?|integrating)\b/gi) || [];
  if (heads.length !== 1) return s0;
  const hm = /^(.*?)\b((?:the |a )?(?:definite |double |triple |iterated )?integral|integrat(?:es?|ing))\b(.*)$/i.exec(r);
  if (!hm) return s0;
  if (/triple/i.test(hm[2]) && ranges.length !== 3) return s0;
  let pre = hm[1], rest = hm[3];
  const DIFF = /\b(d[xyztruv]|d (?:theta|phi|rho))\b/gi; const diffs = []; let dm, first = -1, last = -1;
  while ((dm = DIFF.exec(rest))) { if (first < 0) first = dm.index; else if (rest.slice(last, dm.index).trim()) break; diffs.push(dm[1].replace(/^d ?/, '')); last = dm.index + dm[0].length; }
  let F = first >= 0 ? rest.slice(0, first) : rest; let post = first >= 0 ? rest.slice(last) : '';
  const vars = diffs.length ? diffs : wrt.map((x) => x.v);
  const junk = /^(?:\s*(?:,|of|and|then|where|with|as|while|we|taken|going)\b)+|(?:\s*(?:,|and|then|where|with|as|while|of)\s*)+$/gi;
  F = F.replace(/^\s*,?\s*of\b/i, ' ').replace(junk, ' ').replace(/\s+/g, ' ').trim();
  post = post.replace(/^(?:\s*(?:,|and|then|where|with|as|while)\b)+\s*$/i, '').replace(/\s+/g, ' ').trim();
  pre = pre.replace(/(?:\s*(?:,|and|then|where|with|as|while|for)\s*)+$/i, ' ').replace(/\s+/g, ' ').trim();
  if (!F || /\b(from|between|limits?|bounds?|integrals?|respect|interval|bottom|top)\b|,/i.test(F)) return s0;
  // the integrand must read as math from end to end: in running speech ("integrating from 1 to
  // infinity, so I need pi r squared dx") the pieces belong to different thoughts
  if (F.split(' ').length > 14 || lex(F, {}).some((t) => t.t === 'WORD')) return s0;
  if (vars.length < ranges.length) return s0;
  if (!vars.length && !ranges.every((x) => /\d|\bpi\b|\binfinity\b/.test(x.lo + ' ' + x.hi))) return s0;
  const dtext = vars.map((v) => (v.length > 1 ? 'd ' + v : 'd' + v)).join(' ');
  let out;
  if (ranges.length === 1) out = `the integral from ${ranges[0].lo} to ${ranges[0].hi} of ${F} ${dtext}`;
  else if (ranges.length === 3) {
    // v1.53: three ranges for a triple integral. Signs are written outer first and differentials inner first:
    // a range that names its variable goes with that differential; "first / second / third" (or outer /
    // middle / inner) are the signs as written, left to right; otherwise the order said.
    if (vars.length !== 3) return s0;
    const lc = (x) => String(x || '').toLowerCase();
    const slot = (x) => { const k = lc(x.role); return /^(first|outer|outside|outermost)$/.test(k) ? 0 : /^(second|secant|middle)$/.test(k) ? 1 : /^(third|last|inner|inside|innermost)$/.test(k) ? 2 : -1; };
    let order;
    if (ranges.every((x) => x.v) && new Set(ranges.map((x) => lc(x.v))).size === 3 && ranges.every((x) => vars.map(lc).includes(lc(x.v)))) order = [2, 1, 0].map((i) => ranges.find((x) => lc(x.v) === lc(vars[i])));
    else if (ranges.every((x) => slot(x) >= 0) && new Set(ranges.map(slot)).size === 3) order = [0, 1, 2].map((i) => ranges.find((x) => slot(x) === i));
    else if (ranges.every((x) => !x.v && !x.role)) order = ranges;
    else return s0;
    out = `${order.map((x) => `the integral from ${x.lo} to ${x.hi} of`).join(' ')} ${F} ${dtext}`;
  } else {
    if (vars.length !== 2) return s0;
    const isInner = (x) => /^(second|secant|inner|inside)$/i.test(x.role || ''), isOuter = (x) => /^(first|outer|outside)$/i.test(x.role || '');
    let [a, b] = ranges, inner, outer;
    const lc = (x) => String(x || '').toLowerCase();
    if (lc(a.v) === lc(vars[0]) || lc(b.v) === lc(vars[1])) { inner = a; outer = b; }
    else if (lc(b.v) === lc(vars[0]) || lc(a.v) === lc(vars[1])) { inner = b; outer = a; }
    else if (isInner(a) || isOuter(b)) { inner = a; outer = b; }
    else if (isInner(b) || isOuter(a)) { inner = b; outer = a; }
    else { outer = a; inner = b; }
    out = `the integral from ${outer.lo} to ${outer.hi} of the integral from ${inner.lo} to ${inner.hi} of ${F} ${dtext}`;
  }
  return [pre, out, post].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

// v1.19: sums, limits, derivatives and partial derivatives said in any order: the same idea as
// frameIntegral. The reader finds the operator, the piece that goes under or beside it (the index
// range of a sum, what the variable of a limit approaches, the variable of a derivative) wherever
// it is said, takes what is left as the body, and writes the one order the rest of the grammar
// reads. Text already in a standard order is returned untouched; when the sentence is not cleanly
// one operator with a body that is math from end to end, the text is left alone.
const FRAME_OPS = (() => {
  const STOP = 'of|and|to|the|a|an|where|with|for|as|while|when|then|from|between|is|are|on|at|in|up|lower|upper|limits?|bounds?|goes|going|go|runs?|running|ranges?|ranging|we|bottom|top|starting|ending|starts|ends|through|equals|over|by|letting|let|taken|respect|zqwordone';
  const W = `(?!(?:${STOP})\\b)[\\w.]+`, NEG = '(?:(?:negative|minus) )?';
  const B = `(${NEG}${W}(?: ${W}){0,3}?)`;
  const ATOM = `(${NEG}(?:\\d[\\d.]*(?: pi)?|pi|infinity|[a-z]))`;
  const V = '([a-z])(?![\\w])';
  const VL = '((?:delta )?[a-z]|theta|phi)(?![\\w])'; // what a limit variable can be
  const END = '(?= ,| of\\b| and\\b| then\\b| while\\b| where\\b| with\\b| for\\b| on\\b| in\\b| as\\b| the\\b| we\\b| is\\b| equals\\b| *$)';
  const HI = `(?:${B}${END}|${ATOM}(?= |$))`;
  const LEAD = '((?: ,| where| as| with| while| and| for| over| then| when)*)';
  const GO = '( (?:goes|going|runs|running|ranges|ranging|varies|varying|go|run|range))?';
  const hi = (m, i) => (m[i] !== undefined ? m[i] : m[i + 1]);
  const WRT = [
    [`(?: ,)?(?: taken)? with respect to ${V}(?: ,)?`, (m) => ({ v: m[1] })],
    [` in the ${V} direction`, (m) => ({ v: m[1] })],
    [` in (?:the variable )?${V}(?= of\\b| ,| is\\b| equals\\b| and\\b| we\\b| so\\b| which\\b| then\\b| *$)`, (m) => ({ v: m[1] })],
  ];
  return {
    partial: {
      trigger: /\bpartial/i,
      standard: [/\bpartial derivative of .+ with respect to [a-z]\b/i],
      pre: (s) => s.replace(/\bdifferentiat(?:e|ing) (.+?) partially\b/i, 'the partial derivative of $1')
        .replace(/\b(?:the )?([b-hj-z]) partial derivative\b/i, 'the partial derivative with respect to $1')
        .replace(/\bpartial (?:by|over) partial ([a-z])\b(?= of\b)/i, 'the partial derivative with respect to $1')
        .replace(/\bpartial d ?([a-z])\b(?= of\b)/i, 'the partial derivative with respect to $1'),
      head: '(?:the |a )?partial(?: derivative)?', heads: /\bpartial\b/gi,
      pieces: [...WRT, [` holding (?:everything|all variables|all else|everything else|all the others|the others) (?:but|except) ${V} (?:fixed|constant)`, (m) => ({ v: m[1] })]],
      build: (F, p) => `the partial derivative of ${F} with respect to ${p.v.toLowerCase()}`,
    },
    deriv: {
      trigger: /\b(derivative|differentiat(?:e|ing)|d (?:by|over) d ?[a-z]|d d ?[a-z] of [a-z]\b)/i,
      standard: [/\bderivative of .+ with respect to [a-z]\b/i],
      pre: (s) => s.replace(/\b(?:the )?([b-hj-z]) derivative\b(?= of\b)/i, 'the derivative with respect to $1')
        .replace(/\bd (?:by |over )?d ?([a-z]) of ([a-z])(?= ,| is\b| equals\b| *$)/i, 'the derivative of $2 with respect to $1'),
      // v1.50: the order is part of the head ("the second derivative with respect to x of sine x")
      head: '(?:the |a )?(?:(?:second|third|fourth|fifth) )?derivative|differentiat(?:e|ing)', heads: /\b(derivatives?|differentiat\w+)\b/gi,
      pieces: WRT,
      build: (F, p, h) => `the ${(/\b(second|third|fourth|fifth)\b/i.exec(h || '') || ['', ''])[1].toLowerCase()} derivative of ${F} with respect to ${p.v.toLowerCase()}`.replace('the  ', 'the '),
    },
    limit: {
      trigger: /\blimit\b/i,
      standard: [/\blimit as (?:delta )?[a-z]+ (?:approaches|goes to) .+? of\b/i, /\blimit of .+ as (?:delta )?[a-z]+ (?:approaches|goes to) /i, /\blimit [a-z] to .+? of\b/i],
      head: '(?:the |a )?limit', heads: /\blimits?\b/gi,
      pieces: [[`((?: ,| where| as| with| while| and| when| letting| let)+) ${VL} (?:approach(?:es|ing)?|go(?:es|ing)? to|tend(?:s|ing)? (?:to|towards?)|head(?:s|ing)? (?:to|towards?)|gets? (?:arbitrarily |very |really |ever )?(?:close|closer and closer|closer) to) ${HI}`, (m) => (/[a-z]/i.test(m[1]) ? { v: m[2], hi: hi(m, 3) } : null)]],
      build: (F, p) => `the limit as ${p.v.toLowerCase()} approaches ${p.hi} of ${F}`,
    },
    sum: {
      trigger: /\b(sum|summation|sigma|summing|add(?:ing)? up)\b/i,
      standard: [/\b(?:sum|summation) from [a-z] (?:equals|is) .+? to .+? of\b/i, /\b(?:sum|summation) of .+ from [a-z] (?:equals|is) .+? to /i],
      head: '(?:the |a )?(?:summation|sum)|sigma|summing|add(?:ing)? up', not: /\bdirect sum\b/i, heads: /\b(sums?|summation|sigma|summing|add(?:ing)? up)\b/gi,
      pieces: [
        [`${LEAD}(?: (?:a|the))? lower (?:limit|bound) ${V} (?:equals|is) ${B}(?: ,)?(?: and)?(?: (?:an|the))? upper (?:limit|bound)(?: of| is| equals)? ${HI}`, (m) => ({ v: m[2], lo: m[3], hi: hi(m, 4) })],
        [`${LEAD} ${V} (?:equals|is) ${B} on (?:the )?bottom(?: ,)?(?: and)? ${B} on (?:the )?top`, (m) => ({ v: m[2], lo: m[3], hi: m[4] })],
        [`${LEAD} starting (?:at|from|with) ${V} (?:equals|is) ${B}(?: ,)?(?: and)? (?:going|ending|running|stopping)(?: up)? (?:to|at) ${HI}`, (m) => ({ v: m[2], lo: m[3], hi: hi(m, 4) })],
        [`${LEAD} ${V} starts (?:at|from) ${B}(?: ,)?(?: and)? (?:ends|stops|goes)(?: up)? (?:at|to) ${HI}`, (m) => ({ v: m[2], lo: m[3], hi: hi(m, 4) })],
        [`${LEAD} ${V}${GO} from ${B} (?:up to|to|through) ${HI}`, (m) => ((m[1] || m[3]) ? { v: m[2], lo: m[4], hi: hi(m, 5) } : null)],
        [`(?<=\\b(?:sum|summation|sigma)) ${V} from ${B} (?:up to|to|through) ${HI}`, (m) => ({ v: m[1], lo: m[2], hi: hi(m, 3) })], // v1.24: "the sum n from 0 to infinity ..."
        [`${LEAD} ${V} between ${B} and ${HI}`, (m) => (m[1] ? { v: m[2], lo: m[3], hi: hi(m, 4) } : null)],
        [`${LEAD}(?: from)? ${V} (?:equals|is) ${B} (?:up to|to|through) ${HI}`, (m) => ({ v: m[2], lo: m[3], hi: hi(m, 4) })],
      ],
      build: (F, p) => `the sum from ${p.v.toLowerCase()} equals ${p.lo} to ${p.hi} of ${p.v.toLowerCase() === 'i' ? F.replace(/\bI\b/g, 'i') : F}`,
    },
  };
})();
function frameOperator(s0) {
  if (!/\b(sum|summation|sigma|summing|add(?:ing)? up|limit|derivative|differentiat\w+|partial\w*|d (?:by|over|d) ?d?[a-z])\b/i.test(s0)) return s0;
  if (frameOpLast[0] === s0) return frameOpLast[1];
  let out = s0;
  for (const key of ['partial', 'deriv', 'limit', 'sum']) {
    const K = FRAME_OPS[key];
    if (!K.trigger.test(s0)) continue;
    const r = frameOne(s0, K);
    if (r !== s0) { out = r; break; }
    if (key === 'partial') break; // a partial derivative is never read as an ordinary one
  }
  frameOpLast = [s0, out];
  return out;
}
let frameOpLast = ['', ''];
function frameOne(s0, K) {
  const s = K.pre ? K.pre(s0) : s0;
  if (K.standard.some((re) => re.test(s))) return s === s0 ? s0 : s; // a head reworded into the standard order is enough
  if ((s.match(K.heads) || []).length !== 1 || (K.not && K.not.test(s))) return s0;
  let w = ' ' + s + ' ', piece = null;
  for (const [src, fn] of K.pieces) {
    let re = FRAME_RE.get(src); if (!re) { re = new RegExp(src, 'i'); FRAME_RE.set(src, re); }
    const m = re.exec(w); if (!m) continue;
    const r = fn(m); if (!r) continue;
    piece = r; w = w.slice(0, m.index) + ' \u0001 ' + w.slice(m.index + m[0].length); break;
  }
  if (!piece) return s0;
  const hm = new RegExp(`^(.*?)(?:^| )(${K.head})(?= |$)(.*)$`, 'i').exec(w);
  if (!hm) return s0;
  // v1.42: "for k equal 1 to 7 and here the index is ... and I know that they sum to 1": a verb ("they sum to 1") is not the operator,
  // and a range said a whole clause earlier belongs to its own clause (the words in between would vanish)
  if (/\b(?:they|we|you|i|it|that|which|these|those|will|would|should|must|can|to|all|both) *$/i.test(hm[1]) && /^(?:sum|sums|add up|adds up)$/i.test(hm[2]) && /^ *(?:to|up)\b/i.test(hm[3])) return s0;
  { const gap = hm[1].indexOf('\u0001'); if (gap >= 0 && hm[1].slice(gap + 1).trim().split(/\s+/).filter(Boolean).length > 6) return s0; }
  const GLUE = '(?:,|of|and|then|where|with|as|while|when)';
  const strip = (t) => t.replace(new RegExp(`^(?:\\s*${GLUE}\\b)+`, 'i'), ' ').replace(/^\s*,/, ' ').replace(/\s+/g, ' ').trim();
  const mathOnly = (t) => !!t && /[a-z0-9]/i.test(t) && t.split(' ').length <= 14 && !lex(t, {}).some((x) => x.t === 'WORD' || x.t === 'FILLER');
  let pre = hm[1].replace(/\u0001/g, ' ').replace(new RegExp(`(?:\\s*${GLUE})+\\s*$`, 'i'), ' ').replace(/\s+/g, ' ').trim();
  const rest = hm[3]; const cut = rest.indexOf('\u0001');
  const before = strip(cut >= 0 ? rest.slice(0, cut) : '').replace(new RegExp(`(?:\\s*${GLUE})+\\s*$`, 'i'), '').trim();
  const after = strip(cut >= 0 ? rest.slice(cut + 1) : rest);
  if ([piece.lo, piece.hi].some((b) => b !== undefined && !mathOnly(b))) return s0; // "v is isomorphic to ..." is not a range
  let F, post;
  if (before) { if (!mathOnly(before) || /\b(is|are|equals|gives)\b/i.test(before)) return s0; F = before; post = after; }
  else {
    // the body runs to the end, to a comma, to "is"/"equals", or to the start of the next clause, and
    // must be math from end to end; a body that only fits when cut somewhere else is not trusted
    const words = after.split(' ').filter(Boolean);
    let n = words.findIndex((x) => /^(,|is|are|equals|gives|and|we|so|which|then|that|because|but|when|if|where)$/i.test(x)); if (n < 0) n = words.length;
    F = words.slice(0, n).join(' '); post = words.slice(n).join(' ');
    // v1.24: "... x to the n over n factorial right": up to four closing words of plain talk at the very end are not the body
    if (!mathOnly(F) && n === words.length) for (let c = 1; c <= 4 && c < n; c++) {
      const tail = words.slice(n - c);
      if (lex(tail.join(' '), {}).every((x) => x.t === 'WORD' || x.t === 'FILLER') && mathOnly(words.slice(0, n - c).join(' '))) { F = words.slice(0, n - c).join(' '); post = tail.join(' '); break; }
    }
    if (!mathOnly(F)) return s0;
  }
  return [pre, K.build(F, piece, hm[2]), post].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

// the reader's patterns are compiled on first use (tens of ms); do it at load, not on the first integral of a lecture
try { frameIntegral1('the integral of x dx where x goes from 0 to 1'); for (const t of ['the sum of x where i goes from 1 to n', 'the limit of x when x tends to 0', 'differentiate x in the variable x', 'take the partial of x in the x direction']) frameOperator(t); } catch (e) { /* never block loading */ }

// Split fused tokens like "5y", "2xy", "x1", "dx", "xy" into parts.
function splitWord(w, opts) {
  const lower = w.toLowerCase();
  if (/^\d+(\.\d+)?$/.test(w)) return [w];
  let m;
  if ((m = /^(\d+(?:\.\d+)?)(st|nd|rd|th)(s?)$/i.exec(w))) return [m[1] + m[2].toLowerCase() + m[3]];
  if ((m = /^(\d+(?:\.\d+)?)([a-z]+)$/i.exec(w))) return [m[1], ...splitWord(m[2], opts)];
  if ((m = /^(\d+(?:\.\d+)?)([a-z]+\d+)$/i.exec(w))) return [m[1], ...splitWord(m[2], opts)];
  if (on(opts, 'R1') && (m = /^([a-z])(\d+)$/i.exec(w))) return [m[1], 'sub', m[2]];
  if ((m = /^([a-z]+)(\d+)$/i.exec(w)) && m[1].length <= 3 && !ENGLISH.has(m[1].toLowerCase())) return [...splitWord(m[1], opts), m[2]];
  if (!on(opts, 'R1')) return [w];
  if (/^[a-z]+$/i.test(w) && w.length >= 2 && w.length <= 3 && !isKnownWord(lower)) {
    // "dx", "dtheta" stay as differentials; "xy", "ax", "abc" split into letters
    if (/^d[a-z]$/i.test(w)) return [w];
    // v1.22 (R25): "tds", "nds", "mdx plus ndy": a letter fused with its differential
    if (on(opts, 'R25') && /^[a-ce-z]d[xyzstruv]$/i.test(w)) return [w[0], w.slice(1)];
    return w.split('');
  }
  if (/^d(theta|phi|tau|rho|mu|nu|lambda|sigma|omega|psi|xi|alpha|beta|gamma)$/i.test(w)) return ['d', w.slice(1)];
  return [w];
}

// nouns that teachers write as words inside a fraction ("rise over run")
const MATH_NOUNS = new Set(('rise run opposite adjacent hypotenuse new old original distance time speed rate mass volume density force area change part whole total '
  + 'height width base radius diameter circumference work voltage current resistance perimeter output input').split(' '));
const PRONOUN_VERB = /^(will|will be|would|can|could|should|get|got|have|had|need|want|are|were|see|know|did|do|might|must|just|guys|all)\b/i;
const ARTICLE_NOUN = /^(variable|number|constant|fraction|negative|positive|coefficient|letter|decimal|term|factor|scalar|multiple|digit|power|quantity|certain|different|bigger|smaller|larger|common|whole|mixed|real|complex|rational)$/i;
function isMathNoun(t) { return !!t && t.t === 'WORD' && MATH_NOUNS.has(String(t.src || '').toLowerCase()); }

// chemistry words of 2-3 letters that are never letter products ("an ion", "Le Chatelier", "mol")
const CHEM_SHORT = new Set(['ion', 'le', 'mol', 'gas']);
function isKnownWord(w) {
  return ENGLISH.has(w) || CHEM_SHORT.has(w) || FILLER.has(w) || w in NUM_WORDS || w in SCALE_WORDS || w in ORDINALS || w in FRACTION_DEN
    || w in FUNCS || GREEK.includes(w) || w in GREEK_ALIAS || PHRASE_MAP.has(w) || ['pi', 'nth', 'th', 'th.', 'pie'].includes(w) || /^[a-z]th$/.test(w);
}

/* ----------------------------------------------------------------------- */
/* Step 2. Lexer: words -> tokens                                           */
/* ----------------------------------------------------------------------- */

function on(opts, rule) { return !(opts && opts.disable && opts.disable.includes(rule)); }

function lex(text, opts) {
  const cleaned = cleanText(text);
  const raw = cleaned.split(' ').filter(Boolean);
  // keep original casing for single letters, then split fused words
  const words = [];
  raw.forEach((w, idx) => {
    for (const p of splitWord(w, opts)) words.push({ w: p, lower: p.toLowerCase(), first: idx === 0 });
  });

  const toks = [];
  let i = 0;
  while (i < words.length) {
    const lw = words[i].lower;

    // numbers (R5)
    if (on(opts, 'R5')) {
      const n = readNumber(words, i);
      if (n) {
        i = n.next;
        // fractions: "one half", "three fourths", "a half"
        const nx = words[i] && words[i].lower;
        if (nx && nx in FRACTION_DEN && !(nx === 'second') && n.value !== undefined && /^\d+$/.test(n.value) && !n.decimal) {
          toks.push({ t: 'FRAC', num: n.value, den: String(FRACTION_DEN[nx]), src: n.src + ' ' + nx });
          i++; continue;
        }
        // ASR writes "one third" as "1 3rd" and "two thirds" as "2 3rds"
        const om = nx && /^(\d+)(st|nd|rd|th)s?$/.exec(nx);
        if (om && on(opts, 'R19') && /^\d+$/.test(n.value) && om[1] !== '1') { toks.push({ t: 'FRAC', num: n.value, den: om[1], src: n.src + ' ' + nx }); i++; continue; }
        // "3 by 3", "2 by 3 matrix": a size, not a fraction
        if (nx === 'by' && on(opts, 'R22') && words[i + 1] && /^\d+$/.test(words[i + 1].lower) && /^\d+$/.test(n.value)
          && (n.value === words[i + 1].lower || (words[i + 2] && /^(matrix|matrices|identity|system|grid|array|determinant|block|submatrix|minor|table)$/.test(words[i + 2].lower)))) {
          toks.push({ t: 'NUM', v: n.value, src: n.src }); toks.push({ t: 'OP', v: '\\times', src: 'by', dim: true }); i++; continue;
        }
        if (nx === 'by' && on(opts, 'R19') && words[i + 1] && /^\d+$/.test(words[i + 1].lower) && /^\d+$/.test(n.value)) {
          toks.push({ t: 'FRAC', num: n.value, den: words[i + 1].lower, src: n.src + ' by ' + words[i + 1].w }); i += 2; continue;
        }
        toks.push({ t: 'NUM', v: n.value, src: n.src });
        continue;
      }
      if ((lw === 'a' || lw === 'one') && words[i + 1] && ['half', 'third', 'quarter', 'fourth'].includes(words[i + 1].lower)
        && !(words[i - 1] && ['to', 'the'].includes(words[i - 1].lower) && words[i + 1].lower !== 'half')) {
        toks.push({ t: 'FRAC', num: '1', den: String(FRACTION_DEN[words[i + 1].lower]), src: lw + ' ' + words[i + 1].lower });
        i += 2; continue;
      }
      if (lw === 'a' && words[i + 1] && /^(\d+)(rd|th)s?$/.test(words[i + 1].lower)) { toks.push({ t: 'FRAC', num: '1', den: /^\d+/.exec(words[i + 1].lower)[0], src: 'a ' + words[i + 1].w }); i += 2; continue; }
      if (lw === 'half' && !(words[i - 1] && /^(a|one)$/.test(words[i - 1].lower))) { toks.push({ t: 'FRAC', num: '1', den: '2', src: 'half', weak: true }); i++; continue; }
    } else if (/^\d+(\.\d+)?$/.test(lw)) { toks.push({ t: 'NUM', v: lw, src: lw }); i++; continue; }

    if (/^fracq\d+q\d+$/.test(lw)) { const [a, b] = lw.slice(5).split('q'); toks.push({ t: 'FRAC', num: a, den: b, src: a + '/' + b }); i++; continue; }
    // ordinals
    if (lw in ORDINALS) { toks.push({ t: 'ORD', v: String(ORDINALS[lw]), src: lw }); i++; continue; }
    if (/^[a-z]th$/.test(lw)) { toks.push({ t: 'ORD', v: lw[0], src: lw }); i++; continue; }
    if (/^\d+(st|nd|rd|th)$/.test(lw)) { toks.push({ t: 'ORD', v: lw.replace(/\D+$/, ''), src: lw }); i++; continue; }

    // capital / big letters
    if ((lw === 'capital' || lw === 'big' || lw === 'uppercase' || lw === 'upper') && words[i + 1]) {
      const nx = words[i + 1].lower;
      if (/^[a-z]$/.test(nx)) { toks.push({ t: 'VAR', v: nx.toUpperCase(), src: lw + ' ' + nx, letter: true, capital: true }); i += 2; continue; }
      const g = GREEK_ALIAS[nx] || nx;
      if (GREEK.includes(g)) { toks.push({ t: 'VAR', v: GREEK_CAP_OK.has(g) ? '\\' + g[0].toUpperCase() + g.slice(1) : g[0].toUpperCase(), src: lw + ' ' + nx }); i += 2; continue; }
    }

    // phrases (longest first)
    let matched = false;
    for (let L = Math.min(MAX_PHRASE, words.length - i); L >= 1; L--) {
      const p = words.slice(i, i + L).map(x => x.lower).join(' ');
      const tok = PHRASE_MAP.get(p);
      if (tok) {
        if (!ruleAllowsPhrase(tok, opts)) continue;
        if (tok.t === 'SIDE' && !(toks.length && ['NUM', 'VAR'].includes(toks[toks.length - 1].t))) continue;
        toks.push({ ...tok, src: words.slice(i, i + L).map(x => x.w).join(' ') });
        i += L; matched = true; break;
      }
    }
    if (matched) continue;

    const w = words[i].w;
    // greek (R12)
    const g = GREEK_ALIAS[lw] || lw;
    if (GREEK.includes(g) && on(opts, 'R12')) {
      // "delta x" is a change in x
      const kron = g === 'delta' && words[i + 1] && words[i + 2] && /^[ijk]$/.test(words[i + 1].lower) && /^[ijk]$/.test(words[i + 2].lower);
      if (!kron && g === 'delta' && words[i + 1] && /^[a-z]$/.test(words[i + 1].lower) || g === 'delta' && words[i + 1] && words[i + 1].lower === 'theta') { toks.push({ t: 'VAR', v: '\\Delta', src: w }); i++; continue; }
      toks.push({ t: 'VAR', v: g === 'pi' ? '\\pi' : '\\' + g, src: w, greek: true }); i++; continue;
    }
    if (lw === 'pie' && on(opts, 'R12')) { toks.push({ t: 'VAR', v: '\\pi', src: w }); i++; continue; }
    if (lw === 'sign' && on(opts, 'R19') && words[i + 1] && (GREEK.includes(words[i + 1].lower) || /^[a-z]$/.test(words[i + 1].lower) || words[i + 1].lower === 'of' || /^\d/.test(words[i + 1].lower) || words[i + 1].lower === 'squared')) {
      toks.push({ t: 'FUNC', v: '\\sin', src: w }); i++; continue;
    }
    // functions (R8)
    if (lw in FUNCS && FUNCS[lw] && on(opts, 'R8')) { toks.push({ t: 'FUNC', v: FUNCS[lw], src: w }); i++; continue; }
    // differentials: "dx", "d theta" (R10)
    if (/^d[a-z]$/.test(lw) && !ENGLISH.has(lw) && on(opts, 'R10')) { toks.push({ t: 'DIFF', v: lw[1], src: w }); i++; continue; }
    if (lw === 'd' && words[i + 1] && on(opts, 'R10')) {
      const nx = GREEK_ALIAS[words[i + 1].lower] || words[i + 1].lower;
      if (GREEK.includes(nx) && nx !== 'pi') { toks.push({ t: 'DIFF', v: '\\' + nx, src: 'd ' + words[i + 1].w }); i += 2; continue; }
      const intBefore = words.slice(0, i).some(x => /^(integral|integrate|integrating|antiderivative)/.test(x.lower));
      // "d y d x equals 2 x"
      if (/^[a-z]$/.test(nx) && nx !== 'd' && ((words[i + 2] && words[i + 2].lower === 'd' && words[i + 3] && (/^[a-z]$/.test(words[i + 3].lower) || (GREEK.includes(GREEK_ALIAS[words[i + 3].lower] || words[i + 3].lower) && words[i + 3].lower !== 'pi'))) || (toks.length && toks[toks.length - 1].t === 'DIFF' && /^d /i.test(toks[toks.length - 1].src || '')))) {
        toks.push({ t: 'DIFF', v: nx, src: 'd ' + words[i + 1].w }); i += 2; continue;
      }
      const endish = !words[i + 2] || ['equals', 'is', 'from', 'plus', 'minus', ',', '.', 'and', 'which', 'equal'].includes(words[i + 2].lower)
        // "... the integral over c d s now what is this": the sentence goes on in plain words (v1.28)
        || (on(opts, 'R28') && /^(now|so|okay|ok|right|then|well|but|because|where|what|here|we|you|it|that|this|with|when|if|all|just|again|alright)$/.test(words[i + 2].lower));
      if (/^[a-z]$/.test(nx) && (intBefore && endish || words[i + 2] && !['over', 'by'].includes(words[i + 2].lower) && (words[i - 1] && ['over', 'by'].includes(words[i - 1].lower) || /^d[a-z]$/.test(words[i + 2].lower)))) {
        toks.push({ t: 'DIFF', v: nx, src: 'd ' + words[i + 1].w }); i += 2; continue;
      }
    }
    // single letters
    if (/^[a-z]$/i.test(w)) {
      // R13: letters are lowercase unless the speaker says "capital" (speech has no case, and
      // speech recognition capitalizes at random). options.keepCase keeps the recognizer's capitals.
      const keepCase = opts && opts.keepCase === true && !words[i].first && w === w.toUpperCase();
      toks.push({ t: 'VAR', v: keepCase ? w : w.toLowerCase(), src: w, letter: true });
      i++; continue;
    }
    if (/^[,.;:!?]+$/.test(w)) { toks.push({ t: 'COMMA', src: w }); i++; continue; }
    if (FILLER.has(lw)) { toks.push({ t: 'FILLER', src: w }); i++; continue; }
    toks.push({ t: 'WORD', src: w });
    i++;
  }
  return postLex(toks, opts);
}

function ruleAllowsPhrase(tok, opts) {
  const map = { REL: 'R9', OP: 'R4', OVER: 'R4', ALLOVER: 'R4', POW: 'R4', POWEND: 'R4', POST: 'R7', DOT: 'R7', SUB: 'R7',
    QTY: 'R2', LPAR: 'R2', RPAR: 'R2', PAREN: 'R2', ABS: 'R2', NORM: 'R2', SQRT: 'R4', INT: 'R10', BIGOP: 'R11', LIM: 'R11',
    DERIV: 'R10', PDERIV: 'R10', PARTIAL: 'R10', PREFIX: 'R12', FUNC: 'R8', LOGBASE: 'R8', ETHE: 'R4', PLUSC: 'R12', ELLIPSIS: 'R12',
    DOTPROD: 'R4', INNER: 'R4', POS: 'R4', ALLPOST: 'R2', ANGLE: 'R25' };
  const r = map[tok.t];
  return !r || on(opts, r);
}

function readNumber(words, i) {
  const w0 = words[i].lower;
  if (/^\d{1,3}$/.test(w0) && words[i + 1] && words[i + 1].lower in SCALE_WORDS) {
    // "1 thousand 24", "1 thousand 2 hundred", "3 hundred": digits with spoken scale words
    let total = 0, cur = 0, j = i;
    while (j < words.length) {
      const w = words[j].lower;
      if (/^\d{1,3}$/.test(w) && cur === 0) { cur = +w; j++; }
      else if (w in NUM_WORDS && cur === 0) { cur = NUM_WORDS[w]; j++; }
      else if (w in SCALE_WORDS && cur !== 0) { const sc = SCALE_WORDS[w]; if (sc === 100) { if (words[j + 1] && (/^\d{1,2}$/.test(words[j + 1].lower)) && !(words[j + 2] && words[j + 2].lower in SCALE_WORDS)) { cur = cur * 100 + +words[j + 1].lower; j += 2; total += cur; cur = 0; break; } cur *= 100; total += cur; cur = 0; j++; } else { total += cur * sc; cur = 0; j++; } }
      else break;
    }
    total += cur;
    return { value: String(total), next: j, src: words.slice(i, j).map(x => x.w).join(' ') };
  }
  if (/^\d+(\.\d+)?$/.test(w0)) {
    // "2 point 5"
    if (words[i + 1] && words[i + 1].lower === 'point' && words[i + 2] && (/^\d+$/.test(words[i + 2].lower) || words[i + 2].lower in NUM_WORDS)) {
      let j = i + 2; let dec = '';
      while (words[j] && (/^\d+$/.test(words[j].lower) || (words[j].lower in NUM_WORDS && NUM_WORDS[words[j].lower] < 10))) { dec += /^\d+$/.test(words[j].lower) ? words[j].lower : NUM_WORDS[words[j].lower]; j++; }
      return { value: w0 + '.' + dec, next: j, decimal: true, src: words.slice(i, j).map(x => x.w).join(' ') };
    }
    return { value: w0, next: i + 1, src: words[i].w };
  }
  if (!(w0 in NUM_WORDS) && !(w0 === 'a' && words[i + 1] && words[i + 1].lower in SCALE_WORDS)) {
    if (w0 === 'point' && words[i + 1] && (words[i + 1].lower in NUM_WORDS || /^\d+$/.test(words[i + 1].lower)) && !(words[i - 1] && words[i - 1].lower === 'the')) {
      // "point five" -> 0.5
      let j = i + 1; let dec = '';
      while (words[j] && (/^\d$/.test(words[j].lower) || (words[j].lower in NUM_WORDS && NUM_WORDS[words[j].lower] < 10))) { dec += /^\d$/.test(words[j].lower) ? words[j].lower : NUM_WORDS[words[j].lower]; j++; }
      if (dec) return { value: '0.' + dec, next: j, decimal: true, src: words.slice(i, j).map(x => x.w).join(' ') };
    }
    return null;
  }
  let total = 0, cur = 0, j = i, any = false, lastSmall = -1;
  while (j < words.length) {
    const w = words[j].lower;
    if (w in NUM_WORDS) {
      const v = NUM_WORDS[w];
      // "one two" is two numbers, "twenty five" is one
      if (any && cur !== 0 && !(cur % 100 >= 20 && cur % 10 === 0 && v < 10) && !(lastSmall === -2)) break;
      if (any && cur === 0 && total === 0) break;
      cur += v; any = true; lastSmall = v; j++;
    } else if (w in SCALE_WORDS && (any || w0 === 'a')) {
      if (!any) cur = 1;
      const s = SCALE_WORDS[w];
      if (s === 100) { cur *= 100; lastSmall = -2; } else { total += cur * s; cur = 0; lastSmall = -2; }
      any = true; j++;
    } else if (w === 'and' && any && lastSmall === -2 && words[j + 1] && words[j + 1].lower in NUM_WORDS) { j++; }
    else break;
  }
  if (!any) return null;
  let value = String(total + cur);
  // decimals: "two point eight six"
  if (words[j] && words[j].lower === 'point' && words[j + 1] && (words[j + 1].lower in NUM_WORDS || /^\d+$/.test(words[j + 1].lower))) {
    let k = j + 1; let dec = '';
    while (words[k] && ((words[k].lower in NUM_WORDS && NUM_WORDS[words[k].lower] < 10) || /^\d+$/.test(words[k].lower))) {
      dec += /^\d+$/.test(words[k].lower) ? words[k].lower : NUM_WORDS[words[k].lower]; k++;
    }
    value += '.' + dec; j = k;
    return { value, next: j, decimal: true, src: words.slice(i, j).map(x => x.w).join(' ') };
  }
  return { value, next: j, src: words.slice(i, j).map(x => x.w).join(' ') };
}

/* v1.52: two statements said back to back with no "and" ("x times x is x squared x times minus 2 is minus 2 x",
   "f of 1 equals 3 f of 2 equals 5"): the second one starts where the opening of the first is said again, or where
   the result just given is said again as the start of the next line ("x plus x is 2 x 2 x plus x is 3 x"). */
function runTogether(toks) {
  const same = (a, b) => !!a && !!b && a.t === b.t && a.v === b.v && String(a.src || '').toLowerCase() === String(b.src || '').toLowerCase();
  const isEq = (t) => !!t && t.t === 'REL' && t.v === '=';
  const atom = (t) => !!t && ['NUM', 'VAR', 'POW', 'POST'].includes(t.t);
  for (let r1 = 1; r1 < toks.length; r1++) {
    if (!isEq(toks[r1])) continue;
    let r2 = r1 + 1; while (r2 < toks.length && !isEq(toks[r2]) && !['COMMA', 'AND', 'WORD', 'FILLER', 'REL', 'INT', 'BIGOP', 'LIM'].includes(toks[r2].t)) r2++;
    if (!isEq(toks[r2])) continue;
    let s = r1; while (s > 0 && !['COMMA', 'AND', 'WORD', 'FILLER', 'REL'].includes(toks[s - 1].t)) s--;
    const L1 = toks.slice(s, r1);
    let cut = -1;
    // the opening of the first statement again: "x times ... x times", "f of ... f of"
    if (L1.length >= 2 && (L1[0].t === 'VAR' || L1[0].t === 'NUM') && (L1[1].t === 'OF' || (L1[1].t === 'OP' && ['*', '+', '-'].includes(L1[1].v)))) {
      for (let p = r1 + 2; p + 1 < r2; p++) {
        if (!same(toks[p], L1[0]) || !same(toks[p + 1], L1[1])) continue;
        // "x plus 1 equals 2 x plus 1 equals ...": a number in front of the letter is its coefficient, one chain
        if (L1[1].t === 'OP' && L1[1].v !== '*' && toks[p - 1].t === 'NUM' && L1[0].t === 'VAR') continue;
        if (!atom(toks[p - 1])) continue;
        cut = p; break;
      }
    }
    // the result said again as the start of the next line: "... is 2 x 2 x plus x is ..."
    if (cut < 0) {
      const m = r2 - r1 - 1;
      for (let n = 1; 2 * n < m && cut < 0; n++) {
        let ok = true;
        for (let q = 0; q < n && ok; q++) ok = atom(toks[r1 + 1 + q]) && same(toks[r1 + 1 + q], toks[r1 + 1 + n + q]);
        if (ok && toks[r1 + 1 + 2 * n].t === 'OP' && toks.slice(r1 + 1, r1 + 1 + n).some((t) => t.t === 'VAR')) cut = r1 + 1 + n;
      }
    }
    if (cut > 0) { toks.splice(cut, 0, { t: 'COMMA', src: '', implied: true }); r1 = cut; }
  }
}

/* Linear algebra notation (R22): token rewrites that need neighbours. */
function laLex(toks, opts) {
  if (!on(opts, 'R22')) return;
  const low = (x) => String((x && x.src) || '').toLowerCase();
  const isL = (x, re) => !!x && x.t === 'VAR' && !!x.letter && (re || /^[a-z]$/i).test(x.v);
  const L = () => ({ t: 'LPAR', src: '', implied: true }), R = () => ({ t: 'RPAR', src: '', implied: true });
  const SUBT = () => ({ t: 'SUB', src: '', implied: true });
  const dig = (u) => !!u && u.t === 'NUM' && /^\d$/.test(u.v);
  const idx = (u) => isL(u, /^[ijk]$/) && !u.capital;
  const stEnd = (x) => !x || ['REL', 'COMMA', 'AND'].includes(x.t);

  for (let k = 0; k < toks.length; k++) {
    const t = toks[k], nx = toks[k + 1], n2 = toks[k + 2], pv = toks[k - 1];
    // sizes: "m by n", "n by n", "m by 1"; Chrome's "3 x 3 matrix"
    if (t.t === 'WORD' && low(t) === 'by' && isL(pv, /^[mn]$/i) && nx && (isL(nx, /^[mn]$/i) || (nx.t === 'NUM' && /^\d$/.test(nx.v))) && !(toks[k - 2] && ['VAR', 'NUM', 'OP', 'POW'].includes(toks[k - 2].t))) {
      toks[k] = { t: 'OP', v: '\\times', src: t.src, dim: true };
    }
    if (isL(t, /^x$/i) && pv && pv.t === 'NUM' && nx && nx.t === 'NUM' && (pv.v === nx.v || (n2 && n2.t === 'WORD' && /^(matrix|matrices|identity|system|grid|array|determinant)$/.test(low(n2))))
      && /^\d$/.test(pv.v) && /^\d$/.test(nx.v) && n2 && n2.t === 'WORD') toks[k] = { t: 'OP', v: '\\times', src: t.src, dim: true };
    // "a is m by n": the "is" is a word here, not an equals sign
    if (toks[k].dim && toks[k - 2] && toks[k - 2].t === 'REL' && toks[k - 2].weak && toks[k - 2].v === '=') toks[k - 2] = { t: 'WORD', src: toks[k - 2].src };
    // "span" and "rank" as plain words
    if (t.t === 'FUNC' && /^(span|rank)$/.test(low(t)) && !(nx && (['OF', 'LPAR', 'QTY'].includes(nx.t) || (nx.t === 'VAR' && !(low(nx) === 'a' && n2 && ['WORD', 'FILLER'].includes(n2.t)))))) { toks[k] = { t: 'WORD', src: t.src }; continue; }
    // "lambda max" -> \lambda_{\max}
    if (t.t === 'FUNC' && /^\\(max|min)$/.test(t.v) && pv && pv.t === 'VAR' && (pv.greek || pv.letter) && (!nx || ['REL', 'COMMA', 'AND', 'OP', 'OVER'].includes(nx.t)) && !(toks[k - 2] && toks[k - 2].t === 'WORD')) {
      toks.splice(k, 1, SUBT(), { t: 'VAR', v: t.v, src: t.src }); k++; continue;
    }
    // "the transpose of a b" -> (ab)^T, "the transpose of a inverse" -> (a^{-1})^T, "the inverse of f" -> f^{-1}
    if (t.t === 'POST' && ['^T', '^{-1}'].includes(t.v) && !(pv && ['FUNC', 'VAR', 'RPAR', 'POST', 'NUM'].includes(pv.t)) && nx && nx.t === 'OF' && isL(n2)) {
      let e = k + 2, letters = 0, posts = 0;
      while (isL(toks[e]) && letters < 2) { letters++; e++; while (toks[e] && toks[e].t === 'POST' && ['^T', '^{-1}'].includes(toks[e].v)) { posts++; e++; } }
      const after = toks[e];
      if (!(after && ['OF', 'VAR', 'NUM', 'POW', 'SUB'].includes(after.t))) {
        const inner = toks.slice(k + 2, e);
        if (letters === 1 && posts === 0) toks.splice(k, e - k, ...inner, t); else toks.splice(k, e - k, L(), ...inner, R(), t);
        continue;
      }
    }
    // "a transpose a inverse" -> (a^T a)^{-1}
    if (isL(t) && nx && nx.t === 'POST' && nx.v === '^T' && isL(n2) && n2.v === t.v && toks[k + 3] && toks[k + 3].t === 'POST' && toks[k + 3].v === '^{-1}') {
      toks.splice(k + 3, 0, R()); toks.splice(k, 0, L()); k += 4; continue;
    }
    // "a b inverse", "a b transpose" as one side of a statement -> (ab)^{-1}
    if (isL(t, /^[abc]$/) && isL(nx, /^[abc]$/) && nx.v !== t.v && n2 && n2.t === 'POST' && ['^T', '^{-1}'].includes(n2.v) && stEnd(pv) && stEnd(toks[k + 3]) && !(pv && pv.t === 'AND')) {
      toks.splice(k + 2, 0, R()); toks.splice(k, 0, L()); k += 3; continue;
    }
    // "a minus lambda i": the identity; before "times x", a letter or an inverse, or inside a determinant, it is grouped
    if (t.t === 'OP' && t.v === '-' && nx && nx.t === 'VAR' && nx.v === '\\lambda' && isL(n2, /^i$/i) && isL(pv) && !(toks[k - 2] && ['VAR', 'NUM', 'POST', 'SUB', 'POW'].includes(toks[k - 2].t))) {
      toks[k + 2] = { ...n2, v: 'I', capital: true };
      const before = toks[k - 2], after = toks[k + 3];
      const det = (x) => !!x && x.t === 'FUNC' && x.v === '\\det';
      const wrap = (after && ((after.t === 'OP' && after.v === '*') || after.t === 'VAR' || (after.t === 'POST' && ['^{-1}', '^T'].includes(after.v)))) || det(before) || (before && before.t === 'OF' && det(toks[k - 3]));
      if (wrap) { toks.splice(k + 3, 0, R()); toks.splice(k - 1, 0, L()); k += 4; }
      continue;
    }
    // "over the length of v times the length of w": both lengths are underneath
    if (t.t === 'OVER' && nx && nx.t === 'ABS' && toks[k + 3] && toks[k + 3].t === 'OP' && toks[k + 3].v === '*' && toks[k + 4] && toks[k + 4].t === 'ABS' && toks[k + 5] && toks[k + 5].t === 'VAR' && stEnd(toks[k + 6])) { toks.splice(k + 3, 1); continue; }
    // R^n: "x is in r n", "a subspace of r n", "the dimension of r n", or said on its own
    if (isL(t, /^[rc]$/i) && nx && (isL(nx, /^[nm]$/) || (nx.t === 'NUM' && /^[23]$/.test(nx.v))) && !(n2 && ['SUB', 'OF', 'VAR', 'NUM', 'POW', 'POST'].includes(n2.t))) {
      const ctx = (pv && pv.t === 'REL' && /\\(in|subset|subseteq)$/.test(pv.v)) || (pv && pv.t === 'OF' && toks[k - 2] && toks[k - 2].t === 'FUNC' && toks[k - 2].v === '\\dim')
        || (pv && pv.t === 'FUNC' && pv.v === '\\dim') || toks.length === 2 || (k === 0 && nx.t === 'VAR' && n2 && n2.t === 'REL' && n2.v === '=' && !n2.weak);
      if (ctx) { toks.splice(k, 2, { t: 'VAR', v: '\\mathbb{' + t.v.toUpperCase() + '}^{' + nx.v + '}', src: t.src + ' ' + nx.src }); continue; }
    }
    // "swap r 1 and r 2" -> R_1 \leftrightarrow R_2
    if (t.t === 'WORD' && low(t) === 'swap' && isL(nx, /^r$/i) && dig(n2) && toks[k + 3] && toks[k + 3].t === 'AND' && isL(toks[k + 4], /^r$/i) && dig(toks[k + 5])) { toks[k + 3] = { t: 'REL', v: '\\leftrightarrow', src: toks[k + 3].src }; continue; }
    // "v 1 through v k", "d 1 times d 2 up to d n": dots
    if (((t.t === 'TO' && /^up to$/i.test(t.src || '')) || (t.t === 'WORD' && low(t) === 'through')) && isL(nx) && toks.slice(0, k).some((u, q) => isL(u) && u.v === nx.v && toks[q + 1] && (dig(toks[q + 1]) || toks[q + 1].t === 'SUB'))) {
      let a = k; while (a > 0 && !['REL', 'COMMA'].includes(toks[a - 1].t)) a--;
      const span = toks.slice(a, k);
      if (t.t === 'WORD') toks.splice(k, 1, { t: 'COMMA', src: '' }, { t: 'ELLIPSIS', src: t.src }, { t: 'COMMA', src: '' });
      else toks[k] = { t: 'ELLIPSIS', src: t.src, prod: !span.some(u => u.t === 'OP' && ['+', '-'].includes(u.v)), cdots: span.some(u => u.t === 'OP' && u.v === '*') };
      continue;
    }
  }

  // rows: "row 2 minus 3 times row 1" -> R_2 - 3R_1 (only when rows are being combined)
  {
    const rows = []; for (let k = 0; k + 1 < toks.length; k++) if (toks[k].t === 'WORD' && low(toks[k]) === 'row' && dig(toks[k + 1])) rows.push(k);
    const arith = rows.some(k => (toks[k - 1] && (toks[k - 1].t === 'OP' || (toks[k - 1].t === 'REL' && toks[k - 1].v === '\\to'))) || (toks[k + 2] && toks[k + 2].t === 'OP'));
    if (rows.length >= 2 && arith) for (const k of rows) toks[k] = { t: 'VAR', v: 'R', letter: true, capital: true, src: toks[k].src };
  }

  // double subscripts: "a i j", "a 1 2", "a sub 1 2", "a n n", "a 3 k"
  for (let k = 0; k + 2 < toks.length; k++) {
    const t = toks[k], pv = toks[k - 1];
    if (!(t.t === 'VAR' && (t.letter ? !/^[dijk]$/.test(t.v) : t.v === '\\delta'))) continue;
    if (pv && ['POW', 'ETHE', 'SUB'].includes(pv.t)) continue;
    let s = k + 1; const expl = toks[s].t === 'SUB' && !toks[s].implied; if (expl) s++;
    const x = toks[s], y = toks[s + 1], z = toks[s + 2];
    if (!x || !y) continue;
    const ok = (dig(x) && dig(y)) || (idx(x) && idx(y)) || (isL(x, /^[mn]$/) && isL(y, /^n$/) && !isL(t, /^[mn]$/)) || (dig(x) && idx(y)) || (idx(x) && dig(y));
    if (!ok || (z && (['NUM', 'FRAC', 'SUB', 'OF'].includes(z.t) || idx(z)))) continue;
    // "a 2 by 2 matrix", "x 2 x 3": not an entry
    if (t.v !== '\\delta' && isL(x, /^[mn]$/) && z && z.t === 'WORD' && low(z) === 'by') continue;
    const both = dig(x) && dig(y);
    toks.splice(k + 1, s + 2 - (k + 1), SUBT(), both ? { t: 'NUM', v: x.v + y.v, src: x.src + ' ' + y.src } : { t: 'VAR', v: x.v + y.v, src: x.src + ' ' + y.src });
    k += 2;
  }
  // "u k plus 1 equals a u k", "c 1 v 1 plus ... plus c n v n", "q i transpose q j": a letter that is indexed
  // elsewhere in the statement (by a number, or by an index letter twice) carries i, j, k, n as an index
  {
    const occ = []; const numbered = new Set(); const count = new Map();
    // "z x i plus z y j plus x k": i, j, k are unit vectors there
    const unitVecs = ['i', 'j', 'k'].every(c => toks.some(u => isL(u) && u.v === c));
    // "plus c n v n" after "c 1 v 1": the letter c, not a constant of integration
    for (let k = 0; k + 1 < toks.length; k++) {
      if (toks[k].t === 'PLUSC' && /^plus c$/i.test(toks[k].src || '') && isL(toks[k + 1], /^[ijkn]$/) && toks.some((u, q) => isL(u, /^c$/) && toks[q + 1] && (dig(toks[q + 1]) || toks[q + 1].t === 'SUB'))) {
        toks.splice(k, 1, { t: 'OP', v: '+', src: 'plus' }, { t: 'VAR', v: 'c', src: 'c', letter: true });
      }
    }
    for (let k = 0; k + 1 < toks.length && !unitVecs; k++) {
      const t = toks[k], a = toks[k + 1], pv = toks[k - 1];
      if (!isL(t) || /^[eijkn]$/.test(t.v) || (pv && ['POW', 'ETHE', 'SUB'].includes(pv.t))) continue;
      if ((dig(a) && !(toks[k + 2] && ['NUM', 'FRAC'].includes(toks[k + 2].t))) || a.t === 'SUB') { numbered.add(t.v); continue; }
      // v1.51: "3 t i hat plus 2 t j hat": a letter with a hat after it is a unit vector, not an index
      if (isL(a, /^[ijk]$/) && toks[k + 2] && toks[k + 2].t === 'POST' && toks[k + 2].v === 'hat') continue;
      if (isL(a, /^[ijkn]$/) && !a.capital && !(toks[k + 2] && ['SUB', 'OF'].includes(toks[k + 2].t))) { occ.push(k); count.set(t.v, (count.get(t.v) || 0) + 1); }
    }
    // v1.51: "cosine of t i hat plus sine of t j hat": the function takes the one letter, the unit vector stands outside
    for (let k = toks.length - 5; k >= 0; k--) {
      if (toks[k].t === 'FUNC' && toks[k + 1].t === 'OF' && (isL(toks[k + 2]) || (toks[k + 2].t === 'VAR' && toks[k + 2].greek)) && !/^[ijk]$/.test(toks[k + 2].v) && isL(toks[k + 3], /^[ijk]$/) && toks[k + 4].t === 'POST' && toks[k + 4].v === 'hat') {
        toks.splice(k + 3, 0, R()); toks.splice(k + 1, 1, L());
      }
    }
    // v1.55: "a transpose i j equals a j i": the i j entry of the transpose, (A^T)_{ij}
    for (let k = toks.length - 4; k >= 0; k--) {
      if (isL(toks[k]) && toks[k + 1].t === 'POST' && toks[k + 1].v === '^T' && isL(toks[k + 2], /^[ijkmn]$/) && isL(toks[k + 3], /^[ijkmn]$/) && !toks[k + 2].capital && !toks[k + 3].capital
        && (!toks[k + 4] || toks[k + 4].t === 'REL') && !(toks[k - 1] && ['POW', 'ETHE', 'SUB', 'VAR', 'NUM'].includes(toks[k - 1].t)))
        toks.splice(k, 4, L(), toks[k], toks[k + 1], R(), SUBT(), { ...toks[k + 2], v: toks[k + 2].v + toks[k + 3].v, src: `${toks[k + 2].src || toks[k + 2].v} ${toks[k + 3].src || toks[k + 3].v}` });
    }
    // v1.51: "v x i hat plus v y j hat": the component named by x, y, z in front of its unit vector is a subscript
    for (let k = toks.length - 4; k >= 0; k--) {
      if (isL(toks[k], /^[vafpr]$/i) && isL(toks[k + 1], /^[xyz]$/) && isL(toks[k + 2], /^[ijk]$/) && toks[k + 3].t === 'POST' && toks[k + 3].v === 'hat' && !(toks[k - 1] && ['POW', 'ETHE', 'SUB', 'VAR'].includes(toks[k - 1].t))
        && 'xyz'.indexOf(toks[k + 1].v) === 'ijk'.indexOf(toks[k + 2].v)) toks.splice(k + 1, 0, SUBT());
    }
    // "v x of t i hat plus v y of t j hat": the same with the component as a function of t
    for (let k = toks.length - 6; k >= 0; k--) {
      if (isL(toks[k], /^[vafpr]$/i) && isL(toks[k + 1], /^[xyz]$/) && toks[k + 2].t === 'OF' && isL(toks[k + 3], /^t$/) && isL(toks[k + 4], /^[ijk]$/) && toks[k + 5].t === 'POST' && toks[k + 5].v === 'hat'
        && !(toks[k - 1] && ['POW', 'ETHE', 'SUB', 'VAR'].includes(toks[k - 1].t)) && 'xyz'.indexOf(toks[k + 1].v) === 'ijk'.indexOf(toks[k + 4].v)) toks.splice(k + 1, 0, SUBT());
    }
    for (let q = occ.length - 1; q >= 0; q--) {
      const k = occ[q]; const b = toks[k].v;
      if (!(numbered.has(b) || (count.get(b) >= 2 && b !== 'd'))) continue;
      const o = toks[k + 2], one = toks[k + 3], aft = toks[k + 4];
      // "u k plus 1 equals ...": the index is k + 1
      if (o && o.t === 'OP' && ['+', '-'].includes(o.v) && one && one.t === 'NUM' && one.v === '1' && (!aft || ['REL', 'OVER', 'COMMA'].includes(aft.t)) && count.get(b) >= 2) {
        toks.splice(k + 1, 3, SUBT(), { t: 'LPAR', src: '', implied: true, subGroup: true }, toks[k + 1], o, one, R());
      } else toks.splice(k + 1, 0, SUBT());
    }
  }

  // matrices and vectors read out: "the matrix 1 2 3 4", "a equals 2 1 1 2", "v equals 1 2 3", "the determinant of 2 1 1 2"
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    const idm = t.t === 'VAR' && /identity matrix$/i.test(t.src || '');
    const word = idm ? 'matrix' : (t.t === 'WORD' && /^(matrix|vector|column)$/.test(low(t))) || (t.t === 'POST' && low(t) === 'vector' && !(toks[k - 1] && ['VAR', 'RPAR'].includes(toks[k - 1].t))) ? low(t) : null;
    const det = t.t === 'FUNC' && t.v === '\\det';
    const eq = t.t === 'REL' && t.v === '=' && !t.weak && k >= 1 && toks.slice(0, k).every(u => ['VAR', 'SUB', 'NUM', 'OP', 'POST', 'LPAR', 'RPAR'].includes(u.t)) && toks.slice(0, k).some(u => u.t === 'VAR');
    if (!word && !det && !eq) continue;
    let s = k + 1; if (det && toks[s] && toks[s].t === 'OF') s++;
    const items = []; let j = s; let letters = true, numbers = true;
    while (toks[j]) {
      let q = j, neg = '';
      if (toks[q].t === 'COMMA' && word === 'vector' && items.length && !toks[q].colon) q++;
      if (toks[q] && toks[q].t === 'NEG') { neg = '-'; q++; }
      const u = toks[q];
      if (u && u.t === 'NUM' && /^\d+$/.test(u.v)) { items.push(neg + u.v); letters = false; j = q + 1; }
      else if (isL(u) && !neg && word === 'matrix') { items.push(u.v); numbers = false; j = q + 1; }
      else break;
    }
    const n = items.length;
    if (n < 2 || !(letters || numbers) || !(stEnd(toks[j]) || (det && toks[j].t === 'REL'))) continue;
    if (eq && toks[j]) continue;
    let latex = null;
    const grid = (c) => '\\begin{bmatrix}' + Array.from({ length: n / c }, (_, r) => items.slice(r * c, r * c + c).join('&')).join('\\\\') + '\\end{bmatrix}';
    if (word === 'column') latex = grid(1);
    else if ((n === 4 || n === 9) && word !== 'vector') latex = grid(Math.sqrt(n));
    else if ((n === 2 || n === 3) && ((eq && toks.slice(0, k).some(u => isL(u))) || word === 'vector') && numbers) latex = '(' + items.join(', ') + ')';
    if (!latex) continue;
    if (idm) s = k;
    if (t.t === 'POST') toks[k] = { t: 'WORD', src: t.src };
    toks.splice(s, j - s, { t: 'VAR', v: latex, src: toks.slice(s, j).map(u => u.src).join(' '), matrix: true });
  }
}

/* Statistics and probability notation (R21): token rewrites that need neighbours. */
function statLex(toks, opts) {
  const low = (x) => String((x && x.src) || '').toLowerCase();
  const isL = (x, re) => !!x && x.t === 'VAR' && !!x.letter && (re || /^[a-z]$/i).test(x.v);
  const ends = (x) => !x || ['REL', 'COMMA', 'AND'].includes(x.t);
  const evFn = (x) => !!x && x.t === 'VAR' && (!!x.statFn || (!!x.letter && /^[pe]$/i.test(x.v)));
  const word = (x) => ({ t: 'WORD', src: x.src });
  const L = () => ({ t: 'LPAR', src: '', implied: true }), R = () => ({ t: 'RPAR', src: '', implied: true });
  const SUBT = () => ({ t: 'SUB', src: '', implied: true });
  if (!on(opts, 'R21')) {
    toks.forEach((t, k) => { if (t.t === 'CHOOSE' || (t.t === 'REL' && t.given) || (t.t === 'POST' && t.v === '^c') || t.ofAfter) toks[k] = word(t); });
    return;
  }
  // a simple symbol starting at s: x, x bar, p hat, p naught, x 1, mu sub 0. Returns the index just past it.
  const unitEnd = (s) => {
    const t = toks[s]; if (!t || t.t !== 'VAR' || !(t.letter || t.greek)) return -1;
    let e = s + 1;
    while (toks[e] && toks[e].t === 'POST' && ['bar', 'hat', '_0', '^*'].includes(toks[e].v)) e++;
    if (toks[e] && toks[e].t === 'SUB' && toks[e + 1] && ['NUM', 'VAR'].includes(toks[e + 1].t)) e += 2;
    else if (e === s + 1 && toks[e] && toks[e].t === 'NUM' && /^\d$/.test(toks[e].v)) e++;
    return e;
  };
  const key = (s, e) => toks.slice(s, e).map(x => String(x.v || x.src || '').toLowerCase()).join(' ');

  for (let k = 0; k < toks.length; k++) {
    const t = toks[k], nx = toks[k + 1], n2 = toks[k + 2], pv = toks[k - 1];
    // "var of x", "cov of x and y"
    if (t.t === 'WORD' && /^(var|cov)$/.test(low(t)) && nx && nx.t === 'LPAR' && n2 && n2.t === 'VAR') { toks[k] = { t: 'VAR', v: low(t) === 'var' ? '\\mathrm{Var}' : '\\mathrm{Cov}', src: t.src }; continue; }
    if (t.t === 'WORD' && /^(var|cov)$/.test(low(t)) && nx && nx.t === 'OF' && n2 && n2.t === 'VAR') {
      toks[k] = { t: 'VAR', v: low(t) === 'var' ? '\\mathrm{Var}' : '\\mathrm{Cov}', statFn: low(t) === 'var' ? 'Var' : 'Cov', src: t.src }; continue;
    }
    // "the probability of A given B", "the expected value of x": a symbol must follow, else it is talk
    if (t.ofAfter) {
      const ok = nx && nx.t === 'VAR' && !(n2 && ['WORD', 'FILLER'].includes(n2.t) && !/^(or|complement)$/.test(low(n2)));
      if (!ok) { toks[k] = word(t); continue; }
      toks[k] = { ...t, ofAfter: false }; toks.splice(k + 1, 0, { t: 'OF', src: '' }); continue;
    }
    // "the standard deviation [of x] is ..." -> \sigma [_x] = ...
    if (t.t === 'WORD' && low(t) === 'standard' && nx && nx.t === 'WORD' && low(nx) === 'deviation') {
      let q = k + 2, sub = null;
      if (toks[q] && toks[q].t === 'OF' && isL(toks[q + 1])) { sub = toks[q + 1]; q += 2; }
      const m = toks[q + 1];
      const mathStart = m && (['NUM', 'FRAC', 'SQRT', 'NEG', 'QTY', 'LPAR'].includes(m.t) || (m.t === 'VAR' && !(toks[q + 2] && ['WORD', 'FILLER'].includes(toks[q + 2].t))));
      if (toks[q] && toks[q].t === 'REL' && toks[q].v === '=' && mathStart) {
        const rep2 = [{ t: 'VAR', v: '\\sigma', greek: true, src: toks.slice(k, q).map(x => x.src).join(' ') }];
        if (sub) rep2.push(SUBT(), { ...sub, src: '' });
        toks.splice(k, q - k, ...rep2); continue;
      }
    }
    // "given" is a conditioning bar only inside P( ) or E( )
    if (t.t === 'REL' && t.given) {
      let ok = false, wordEv = false;
      for (let j = k - 1; j >= Math.max(1, k - 7); j--) {
        const u = toks[j];
        if ((u.t === 'OF' || u.t === 'LPAR') && evFn(toks[j - 1])) { ok = true; wordEv = k - j === 2 && toks[k - 1].t === 'WORD'; break; }
        if (u.t === 'WORD' && j === k - 1) continue;
        if (!['VAR', 'POST', 'SUB', 'NUM', 'NEG'].includes(u.t) && !(u.t === 'OP' && /cap|cup/.test(u.v))) break;
      }
      const wv = (x) => ({ t: 'VAR', v: '\\text{' + low(x) + '}', src: x.src, wordVar: true });
      if (ok && wordEv && nx && ['WORD', 'POS', 'NEG'].includes(nx.t) && ends(n2)) { toks[k - 1] = wv(toks[k - 1]); toks[k + 1] = wv(nx); continue; }
      if (!ok || wordEv || !nx || !['VAR', 'NUM'].includes(nx.t)) { toks[k] = word(t); continue; }
      continue;
    }
    if (t.t === 'POST' && t.v === '^c' && !(pv && pv.t === 'VAR' && pv.letter)) { toks[k] = word(t); continue; }
    // "P of not A"
    if (t.t === 'OF' && evFn(pv) && nx && nx.t === 'POST' && low(nx) === 'not' && isL(n2)) {
      toks.splice(k + 1, 2, { t: 'VAR', v: '\\text{not }' + n2.v.toUpperCase(), src: 'not ' + n2.src, notEv: true }); continue;
    }
    // "P of A and B" -> \cap, "P of A or B" -> \cup (events are named a..w; x, y, z are random variables)
    if ((t.t === 'AND' || (t.t === 'WORD' && low(t) === 'or')) && isL(nx, /^[a-hj-w]$/i) && !(n2 && n2.t === 'OF')) {
      let j = k - 1; if (toks[j] && toks[j].t === 'POST' && toks[j].v === '^c') j--;
      if (isL(toks[j], /^[a-hj-w]$/i) && toks[j - 1] && toks[j - 1].t === 'OF' && toks[j - 2] && toks[j - 2].t === 'VAR' && /^p$/i.test(toks[j - 2].v)) {
        toks[k] = { t: 'OP', v: t.t === 'AND' ? '\\cap' : '\\cup', src: t.src, ev: true }; continue;
      }
    }
    // "n choose k" needs a number or letter on both sides
    if (t.t === 'CHOOSE') {
      const side = (x) => x && (x.t === 'NUM' || (x.t === 'VAR' && x.letter));
      if (!(side(pv) && !/^i$/i.test(low(pv)) && side(nx))) { toks[k] = word(t); continue; }
    }
    // "n P r", "10 C 3" -> {}_nP_r, {}_{10}C_3
    if (isL(t, /^[cp]$/i) && pv && nx && !(toks[k - 2] && ['NUM', 'VAR', 'SUB', 'POW', 'POST', 'OF'].includes(toks[k - 2].t)) && ends(n2)) {
      const numPair = pv.t === 'NUM' && nx.t === 'NUM' && /^\d+$/.test(pv.v) && /^\d+$/.test(nx.v) && +pv.v >= +nx.v;
      const letPair = isL(pv, /^n$/i) && isL(nx, /^[rk]$/i);
      if (numPair || letPair) {
        toks.splice(k - 1, 3, { t: 'VAR', v: '{}_{' + pv.v + '}' + t.v.toUpperCase() + '_{' + nx.v + '}', src: [pv.src, t.src, nx.src].join(' ') }); k--; continue;
      }
    }
    // "t star with 24 degrees of freedom is 2.064": the aside is not written; "24 degrees of freedom" is not an angle
    if (t.t === 'POST' && t.v === '^\\circ' && nx && nx.t === 'OF' && n2 && n2.t === 'WORD' && low(n2) === 'freedom') {
      let a = k; let br = false;
      if (pv && pv.t === 'NUM') { a = k - 1; if (toks[a - 1] && toks[a - 1].t === 'WORD' && low(toks[a - 1]) === 'with') { a--; br = !!toks[a - 1] && !['WORD', 'FILLER', 'COMMA'].includes(toks[a - 1].t) && !!toks[k + 3] && toks[k + 3].t === 'REL'; } }
      for (let j = a; j <= k + 2; j++) { toks[j] = word(toks[j]); if (br) { toks[j].bridge = true; toks[j].used = true; } }
      continue;
    }
    // "a two tailed test", "a one sample t test": words
    if (t.t === 'NUM' && /^[12]$/.test(t.v) && nx && nx.t === 'WORD' && /^(tailed|sided|sample|way|tail|proportion)$/.test(low(nx))) { toks[k] = word(t); continue; }
    // "x tilde n of 0 comma 1" -> X \sim N(0, 1); "x tilde binomial n p" -> X \sim Bin(n, p)
    if (t.t === 'POST' && t.v === 'tilde' && nx) {
      const dist = nx.t === 'WORD' && /^(binomial|bin|poisson)$/.test(low(nx)) ? low(nx) : null;
      const nOf = isL(nx, /^n$/i) && n2 && n2.t === 'OF';
      let a = k + 2; if (dist && toks[a] && toks[a].t === 'OF') a++;
      let e = a; while (toks[e] && !['REL', 'AND'].includes(toks[e].t)) e++;
      if (nOf && e > k + 3) {
        toks[k] = { t: 'REL', v: '\\sim', src: t.src }; toks[k + 1] = { t: 'VAR', v: 'N', src: nx.src, dist: true }; toks[k + 2] = { t: 'LPAR', src: n2.src };
        toks.splice(e, 0, R()); continue;
      }
      if (dist && e > a) {
        const args = toks.slice(a, e);
        const simple = args.every(x => ['NUM', 'VAR', 'COMMA'].includes(x.t));
        if (simple) {
          const vals = args.filter(x => x.t !== 'COMMA'); const inner = [];
          vals.forEach((x, q) => { if (q) inner.push({ t: 'COMMA', src: ',' }); inner.push(x); });
          toks.splice(k, e - k, { t: 'REL', v: '\\sim', src: t.src }, { t: 'VAR', v: dist === 'poisson' ? '\\mathrm{Poisson}' : '\\mathrm{Bin}', src: nx.src, dist: true }, { t: 'LPAR', src: '' }, ...inner, R());
          continue;
        }
      }
    }
    // hypotheses: "H naught mu equals 50", "H 0 colon mu equals 50", "H a mu is not equal to 50" -> H_0: \mu = 50
    if (isL(t, /^h$/i) && !(pv && ['VAR', 'NUM', 'OP', 'POW', 'SUB', 'OVER'].includes(pv.t))) {
      let q = k + 1, kind = null;
      if (toks[q] && toks[q].t === 'POST' && toks[q].v === '_0') { kind = 'post'; q++; }
      else if (toks[q] && toks[q].t === 'NUM' && /^[01]$/.test(toks[q].v)) { kind = 'num'; q++; }
      else if (toks[q] && toks[q].t === 'SUB' && toks[q + 1] && ((toks[q + 1].t === 'NUM' && /^[01]$/.test(toks[q + 1].v)) || isL(toks[q + 1], /^a$/i))) { kind = 'post'; q += 2; }
      else if (isL(toks[q], /^a$/i)) { kind = 'a'; q++; }
      if (kind) {
        const colon = toks[q] && toks[q].t === 'COMMA' && (toks[q].colon || /:/.test(toks[q].src || ''));
        const pq = toks[q];
        const param = pq && pq.t === 'VAR' && (pq.greek || (kind !== 'a' && pq.letter) || isL(pq, /^p$/i)) && toks.slice(q + 1, q + 4).some(x => x.t === 'REL');
        const bare = kind === 'a' && !pq && k === 0;
        if (colon || param || bare) {
          toks[k] = { ...t, v: 'H', capital: true };
          if (colon) toks[q] = { t: 'REL', v: ':', src: toks[q].src };
          else if (param) toks.splice(q, 0, { t: 'REL', v: ':', src: '' });
          if (kind !== 'post') toks.splice(k + 1, 0, SUBT());
          continue;
        }
      }
    }
    // "r is between negative 1 and 1" -> -1 \le r \le 1
    if (t.t === 'FROM' && /between/i.test(t.src || '') && pv && pv.t === 'REL' && pv.weak && pv.v === '=' && toks[k - 2] && toks[k - 2].t === 'VAR'
      && !(toks[k - 3] && ['VAR', 'NUM', 'OP', 'POW', 'SUB', 'POST', 'OF'].includes(toks[k - 3].t))) {
      const sv = (q) => { let e = q; if (toks[e] && (toks[e].t === 'NEG' || (toks[e].t === 'OP' && toks[e].v === '-'))) e++; if (toks[e] && toks[e].t === 'NUM' && toks[e + 1] && toks[e + 1].t === 'VAR' && toks[e + 1].v === '\\pi') return e + 2; return toks[e] && ['NUM', 'VAR'].includes(toks[e].t) ? e + 1 : -1; };
      const e1 = sv(k + 1); const e2 = e1 > 0 && toks[e1] && toks[e1].t === 'AND' ? sv(e1 + 1) : -1;
      if (e2 > 0 && (!toks[e2] || ['COMMA', 'WORD', 'FILLER'].includes(toks[e2].t) || (toks[e2].t === 'AND' && toks[e2 + 1] && toks[e2 + 1].t === 'VAR' && toks[e2 + 2] && toks[e2 + 2].t === 'REL'))) {
        if (toks[e2] && toks[e2].t === 'AND') toks[e2] = { t: 'COMMA', src: toks[e2].src };
        const lo = toks.slice(k + 1, e1), hi = toks.slice(e1 + 1, e2), v = toks[k - 2];
        toks.splice(k - 2, e2 - (k - 2), ...lo, { t: 'REL', v: '\\le', src: pv.src + ' ' + t.src }, v, { t: 'REL', v: '\\le', src: 'and' }, ...hi); continue;
      }
    }
    // "the interval is 68.1 to 75.9" -> (68.1, 75.9)
    if (t.t === 'TO' && pv && pv.t === 'NUM' && nx && nx.t === 'NUM' && toks[k - 2] && toks[k - 2].t === 'REL' && toks[k - 2].weak && ends(n2)
      && toks.slice(0, k).some(u => u.t === 'WORD' && /^interval$/i.test(u.src))) {
      toks.splice(k - 1, 3, { t: 'LPAR', src: '' }, pv, { t: 'COMMA', src: t.src }, nx, { t: 'RPAR', src: '' }); continue;
    }
  }

  // "x bar 1" -> \bar{x}_1, "beta hat 1" -> \hat{\beta}_1
  for (let k = 0; k + 2 < toks.length; k++) {
    const t = toks[k];
    if (t.t === 'VAR' && (t.letter || t.greek) && toks[k + 1].t === 'POST' && ['bar', 'hat'].includes(toks[k + 1].v) && toks[k + 2].t === 'NUM' && /^\d$/.test(toks[k + 2].v)
      && !(toks[k + 3] && ['NUM', 'FRAC'].includes(toks[k + 3].t)) && !(toks[k - 1] && ['POW', 'ETHE', 'SUB'].includes(toks[k - 1].t))) toks.splice(k + 2, 0, SUBT());
  }
  // "s y over s x", "sigma x sigma y", "z x times z y": the same symbol said with x and with y carries them as subscripts
  {
    const sumHere = toks.some(u => u.t === 'BIGOP' && u.v === '\\sum'); // "z x times z y" only inside a sum ("z x i plus z y j" is a vector)
    const base = (x) => !!x && x.t === 'VAR' && (/^\\(sigma|mu)$/.test(x.v) || (!!x.letter && (x.v === 's' || (x.v === 'z' && sumHere))));
    const hits = [];
    for (let k = 0; k + 1 < toks.length; k++) {
      if (base(toks[k]) && isL(toks[k + 1], /^[xy]$/i) && !(toks[k + 2] && ['SUB', 'OF'].includes(toks[k + 2].t)) && !(toks[k - 1] && ['POW', 'ETHE', 'SUB'].includes(toks[k - 1].t))) hits.push(k);
    }
    const info = hits.map(h => ({ h, v: toks[h].v, c: toks[h + 1].v.toLowerCase() }));
    const both = (v) => ['x', 'y'].every(c => info.some(x => x.v === v && x.c === c));
    for (let q = info.length - 1; q >= 0; q--) if (both(info[q].v)) toks.splice(info[q].h + 1, 0, SUBT());
  }
  const sums = toks.some(u => u.t === 'BIGOP' && u.v === '\\sum');
  if (sums) {
    // "the sum of x i", "x i p i", "y hat i": i is the index even when the bounds are not said
    for (let k = 0; k + 1 < toks.length; k++) {
      const a = toks[k]; if (!(a.t === 'VAR' && a.letter && !/^[edi]$/.test(a.v)) || (toks[k - 1] && ['POW', 'ETHE', 'SUB'].includes(toks[k - 1].t))) continue;
      let q = k + 1; while (toks[q] && toks[q].t === 'POST' && ['bar', 'hat'].includes(toks[q].v)) q++;
      if (isL(toks[q], /^i$/) && !toks[q].capital && !(toks[q + 1] && ['SUB', 'OF'].includes(toks[q + 1].t))) { toks.splice(q, 0, SUBT()); k = q + 1; }
    }
    for (let k = 0; k < toks.length; k++) {
      if (toks[k].t !== 'BIGOP') continue;
      // "the sum of x i minus x bar squared" -> \sum (x_i - \bar{x})^2
      let s = k + 1; if (toks[s] && toks[s].t === 'OF') s++;
      const e1 = unitEnd(s);
      if (e1 > 0 && toks[e1] && toks[e1].t === 'OP' && ['+', '-'].includes(toks[e1].v)) {
        const e2 = unitEnd(e1 + 1);
        if (e2 > 0 && toks[e2] && toks[e2].t === 'POST' && /^\^[23]$/.test(toks[e2].v) && (e1 - s > 1 || e2 - (e1 + 1) > 1)) { toks.splice(e2, 0, R()); toks.splice(s, 0, L()); }
      }
      // "the sum of x i over n", "... over n minus 1": the whole sum is the numerator
      const bound = toks[k].from || toks[k].over || (toks[k + 1] && ['FROM', 'AS'].includes(toks[k + 1].t)) || (toks[k + 1] && toks[k + 1].t === 'VAR' && toks[k + 2] && toks[k + 2].t === 'REL');
      if (bound) continue;
      let e = k + 1; while (toks[e] && !['REL', 'COMMA', 'AND'].includes(toks[e].t)) e++;
      const overs = []; for (let j = k + 1; j < e; j++) if (toks[j].t === 'OVER') overs.push(j);
      if (overs.length === 1) {
        const o = overs[0]; const den = toks.slice(o + 1, e); const body = toks.slice(k + 1, o).filter(u => !['OF', 'LPAR'].includes(u.t));
        // "over all x": the range of the sum, not a denominator
        if (den.length === 2 && den[0].t === 'WORD' && low(den[0]) === 'all' && den[1].t === 'VAR') { toks.splice(o, 3); continue; }
        const divBy = toks[o].v === 'div' && den.length >= 1 && den.length <= 2 && den[0].t === 'VAR' && !isL(den[0], /^[ijk]$/i) && (den.length === 1 || (den[1].t === 'POST' && den[1].v === 'hat')) && body.length === 3 && body[1].t === 'SUB' && isL(body[2], /^i$/i);
        const denOk = divBy || (den.length === 1 && isL(den[0], /^n$/i)) || (den.length === 3 && isL(den[0], /^n$/i) && den[1].t === 'OP' && den[1].v === '-' && den[2].t === 'NUM' && den[2].v === '1');
        const bodyOk = body.length >= 1 && isL(body[0], /^[xyzwf]$/i) && !body.some(u => isL(u, /^n$/i) || ['INT', 'FUNC', 'ETHE', 'BIGOP', 'WORD'].includes(u.t));
        if (denOk && bodyOk) toks[o].sumOver = true;
      }
    }
  }

  // factorials: "n minus k factorial" -> (n - k)!, "2 n minus 1 factorial" -> (2n - 1)!
  for (let k = 3; k < toks.length; k++) {
    const p = toks[k]; if (!(p.t === 'POST' && p.v === '!')) continue;
    const n = toks[k - 1], o = toks[k - 2], v = toks[k - 3]; let a = k - 3; let pre = toks[a - 1];
    const atom = (x) => !!x && (x.t === 'NUM' || (x.t === 'VAR' && !!x.letter));
    if (!(atom(n) && o.t === 'OP' && ['+', '-'].includes(o.v) && atom(v))) continue;
    if (pre && pre.t === 'NUM' && v.t === 'VAR' && !(toks[a - 2] && ['SUB', 'POW'].includes(toks[a - 2].t))) { a--; pre = toks[a - 1]; }
    if (pre && ['SUB', 'POW', 'ETHE', 'LPAR', 'QTY'].includes(pre.t)) continue;
    toks.splice(k, 0, R()); toks.splice(a, 0, L()); k += 2;
  }
  // "n factorial over k factorial [times | over] n minus k factorial": one fraction, both factorials underneath
  {
    const factUnit = (s) => {
      if (!toks[s]) return -1; let e;
      if (toks[s].t === 'LPAR') { e = s + 1; while (toks[e] && toks[e].t !== 'RPAR') e++; e++; } else if (['NUM', 'VAR'].includes(toks[s].t)) e = s + 1; else return -1;
      return toks[e] && toks[e].t === 'POST' && toks[e].v === '!' ? e + 1 : -1;
    };
    for (let k = 1; k < toks.length; k++) {
      if (toks[k].t !== 'OVER' || !(toks[k - 1].t === 'POST' && toks[k - 1].v === '!')) continue;
      const e1 = factUnit(k + 1); if (e1 < 0) continue;
      const m = toks[e1];
      if (m && ((m.t === 'OP' && m.v === '*') || m.t === 'OVER') && factUnit(e1 + 1) > 0) toks.splice(e1, 1);
    }
  }

  // "p times 1 minus p", "p hat times 1 minus p hat [over n]": the complement stays together, p(1 - p);
  // under a square root the whole thing (and its "over n") is inside
  for (let m = 1; m + 3 < toks.length; m++) {
    if (!(toks[m].t === 'OP' && toks[m].v === '*' && toks[m + 1].t === 'NUM' && toks[m + 1].v === '1' && toks[m + 2].t === 'OP' && toks[m + 2].v === '-')) continue;
    const e = unitEnd(m + 3); if (e < 0) continue;
    let s = -1; for (let c = m - 1; c >= Math.max(0, m - 4); c--) if (unitEnd(c) === m && key(c, m) === key(m + 3, e)) s = c;
    if (s < 0) continue;
    const after = toks[e];
    if (after && !(['REL', 'COMMA', 'AND', 'OVER', 'RPAR'].includes(after.t) || (after.t === 'OP' && ['+', '-'].includes(after.v)))) continue;
    toks.splice(e, 0, R()); toks.splice(m + 1, 0, { ...L(), compl: true });
    let q = s - 1, pref = 0; while (toks[q] && ['NUM', 'VAR'].includes(toks[q].t) && pref < 2) { q--; pref++; }
    if (toks[q] && toks[q].t === 'OF') q--;
    if (toks[q] && toks[q].t === 'SQRT') {
      let end = e + 2;
      if (toks[end] && toks[end].t === 'OVER' && toks[end + 1] && ['NUM', 'VAR'].includes(toks[end + 1].t)) end += 2;
      if (!toks[end] || ['REL', 'COMMA', 'AND'].includes(toks[end].t)) { toks.splice(end, 0, R()); toks.splice(s - pref, 0, { t: 'QTY', src: '', implied: true }); }
    }
    m = e + 2;
  }
  // "p to the k 1 minus p to the n minus k": nobody says "k 1", so "1 minus p" is the next factor
  for (let k = 1; k + 3 < toks.length; k++) {
    if (toks[k].t === 'NUM' && toks[k].v === '1' && toks[k + 1].t === 'OP' && toks[k + 1].v === '-' && isL(toks[k + 2]) && toks[k + 3].t === 'POW'
      && ['VAR', 'POST', 'RPAR'].includes(toks[k - 1].t) && toks[k - 2] && ['POW', 'POST', 'VAR', 'RPAR', 'NUM'].includes(toks[k - 2].t) && toks.slice(0, k).some(u => u.t === 'POW')) {
      toks.splice(k + 3, 0, R()); toks.splice(k, 0, { t: 'OP', v: '*', src: '' }, L()); k += 4;
    }
  }
  // z scores: "x bar minus mu over sigma over root n", "p hat minus p naught over the square root of ..."
  for (let s = 0; s < toks.length; s++) {
    if (!(s === 0 || (toks[s - 1].t === 'REL' && toks[s - 1].v === '='))) continue;
    const e1 = unitEnd(s); if (e1 < 0 || !(toks[e1] && toks[e1].t === 'OP' && toks[e1].v === '-')) continue;
    const e2 = unitEnd(e1 + 1); if (e2 < 0 || !(toks[e2] && toks[e2].t === 'OVER')) continue;
    const d = e2 + 1; let ok = false;
    if (toks[d] && toks[d].t === 'SQRT') ok = true;
    else { const e3 = unitEnd(d); if (e3 > 0 && /^(\\sigma|s)$/.test(toks[d].v) && toks[e3] && toks[e3].t === 'OVER' && toks[e3 + 1] && toks[e3 + 1].t === 'SQRT') ok = true; }
    if (!ok) continue;
    let end = d; while (toks[end] && !['REL', 'COMMA', 'AND'].includes(toks[end].t)) end++;
    toks.splice(end, 0, R()); toks.splice(d, 0, { t: 'QTY', src: '', implied: true }); toks.splice(e2, 0, R()); toks.splice(s, 0, L());
    s = end + 3;
  }
  // "z star sigma over root n": the standard error is its own fraction, z^* \frac{\sigma}{\sqrt{n}}
  for (let k = 2; k + 1 < toks.length; k++) {
    if (toks[k].t === 'OVER' && toks[k + 1].t === 'SQRT' && toks[k - 1].t === 'VAR' && /^(\\sigma|s)$/.test(toks[k - 1].v)
      && ((toks[k - 2].t === 'POST' && toks[k - 2].v === '^*') || (toks[k - 2].t === 'NUM' && /\./.test(toks[k - 2].v)))) toks[k].tightNum = true;
  }
}

// Context fixes that need neighbours: articles, "by" as a variable, "d" operator.
function postLex(toks, opts) {
  // v1.40: no word may vanish.
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k], pv = toks[k - 1], nx = toks[k + 1], src = String(t.src || '').toLowerCase();
    // v1.59 (daily run, 30 Dec): everyday geometry and statistics sentences where an ordinary word became a symbol
    // "the surface area of a cube is 6 s squared", "the area of a square": the solid or the shape, not a cubed / a squared
    if (t.t === 'VAR' && src === 'a' && nx && nx.t === 'POST' && /^(cube|square)$/i.test(nx.src || '') && pv && pv.t === 'OF' && /^of$/i.test(pv.src || '')
      && toks[k - 2] && /^(area|volume|surface|sides?|edges?|faces?|perimeter|diagonals?|corners?|vertices|vertex|length|width|height|center|centre|net|shape|inside|interior)$/i.test(toks[k - 2].src || '')) {
      toks[k - 1] = { t: 'WORD', src: pv.src }; toks[k] = { t: 'WORD', src: t.src }; toks[k + 1] = { t: 'WORD', src: nx.src };
      if (toks[k + 2] && toks[k + 2].t === 'REL' && toks[k + 2].v === '=' && /^(is|are)$/i.test(toks[k + 2].src || '')) toks[k + 2] = { t: 'WORD', src: toks[k + 2].src };
      continue;
    }
    // "the arc length is r theta": the bare word "length" after a plain word is the word (it vanished and left "= r theta")
    if (t.t === 'ABS' && t.weak && /^length$/i.test(src) && ((pv && /^arc$/i.test(pv.src || '')) || ((!pv || pv.t === 'WORD' || (pv.t === 'FILLER' && /^(the|its|this|that|a)$/i.test(pv.src || ''))) && (!nx || ['REL', 'WORD', 'FILLER', 'COMMA', 'PUNCT'].includes(nx.t))))) {
      toks[k] = { t: 'WORD', src: t.src };
      if (nx && nx.t === 'REL' && nx.v === '=' && /^(is|are)$/i.test(nx.src || '')) toks[k + 1] = { t: 'WORD', src: nx.src };
      continue;
    }
    // "the standard deviation is the square root of the variance": a root of a plain word is a sentence, not an empty root
    if (t.t === 'SQRT' && nx && (nx.t === 'WORD' || (nx.t === 'FILLER' && /^(the|a|an|this|that|its|our|your)$/i.test(nx.src || '') && toks[k + 2] && toks[k + 2].t === 'WORD' && !(toks[k + 3] && ['OF', 'LPAR'].includes(toks[k + 3].t))))
      && /root/i.test(src) && (!pv || ['REL', 'WORD', 'FILLER', 'COMMA', 'PUNCT'].includes(pv.t))) { // not a root named after its content ("x square square root")
      const words = t.src.split(' ').map((w) => ({ t: 'WORD', src: w }));
      let from = k;
      if (pv && pv.t === 'REL' && pv.v === '=' && /^(is|are|equals|is equal to)$/i.test(pv.src || '')) {
        toks[k - 1] = { t: 'WORD', src: pv.src }; const p2 = toks[k - 2];
        if (p2 && p2.t === 'VAR' && /^[a-z]+(?: [a-z]+)+$/i.test(p2.src || '')) toks[k - 2] = { t: 'WORD', src: p2.src };
      }
      toks.splice(from, 1, ...words); k += words.length - 1; continue;
    }
    // "I guess", "I think": the pronoun, shown as a word (v1.36 dropped it)
    if (t.t === 'VAR' && src === 'i' && nx && /^(guess|think|believe|suppose|hope)$/i.test(nx.src || '')) toks[k] = { t: 'WORD', src: 'I' };
    // v1.42: "they sum to 1", "the probabilities sum to 1": the verb, not a sigma
    if (t.t === 'BIGOP' && t.v === '\\sum' && /^sums?$/i.test(src) && nx && nx.t === 'TO' && pv && (pv.t === 'WORD' || pv.t === 'FILLER' || pv.t === 'VAR' || pv.t === 'SUB' || pv.t === 'NUM')) { toks[k] = { t: 'WORD', src: t.src }; toks[k + 1] = { t: 'WORD', src: nx.src }; }
    // v1.45: "when a number is multiplied by a variable", "divided by a fraction": the article and a noun, so the operator is a word too
    if ((t.t === 'OP' || t.t === 'OVER') && /^(times|multiplied by|divided by|over|plus|minus)$/.test(src) && nx && /^a$/i.test(nx.src || '') && toks[k + 2] && toks[k + 2].t === 'WORD' && ARTICLE_NOUN.test(toks[k + 2].src || '')
      && !(toks[k + 3] && ['VAR', 'NUM', 'OF'].includes(toks[k + 3].t))) {
      toks.splice(k, 2, ...t.src.split(' ').map((w) => ({ t: 'WORD', src: w })), { t: 'WORD', src: nx.src }); continue;
    }
    // v1.45: "8 goes into 32 4 times": a count, not a product with nothing after it
    if (t.t === 'OP' && src === 'times' && pv && pv.t === 'NUM' && toks[k - 2] && toks[k - 2].t === 'NUM' && (!nx || nx.t === 'WORD' || nx.t === 'FILLER') && toks.slice(0, k).some((u) => /^(goes|go|going|went)$/i.test(u.src || ''))) {
      toks[k - 1] = { t: 'WORD', src: pv.src }; toks[k] = { t: 'WORD', src: t.src }; continue;
    }
    // v1.46: "1 2 3 and so on" is a list that goes on (1, 2, 3, ...), not a sum; after a single number with no plus ("back to the 3 and so on") it is talk
    if (t.t === 'ELLIPSIS' && /^(and so on|and so forth|et cetera|etc)$/.test(src) && pv && (pv.t === 'NUM' || pv.t === 'VAR')) {
      let a = k; while (a > 0 && ['NUM', 'VAR', 'SUB', 'COMMA', 'NEG'].includes(toks[a - 1].t)) a--;
      const before = toks[a - 1];
      if (!(before && ['OP', 'POW', 'OVER', 'OF', 'FUNC', 'ELLIPSIS'].includes(before.t))) {
        const atoms = toks.slice(a, k).filter((u) => u.t === 'NUM' || (u.t === 'VAR' && u.letter)).length;
        const nums = toks.slice(a, k).filter((u) => u.t === 'NUM').length;
        if (nums >= 2 && atoms === nums) { toks.splice(k, 0, { t: 'COMMA', src: '' }); if (nx && (nx.t === 'NUM' || nx.t === 'TO')) toks.splice(k + 2, 0, { t: 'COMMA', src: '' }); k++; continue; }
        if (atoms === 1 && nums === 1 && before && (before.t === 'WORD' || before.t === 'FILLER' || before.t === 'TO') && (!nx || nx.t === 'WORD' || nx.t === 'FILLER')) { toks.splice(k, 1, ...t.src.split(' ').map((w) => ({ t: 'WORD', src: w }))); continue; }
      }
    }
    // v1.47: "the normal integral stuff if you have 3x squared": "integral" and then two plain words is talk about integrals, not the sign
    if (t.t === 'INT' && !t.of && /^(the )?integrals?$/.test(src) && nx && nx.t === 'WORD' && toks[k + 2] && toks[k + 2].t === 'WORD' && !isMathNoun(nx) && !isMathNoun(toks[k + 2])
      && !/^(if|when|of|for|from|over|around|along|on|in|with|sign|evaluated|taken|between|across|inside|is|becomes|equals|gives|will|would|can|there|we|you|i|it)$/i.test(nx.src || '')) { toks.splice(k, 1, ...t.src.split(' ').map((w) => ({ t: 'WORD', src: w }))); continue; }
    // v1.43: "plus that's 48": after a bare leading operator, "that's" is talk, not an equals sign ("+ = 48")
    if (t.t === 'REL' && t.v === '=' && /^(that's|that is|it's|it is|this is)$/i.test(src) && pv && pv.t === 'OP' && k === 1) toks[k] = { t: 'WORD', src: t.src };
    // "... is equal to one u two transpose u two is equal to one": "= 1" or "= 0" and then a letter that starts another equation is the next statement
    if (t.t === 'NUM' && (t.v === '1' || t.v === '0') && pv && pv.t === 'REL' && pv.v === '=' && nx && nx.t === 'VAR' && nx.letter && !/^[ei]$/i.test(nx.src || '')) {
      let q = k + 1; while (toks[q] && !['REL', 'COMMA', 'AND', 'WORD', 'FILLER'].includes(toks[q].t) && q < k + 9) q++;
      if (toks[q] && toks[q].t === 'REL' && toks[q].v === '=') { toks.splice(k + 1, 0, { t: 'COMMA', src: '' }); }
    }
    // "that's not 3": "not" is a subscript zero ("x naught") only right after a letter and not before a number ("P of not A" stays)
    else if (t.t === 'POST' && src === 'not' && ((nx && nx.t === 'NUM') || !(pv && (['OF', 'LPAR'].includes(pv.t) || (pv.t === 'VAR' && pv.letter))))) {
      toks[k] = { t: 'WORD', src: t.src };
      // "that's not 3 that's 5": two separate remarks, not "3 = 5"
      if (toks[k + 2] && toks[k + 2].t === 'REL' && /^(that's|that is|it's|it is|this is)$/i.test(toks[k + 2].src || '')) toks[k + 2] = { t: 'WORD', src: toks[k + 2].src };
    }
    // "x squared plus 1 is positive", "so x is negative here": the sign of a whole expression, at the end or before talk
    else if ((t.t === 'POS' || t.t === 'NEG') && /^(positive|negative)$/.test(src) && pv && pv.t === 'REL' && pv.weak && /^(is|was)$/i.test(pv.src || '') && toks[k - 2] && !['WORD', 'FILLER'].includes(toks[k - 2].t)
      && (!nx || ['WORD', 'FILLER', 'COMMA', 'AND'].includes(nx.t))) { toks[k - 1] = { t: 'REL', v: src === 'positive' ? '>' : '<', src: pv.src + ' ' + t.src }; toks[k] = { t: 'NUM', v: '0', src: '' }; }
    // v1.41: "9 root 5 take away 1", "8 root 5 plus 2 root 5 is 10 root 5": a number, "root", a number is a finished surd
    else if (t.t === 'SQRT' && !t.v && !t.closed && /^root$/i.test(src) && pv && pv.t === 'NUM' && nx && nx.t === 'NUM' && !(toks[k + 2] && ['VAR', 'POST', 'POW', 'OVER', 'ALLOVER', 'FRAC'].includes(toks[k + 2].t))) {
      t.closed = true; toks.splice(k + 2, 0, { t: 'RPAR', src: '' }); toks.splice(k + 1, 0, { t: 'LPAR', src: '' }); k += 3;
    }
    // "take the square root of it": a root of a pronoun is talk
    else if (t.t === 'SQRT' && nx && ((nx.t === 'OF' && toks[k + 2] && /^(it|that|this|both|them|each)$/i.test(toks[k + 2].src || '') && !(toks[k + 3] && ['NUM', 'VAR', 'FUNC'].includes(toks[k + 3].t)))
      || /^(it|them|both)$/i.test(nx.src || ''))) { for (const w of String(t.src || '').split(' ').reverse()) toks.splice(k + 1, 0, { t: 'WORD', src: w }); toks.splice(k, 1); if (toks[k + String(t.src || '').split(' ').length] && toks[k + String(t.src || '').split(' ').length].t === 'OF') toks[k + String(t.src || '').split(' ').length] = { t: 'WORD', src: 'of' }; }
  }
  // v1.36: "between the limit y is equal to 2 ...": "limit" right before "<letter> equals" is a bound in words, not a limit sign
  for (let k = 0; k < toks.length - 2; k++) if (toks[k].t === 'LIM' && toks[k + 1].t === 'VAR' && toks[k + 1].letter && toks[k + 2].t === 'REL' && toks[k + 2].v === '=') toks[k] = { t: 'WORD', src: toks[k].src };
  // a derivative ratio that is squared as a whole (arc length): "the quantity dy over dx squared",
  // "open paren dy over dx close paren squared", "dy over dx quantity squared", and after a plus or a root "dx dt squared" (v1.29)
  for (let k = 0; k < toks.length - 2; k++) {
    let j = k, open = false;
    if (['QTY', 'LPAR'].includes(toks[j].t) && toks[j + 1] && toks[j + 1].t === 'DIFF') { open = true; j++; }
    const a = toks[j], hasOver = toks[j + 1] && toks[j + 1].t === 'OVER', b = toks[j + (hasOver ? 2 : 1)];
    if (!a || a.t !== 'DIFF' || !b || b.t !== 'DIFF' || a.v === b.v) continue;
    let e = j + (hasOver ? 3 : 2), close = false;
    if (toks[e] && (toks[e].t === 'RPAR' || /^(?:the )?quantity$/.test(toks[e].src || ''))) { close = true; e++; }
    const p = toks[e], pv = toks[k - 1];
    if (!p || p.t !== 'POST' || !/^\^[23]$/.test(p.v)) continue;
    const lead = !pv || (pv.t === 'OP' && /^[+-]$/.test(pv.v)) || /root/.test(pv.src || '') || (pv.t === 'OF' && toks[k - 2] && /root/.test(toks[k - 2].src || ''));
    if (!(open || close || (lead && (!hasOver || (toks[e + 1] && toks[e + 1].t === 'DIFF'))))) continue;
    if (!hasOver && !lead) continue;
    toks.splice(k, e + 1 - k, { t: 'VAR', v: '(\\frac{d' + a.v + '}{d' + b.v + '})' + p.v.replace(/\^(\d)/, '^{$1}'), src: toks.slice(k, e + 1).map((t) => t.src).join(' '), atom: true });
  }
  // v1.32: "sine to the nth power of x", "cosine to the fourth power of x": the power is the function's
  for (let k = 0; k + 4 < toks.length; k++) {
    const f = toks[k], n = toks[k + 2], j = toks[k + 3];
    if (f.t === 'FUNC' && /^\\(?:sin|cos|tan|sec|csc|cot|sinh|cosh|tanh|ln|log)$/.test(f.v) && toks[k + 1].t === 'POW' && n && (n.t === 'ORD' || n.t === 'NUM' || (n.t === 'VAR' && n.letter))
      && j && j.t === 'POW' && /^power of$/i.test(j.src || '') && ['VAR', 'NUM', 'LPAR', 'QTY'].includes(toks[k + 4].t)) {
      toks.splice(k, 4, { ...f, v: f.v + (String(n.v).length === 1 ? '^' + n.v : '^{' + n.v + '}'), src: toks.slice(k, k + 4).map((t) => t.src).join(' ') });
    }
  }
  // v1.32: differentials that are an area or volume element, not a derivative: three in a row ("d rho d phi d theta"),
  // two angles ("d phi d theta"), and the polar "r dr d theta"
  for (let k = 0; k + 1 < toks.length; k++) {
    if (toks[k].t !== 'DIFF' || (toks[k - 1] && toks[k - 1].t === 'DIFF')) continue;
    let e = k; while (toks[e + 1] && toks[e + 1].t === 'DIFF') e++;
    const run = toks.slice(k, e + 1), vs = run.map((t) => t.v), pv = toks[k - 1], nx = toks[e + 1];
    if (run.length < 2 || new Set(vs).size !== vs.length || (nx && ['POST', 'POW', 'OVER'].includes(nx.t)) || (pv && ['OVER', 'REL'].includes(pv.t)) || !pv) continue;
    const ANG = ['\\phi', '\\theta', '\\rho', '\\varphi'];
    if (run.length >= 3 || vs.every((v) => ANG.includes(v)) || (vs[0] === 'r' && vs[1] === '\\theta' && pv.t === 'VAR' && pv.v === 'r')) for (const t of run) t.elem = true;
  }
  // Green's theorem without its integral sign: "n sub x minus m sub y dy dx" is (N_x - M_y) dy dx, not a derivative dy/dx (v1.30)
  // v1.44: an "integrate" far back in the sentence ("we can also integrate over the region that c encloses of n sub x ...") is talk, so the rule still applies;
  // an integral sign with fewer than two plain words between reads the element itself
  for (let k = 0; k + 7 < toks.length; k++) {
    let farInt = false; { let j = k - 1; while (j >= 0 && toks[j].t !== 'INT') j--; if (j >= 0) { if (toks.slice(j + 1, k).filter((t) => t.t === 'WORD' || t.t === 'FILLER').length < 2) continue; farInt = true; } }
    if (toks.slice(k + 1).some((t) => t.t === 'INT')) continue;
    const T = toks.slice(k, k + 9), L = (t) => t.t === 'VAR' && t.letter;
    if (L(T[0]) && T[1].t === 'SUB' && L(T[2]) && /^[xy]$/.test(T[2].v) && T[3].t === 'OP' && T[3].v === '-' && L(T[4]) && T[5].t === 'SUB' && L(T[6]) && /^[xy]$/.test(T[6].v) && T[6].v !== T[2].v
      && T[7].t === 'DIFF' && ((T[8] && T[8].t === 'DIFF' && T[7].v !== T[8].v && !(toks[k + 9] && ['POST', 'POW', 'OVER'].includes(toks[k + 9].t))) || (/^a$/i.test(T[7].v) && !(T[8] && ['POST', 'POW', 'OVER', 'DIFF'].includes(T[8].t)))) && !(toks[k - 1] && ['OP', 'OVER', 'VAR', 'NUM'].includes(toks[k - 1].t))) {
      T[7].elem = true; if (T[8] && T[8].t === 'DIFF') T[8].elem = true;
      if (!farInt) { toks.splice(k + 7, 0, { t: 'RPAR', src: '' }); toks.splice(k, 0, { t: 'LPAR', src: '' }); } break;
    }
  }
  runTogether(toks);
  laLex(toks, opts);
  statLex(toks, opts);
  intLex(toks, opts);
  lectureLex(toks, opts);
  vectorLex(toks, opts);
  areaLex(toks, opts);
  if (on(opts, 'R28')) plainLex(toks);
  const isMathy = (t) => t && !['WORD', 'FILLER', 'COMMA', 'AND'].includes(t.t) && !(t.weak && t.t === 'REL');
  // once "capital F" has been said, later "F of b" is the same capital function
  // Only later: "f of x dx equals capital F of b minus F of a" keeps the first f lowercase.
  const firstCap = new Map();
  toks.forEach((t, k) => { if (t.t === 'VAR' && t.capital && /^[A-Z]$/.test(t.v) && !firstCap.has(t.v)) firstCap.set(t.v, k); });
  if (firstCap.size) toks.forEach((t, k) => {
    if (t.t === 'VAR' && t.letter && !t.capital && firstCap.has(t.v.toUpperCase()) && k > firstCap.get(t.v.toUpperCase()) && toks[k + 1] && ['OF', 'LPAR'].includes(toks[k + 1].t)) { t.v = t.v.toUpperCase(); t.capital = true; }
  });
  // "x is in r", "k is an element of z": after "is in", a lone r, z, q, n or c is the number set
  for (let k = 1; k < toks.length; k++) {
    const t = toks[k], pv = toks[k - 1], nx = toks[k + 1];
    if (t.t === 'VAR' && t.letter && /^[rzqnc]$/i.test(t.v) && pv.t === 'REL' && pv.v === '\\in' && !pv.weak
      && (!nx || ['WORD', 'FILLER', 'COMMA', 'AND', 'PUNCT'].includes(nx.t))) { t.v = '\\mathbb{' + t.v.toUpperCase() + '}'; t.set = true; t.letter = false; }
  }
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    // "I'm going to evaluate": talk, not an arrow (the arrow needs a variable before it: "h going to 0")
    if (t.t === 'REL' && /^(going to|gonna|goes to)$/i.test(t.src || '') && !(toks[k - 1] && (['VAR', 'DIFF'].includes(toks[k - 1].t) || (toks[k - 1].t === 'NUM' && toks[k - 2] && toks[k - 2].t === 'SUB')))) { toks[k] = { t: 'WORD', src: t.src }; continue; }
    // "from say a to b", "of, like, 0 to 1": a hedge word inside bounds
    if (t.t === 'WORD' && /^(say|like)$/i.test(t.src) && toks[k - 1] && ['FROM', 'TO', 'OF'].includes(toks[k - 1].t) && toks[k + 1] && ['NUM', 'VAR', 'NEG', 'OP'].includes(toks[k + 1].t)) { toks[k] = { t: 'FILLER', src: t.src }; }
    // self-correction: "x cubed over sorry x squared" -> x squared. A dangling operator right before
    // "sorry" / "I mean" means the speaker restarted the term: drop it back to the last boundary
    if ((t.t === 'FILLER' || t.t === 'WORD') && /^sorry$/i.test(t.src) && toks[k - 1] && ['OVER', 'OP', 'POW'].includes(toks[k - 1].t) && toks[k + 1] && toks[k + 1].t !== 'COMMA') {
      let b = k - 1; while (b > 0 && !['OF', 'REL', 'COMMA', 'INT', 'AND', 'TO', 'FROM', 'WORD'].includes(toks[b - 1].t)) b--;
      toks.splice(b, k - b + 1); k = b - 1; continue;
    }
    // "of 0 to be", "from 0 to be": Chrome writes the bound b as "be"
    if (t.t === 'TO' && toks[k + 1] && toks[k + 1].t === 'WORD' && /^be$/i.test(toks[k + 1].src) && toks[k - 1] && ['NUM', 'VAR'].includes(toks[k - 1].t) && toks[k - 2] && ['OF', 'FROM'].includes(toks[k - 2].t)) {
      toks[k + 1] = { t: 'VAR', v: 'b', src: toks[k + 1].src, letter: true };
    }
    // "evaluate it at 0 and at b" -> an evaluation bar from 0 to b
    if (t.t === 'WORD' && /^(evaluate|evaluating|evaluated)$/i.test(t.src)) {
      let q = k + 1; if (toks[q] && toks[q].t === 'WORD' && /^(it|this|that)$/i.test(toks[q].src)) q++;
      if (toks[q] && toks[q].t === 'WORD' && /^at$/i.test(toks[q].src) && toks[q + 1] && ['NUM', 'VAR'].includes(toks[q + 1].t) && toks[q + 2] && toks[q + 2].t === 'AND'
        && toks[q + 3] && toks[q + 3].t === 'WORD' && /^at$/i.test(toks[q + 3].src) && toks[q + 4] && ['NUM', 'VAR'].includes(toks[q + 4].t)) {
        toks.splice(k, q + 5 - k, { t: 'EVAL', from: true, src: toks.slice(k, q + 1).map(x => x.src).join(' ') }, toks[q + 1], { t: 'TO', src: 'and at' }, toks[q + 4]);
        continue;
      }
    }
    // "plus some constant C": the letter repeats the constant
    if (t.t === 'PLUSC' && /constant/i.test(t.src || '') && toks[k + 1] && toks[k + 1].t === 'VAR' && /^c$/i.test(toks[k + 1].src || '')) { toks[k].src += ' ' + toks[k + 1].src; toks.splice(k + 1, 1); }
    // "that's equal to", "is equal to": two relation words for one equals sign
    if (t.t === 'REL' && t.v === '=' && toks[k + 1] && toks[k + 1].t === 'REL' && toks[k + 1].v === '=') { toks[k] = { ...toks[k + 1], src: (t.src || '') + ' ' + (toks[k + 1].src || '') }; toks.splice(k + 1, 1); k--; continue; }
    // "if u prime is a constant", "where k is some constant": talk. The letter C only after an operator
    // or a spoken "equals" ("x plus a constant" is PLUSC already; "integrate a constant" is handled next)
    if (t.t === 'VAR' && /^(a|some) constant$/i.test(t.src || '') && !(toks[k - 1] && (['OP', 'OVER', 'INT', 'NEG', 'DERIV', 'PDERIV'].includes(toks[k - 1].t) || (toks[k - 1].t === 'REL' && !toks[k - 1].weak)))) {
      toks[k] = { t: 'WORD', src: t.src }; continue;
    }
    // "this works for all real numbers", "there exists a solution": talk, when no math follows
    if (t.t === 'PREFIX' && /forall|exists/.test(t.v) && (!toks[k + 1] || ['WORD', 'FILLER', 'COMMA'].includes(toks[k + 1].t) || toks[k + 1].set || (toks[k + 1].t === 'VAR' && /^a$/i.test(toks[k + 1].src || '') && toks[k + 2] && toks[k + 2].t === 'WORD'))) { toks[k] = { t: 'WORD', src: t.src }; continue; }
    // number sets: "x is an element of the real numbers", "the domain is all real numbers"
    if (t.set && !(toks[k - 1] && toks[k - 1].t === 'REL')) { toks[k] = { t: 'WORD', src: t.src }; continue; }
    // geometry: "angle a b c" -> \angle ABC, "triangle a b c" -> \triangle ABC, "segment a b" -> \overline{AB}
    if (t.t === 'WORD' && /^(angle|triangle|segment)$/i.test(t.src) && on(opts, 'R12')) {
      let q = k + 1; const L = [];
      while (toks[q] && toks[q].t === 'VAR' && toks[q].letter && /^[a-z]$/i.test(toks[q].v) && L.length < 3) { L.push(toks[q].v.toUpperCase()); q++; }
      const nx = toks[q]; const w = t.src.toLowerCase();
      const endOk = !nx || ['REL', 'OP', 'AND', 'COMMA', 'POST', 'WORD', 'FILLER'].includes(nx.t);
      if (endOk && ((w === 'angle' && (L.length === 3 || (L.length === 1 && (!nx || !['WORD', 'FILLER'].includes(nx.t))))) || (w === 'triangle' && L.length === 3) || (w === 'segment' && L.length === 2))) {
        const v = w === 'angle' ? '\\angle ' + L.join('') : w === 'triangle' ? '\\triangle ' + L.join('') : '\\overline{' + L.join('') + '}';
        toks.splice(k, q - k, { t: 'VAR', v, src: toks.slice(k, q).map(x => x.src).join(' '), geo: true }); continue;
      }
    }
    // "line l is perpendicular to line m" -> l \perp m
    if (t.t === 'WORD' && /^line$/i.test(t.src) && toks[k + 1] && toks[k + 1].t === 'VAR' && toks[k + 1].letter) {
      const perp = (x) => x && x.t === 'REL' && /\\(perp|parallel)/.test(x.v);
      if (perp(toks[k + 2]) || perp(toks[k - 1])) { t.bridge = true; t.used = true; continue; }
    }
    // "the set of x such that x is greater than 0" -> \{x \mid x > 0\}
    if (t.t === 'WORD' && /^set$/i.test(t.src) && toks[k + 1] && toks[k + 1].t === 'OF') {
      let q = k + 2; if (toks[q] && toks[q].t === 'WORD' && /^all$/i.test(toks[q].src)) q++;
      if (toks[q] && toks[q].t === 'VAR' && toks[q + 1] && toks[q + 1].t === 'REL' && toks[q + 1].v === '\\mid') {
        let e = q + 2; while (toks[e] && toks[e].t !== 'COMMA') e++;
        toks.splice(e, 0, { t: 'RPAR', v: '\\}', src: '' });
        toks.splice(k, q - k, { t: 'LPAR', v: '\\{', src: toks.slice(k, q).map(x => x.src).join(' ') }); continue;
      }
    }
    // "the product of 4 and 9", "the sum of x and y", "the difference of a and b"
    {
      const noun = t.t === 'WORD' && /^(product|difference|quotient)$/i.test(t.src) ? t.src.toLowerCase() : (t.t === 'BIGOP' && t.v === '\\sum' && /sum$/i.test(t.src || '')) ? 'sum' : null;
      const atomTok = (x) => x && ['NUM', 'VAR', 'FRAC'].includes(x.t);
      if (noun && toks[k + 1] && toks[k + 1].t === 'OF' && atomTok(toks[k + 2]) && toks[k + 3] && toks[k + 3].t === 'AND' && atomTok(toks[k + 4])
        && (!toks[k + 5] || ['REL', 'COMMA', 'WORD', 'FILLER'].includes(toks[k + 5].t))) {
        const opTok = noun === 'product' ? { t: 'OP', v: '*', src: 'times' } : noun === 'sum' ? { t: 'OP', v: '+', src: 'plus' } : noun === 'difference' ? { t: 'OP', v: '-', src: 'minus' } : { t: 'OVER', src: 'over' };
        toks.splice(k, 5, toks[k + 2], opTok, toks[k + 4]); continue;
      }
    }
    // word fractions: "rise over run", "opposite over hypotenuse", "new minus old over old"
    if (t.t === 'OVER' && isMathNoun(toks[k - 1]) && isMathNoun(toks[k + 1])) {
      const mk = (x) => ({ t: 'VAR', v: '\\text{' + x.src.toLowerCase() + '}', src: x.src, wordVar: true });
      toks[k + 1] = mk(toks[k + 1]); toks[k - 1] = mk(toks[k - 1]);
      let j = k - 1, chain = false;
      while (toks[j - 1] && toks[j - 1].t === 'OP' && ['+', '-'].includes(toks[j - 1].v) && isMathNoun(toks[j - 2])) { toks[j - 2] = mk(toks[j - 2]); j -= 2; chain = true; }
      if (chain) t.numGreedy = true;
      continue;
    }
    // "integrating exponential functions", "the exponential distribution": the word, not e to the ...
    if (t.t === 'ETHE' && /^(the )?exponential$/i.test(t.src || '') && (!toks[k + 1] || ['WORD', 'FILLER', 'COMMA', 'REL', 'AND'].includes(toks[k + 1].t))) { toks[k] = { t: 'WORD', src: t.src }; continue; }
    // "y is y is the square root": the speaker repeated the start of the statement
    if (t.t === 'VAR' && toks[k + 1] && toks[k + 1].t === 'REL' && toks[k + 2] && toks[k + 2].t === 'VAR' && toks[k + 2].v === t.v && toks[k + 3] && toks[k + 3].t === 'REL' && toks[k + 3].v === toks[k + 1].v
      && (toks[k + 1].src || '').toLowerCase() === (toks[k + 3].src || '').toLowerCase()) { toks.splice(k, 2); k--; continue; }
    // "from 0 to pi of sine x dx": bounds, an "of" and a differential with no "integral" said
    if (t.t === 'FROM' && on(opts, 'R10') && toks[k + 1] && toks[k + 2] && !toks.slice(0, k).some(u => ['INT', 'BIGOP', 'LIM', 'EVAL'].includes(u.t))) {
      let q = k + 1; while (toks[q] && q - k < 6 && toks[q].t !== 'TO' && ['NUM', 'VAR', 'NEG', 'OP', 'OVER', 'FRAC'].includes(toks[q].t)) q++;
      if (toks[q] && toks[q].t === 'TO' && q > k + 1) {
        let o = q + 1; while (toks[o] && o - q < 6 && toks[o].t !== 'OF' && ['NUM', 'VAR', 'NEG', 'OVER', 'FRAC'].includes(toks[o].t)) o++;
        if (toks[o] && toks[o].t === 'OF' && o > q + 1) {
          let d = o + 1; while (toks[d] && !['COMMA', 'REL', 'DIFF', 'WORD'].includes(toks[d].t)) d++;
          if (toks[d] && toks[d].t === 'DIFF') { toks.splice(k, 0, { t: 'INT', v: '\\int', src: '', implied: true }); k++; continue; }
        }
      }
    }
    // "integrate a constant" -> \int k\,dx (C is kept for the constant of integration)
    if (t.t === 'INT' && toks[k + 1] && toks[k + 1].t === 'VAR' && /constant/i.test(toks[k + 1].src || '')) toks[k + 1] = { t: 'VAR', v: 'k', src: toks[k + 1].src, letter: false };
    // "the inverse of f" -> f^{-1}
    if (t.t === 'POST' && t.v === '^{-1}' && !(toks[k - 1] && ['FUNC', 'VAR', 'RPAR'].includes(toks[k - 1].t)) && toks[k + 1] && toks[k + 1].t === 'OF' && toks[k + 2] && toks[k + 2].t === 'VAR' && toks[k + 2].letter
      && !(toks[k + 3] && ['OF', 'VAR', 'NUM'].includes(toks[k + 3].t))) {
      toks.splice(k, 3, toks[k + 2], t); continue;
    }
    // "a negative times a negative is a positive", "distribute the negative": the noun, not a minus sign
    if (t.t === 'OP' && /^(minus|plus|times|equals?)$/i.test(t.src || '') && toks[k + 1] && toks[k + 1].t === 'WORD' && /^(signs?|symbols?)$/i.test(toks[k + 1].src)) { toks[k] = { t: 'WORD', src: t.src }; continue; }
    if ((t.t === 'NEG' || t.t === 'POS') && /^(negative|positive)$/i.test(t.src || '')) {
      const pv = toks[k - 1], nx = toks[k + 1];
      const article = pv && ((pv.t === 'VAR' && /^a$/i.test(pv.src)) || (pv.t === 'FILLER' || pv.t === 'WORD') && /^(the|a|another)$/i.test(pv.src));
      if (article && (!nx || ['WORD', 'FILLER', 'COMMA', 'REL', 'OP', 'AND'].includes(nx.t))) {
        toks[k] = { t: 'WORD', src: t.src };
        if (pv.t === 'VAR') toks[k - 1] = { t: 'WORD', src: pv.src };
        continue;
      }
    }
    // ratios: "3 to 4", "the ratio is 3 to 4" -> 3:4 (not after from / limit / sum / "goes")
    if (t.t === 'TO' && toks[k - 1] && toks[k - 1].t === 'NUM' && toks[k + 1] && toks[k + 1].t === 'NUM'
      && (/ratioto/.test(t.src || '') || !(toks[k - 2] && toks[k - 2].t === 'WORD' && /^(add|added|adding|subtract|subtracted|multiply|divide|round|rounded|went|go|goes|going|increased?|decreased?|changed?|count|counting|set|close|up)$/i.test(toks[k - 2].src))
      && !toks.slice(0, k).some(u => ['FROM', 'LIM', 'BIGOP', 'INT', 'BETWEEN', 'EVAL'].includes(u.t) || (u.t === 'REL' && u.v === '\\to')))) {
      toks[k] = { t: 'REL', v: ':', src: t.src }; continue;
    }
    // "the 4th root of 16" -> \sqrt[4]{16}
    if (t.t === 'ORD' && toks[k + 1] && toks[k + 1].t === 'SQRT' && !toks[k + 1].v && /^root/.test(toks[k + 1].src || '')) {
      toks.splice(k, 2, { ...toks[k + 1], v: t.v, src: t.src + ' ' + toks[k + 1].src }); continue;
    }
    // "17 is a prime number", "40 square units": English, not a prime or a square
    if (t.t === 'POST' && toks[k + 1] && toks[k + 1].t === 'WORD' && ((t.v === "'" && /^prime$/i.test(t.src || '') && /^(numbers?|factors?|factori[sz]ation)$/i.test(toks[k + 1].src))
      || (/^(square|cubic)$/i.test(t.src || '') && /^(units?|feet|foot|inch(es)?|meters?|centimeters?|millimeters?|kilometers?|miles?|yards?|cm|m|ft|in)$/i.test(toks[k + 1].src)))) {
      toks[k] = { t: 'WORD', src: t.src }; continue;
    }
    // "20 percent of 50" -> 20\% \cdot 50; "2 out of 5" -> \frac{2}{5}
    if (t.t === 'POST' && t.v === '\\%' && toks[k + 1] && toks[k + 1].t === 'OF' && toks[k + 2] && ['NUM', 'VAR'].includes(toks[k + 2].t)) { toks[k + 1] = { t: 'OP', v: '*', src: 'of', dot: true }; }
    if (t.t === 'NUM' && toks[k + 1] && toks[k + 1].t === 'WORD' && /^out$/i.test(toks[k + 1].src) && toks[k + 2] && toks[k + 2].t === 'OF' && toks[k + 3] && toks[k + 3].t === 'NUM') {
      toks.splice(k + 1, 2, { t: 'OVER', src: 'out of' }); continue;
    }
    // mixed numbers: "3 and 1 half", "2 and 3 fourths", typed "1 1/2" -> 3\frac{1}{2}
    if (t.t === 'NUM' && /^\d+$/.test(t.v)) {
      const a = toks[k + 1], b = toks[k + 2];
      if (a && a.t === 'AND' && b && b.t === 'FRAC' && !b.whole && !(toks[k - 1] && ['FROM', 'BETWEEN'].includes(toks[k - 1].t))) {
        toks.splice(k, 3, { ...b, whole: t.v, src: t.src + ' ' + a.src + ' ' + b.src }); continue;
      }
      if (a && a.t === 'FRAC' && /\//.test(a.src || '') && !a.whole) { toks.splice(k, 2, { ...a, whole: t.v, src: t.src + ' ' + a.src }); continue; }
    }
    // R7b: "a one", "x 2", "theta two" -> subscript when a letter is directly followed by one digit
    if (on(opts, 'R7') && t.t === 'VAR' && (t.letter || t.greek) && toks[k + 1] && toks[k + 1].t === 'NUM' && /^\d$/.test(toks[k + 1].v)
      && !(toks[k - 1] && ['POW', 'ETHE', 'SUB'].includes(toks[k - 1].t)) && !(toks[k + 2] && ['NUM', 'FRAC'].includes(toks[k + 2].t))
      && !(t.src.toLowerCase() === 'a' && (!toks[k - 1] || ['WORD', 'FILLER'].includes(toks[k - 1].t)))) {
      toks.splice(k + 1, 0, { t: 'SUB', src: '', implied: true });
      k++;
      continue;
    }
    if (on(opts, 'R19')) {
      // "one over you" -> u
      // v1.45: not when a verb follows ("three times you get six", "at even times you will be here"): the person, and "times" is a word
      if (t.t === 'WORD' && /^you$/i.test(t.src) && toks[k - 1] && toks[k - 1].t === 'OP' && /^times$/i.test(toks[k - 1].src || '') && toks[k + 1] && PRONOUN_VERB.test(toks[k + 1].src || '')) { toks[k - 1] = { t: 'WORD', src: toks[k - 1].src }; continue; }
      if (t.t === 'WORD' && /^you$/i.test(t.src) && toks[k - 1] && ['OP', 'OVER', 'REL', 'POW', 'ETHE'].includes(toks[k - 1].t) && !(toks[k - 1].t === 'REL' && (toks[k - 1].weak || toks[k - 1].v === '\\mid'))) { toks[k] = { t: 'VAR', v: 'u', src: t.src, letter: true }; continue; }
      // "10 x 10" -> times
      if (t.t === 'VAR' && t.v === 'x' && toks[k - 1] && toks[k - 1].t === 'NUM' && toks[k + 1] && toks[k + 1].t === 'NUM' && /x/.test(t.src)) { toks[k] = { t: 'OP', v: '*', src: t.src }; continue; }
      // "partial f of the partial u" -> over
      if (t.t === 'OF' && toks[k + 1] && (toks[k + 1].t === 'PARTIAL' || (toks[k + 1].t === 'FILLER' && toks[k + 2] && toks[k + 2].t === 'PARTIAL'))) {
        let j = k - 1; while (j >= 0 && toks[j].t !== 'PARTIAL' && ['VAR', 'SUB', 'NUM'].includes(toks[j].t)) j--;
        if (j >= 0 && toks[j].t === 'PARTIAL') { toks[k] = { t: 'OVER', src: t.src }; if (toks[k + 1].t === 'FILLER') toks.splice(k + 1, 1); continue; }
      }
    }
    // "the y th partial of p", "the zth partial of n"
    if (on(opts, 'R10') && toks[k + 1] && toks[k + 1].t === 'PARTIAL') {
      if (t.t === 'ORD' && /^[a-z]$/.test(t.v)) { toks[k + 1].wrt = t.v; toks.splice(k, 1); k--; continue; }
    }
    if (on(opts, 'R10') && t.t === 'VAR' && t.letter && toks[k + 1] && toks[k + 1].t === 'WORD' && /^th$/i.test(toks[k + 1].src) && toks[k + 2] && toks[k + 2].t === 'PARTIAL') {
      toks[k + 2].wrt = t.v; toks.splice(k, 2); k--; continue;
    }
    // "d dx of sine x" -> d/dx ; "d squared y dx squared" -> d^2y / dx^2
    if (on(opts, 'R10') && t.t === 'VAR' && t.v === 'd' && toks[k + 1] && toks[k + 1].t === 'DIFF') { toks.splice(k + 1, 0, { t: 'OVER', src: '' }); continue; }
    if (on(opts, 'R10') && t.t === 'VAR' && t.v === 'd' && toks[k + 1] && toks[k + 1].t === 'POST' && toks[k + 1].v === '^2' && toks[k + 2] && toks[k + 2].t === 'VAR' && toks[k + 3] && toks[k + 3].t === 'DIFF') {
      toks.splice(k + 3, 0, { t: 'OVER', src: '' }); continue;
    }
    // "let u be 3x plus 2"
    if (t.t === 'WORD' && /^be$/i.test(t.src) && toks[k - 1] && toks[k - 1].t === 'VAR' && toks[k - 2] && /^let$/i.test(toks[k - 2].src || '')) { toks[k] = { t: 'REL', v: '=', src: t.src }; continue; }
    // "sigma from i equals 1 to n of" -> sum
    if (t.t === 'VAR' && t.v === '\\sigma' && toks[k + 1] && toks[k + 1].t === 'FROM') { toks[k] = { t: 'BIGOP', v: '\\sum', src: t.src }; continue; }
    // "d by dx" -> d over dx
    if (t.t === 'WORD' && t.src.toLowerCase() === 'by' && toks[k - 1] && (toks[k - 1].t === 'PARTIAL' || toks[k - 1].t === 'DIFF' || toks[k - 1].t === 'VAR' && toks[k - 1].v === 'd') && toks[k + 1] && (toks[k + 1].t === 'DIFF' || toks[k + 1].t === 'PARTIAL')) {
      toks[k] = { t: 'OVER', src: t.src }; continue;
    }
    // "plus c one" / "plus c2": a named constant, not "+ C"
    if (t.t === 'PLUSC' && /c$/i.test(t.src) && toks[k + 1] && ['NUM', 'SUB'].includes(toks[k + 1].t)) {
      toks.splice(k, 1, { t: 'OP', v: '+', src: 'plus' }, { t: 'VAR', v: 'c', src: 'c', letter: true }); k--; continue;
    }
    // K-12: "a x squared plus b x plus c" is the letter c. "plus c" means "+ C" only
    // when the sentence is about an integral / antiderivative.
    // a constant of integration ends the expression ("... over 2 plus c", "2x plus c right"); a letter c
    // goes on ("plus c over d", "plus c equals 0", "plus c where a is 2")
    const nxC = toks[k + 1];
    if (t.t === 'PLUSC' && !t.lowerC && /^plus c$/i.test(t.src) && nxC && !['COMMA', 'FILLER', 'AND', 'ELLIPSIS'].includes(nxC.t) && !toks.some(u => /integra|antideriv|anti-deriv|primitive/i.test(u.src || '') || u.t === 'INT' || (u.t === 'BIGOP' && /int/.test(u.v || '')))) {
      // outside calculus it is just the letter c: "a over b plus c over d", "the quantity b plus c equals"
      toks.splice(k, 1, { t: 'OP', v: '+', src: 'plus' }, { t: 'VAR', v: 'c', src: 'c', letter: true }); k--; continue;
    }
    // "by" between operators is the letters b y ("Ax plus By plus Cz")
    if (t.t === 'WORD' && /^(by|be|me|my|us|we|he|up|at|an|am|it|if|ax|ay)$/i.test(t.src) && on(opts, 'R1')) {
      const p = toks[k - 1], n = toks[k + 1];
      // v1.45: "at odd times we will be there": a pronoun before its verb, and "times" is a word
      if (p && p.t === 'OP' && /^times$/i.test(p.src || '') && n && PRONOUN_VERB.test(n.src || '') && /^(we|he|it|me|us)$/i.test(t.src)) { toks[k - 1] = { t: 'WORD', src: p.src }; continue; }
      if (p && p.t === 'OP' && (!n || n.t === 'OP' || n.t === 'REL')) {
        const letters = t.src.split('').map(c => ({ t: 'VAR', v: c === c.toUpperCase() && on(opts, 'R13') ? c : c.toLowerCase(), src: c, letter: true }));
        toks.splice(k, 1, ...letters);
      }
    }
  }
  // "n plus 1 squared" -> (n+1)^2, "x minus 3 squared" -> (x-3)^2, "a times x minus h squared" -> a(x-h)^2:
  // nobody squares a bare number out loud ("1 squared", "3 squared") in the middle of a formula
  if (on(opts, 'R2')) for (let k = 0; k + 3 < toks.length; k++) {
    const v = toks[k], o = toks[k + 1], n = toks[k + 2], p = toks[k + 3];
    // "3 minus lambda squared minus 1 equals 0" -> (3 - \lambda)^2: a characteristic polynomial
    const lamOk = v.t === 'NUM' && o.t === 'OP' && o.v === '-' && n.t === 'VAR' && n.v === '\\lambda' && p.t === 'POST' && p.v === '^2' && (!toks[k - 1] || ['REL', 'COMMA'].includes(toks[k - 1].t));
    if (lamOk) { toks.splice(k + 3, 0, { t: 'RPAR', src: '' }); toks.splice(k, 0, { t: 'LPAR', src: '' }); k += 4; continue; }
    if (!(v.t === 'VAR' && v.letter && o.t === 'OP' && ['+', '-'].includes(o.v) && p.t === 'POST' && /^\^[23]$/.test(p.v) && !p.weak)) continue;
    let a = k; if (toks[a - 1] && toks[a - 1].t === 'NUM' && !(toks[a - 2] && ['SUB', 'POW'].includes(toks[a - 2].t))) a--;
    const pre = toks[a - 1];
    const numOk = n.t === 'NUM' && n.v !== '0' && (!pre || ['REL', 'COMMA', 'AND', 'OP', 'WORD', 'FILLER', 'OVER', 'ALLOVER', 'OF', 'AS'].includes(pre.t));
    const varOk = n.t === 'VAR' && n.letter && pre && pre.t === 'OP' && pre.v === '*';
    // "e to the negative x minus mu squared over 2 sigma squared": the normal curve's exponent
    const gaussOk = n.t === 'VAR' && pre && (pre.t === 'NEG' || (pre.t === 'OP' && pre.v === '-')) && toks[a - 2] && toks[a - 2].t === 'ETHE';
    if (!(numOk || varOk || gaussOk)) continue;
    if (pre && pre.t === 'OF' && !(toks[a - 2] && toks[a - 2].t === 'SQRT')) continue; // "f of x plus 1 squared"
    if (toks.slice(0, a).some(u => u.t === 'QTY' || u.t === 'LPAR') && !toks.slice(0, a).some(u => u.t === 'RPAR')) continue;
    toks.splice(k + 3, 0, { t: 'RPAR', src: '' }); toks.splice(a, 0, { t: 'LPAR', src: '' }); k += 4;
  }
  // ratio test: "a n plus 1 over a n" -> a_{n+1} / a_n
  for (let k = 0; k + 6 < toks.length; k++) {
    const [a, n, p1, o, ov, a2, n2] = toks.slice(k, k + 7);
    if (a.t === 'VAR' && a.letter && n.t === 'VAR' && /^[nk]$/.test(n.v) && p1.t === 'OP' && p1.v === '+' && o.t === 'NUM' && o.v === '1' && ov.t === 'OVER'
      && a2.t === 'VAR' && a2.v === a.v && n2.t === 'VAR' && n2.v === n.v && a.v !== n.v && !(toks[k - 1] && ['NUM', 'VAR'].includes(toks[k - 1].t))) {
      toks.splice(k, 7, a, { t: 'SUB', src: '', implied: true }, { t: 'LPAR', src: '', implied: true, subGroup: true }, n, p1, o, { t: 'RPAR', src: '', implied: true }, ov, a2, { t: 'SUB', src: '', implied: true }, n2);
    }
  }
  // sums: "the sum from i equals 1 to n of f of x i delta x" -> x_i. Inside a sum, a letter said
  // right after another letter is its index when it is the summation index
  for (let k = 0; k + 3 < toks.length; k++) {
    if (toks[k].t !== 'BIGOP' || !on(opts, 'R7')) continue;
    let q = k + 1; if (toks[q] && toks[q].t === 'FROM') q++;
    if (!(toks[q] && toks[q].t === 'VAR' && toks[q].letter && toks[q + 1] && toks[q + 1].t === 'REL' && toks[q + 1].v === '=')) continue;
    const idx = toks[q].v;
    if (!/^[ijkn]$/.test(idx)) continue;
    let of = q + 2; while (toks[of] && !['OF', 'COMMA'].includes(toks[of].t)) of++;
    if (!toks[of] || toks[of].t !== 'OF') continue;
    for (let j = of + 1; j + 1 < toks.length && toks[j].t !== 'COMMA'; j++) {
      const a = toks[j], b = toks[j + 1], pv = toks[j - 1], nx = toks[j + 2];
      if (a.t === 'VAR' && a.letter && !['e', 'd', 'i', idx].includes(a.v) && b.t === 'VAR' && b.letter && b.v === idx && !b.capital
        && !(pv && ['POW', 'ETHE', 'SUB'].includes(pv.t)) && !(nx && ['SUB', 'OF'].includes(nx.t)) && !(nx && nx.t === 'POST' && /^['_]/.test(nx.v))) {
        toks.splice(j + 1, 0, { t: 'SUB', src: '', implied: true }); j += 2;
      }
    }
  }
  // R16b: "lambda minus 2 times lambda minus 3" -> (lambda - 2)(lambda - 3)
  if (on(opts, 'R16')) {
    const atom = (x) => x && (x.t === 'NUM' || (x.t === 'VAR'));
    const pm = (x) => x && x.t === 'OP' && (x.v === '+' || x.v === '-');
    const bound = (x) => !x || ['REL', 'COMMA', 'AND', 'WORD', 'FILLER', 'AS'].includes(x.t) || (x.t === 'OP' && x.v === '*');
    for (let k = 3; k < toks.length - 3; k++) {
      const t = toks[k];
      if (!(t.t === 'OP' && t.v === '*')) continue;
      if (atom(toks[k - 3]) && pm(toks[k - 2]) && atom(toks[k - 1]) && bound(toks[k - 4])
        && atom(toks[k + 1]) && pm(toks[k + 2]) && atom(toks[k + 3]) && (bound(toks[k + 4]))) {
        const L = (src) => ({ t: 'LPAR', src: '', implied: true, binom: true }), R = () => ({ t: 'RPAR', src: '', implied: true });
        toks.splice(k + 4, 0, R()); toks.splice(k + 1, 0, L());
        toks.splice(k, 0, R()); toks.splice(k - 3, 0, L());
        toks.binomTimes = true;
        k += 6;
      }
    }
  }
  // "a sub 1 plus n minus 1 times d" -> a_1 + (n - 1)d: nobody says "1 times d" for d, so the 1 belongs to "n minus 1"
  if (on(opts, 'R16')) for (let k = 3; k < toks.length - 1; k++) {
    const t = toks[k]; if (!(t.t === 'OP' && t.v === '*')) continue;
    const one = toks[k - 1], pm1 = toks[k - 2], v = toks[k - 3], pre = toks[k - 4], nx = toks[k + 1];
    if (one.t === 'NUM' && one.v === '1' && pm1.t === 'OP' && ['+', '-'].includes(pm1.v) && v.t === 'VAR' && v.letter && !(pre && ['SUB', 'POW', 'ETHE', 'VAR', 'NUM', 'LPAR', 'OF', 'QTY', 'FUNC'].includes(pre.t))
      && nx && ['VAR', 'NUM', 'QTY', 'LPAR', 'FUNC', 'SQRT'].includes(nx.t)) { toks.splice(k, 0, { t: 'RPAR', src: '' }); toks.splice(k - 3, 0, { t: 'LPAR', src: '' }); k += 2; }
  }
  // geometry: "is congruent to" between triangles, angles or segments is \cong
  if (toks.some(t => t.geo)) toks.forEach(t => { if (t.t === 'REL' && t.v === '\\equiv' && /congruent/i.test(t.src || '')) t.v = '\\cong'; });
  // "... over 2 quantity squared" at the end: the whole expression is squared
  for (let k = 0; k < toks.length - 1; k++) {
    if (toks[k].t === 'QTY' && toks[k + 1].t === 'POST' && /^\^/.test(toks[k + 1].v)) {
      const nx = toks[k + 2];
      if (!nx || ['REL', 'COMMA', 'AND'].includes(nx.t)) { toks.splice(k, 2, { t: 'ALLPOST', v: toks[k + 1].v, src: toks[k].src + ' ' + toks[k + 1].src }); }
    }
  }
  // quantum: "h bar over i d dx" -> the derivative operator after the fraction, not one big fraction
  for (let k = 0; k < toks.length - 3; k++) {
    if (toks[k].t === 'VAR' && toks[k].v === '\\frac{\\hbar}{i}' && toks[k + 1].t === 'VAR' && toks[k + 1].v === 'd' && toks[k + 2].t === 'OVER' && toks[k + 3].t === 'DIFF') {
      toks.splice(k + 1, 3, { t: 'VAR', v: '\\frac{d}{d' + toks[k + 3].v + '}', src: 'd d' + toks[k + 3].v });
      if (toks[k + 2] && toks[k + 2].t === 'OF' && toks[k + 3] && toks[k + 3].t === 'VAR') toks.splice(k + 2, 1);
    }
  }
  // v1.36: "x into 4 minus x square square root divided by 2": a root said after its content and before "over" / plus / minus / a word
  // covers the sum before it (back to "times", a relation or a word) and is closed there
  for (let k = 2; k < toks.length; k++) {
    const t = toks[k], nx = toks[k + 1];
    if (t.t !== 'SQRT' || t.v || !/^(square )?root$/i.test(t.src || '') || !['POST', 'VAR', 'NUM'].includes(toks[k - 1].t)) continue;
    if (!nx || !(['OVER', 'WORD', 'FILLER'].includes(nx.t) || (nx.t === 'OP' && ['+', '-'].includes(nx.v)))) continue;
    let a2 = k - 1, sum = false;
    while (a2 > 0 && (['VAR', 'NUM', 'POST', 'SUB'].includes(toks[a2 - 1].t) || (toks[a2 - 1].t === 'OP' && ['+', '-'].includes(toks[a2 - 1].v)))) { a2--; if (toks[a2].t === 'OP') sum = true; }
    while (a2 < k && toks[a2].t === 'OP') a2++;
    if (!sum || toks.slice(a2, k).some(u => u.t === 'SQRT') || !toks.slice(a2, k).some(u => u.t === 'POST' && /^\^/.test(u.v || ''))) continue;
    toks.splice(k, 1, { t: 'RPAR', src: '' });
    toks.splice(a2, 0, { t: 'SQRT', src: t.src, closed: true }, { t: 'LPAR', src: '' });
    k += 2;
  }
  // v1.38: "square root of x squared plus y squared divided by x": a sum of two squares under a root is closed before "divided by"
  for (let k = 0; k + 7 < toks.length; k++) {
    const T = toks;
    if (T[k].t === 'SQRT' && !T[k].v && !T[k].closed && T[k + 1].t === 'VAR' && T[k + 2].t === 'POST' && T[k + 2].v === '^2' && T[k + 3].t === 'OP' && ['+', '-'].includes(T[k + 3].v)
      && T[k + 4].t === 'VAR' && T[k + 5].t === 'POST' && T[k + 5].v === '^2' && T[k + 6].t === 'OVER' && T[k + 6].v === 'div') {
      T[k].closed = true; T.splice(k + 6, 0, { t: 'RPAR', src: '' }); T.splice(k + 1, 0, { t: 'LPAR', src: '' }); k += 7;
    }
  }
  // v1.34: "one half m1 plus m2 times v prime squared": two masses added and then "times": the sum is the factor, (m_1 + m_2)
  if (on(opts, 'R28')) for (let k = 0; k + 7 < toks.length; k++) {
    const T = toks.slice(k, k + 8), L = (t) => t.t === 'VAR' && t.letter, pv = toks[k - 1];
    if (L(T[0]) && T[1].t === 'SUB' && T[2].t === 'NUM' && T[3].t === 'OP' && /^[+-]$/.test(T[3].v) && L(T[4]) && T[4].v === T[0].v && T[5].t === 'SUB' && T[6].t === 'NUM' && T[6].v !== T[2].v
      && T[7].t === 'OP' && T[7].v === '*' && /times/i.test(T[7].src || '') && toks[k + 8] && toks[k + 8].t === 'VAR' && toks[k + 8].v !== T[0].v
      && (pv && pv.t === 'FRAC' || ((!pv || pv.t === 'REL') && T[0].v === 'm'))) {
      toks.splice(k + 7, 0, { t: 'RPAR', src: '' }); toks.splice(k, 0, { t: 'LPAR', src: '' }); k += 8;
    }
  }
  // "a times 1 minus cosine theta", "4 times 1 plus 7 times e to the minus 5 t": nobody multiplies by 1 aloud, so the 1 opens a group
  // that runs to the end of the expression: a(1 - cos theta). Plain arithmetic ("2 times 1 plus 3") is left alone. (v1.31)
  if (on(opts, 'R28')) for (let k = 1; k + 3 < toks.length; k++) {
    const t = toks[k];
    if (!(t.t === 'OP' && t.v === '*' && /times/i.test(t.src || '') && toks[k + 1].t === 'NUM' && toks[k + 1].v === '1' && toks[k + 2].t === 'OP' && /^[+-]$/.test(toks[k + 2].v))) continue;
    const pv = toks[k - 1];
    if (!pv || !['VAR', 'NUM', 'POST', 'RPAR'].includes(pv.t)) continue;
    let e = k + 3;
    while (e < toks.length && !['REL', 'COMMA', 'AND', 'WORD', 'FILLER', 'DIFF', 'ALLOVER', 'RPAR', 'LPAR', 'QTY', 'EVAL', 'FROM', 'INT', 'PLUSC', 'OVER'].includes(toks[e].t)) e++;
    const rest = toks.slice(k + 3, e);
    if (!rest.length || ['OP', 'POW', 'SUB', 'OF'].includes(rest[rest.length - 1].t)) continue;
    if (toks[e] && ['LPAR', 'RPAR', 'QTY', 'OVER', 'ALLOVER'].includes(toks[e].t)) continue;
    // "p to the k times 1 minus p to the n minus k", "p times 1 plus r to the t": a power right after the letter belongs to the older idioms
    if (rest[0].t === 'VAR' && rest[1] && ['POW', 'POST'].includes(rest[1].t)) continue;
    if (!rest.some((u) => ['VAR', 'FUNC', 'ETHE', 'SQRT'].includes(u.t))) continue;
    toks.splice(e, 0, { t: 'RPAR', src: '' }); toks.splice(k + 1, 0, { t: 'LPAR', src: '' }); k = e + 1;
  }
  return toks;
}

/* ----------------------------------------------------------------------- */
/* Step 3. Find the math in a sentence (R14)                                */
/* ----------------------------------------------------------------------- */

const STRONG = new Set(['NUM', 'FRAC', 'OP', 'OVER', 'ALLOVER', 'POW', 'POST', 'SUB', 'QTY', 'LPAR', 'RPAR', 'ABS', 'NORM', 'SQRT', 'INT',
  'BIGOP', 'LIM', 'DIFF', 'PARTIAL', 'PREFIX', 'FUNC', 'LOGBASE', 'ETHE', 'PLUSC', 'ELLIPSIS', 'DERIV', 'PDERIV', 'REL', 'NEG', 'DOT',
  'DOTPROD', 'ALLPOST', 'POWEND', 'EVAL', 'WRT', 'INNER', 'POS', 'REGION', 'CHOOSE']);

function segmentTokens(toks, opts) {
  // Mark each token as math or text.
  const n = toks.length;
  const isMath = new Array(n).fill(false);
  for (let k = 0; k < n; k++) {
    const t = toks[k];
    if (t.t === 'WORD' || t.t === 'FILLER') continue;
    if (t.t === 'VAR') {
      const lw = t.src.toLowerCase();
      if (t.letter && (lw === 'a' || lw === 'i') && on(opts, 'R14')) {
        // article "a" / pronoun "I": text when an ordinary word follows, or when
        // nothing mathematical is on either side
        const nx = toks[k + 1], pv = toks[k - 1];
        const mathy = (x) => x && !['WORD', 'FILLER', 'COMMA', 'AND'].includes(x.t);
        if (nx && (nx.t === 'WORD' || nx.t === 'FILLER') && !(pv && ['OP', 'OVER', 'POW', 'ETHE'].includes(pv.t))) continue;
        if (lw === 'a' && nx && nx.t === 'NUM' && (!pv || pv.t === 'WORD' || pv.t === 'FILLER')) continue;
        if (lw === 'a' && nx && ['DERIV', 'LIM', 'INT', 'BIGOP', 'PDERIV'].includes(nx.t)) continue;
        if (lw === 'a' && nx && nx.t === 'OP' && nx.v === '-' && toks[k + 2] && toks[k + 2].t === 'NUM' && (!pv || pv.t === 'WORD' || pv.t === 'FILLER')) continue;
        if (!mathy(nx) && !mathy(pv)) continue;
      }
      isMath[k] = true; continue;
    }
    if (t.t === 'ORD') { const pv = toks[k - 1]; if (pv && (pv.t === 'POW' || pv.t === 'NUM' || (['OP', 'NEG'].includes(pv.t) && toks[k - 2] && toks[k - 2].t === 'POW'))) isMath[k] = true; continue; }
    // R14c: an operator word with nothing to act on is a noun ("a limit to how much", "the integral of that", "Riemann sum")
    if (['INT', 'BIGOP', 'LIM', 'DERIV', 'PDERIV'].includes(t.t) && on(opts, 'R14')) {
      let j = k + 1; while (toks[j] && ['OF', 'TO'].includes(toks[j].t)) j++;
      const nx = toks[j];
      // an integral keeps its sign when math follows within a few words: "integral of hyperbolic xi x dx",
      // "integral along C of F dot dr", "integral for minus pi over 2 ..." (misheard "from")
      const talk = (x) => x && (['WORD', 'FILLER', 'OF', 'TO'].includes(x.t) || (x.t === 'REL' && /going to|gonna/i.test(x.src || '')));
      if (t.t === 'INT' && nx && talk(nx) && !['OF', 'TO'].includes(nx.t)) {
        let q = j; while (talk(toks[q]) && q - j < 4) q++;
        let m = toks[q];
        // a longer aside is fine when the integrand and its differential follow:
        // "the integral I'm going to pull the pi out of 1 over x squared from 1 to infinity dx"
        if (!m || talk(m)) {
          let e = j; while (talk(toks[e]) && e - j < 10) e++;
          let d = e; while (toks[d] && !['COMMA', 'INT'].includes(toks[d].t) && d - e < 15 && toks[d].t !== 'DIFF') d++;
          if (toks[e] && toks[d] && toks[d].t === 'DIFF') { q = e; m = toks[q]; }
        }
        // words inside the integrand ("pull the pi out of 1 over x squared ... dx") are skipped too,
        // when its differential follows in the same sentence
        if (m && !talk(m) && m.t !== 'COMMA') {
          let d = q; while (toks[d] && !['COMMA', 'INT', 'REL'].includes(toks[d].t) && d - q < 15 && toks[d].t !== 'DIFF') d++;
          if (toks[d] && toks[d].t === 'DIFF') {
            for (let b = q; b < d; b++) {
              const x = toks[b];
              if (['WORD', 'FILLER'].includes(x.t)) x.bridge = true;
              // "pull the pi out of 1 over x": the "of" after skipped words joins two factors
              else if (x.t === 'OF' && toks[b - 1].bridge && b - 1 > q) toks[b] = { t: 'OP', v: '*', src: x.src };
            }
          }
        }
        // "integral of the probability density function from minus infinity to x" keeps its sign;
        // "integral to start out with it's from 1 to e" does not
        const ofFrom = m && m.t === 'FROM' && ((toks[k + 1] && toks[k + 1].t === 'OF') || / of$/.test(t.src || ''));
        if (m && (ofFrom || !['WORD', 'FILLER', 'COMMA', 'REL', 'FROM', 'TO', 'AS', 'AND', 'EVAL'].includes(m.t)) && !(m.t === 'VAR' && m.letter && /^[ai]$/i.test(m.src) && toks[q + 1] && toks[q + 1].t === 'WORD')) {
          for (let b = k + 1; b < q; b++) if (['WORD', 'FILLER', 'REL'].includes(toks[b].t)) toks[b].bridge = true;
          isMath[k] = true; continue;
        }
      }
      if (!nx || ['WORD', 'FILLER', 'COMMA'].includes(nx.t) || (nx.t === 'REL') || (nx.t === 'VAR' && nx.letter && /^a$/i.test(nx.src) && toks[j + 1] && toks[j + 1].t === 'WORD')) continue;
    }
    isMath[k] = true;
  }
  if (!on(opts, 'R14')) {
    // ablation: treat every token except words as math, one run
    return [{ type: 'math', toks: toks.filter(t => t.t !== 'WORD' && t.t !== 'FILLER') }];
  }
  // fillers between math tokens join the run
  for (let k = 0; k < n; k++) {
    // "the antiderivative of secant squared, we know it's tangent x": "we know" before a relation is an aside
    if (toks[k].t === 'WORD' && /^(we|you)$/i.test(toks[k].src) && toks[k + 1] && toks[k + 1].t === 'WORD' && /^know$/i.test(toks[k + 1].src)
      && k > 0 && isMath[k - 1] && toks[k + 2] && toks[k + 2].t === 'REL' && toks[k + 2].v === '=' && toks[k + 3] && isMath[k + 3]) { toks[k].bridge = true; toks[k + 1].bridge = true; }
    if (toks[k].t === 'FILLER' || (toks[k].t === 'WORD' && /^(the|that|this|which|we|get|have|i|then)$/i.test(toks[k].src) && false)) {
      let a = k - 1; while (a >= 0 && toks[a].t === 'FILLER') a--;
      let b = k + 1; while (b < n && toks[b].t === 'FILLER') b++;
      // v1.39: "dx and remember from last time that ...": a filler before "from" / "to" that only leads into talk is talk too
      if (b < n && ['FROM', 'TO', 'AS'].includes(toks[b].t) && (!toks[b + 1] || ['WORD', 'FILLER'].includes(toks[b + 1].t))) continue;
      if (a >= 0 && b < n && isMath[a] && isMath[b]) {
        // "... is root 3 over 2 so root 3 over 2 times 2 ...": "so" after a finished term of a statement, before a new term, ends the formula
        if (/^so$/i.test(toks[k].src) && ['NUM', 'VAR', 'POST', 'RPAR', 'DIFF', 'PLUSC'].includes(toks[a].t) && ['NUM', 'SQRT', 'FUNC', 'INT', 'ETHE'].includes(toks[b].t)
          && toks.slice(0, k).some(x => x.t === 'REL') && !toks.slice(b, b + 4).some(x => x.t === 'REL')) continue;
        toks[k].bridge = true;
        // R14b: "u equals ln x so du equals ..." - "so"/"then" between two statements splits them
        if (/^(so|then)$/i.test(toks[k].src) && toks.slice(0, k).some(x => x.t === 'REL' && !x.weak || x.t === 'REL' && x.v === '=')
          && toks.slice(b, b + 4).some(x => x.t === 'REL')) { toks[k] = { t: 'COMMA', src: toks[k].src, soft: true }; isMath[k] = true; }
      }
    }
  }
  // v1.40: no word may vanish. A formula is drawn across plain words only when every one of them is an empty word
  // ("so", "the", "just", "well"); a run with a word that says something ("remember", "indeed", "we know", "instead of")
  // stays on screen as words, and the formula is split around it.
  // "... was exactly equal to r to the n": the word is shown, and the formula after it still starts with its equals sign
  const keepEquals = (q) => { if (toks[q] && toks[q].t === 'REL' && toks[q].v === '=' && isMath[q] && toks[q + 1] && isMath[q + 1]) toks[q].keep = true; };
  if (on(opts, 'R30')) {
    for (let k = 0; k < n; k++) {
      // (words a rule bridges on purpose, "line a b is parallel to line c d", "with 24 degrees of freedom", are part of the formula)
      // Plain WORDs bridged inside an integral ("integrate the function over the entire set of dt") are still drawn across:
      // showing them split the integral from its dx on the bench (v1.40 try). They are counted by tools/lost-words.mjs.
      const plain = (t) => t.bridge && !t.used && t.t === 'FILLER';
      if (!plain(toks[k])) continue;
      let e = k; while (e + 1 < n && plain(toks[e + 1])) e++;
      if (toks.slice(k, e + 1).some(t => !SILENT_WORDS.has(String(t.src || '').toLowerCase()))) { for (let q = k; q <= e; q++) { toks[q].bridge = false; isMath[q] = false; } keepEquals(e + 1); }
      k = e;
    }
    // v1.41: "... quantity x plus 4 the x intercepts are ...": "the", a letter and a plain word is a name ("the x intercepts", "the y axis"), not part of the formula before it
    for (let k = 1; k + 2 < n; k++) {
      if (toks[k].t === 'FILLER' && /^the$/i.test(toks[k].src || '') && toks[k + 1].t === 'VAR' && toks[k + 1].letter && toks[k + 2].t === 'WORD'
        && /^(intercepts?|axis|axes|coordinates?|values?|terms?|direction|variable|component|side|part)$/i.test(toks[k + 2].src || '')) { toks[k].bridge = false; isMath[k] = false; isMath[k + 1] = false; toks[k + 1] = { t: 'WORD', src: toks[k + 1].src }; }
    }
    // the same at the edges of a formula: "basically 0", "e here", "indeed equal to 6"
    for (let k = 0; k < n; k++) {
      if (toks[k].t !== 'FILLER' || !isMath[k] && !toks[k].bridge) continue;
      const pm = k > 0 && (isMath[k - 1] || toks[k - 1].bridge), nm = k + 1 < n && (isMath[k + 1] || toks[k + 1].bridge);
      if (!(pm && nm) || !SILENT_WORDS.has(String(toks[k].src || '').toLowerCase())) { toks[k].bridge = false; isMath[k] = false; if (!SILENT_WORDS.has(String(toks[k].src || '').toLowerCase())) keepEquals(k + 1); }
    }
  }
  const segs = [];
  let cur = null;
  for (let k = 0; k < n; k++) {
    const t = toks[k];
    const m = isMath[k] || t.bridge;
    if (m) {
      if (!cur || cur.type !== 'math') { cur = { type: 'math', toks: [] }; segs.push(cur); }
      cur.toks.push(t); // bridges stay in the segment (shown in "spoken"), the parser skips them
    } else {
      if (!cur || cur.type !== 'text') { cur = { type: 'text', toks: [] }; segs.push(cur); }
      cur.toks.push(t);
    }
  }
  // trim weak edges of math runs back into text
  const edgeWeak = (t) => ['REL', 'AND', 'COMMA', 'OF', 'TO', 'FROM', 'AS', 'WRT', 'EVAL', 'POWEND', 'OVER', 'ALLOVER'].includes(t.t)
    && !(t.t === 'REL' && !t.weak && false);
  const out = [];
  for (const s of segs) {
    if (s.type !== 'math') { out.push(s); continue; }
    let a = 0, b = s.toks.length;
    while (a < b && !s.toks[a].keep && (edgeWeak(s.toks[a]) && !(s.toks[a].t === 'REL' && !s.toks[a].weak && s.toks[a].v !== '=')) && s.toks[a].t !== 'OP'
      && !(s.toks[a].t === 'EVAL' && (s.toks[a].from || (s.toks[a + 1] && s.toks[a + 1].t === 'FROM')))) a++;
    while (b > a && (edgeWeak(s.toks[b - 1]) || (s.toks[b - 1].t === 'OP' && s.toks[b - 1].v !== '\\pm'))
      && !(s.toks[b - 1].t === 'POWEND' && b - 2 >= a && ['ORD', 'NUM', 'VAR'].includes(s.toks[b - 2].t))) b--;
    if (a > 0) out.push({ type: 'text', toks: s.toks.slice(0, a) });
    const core = s.toks.slice(a, b);
    if (core.length) {
      // a run that is only a lone weak word is text
      let strong = core.some(t => STRONG.has(t.t) && !(t.t === 'REL' && t.weak)) || core.some(t => t.t === 'VAR');
      const real = core.filter(t => !t.bridge && t.t !== 'COMMA');
      // a run of only relations ("element of"), or a lone spoken "one" / "page 3", is text
      if (real.every(t => t.t === 'REL')) strong = false;
      if (real.length === 1 && real[0].t === 'NUM' && (/^[a-z]+$/i.test(real[0].src) && real[0].v === '1'
        || (s.toks[a - 1] || out.length && 0) && false)) strong = false;
      const pvw = a > 0 ? s.toks[a - 1] : null;
      // "it's from 1 to e": bounds with nothing to put them on stay words (not after "the interval")
      if (real.length === 3 && ['NUM', 'VAR'].includes(real[0].t) && real[1].t === 'TO' && ['NUM', 'VAR'].includes(real[2].t) && pvw && pvw.t === 'FROM'
        && !toks.some(u => u.t === 'WORD' && /^(intervals?|range)$/i.test(u.src))) strong = false;
      out.push(strong ? { type: 'math', toks: core } : { type: 'text', toks: core });
    }
    if (b < s.toks.length) out.push({ type: 'text', toks: s.toks.slice(b) });
  }
  // "problem 5", "page 3": a lone number right after a counting noun is text
  for (let q = 1; q < out.length; q++) {
    const s2 = out[q], pv = out[q - 1];
    if (s2.type === 'math' && s2.toks.length === 1 && s2.toks[0].t === 'NUM' && pv.type === 'text'
      && /^(problem|page|chapter|section|question|exercise|lecture|example|exam|homework|unit|week|day|step|part|number|lesson|slide|figure|table)s?$/i.test(pv.toks[pv.toks.length - 1].src || '')) s2.type = 'text';
  }
  // merge adjacent text
  const merged = [];
  for (const s of out) {
    const last = merged[merged.length - 1];
    if (last && last.type === 'text' && s.type === 'text') last.toks.push(...s.toks);
    else merged.push(s);
  }
  return merged;
}

/* ----------------------------------------------------------------------- */
/* Step 4. Parser: tokens -> tree                                            */
/* ----------------------------------------------------------------------- */

class Parser {
  constructor(toks, opts) {
    this.toks = toks; this.i = 0; this.opts = opts || {}; this.flags = [];
    this.stop = [];
  }
  peek(o = 0) { return this.toks[this.i + o]; }
  next() { return this.toks[this.i++]; }
  at(t, v) { const k = this.peek(); return k && k.t === t && (v === undefined || k.v === v); }
  flag(f) { if (!this.flags.includes(f)) this.flags.push(f); }
  r(rule) { return on(this.opts, rule); }
  stopped() {
    const k = this.peek();
    if (!k) return true;
    for (const s of this.stop) if (s(k, this)) return true;
    return false;
  }
  withStop(fn, body) { this.stop.push(fn); try { return body(); } finally { this.stop.pop(); } }

  // sequence := relation ((COMMA|AND) relation)*
  parseSequence() {
    const items = [];
    let guard = 0;
    while (this.i < this.toks.length && guard++ < 500) {
      while (this.at('COMMA') || this.at('AND')) this.next();
      if (this.i >= this.toks.length) break;
      if (this.at('ELLIPSIS')) { this.next(); items.push({ k: 'raw', v: '\\ldots' }); continue; }
      // ", all over 2" / ", times x" / ", plus 3" continue the previous expression
      if (items.length && items[items.length - 1].k !== 'rel' && (this.at('ALLOVER') || this.at('OP') && ['*', '+', '-'].includes(this.peek().v) && this.peek(1) && this.canStartAtom(this.peek(1)))) {
        const prev = items.pop();
        const op = this.next();
        const right = op.t === 'ALLOVER' ? this.parseTerm() : (op.v === '*' ? this.parseTerm() : this.parseTerm());
        if (op.t === 'ALLOVER') items.push({ k: 'frac', num: prev, den: right || { k: 'raw', v: '' } });
        else if (op.v === '*') items.push({ k: 'mul', l: prev.k === 'add' ? { k: 'group', e: prev, open: '(', close: ')' } : prev, r: right || { k: 'raw', v: '' }, op: 'times' });
        else items.push({ k: 'add', terms: [prev, right || { k: 'raw', v: '' }], ops: ['+', op.v] });
        continue;
      }
      const start = this.i;
      let e = this.parseRelation();
      // "find the antiderivative of x cubed, 10 x to the 4th, ...": each item of the list is its own integral
      if (e && e.k === 'int' && !e.lo && /antideriv|integrate/i.test(e.src || '')) this.antiList = true;
      else if (e && this.antiList && this.r('R20') && !['rel', 'int', 'seq'].includes(e.k) && guessVariable(e) && /[a-z]/i.test(latexOf(e))) {
        e = { k: 'int', op: '\\int', lo: null, hi: null, body: e, diffs: [guessVariable(e)] }; this.flag('implied-integral');
      } else if (e) this.antiList = false;
      if (e) items.push(e);
      if (this.i === start) { // could not use this token: skip it
        const t = this.next();
        if (t && !['OF', 'TO', 'FROM', 'AS', 'RPAR', 'POWEND', 'WRT', 'EVAL', 'ORD'].includes(t.t)) this.flag('skipped:' + t.t);
      }
    }
    if (items.length === 1) return items[0];
    return { k: 'seq', items };
  }

  parseRelation() {
    const rel = this.parseRelation0();
    // "secant squared is equal to tangent x": a trig name said without its argument takes the
    // argument the other trig functions in the same statement have
    if (rel && rel.k === 'rel' && this.r('R8')) {
      const bare = bareTrig(rel); const vars = [...new Set(trigArgVars(rel))];
      if (bare.length && vars.length === 1) { for (const b of bare) b.arg = { k: 'var', v: vars[0], letter: true }; this.flag('implied-argument'); }
    }
    // R20: an indefinite integral equal to something gets "+ C" ("the antiderivative of cos x is sin x")
    if (rel && rel.k === 'rel' && this.r('R20') && rel.parts[0] && rel.parts[0].k === 'int' && !rel.parts[0].lo && !rel.parts[0].hi && rel.ops[0] === '=' && rel.parts.length === 2 && rel.parts[1]
      // v1.22: not for double, triple, closed or line integrals ("integral of F dot dr is f at the end minus ...")
      && !(this.r('R25') && (rel.parts[0].op !== '\\int' || rel.parts[0].dotDiff || rel.parts[0].diffs.some(d => /^(r|\\vec\{r\})$/.test(d)) || /\\i+n?t|\\oint/.test(latexOf(rel.parts[1]))))) {
      const rhs = rel.parts[1];
      if (!/(^|[^a-zA-Z\\])[cC]\b/.test(latexOf(rhs))) {
        rel.parts[1] = rhs.k === 'add' ? { k: 'add', terms: [...rhs.terms, { k: 'var', v: 'C' }], ops: [...rhs.ops, '+'] } : { k: 'add', terms: [rhs, { k: 'var', v: 'C' }], ops: ['+', '+'] };
        rel.addedC = true;
      }
    }
    return rel;
  }

  parseRelation0() {
    let left = this.parseAdditive();
    const parts = [left];
    const ops = [];
    while (this.at('REL') && !this.stopped()) {
      const op = this.next();
      if (this.stopped() || this.at('COMMA') || this.at('AND')) { break; }
      const saveRhs = this.inRelRhs; this.inRelRhs = true;
      const right = this.parseAdditive();
      this.inRelRhs = saveRhs;
      if (!right) break;
      ops.push(op.v); parts.push(right);
    }
    if (!left && parts.length === 1) return null;
    if (ops.length === 0) return left;
    return { k: 'rel', parts, ops };
  }

  termEnds() { // tokens that end an additive expression
    const k = this.peek();
    return !k || this.stopped() || ['REL', 'COMMA', 'AND', 'RPAR', 'POWEND', 'TO', 'AS', 'WRT', 'EVAL'].includes(k.t);
  }

  parseAdditive() {
    let first = this.parseSigned();
    if (!first) return null;
    const terms = [first];
    const ops = ['+'];
    while (!this.stopped()) {
      const k = this.peek();
      if (!k) break;
      if (k.t === 'OP' && ['+', '-', '\\pm', '\\mp', '\\cup', '\\cap', '\\oplus', '\\bmod', '\\vee', '\\wedge'].includes(k.v)) {
        this.next();
        if (this.termEnds()) { this.flag('dangling-op'); break; }
        if (this.at('ELLIPSIS')) {
          this.next(); ops.push(k.v); terms.push({ k: 'raw', v: '\\ldots' });
          // "plus up to a n n": the last term follows without another plus
          if (!this.termEnds() && this.canStartAtom(this.peek())) { const t2 = this.parseTerm(); if (t2) { ops.push(k.v); terms.push(t2); } }
          continue;
        }
        let t;
        if ((this.at('OP') && this.peek().v === '-') || this.at('NEG')) { this.next(); const f = this.parseTerm(); t = f ? { k: 'neg', op: '-', e: f } : null; }
        else t = this.parseTerm();
        if (!t) break;
        ops.push(k.v); terms.push(t);
        continue;
      }
      if (k.t === 'PLUSC') { this.next(); ops.push('+'); terms.push({ k: 'var', v: k.lowerC ? 'c' : 'C' }); continue; }
      if (k.t === 'SQRT' && !k.v && this.r('R6')) { // "... square root" said after the expression
        const nx = this.peek(1);
        if (!nx || ['REL', 'COMMA', 'AND'].includes(nx.t)) {
          this.next();
          const whole = terms.length === 1 ? terms[0] : { k: 'add', terms: terms.slice(), ops: ops.slice() };
          terms.length = 0; ops.length = 0; terms.push({ k: 'sqrt', e: whole }); ops.push('+');
          this.flag('sqrt-scope');
          continue;
        }
      }
      if (k.t === 'ALLPOST') {
        this.next();
        const whole = terms.length === 1 ? terms[0] : { k: 'add', terms: terms.slice(), ops: ops.slice() };
        terms.length = 0; ops.length = 0;
        terms.push({ k: 'post', e: { k: 'group', e: whole, open: '(', close: ')' }, v: k.v }); ops.push('+');
        continue;
      }
      if (k.t === 'ELLIPSIS') {
        this.next(); ops.push(ops.length > 1 ? ops[ops.length - 1] : '+'); terms.push({ k: 'raw', v: '\\ldots' });
        // "all the way up to" may be followed by a term without plus
        if (!this.termEnds() && !(this.peek().t === 'OP')) { ops.push(ops[ops.length - 1]); const t = this.parseTerm(); if (t) terms.push(t); }
        continue;
      }
      if (k.t === 'ALLOVER') { // R4: "all over" puts everything so far over the next term
        this.next();
        let den = this.parseTerm();
        const num = terms.length === 1 ? terms[0] : { k: 'add', terms, ops };
        // v1.24: "x plus 1 all over x minus 1": a two-term numerator over two terms that start with a letter
        // v1.48: also a longer numerator and a bottom that starts with a power ("x squared plus 5x minus 24 all over x squared minus 64")
        const denStart = this.toks[this.i - 1] && this.toks.slice(0, this.i).map((t) => t.t).lastIndexOf('ALLOVER');
        const denLetter = denStart >= 0 && this.toks[denStart + 1] && this.toks[denStart + 1].t === 'VAR' && this.toks.slice(denStart + 2, this.i).every((t) => ['POST', 'SUB', 'NUM'].includes(t.t)) && this.i - denStart <= 4;
        if (this.r('R28') && den && terms.length >= 2 && this.at('OP') && ['+', '-'].includes(this.peek().v) && (terms.length === 2 && ['var', 'sub'].includes(den.k) || denLetter)) {
          let q = this.i + 1, cnt = 0; while (this.toks[q] && ['VAR', 'NUM', 'SUB'].includes(this.toks[q].t)) { q++; cnt++; }
          if (cnt >= 1 && cnt <= 3 && (!this.toks[q] || ['REL', 'COMMA'].includes(this.toks[q].t)) && !this.stopped()) { const op = this.next().v; const t2 = this.parseTerm(); if (t2) den = { k: 'add', terms: [den, t2], ops: ['+', op] }; }
        }
        // v1.41: "u prime all over one plus u squared": after a ONE-term numerator, "all" can only mean the rest is the denominator
        else if (this.r('R28') && den && terms.length === 1 && !['add', 'group', 'frac'].includes(terms[0].k) && this.at('OP') && ['+', '-'].includes(this.peek().v)) {
          let q = this.i + 1, cnt = 0; while (this.toks[q] && ['VAR', 'NUM', 'SUB', 'POST'].includes(this.toks[q].t)) { q++; cnt++; }
          if (cnt >= 1 && cnt <= 4 && this.toks.slice(this.i + 1, q).some(t => t.t === 'VAR') && (!this.toks[q] || ['REL', 'COMMA'].includes(this.toks[q].t)) && !this.stopped()) { const op = this.next().v; const t2 = this.parseTerm(); if (t2) den = { k: 'add', terms: [den, t2], ops: ['+', op] }; }
        }
        return this.continueAdditive({ k: 'frac', num, den });
      }
      if (k.t === 'OVER' && this.pendingNumeratorGreedy) {
        // R15b: numerator takes the whole sum before "over"
        this.pendingNumeratorGreedy = false;
        this.next();
        const num = { k: 'add', terms, ops };
        const den = k.limWhole ? this.parseDenominator(num, true) : this.parseFactorChain();
        this.flag('over-numerator-scope');
        let fr = { k: 'frac', num, den };
        if (this.at('ALLPOST')) { const p = this.next(); fr = { k: 'post', e: { k: 'group', e: fr, open: '(', close: ')' }, v: p.v }; }
        return this.continueAdditive(fr);
      }
      break;
    }
    if (this.at('ALLPOST')) { const p = this.next(); return { k: 'post', e: { k: 'group', e: terms.length === 1 ? terms[0] : { k: 'add', terms, ops }, open: '(', close: ')' }, v: p.v }; }
    const bar = this.parseEvalBar(terms.length === 1 ? terms[0] : { k: 'add', terms, ops });
    if (bar) return bar;
    if (terms.length === 1) return terms[0];
    return { k: 'add', terms, ops };
  }

  // R10b: "x cubed over 3 evaluated from 0 to 2" / "... from 0 to h" / "... between 0 and 1" -> F \Big|_a^b
  parseEvalBar(expr) {
    if (!this.r('R10') || this.inIntegralBound || this.inEvalBar) return null;
    const k = this.peek();
    if (!k) return null;
    let save = this.i;
    if (k.t === 'EVAL') {
      this.next();
      if (k.from || this.at('FROM')) { if (this.at('FROM')) this.next(); }
      else { // evaluated at x = 1
        this.inEvalBar = true; const at = this.parseRelation0(); this.inEvalBar = false;
        return at ? { k: 'evalbar', e: expr, lo: at, hi: null } : (this.i = save, null);
      }
    } else if (k.t === 'FROM' && this.hasToAhead() && !this.toks.slice(0, this.i).some(t => ['INT', 'BIGOP', 'LIM'].includes(t.t))) this.next();
    else return null;
    this.inEvalBar = true;
    // "evaluated from x equals a to x equals b" -> \Big|_{x=a}^{x=b}
    const relBound = this.peek() && this.peek().t === 'VAR' && this.peek(1) && this.peek(1).t === 'REL' && this.peek(1).v === '=';
    const lo = this.withStop((t) => t.t === 'TO' || t.t === 'AND', () => relBound ? this.parseRelation0() : this.parseAdditive());
    if (!(this.at('TO') || this.at('AND'))) { this.inEvalBar = false; this.i = save; return null; }
    this.next();
    const hiRel = relBound && this.peek() && this.peek().t === 'VAR' && this.peek(1) && this.peek(1).t === 'REL' && this.peek(1).v === '=';
    const hiVar = hiRel ? this.parseAtom() : null; if (hiRel) this.next();
    const hiVal = hiRel ? this.withStop((t) => ['REL', 'COMMA', 'DIFF'].includes(t.t), () => this.parseFactorChain({ maxAtoms: 2 })) : null;
    const hi = hiRel ? (hiVal ? { k: 'rel', parts: [hiVar, hiVal], ops: ['='] } : null)
      : this.withStop((t) => ['REL', 'COMMA', 'DIFF'].includes(t.t), () => this.parseFactorChain({ maxAtoms: 2 }));
    this.inEvalBar = false;
    if (!lo || !hi) { this.i = save; return null; }
    // "1 over x squared from 1 to infinity dx": bounds followed by a differential are integral
    // bounds (the "integral" word was lost or said earlier), never an evaluation bar
    if (this.at('DIFF') && k.t === 'FROM' && expr) {
      const d = this.next();
      this.flag('implied-integral');
      return { k: 'int', op: '\\int', lo, hi, body: expr, diffs: [d.v] };
    }
    return { k: 'evalbar', e: expr, lo, hi };
  }

  continueAdditive(node) {
    // after "all over", allow "+ ..." to continue
    const terms = [node]; const ops = ['+'];
    while (!this.stopped() && this.at('OP') && ['+', '-', '\\pm'].includes(this.peek().v)) {
      const op = this.next().v; const t = this.parseTerm(); if (!t) break; ops.push(op); terms.push(t);
    }
    return terms.length === 1 ? node : { k: 'add', terms, ops };
  }

  parseSigned() {
    const k = this.peek();
    if (!k) return null;
    if ((k.t === 'OP' && ['-', '+', '\\pm', '\\mp'].includes(k.v)) || k.t === 'NEG' || k.t === 'POS') {
      this.next();
      const v = k.t === 'NEG' ? '-' : k.v;
      if (k.t === 'POS') return this.parseTerm();
      if (this.termEnds()) return { k: 'raw', v };
      const inner = this.parseTerm();
      if (inner && k.t === 'NEG' && inner.k === 'pow' && inner.b.k === 'num' && inner.b.v === '1') // (-1)^n
        return { k: 'pow', b: { k: 'group', e: { k: 'neg', op: '-', e: inner.b }, open: '(', close: ')' }, e: inner.e };
      // "negative 1 to the i plus j times the determinant ...": (-1)^{i+j} leads a product
      if (inner && k.t === 'NEG' && inner.k === 'mul') {
        let m = inner; while (m.l.k === 'mul') m = m.l;
        if (m.l.k === 'pow' && m.l.b.k === 'num' && m.l.b.v === '1' && m.l.e.k !== 'num') { m.l = { k: 'pow', b: { k: 'group', e: { k: 'neg', op: '-', e: m.l.b }, open: '(', close: ')' }, e: m.l.e }; return inner; }
      }
      // "negative 2 over negative 6" -> \frac{-2}{-6}, the way it is written before simplifying
      if (inner && v === '-' && inner.k === 'frac' && inner.den && inner.den.k === 'neg' && ['num', 'var'].includes(inner.num.k)) return { k: 'frac', num: { k: 'neg', op: '-', e: inner.num }, den: inner.den };
      return inner ? { k: 'neg', op: v, e: inner } : { k: 'raw', v };
    }
    return this.parseTerm();
  }

  canStartAtom(k) {
    if (!k) return false;
    if (this.stopped()) return false;
    return ['NUM', 'FRAC', 'VAR', 'FUNC', 'QTY', 'LPAR', 'ABS', 'NORM', 'SQRT', 'INT', 'BIGOP', 'LIM', 'DIFF', 'PARTIAL', 'PREFIX',
      'LOGBASE', 'ETHE', 'DERIV', 'PDERIV', 'PAREN', 'NEG', 'DOTPROD', 'INNER'].includes(k.t) && !(k.t === 'EVAL') && !(k.t === 'PAREN' && this.openParens <= 0 && false);
  }

  // term := factor ((times | over | implicit) factor)*
  parseTerm() {
    let left = this.parseFactor();
    if (!left) return null;
    let guard = 0;
    while (!this.stopped() && guard++ < 200) {
      const k = this.peek();
      if (!k) break;
      if (k.t === 'OP' && ['*', '\\cdot', '\\times', '\\circ', '\\otimes'].includes(k.v)) {
        this.next();
        if (this.termEnds()) break;
        const bothSums = k.v === '*' && this.sumOnBothSides();
        let right;
        // "times 1 plus r to the t" -> (1 + r)^t; "times 1 minus p to the n minus k" -> (1 - p)^{n-k};
        // "4 times 1 plus 7 e to the minus 5t" -> 4(1 + 7e^{-5t}). Nobody multiplies by 1 out loud, so
        // "times 1 plus ..." always opens a group.
        const one = k.v === '*' && this.r('R16') && this.at('NUM') && this.peek().v === '1' && this.peek(1) && this.peek(1).t === 'OP' && ['+', '-'].includes(this.peek(1).v) ? this.peek(2) : null;
        if (one && one.t === 'VAR' && one.letter && this.peek(3) && (this.peek(3).t === 'POW' || (this.peek(3).t === 'POST' && /^\^[23]$/.test(this.peek(3).v)))) {
          this.next(); const op1 = this.next().v; this.next();
          let grp = { k: 'group', e: { k: 'add', terms: [{ k: 'num', v: '1' }, { k: 'var', v: one.v, letter: true }], ops: ['+', op1] }, open: '(', close: ')' };
          if (this.at('POST')) grp = { k: 'post', e: grp, v: this.next().v };
          else { this.next(); const ex = this.parseExponent(); if (ex) grp = { k: 'pow', b: grp, e: ex }; }
          this.flag('times-scope');
          left = { k: 'mul', l: left, r: grp, op: 'times' };
          continue;
        }
        if (one && one.t === 'NUM' && this.peek(3) && ['VAR', 'ETHE', 'FUNC'].includes(this.peek(3).t)) {
          const sv = this.i; this.next(); const op1 = this.next().v; const tm = this.parseTerm();
          if (tm && (!this.peek() || ['REL', 'COMMA', 'AND', 'RPAR'].includes(this.peek().t))) {
            this.flag('times-scope');
            left = { k: 'mul', l: left, r: { k: 'group', e: { k: 'add', terms: [{ k: 'num', v: '1' }, tm], ops: ['+', op1] }, open: '(', close: ')' }, op: 'times' };
            continue;
          }
          this.i = sv;
        }
        if (k.v === '*' && this.r('R16') && this.timesGroupsSum()) {
          right = this.parseAdditiveNoGreedy();
          this.flag('times-scope');
        } else if (k.v === '*' && this.r('R16') && left.k === 'apply' && this.peek(1) && this.peek(1).t === 'OP' && ['+', '-'].includes(this.peek(1).v) && this.peek(2) && ['VAR', 'NUM'].includes(this.peek(2).t) && (!this.peek(3) || ['REL', 'COMMA'].includes(this.peek(3).t))) {
          right = this.parseAdditiveNoGreedy();
          this.flag('times-scope');
        } else if (this.at('OP') && this.peek().v === '-' || this.at('NEG')) { this.next(); const f = this.parseFactor(); right = f ? { k: 'neg', op: '-', e: f } : null; }
        else {
          right = this.parseFactorChain({ noFunc: true });
          // "b over n times 2b over n squared": each fraction stays whole
          while (right && this.at('OVER') && !this.peek().numGreedy && this.r('R15') && !(left.prob && right.prob) && !right.compl) { // Bayes: P(B|A) P(A) over P(B) is one fraction
            this.next(); const den = this.parseDenominator(right); if (!den) break; right = { k: 'frac', num: right, den };
          }
        }
        if (!right) break;
        if (bothSums) this.flag('times-scope');
        left = { k: 'mul', l: left, r: right, op: k.v === '*' ? 'times' : k.v };
        continue;
      }
      if (k.t === 'ELLIPSIS' && k.prod && this.canStartAtom(this.peek(1))) { // "d 1 times d 2 up to d n"
        this.next(); const right = this.parseFactor(); if (!right) break;
        left = { k: 'mul', l: { k: 'mul', l: left, r: { k: 'raw', v: k.cdots ? ' \\cdots ' : ' \\ldots ' }, op: 'implicit' }, r: right, op: 'implicit' }; continue;
      }
      if (k.t === 'DOT' && this.canStartAtom(this.peek(1))) { // "a dot b"
        this.next(); const right = this.parseFactor(); if (!right) break;
        left = { k: 'mul', l: left, r: right, op: '\\cdot' }; continue;
      }
      if (k.t === 'OVER') {
        // R21: "z star sigma over root n" -> z^* \frac{\sigma}{\sqrt{n}}
        if (k.tightNum && left.k === 'mul' && left.op === 'implicit') {
          this.next(); const den = this.parseDenominator(left.r); if (!den) break;
          left = { k: 'mul', l: left.l, r: { k: 'frac', num: left.r, den }, op: 'implicit' }; continue;
        }
        if (this.r('R15') && k.numGreedy) { this.pendingNumeratorGreedy = true; break; }
        // "3 fifths divided by 9 tenths", "100 divided by 4 divided by 5": a division of fractions or a
        // chain of divisions is written with \div, the way it is said
        if (/divided/i.test(k.src || '')) {
          const nx = this.peek(1);
          let chain = false;
          for (let q = this.i + 2; q < this.toks.length && q < this.i + 6; q++) { const u = this.toks[q]; if (['REL', 'COMMA', 'OP'].includes(u.t)) break; if (u.t === 'OVER' && /divided/i.test(u.src || '')) { chain = true; break; } }
          if ((left.k === 'frac' || (nx && nx.t === 'FRAC') || chain || left.div) && !(left.k === 'pow' && left.e.k === 'add')) {
            this.next();
            let r = this.parseFactorChain({ noFunc: true });
            if (!r) break;
            if (this.at('OVER') && !/divided/i.test(this.peek().src || '')) { this.next(); const d2 = this.parseFactorChain({ noFunc: true }); if (d2) r = { k: 'frac', num: r, den: d2 }; }
            left = { k: 'mul', l: left, r, op: '\\div', div: true }; continue;
          }
        }
        this.next();
        if (this.termEnds()) { this.flag('dangling-over'); break; }
        // power rule: "x raised to 2 plus 1 divided by 2 plus 1" -> the denominator repeats the exponent's sum
        // (also fraction exponents: "x to the four thirds divided by 4 over 3")
        const expo = left.k === 'pow' ? left.e : null;
        if (expo && (expo.k === 'add' || expo.k === 'frac')) {
          const got = this.matchAhead(latexOf(expo), 8);
          if (got) { left = { k: 'frac', num: left, den: got }; continue; }
        }
        const den = this.parseDenominator(left);
        if (!den) break;
        left = { k: 'frac', num: left, den };
        // "d over dx of tan x" applies the operator
        if (this.at('OF') && den.k === 'diff' && (left.num.k === 'var' && left.num.v === 'd' || left.num.k === 'raw')) {
          this.next(); const arg = this.extendDerivArg(this.parseFuncArg(true));
          if (arg) left = { k: 'mul', l: left, r: arg.k === 'group' ? arg : { k: 'group', e: arg, open: '(', close: ')' }, op: 'implicit' };
        }
        continue;
      }
      if (this.canStartAtom(k) && this.r('R17')) {
        if (k.t === 'NEG') break;
        // "0 0 y minus x": numbers said one after another are a list, not a product
        if (this.r('R14') && k.t === 'NUM' && (endsWithNumber(left) || (left.k === 'num' && left.v === '0'))) { this.flag('list'); break; }
        // "antiderivative of x cubed 10 x to the 4th": a number after a finished power starts the next problem
        if (this.r('R14') && k.t === 'NUM' && left.k === 'int' && left.diffs.length) { this.flag('list'); break; }
        if (this.r('R14') && k.t === 'NUM' && this.inIntegral && (left.k === 'pow' || (left.k === 'post' && /^\^/.test(left.v)))) { this.flag('list'); break; }
        if (this.r('R14') && left.k === 'num' && left.v === '0') { this.flag('list'); break; }
        // "3x to the 3 minus 1, 3 minus 1 is 2": a number right after a finished two-term exponent starts the next statement
        { let lf = left; while (lf && lf.k === 'mul') lf = lf.r;
          if (this.r('R14') && k.t === 'NUM' && lf && lf.k === 'pow' && lf.e && lf.e.k === 'add' && this.peek(1) && this.peek(1).t === 'OP') { this.flag('list'); break; } }
        // "the integral of tan x dx secant squared of x": a function right after a finished integral (its dx was said) starts the next formula
        if (this.r('R14') && left.k === 'int' && left.diffs.length && !left.inferredDx && (k.t === 'FUNC' || k.t === 'INT')) { this.flag('list'); break; }
        if (this.startsNewStatement()) break;
        // "dy dx" -> dy/dx ; "partial f partial x"
        const right = this.parseFactor();
        if (!right) break;
        if (left.k === 'diff' && right.k === 'diff' && left.elem) { left = { k: 'mul', l: left, r: { k: 'raw', v: '\\, ' + latexOf(right) }, op: 'implicit' }; continue; }
        if (left.k === 'diff' && right.k === 'diff' && !this.inIntegral) { left = { k: 'frac', num: left, den: right }; continue; }
        if (left.k === 'num' && right.k === 'num') this.flag('number-number');
        left = { k: 'mul', l: left, r: right, op: 'implicit' };
        continue;
      }
      if (k.t === 'VAR' && !this.r('R17')) break;
      break;
    }
    return left;
  }

  // "the derivative of 4x minus 3 is 4", "d dx of x squared plus 3x": the whole sum, up to the
  // relation or the end of the statement, is what gets differentiated
  extendDerivArg(g) {
    if (!g || !this.r('R10') || !(this.at('OP') && ['+', '-'].includes(this.peek().v))) return g;
    for (let j = this.i; j < this.toks.length; j++) {
      const t = this.toks[j];
      if (['REL', 'COMMA', 'AND', 'RPAR', 'WRT'].includes(t.t)) break;
      if (['DERIV', 'PDERIV', 'INT', 'LIM', 'BIGOP', 'PLUSC', 'WORD', 'EVAL', 'ALLOVER', 'DIFF', 'PARTIAL'].includes(t.t)) return g;
    }
    const terms = [g]; const ops = ['+'];
    while (this.at('OP') && ['+', '-'].includes(this.peek().v) && !this.stopped()) {
      const sv = this.i; const op = this.next().v; const t = this.termEnds() ? null : this.parseTerm();
      if (!t) { this.i = sv; break; }
      terms.push(t); ops.push(op);
    }
    return terms.length > 1 ? { k: 'add', terms, ops } : g;
  }

  // Do the next tokens spell out exactly this expression again? Tries the next 1..maxLen tokens as a
  // stand-alone sum and compares the LaTeX. Used for power-rule denominators.
  matchAhead(want, maxLen) {
    for (let L = 1; L <= maxLen && this.i + L <= this.toks.length; L++) {
      const span = this.toks.slice(this.i, this.i + L);
      if (span.some(t => ['REL', 'COMMA', 'PLUSC', 'DIFF'].includes(t.t))) break;
      const sub = new Parser(span.map(t => ({ ...t, numGreedy: false, limWhole: false, quadOver: false })), this.opts);
      let tree = null;
      try { tree = sub.parseAdditive(); } catch (e) { tree = null; }
      if (tree && sub.i === L && latexOf(tree) === want) { this.i += L; return tree; }
    }
    return null;
  }

  // R16: does "A times B plus C ..." mean A(B + C)? Yes when the factor after
  // "times" is followed by plus/minus and the sum ends the expression or
  // is followed by another "times" (spoken products of sums).
  timesGroupsSum() {
    // "5 times y minus 1" -> 5(y - 1); "r times r minus one" -> r(r - 1); "e to the r times 1 minus t" -> e^r(1 - t)
    const t = this.toks; const j = this.i;
    const a = t[j], op = t[j + 1], b = t[j + 2], after = t[j + 3];
    if (!a || !op || !b) return false;
    if (!(op.t === 'OP' && ['+', '-'].includes(op.v))) return false;
    // "m times x minus x 1" -> m(x - x_1): point-slope form
    if (a.t === 'VAR' && a.letter && b.t === 'VAR' && b.v === a.v && t[j + 3] && (t[j + 3].t === 'SUB' || (t[j + 3].t === 'POST' && t[j + 3].v === '_0'))) {
      const aft = t[j + 3].t === 'SUB' ? t[j + 5] : t[j + 4];
      if (!aft || ['REL', 'COMMA', 'AND', 'RPAR'].includes(aft.t) || (aft.t === 'OP' && ['+', '-'].includes(aft.v))) return true;
    }
    const okPair = (a.t === 'VAR' && b.t === 'NUM') || (a.t === 'NUM' && a.v === '1' && b.t === 'VAR');
    if (!okPair) return false;
    // "n times n plus 1 over 2", "x times x plus 4": the same letter on both sides of "times" is n(n+1)
    const before = t[j - 2];
    if (a.t === 'VAR' && a.letter && before && before.t === 'VAR' && before.v === a.v && !(t[j - 3] && ['SUB', 'POW'].includes(t[j - 3].t))
      && (!after || ['REL', 'COMMA', 'AND', 'RPAR', 'PLUSC', 'OVER', 'ALLOVER'].includes(after.t) || (after.t === 'OP' && ['+', '-'].includes(after.v)))) return true;
    if (after && !(['REL', 'COMMA', 'AND', 'RPAR', 'PLUSC'].includes(after.t) || (after.t === 'OP' && ['+', '-'].includes(after.v)))) return false;
    return true;
  }

  // R14b: with no punctuation, "x is a cosine theta y is a sine theta" holds two statements.
  // On the right side of a relation, a letter followed by "is"/"equals" starts a new one.
  startsNewStatement() {
    if (!this.inRelRhs || !this.r('R14')) return false;
    const k = this.peek(), n = this.peek(1);
    if (!k || !n || n.t !== 'REL' || n.v !== '=') return false;
    if (k.t === 'VAR' && (k.letter || k.greek)) return true;
    if (k.t === 'VAR' && n) return true;
    return false;
  }

  // "lambda minus a times lambda minus b": a sum on each side of "times" is often a product of two sums
  sumOnBothSides() {
    let before = false, after = false;
    for (let j = this.i - 3; j >= 0; j--) { const t = this.toks[j]; if (['REL', 'COMMA', 'AND'].includes(t.t) || (t.t === 'OP' && t.v === '*')) break; if (t.t === 'OP' && ['+', '-'].includes(t.v) && j > 0) { before = true; break; } }
    for (let j = this.i; j < this.toks.length; j++) { const t = this.toks[j]; if (['REL', 'COMMA', 'AND'].includes(t.t) || (t.t === 'OP' && t.v === '*')) break; if (t.t === 'OP' && ['+', '-'].includes(t.v)) { after = true; break; } }
    return before && after;
  }

  parseAdditiveNoGreedy() {
    // factor, sign, factor
    const a = this.parseFactor(); const op = this.next().v; const b = this.parseFactor();
    return { k: 'group', e: { k: 'add', terms: [a, b], ops: ['+', op] }, open: '(', close: ')' };
  }

  // denominator scope (R15)
  parseDenominator(num, whole) {
    if ((this.at('OP') && this.peek().v === '-') || this.at('NEG')) { this.next(); const d = this.parseFactorChain({ noFunc: true }); return d ? { k: 'neg', op: '-', e: d } : null; }
    // "1 over x dx": a trailing differential belongs to the integral/equation, not the denominator,
    // unless the numerator is itself a d-something ("dy over dx")
    const dNum = num && (hasDiff(num) || (num.k === 'var' && num.v === 'd') || num.k === 'raw' || /^d/.test(latexOf(num)));
    const den = this.parseFactorChain({ noFunc: true, noDiff: !dNum, rootOk: true }); // "1 over sigma root 2 pi"
    if (!den || !this.r('R15')) return den;
    if (hasDiff(den)) return den; // "d squared y over dx squared plus y": stop at the differential
    // extend over following +/- terms when the denominator starts with a variable
    // (or is "1 minus ...") and the numerator is simple: "1 over 1 minus p".
    const startsSimpleNum = den.k === 'num' && den.v !== '1';
    if (startsSimpleNum && !whole) return den;
    if (this.inIntegralBound) return den;
    const terms = [den]; const ops = ['+'];
    let extended = false;
    while (!this.stopped()) {
      const k = this.peek();
      if (!(k && k.t === 'OP' && ['+', '-'].includes(k.v))) break;
      // look at the term after the operator: stop if it is followed by "over" (it is its own numerator),
      // is a constant of integration, or is an ellipsis
      const save = this.i;
      this.next();
      if (this.termEnds() || this.at('ELLIPSIS') || this.at('PLUSC')) { this.i = save; break; }
      const nx = this.peek();
      if (nx.t === 'VAR' && nx.v === 'C' && nx.src && /constant/.test(nx.src)) { this.i = save; break; }
      const t = this.parseFactorChain();
      if (!t || this.at('OVER') || this.at('POW')) { this.i = save; break; }
      ops.push(k.v); terms.push(t); extended = true;
    }
    if (!extended) return den;
    this.flag('over-denominator-scope');
    const last = terms[terms.length - 1];
    if (last.k === 'post' && /^\^/.test(last.v) && last.e.k === 'num') {
      terms[terms.length - 1] = last.e;
      return { k: 'post', e: { k: 'group', e: { k: 'add', terms, ops }, open: '(', close: ')' }, v: last.v };
    }
    return { k: 'add', terms, ops };
  }

  // a run of implicitly multiplied factors (used for denominators, exponents, function args)
  parseFactorChain(opts2 = {}) {
    let left = this.parseFactor(opts2);
    if (!left) return null;
    let guard = 0;
    while (!this.stopped() && guard++ < 50) {
      const k = this.peek();
      if (!this.canStartAtom(k) || ['NEG', 'INT', 'BIGOP', 'LIM'].includes(k.t)) break;
      if (this.startsNewStatement()) break;
      if (opts2.noFunc && ['FUNC', 'SQRT', 'ETHE', 'LOGBASE'].includes(k.t) && !(opts2.rootOk && k.t === 'SQRT' && /^root$/i.test(k.src || '') && left.k === 'var' && left.v === '\\sigma')) break;
      if (k.t === 'DIFF' && (this.inIntegral || opts2.noDiff)) break;
      if (opts2.maxAtoms && guard >= opts2.maxAtoms) break;
      // f of x zero x minus x zero: a letter function takes one argument unless it starts with a number ("f of 2x")
      if (opts2.applyArg && !(left.k === 'num' && guard === 1)) break;
      // a letter followed by "of" starts a new function application ("i over 365 f of t")
      if (opts2.noFunc && k.t === 'VAR' && this.peek(1) && this.peek(1).t === 'OF') break;
      const right = this.parseFactor(opts2);
      if (!right) break;
      if (left.k === 'diff' && right.k === 'diff' && !this.inIntegral) { left = { k: 'frac', num: left, den: right }; continue; }
      left = { k: 'mul', l: left, r: right, op: 'implicit' };
    }
    return left;
  }

  // factor := postfix (POW exponent)?
  parseFactor(opts2 = {}) {
    let base = this.parsePostfix();
    if (!base) return null;
    while (this.at('POW') && !this.stopped()) {
      this.next();
      this.baseIsE = base.k === 'var' && base.v === 'e';
      const exp = this.parseExponent();
      this.baseIsE = false;
      if (!exp) break;
      base = this.applyPostfixes({ k: 'pow', b: base, e: exp });
    }
    return base;
  }

  // exponent scope (R3)
  parseExponent() {
    while (this.at('POWEND') || this.at('OF') || (this.at('POW'))) this.next();
    const k = this.peek();
    if (!k) return null;
    if (k.t === 'ORD') { this.next(); if (this.at('POWEND')) this.next(); return { k: 'num', v: k.v, ord: true }; }
    if (k.t === 'POST' && (k.v === '^2' || k.v === '^3')) { this.next(); return { k: 'num', v: k.v.slice(1) }; }
    let e;
    const neg = (k.t === 'OP' && k.v === '-') || k.t === 'NEG';
    if (neg || k.t === 'POS' || (k.t === 'OP' && k.v === '+')) this.next();
    // "x to the minus 4th"
    if (neg && this.at('ORD')) { const o = this.next(); if (this.at('POWEND')) this.next(); return { k: 'neg', op: '-', e: { k: 'num', v: o.v, ord: true } }; }
    // exponent: implicit product of atoms, e.g. "minus 5 t", "x squared", "i theta"
    let maxAtoms = 4;
    if (!this.baseIsE) {
      const a = this.peek(), b = this.peek(1), c = this.peek(2);
      // "a to the minus 1 b squared c": the next letter has its own power, so it is a new factor
      if (a && a.t === 'NUM' && b && b.t === 'VAR' && b.letter && c && (c.t === 'POW' || (c.t === 'POST' && /^\^/.test(c.v)))) maxAtoms = 1;
      // "p to the k q to the n minus k": same for a letter exponent
      if (a && a.t === 'VAR' && a.letter && b && b.t === 'VAR' && b.letter && c && (c.t === 'POW' || c.t === 'SUB')) maxAtoms = 1; // "a to the k x 0" -> a^k x_0
    } else {
      // "e to the minus lambda lambda to the k": the repeated symbol starts the next factor
      const a = this.peek(), b = this.peek(1);
      if (a && a.t === 'VAR' && b && b.t === 'VAR' && a.v === b.v) maxAtoms = 1;
    }
    e = this.withStop((t) => t.t === 'POW', () => this.parseFactorChain({ noDiff: true, noFunc: true, maxAtoms }));
    // "e to the minus x squared over 2": a number denominator stays in the exponent
    if (e && this.baseIsE && this.at('OVER') && this.peek(1) && this.peek(1).t === 'NUM'
      && !(this.peek().numGreedy && this.etheInStatement() >= 2)) {
      this.next(); let den = { k: 'num', v: this.next().v };
      // "... over 2 sigma squared": the normal curve
      if (this.at('VAR') && this.peek().v === '\\sigma' && this.peek(1) && this.peek(1).t === 'POST' && this.peek(1).v === '^2') { const sg = this.next(); const pw = this.next(); den = { k: 'mul', l: den, r: { k: 'post', e: { k: 'var', v: sg.v }, v: pw.v }, op: 'implicit' }; }
      e = { k: 'frac', num: e, den };
    }
    // "x to the 4 over 3", "x to the 1 over 2": a fraction in lowest terms is the exponent
    // ("r to the 4 over 4" and "a to the 4 over 2" are a power divided by a number)
    if (e && e.k === 'num' && !e.ord && /^\d$/.test(e.v) && !this.baseIsE && this.at('OVER') && !/divided/i.test(this.peek().src || '') && this.peek(1) && this.peek(1).t === 'NUM' && /^[2-9]$/.test(this.peek(1).v)
      && gcd(+e.v, +this.peek(1).v) === 1 && !(this.peek(2) && ['VAR', 'POW', 'FUNC', 'SUB', 'POST'].includes(this.peek(2).t))) {
      this.next(); e = { k: 'frac', num: e, den: { k: 'num', v: this.next().v } };
    }
    // "e to the x squared": nested power binds inside
    if (this.at('POW')) { this.next(); const e2 = this.parseExponent(); if (e2 && e) e = { k: 'pow', b: e, e: e2 }; }
    if (!e) return neg ? { k: 'raw', v: '-' } : null;
    // the sign belongs to the first term: "x to the minus 4 minus 3" is x^{-4-3}, not x^{-(4-3)}
    const first = e;
    if (neg) e = { k: 'neg', op: '-', e };
    // R3b: greedy "+ simple" inside an exponent: "2 to the k plus 1", "x to the r minus 1"
    let eLinear = this.eLinearExp; this.eLinearExp = false;
    // "e to the x plus y" at the end of a statement: e^{x+y}
    if (this.baseIsE && first.k === 'var' && first.letter && this.at('OP') && ['+', '-'].includes(this.peek().v) && this.peek(1) && this.peek(1).t === 'VAR' && this.peek(1).letter && this.peek(1).v !== first.v
      && !['e', 'c'].includes(this.peek(1).v) && (!this.peek(2) || ['REL', 'COMMA', 'AND', 'RPAR'].includes(this.peek(2).t))) eLinear = true;
    if (this.r('R3') && !this.opts.tightExponent && (this.hasPowEndAhead() || eLinear || ['var', 'num', 'sub', 'frac'].includes(first.k) && !this.baseIsE)) {
      const terms = [e]; const ops = ['+'];
      let hasEnd = this.hasPowEndAhead();
      while (this.at('OP') && ['+', '-'].includes(this.peek().v)) {
        const save = this.i;
        const op = this.next().v;
        const nx = this.peek();
        if (!nx || !['NUM', 'VAR'].includes(nx.t) && !hasEnd) { this.i = save; break; }
        // a typed caret ("1 / y ^ 4 + 1", how Chrome writes it) holds one number; "x to the 2 plus 1" said aloud is the power rule
        if (!hasEnd && !eLinear && first.k === 'num' && !neg && nx.t === 'NUM' && this.toks.slice(Math.max(0, save - 3), save).some(u => u.t === 'POW' && u.caret)) { this.i = save; break; }
        const t = this.withStop((t2) => t2.t === 'POW', () => this.parseFactorChain({ noDiff: true, maxAtoms: hasEnd ? 4 : (nx.t === 'NUM' && this.peek(1) && this.peek(1).t === 'NUM' ? 1 : 2) })); // "3x to the 3 minus 1, 3 minus 1 is 2": the next number starts a new statement
        const simple = t && (['num', 'var', 'sub'].includes(t.k) || (t.k === 'frac' && first.k === 'frac') || (t.k === 'mul' && t.l.k === 'var' && t.l.v === '\\Delta'));
        if (!t || (!simple && !hasEnd) || this.at('POW')) { this.i = save; break; }
        terms.push(t); ops.push(op);
        if (!hasEnd) { this.flag('exponent-scope'); break; }
      }
      if (terms.length > 1) e = { k: 'add', terms, ops };
    }
    if (this.at('POWEND')) this.next();
    return e;
  }

  // how many "e to the" the current statement has had so far ("e to the x minus e to the minus x, over 2")
  etheInStatement() {
    let n = 0;
    for (let j = this.i - 1; j >= 0 && !['REL', 'COMMA'].includes(this.toks[j].t); j--) if (this.toks[j].t === 'ETHE') n++;
    return n;
  }

  hasPowEndAhead() {
    for (let j = this.i; j < Math.min(this.toks.length, this.i + 8); j++) {
      const t = this.toks[j];
      if (t.t === 'POWEND') return true;
      if (['REL', 'COMMA', 'POW'].includes(t.t)) return false;
    }
    return false;
  }

  applyPostfixes(node) {
    let guard = 0;
    while (!this.stopped() && guard++ < 20) {
      const k = this.peek();
      if (!k) break;
      if (k.t === 'POST') {
        if (k.weak && !this.postWeakOk(k)) break;
        this.next();
        if (k.v === 'bar' && node.k === 'var' && node.v === 'h') { node = { k: 'var', v: '\\hbar' }; continue; }
        if (k.v === 'bar' || k.v === 'hat' || k.v === 'tilde' || k.v === 'vec' || k.v === 'ddot') node = { k: 'accent', a: k.v, e: node };
        else if (k.v === '_0') node = { k: 'sub', b: node, s: { k: 'num', v: '0' } };
        else if (k.v.startsWith('^') && node.k === 'pow' && !this.opts.noNestedPow) node = { k: 'pow', b: node, e: { k: 'raw', v: k.v.slice(1).replace(/^\{|\}$/g, '') } };
        else node = { k: 'post', e: node, v: k.v };
        continue;
      }
      // R21: "n choose k" -> \binom{n}{k}
      if (k.t === 'CHOOSE' && ['num', 'var', 'sub'].includes(node.k)) {
        this.next();
        const svo = this.noOfApplication; this.noOfApplication = true; let b = this.parseAtom(); this.noOfApplication = svo;
        if (!b) break;
        // "n choose n minus k" at the end of a statement
        if (this.at('OP') && ['+', '-'].includes(this.peek().v) && this.peek(1) && ['NUM', 'VAR'].includes(this.peek(1).t) && (!this.peek(2) || ['REL', 'COMMA', 'AND', 'RPAR'].includes(this.peek(2).t))) {
          const op = this.next().v; const c = this.next(); b = { k: 'add', terms: [b, { k: c.t === 'NUM' ? 'num' : 'var', v: c.v }], ops: ['+', op] };
        }
        node = { k: 'binom', n: node, r: b }; continue;
      }
      if (k.t === 'DOT' && this.r('R7')) { // "y dot" = time derivative when no atom follows
        const nx = this.peek(1);
        if (!nx || !this.canStartAtom(nx) || nx.t === 'NUM') { this.next(); node = { k: 'accent', a: 'dot', e: node }; continue; }
        break;
      }
      if (k.t === 'SUB' && this.r('R7')) {
        this.next();
        const s = this.parseSubscript();
        if (s) node = { k: 'sub', b: node, s };
        continue;
      }
      break;
    }
    return node;
  }

  postWeakOk(k) {
    if (k.v === 'vec' || k.v === '^\\circ') return true;
    if (k.v === '_0') { const nx = this.peek(1); return !nx || !['REL', 'WORD'].includes(nx.t) || nx.t === 'REL'; }
    return true;
  }

  parseSubscript() {
    let k = this.peek();
    if (!k) return null;
    if ((k.t === 'OP' && k.v === '-') || k.t === 'NEG') { this.next(); const s = this.parseSubscript(); return s ? { k: 'neg', op: '-', e: s } : null; }
    if (k.t === 'POS' || (k.t === 'OP' && k.v === '+')) { this.next(); const s = this.parseSubscript(); return s ? { k: 'neg', op: '+', e: s } : null; }
    // "sub i comma g equals" -> _{i,g}
    if (['NUM', 'VAR'].includes(k.t) && this.peek(1) && this.peek(1).t === 'COMMA' && !this.peek(1).colon && !this.peek(1).vec && this.peek(2) && ['NUM', 'VAR'].includes(this.peek(2).t)) {
      const after = this.peek(3);
      if (!after || (['REL', 'OP', 'RPAR', 'COMMA'].includes(after.t) && !(after.t === 'COMMA' && this.peek(4) && this.peek(4).t === 'VAR' && this.peek(5) && this.peek(5).t === 'SUB'))) {
        const a = this.next(); this.next(); const b = this.next();
        return { k: 'list', items: [{ k: a.t === 'NUM' ? 'num' : 'var', v: a.v }, { k: b.t === 'NUM' ? 'num' : 'var', v: b.v }] };
      }
    }
    if (['NUM', 'VAR', 'ORD'].includes(k.t)) {
      this.next();
      let s = { k: k.t === 'NUM' ? 'num' : 'var', v: k.v };
      // "mu sub x bar" -> \mu_{\bar{x}}, "sigma sub p hat" -> \sigma_{\hat{p}}
      if (k.t === 'VAR' && k.letter && /^[xyp]$/.test(k.v) && this.at('POST') && ['bar', 'hat'].includes(this.peek().v)) s = { k: 'accent', a: this.next().v, e: s };
      // "z sub alpha over 2" -> z_{\alpha/2}
      if (k.v === '\\alpha' && this.at('OVER') && this.peek(1) && this.peek(1).t === 'NUM' && this.peek(1).v === '2') { this.next(); this.next(); s = { k: 'raw', v: '\\alpha/2' }; }
      // "sub i j" -> ij when both are letters right after each other
      while (this.at('VAR') && this.peek().letter && k.t === 'VAR' && this.peek(1) && ['REL', 'OP', 'COMMA'].includes(this.peek(1).t) === false && false) { /* keep single */ }
      return s;
    }
    if (k.t === 'LPAR' && k.subGroup) { const g = this.parseFactor(); return g && g.k === 'group' ? g.e : g; }
    if (k.t === 'QTY' || k.t === 'LPAR') return this.parseFactor();
    return null;
  }

  // postfix := atom (squared | prime | sub X | ...)*
  parsePostfix() {
    const a = this.parseAtom();
    if (!a) return null;
    return this.applyPostfixes(a);
  }

  parseAtom() {
    if (this.stopped()) return null;
    const k = this.peek();
    if (!k) return null;
    switch (k.t) {
      case 'NUM': this.next(); return { k: 'num', v: k.v };
      case 'FRAC': {
        this.next(); if (this.at('OF') && this.peek(1) && this.peek(1).t !== 'REL') this.next();
        const fr = { k: 'frac', num: { k: 'num', v: k.num }, den: { k: 'num', v: k.den } };
        return k.whole ? { k: 'raw', v: k.whole + '\\frac{' + k.num + '}{' + k.den + '}' } : fr;
      }
      case 'VAR': {
        this.next();
        let node = { k: 'var', v: k.v, letter: k.letter };
        // R21: P(A | B), P(X <= 2), E(aX + b), Var(X), Cov(X, Y), \Phi(z)
        if (this.at('OF') && this.r('R21') && !this.noOfApplication && (k.statFn || (k.letter && /^[pe]$/i.test(k.v)) || k.v === '\\phi')) {
          const save = this.i; const ev = this.parseEvent(k); if (ev) return ev; this.i = save;
        }
        // R8b: "f of x" function application for any letter
        if (this.at('OF') && this.r('R8') && (k.letter || GREEK_FN.has(k.v)) && !this.noOfApplication) {
          const save = this.i;
          this.next();
          this.applyArgMode = true;
          const arg = this.parseFuncArg(true);
          this.applyArgMode = false;
          if (arg) {
            // difference quotient: "f of x plus h minus f of x" -> f(x+h) - f(x)
            const p0 = this.peek(), p1 = this.peek(1), p2 = this.peek(2), p3 = this.peek(3), p4 = this.peek(4);
            if (p0 && p0.t === 'OP' && ['+', '-'].includes(p0.v) && p1 && ['VAR', 'NUM'].includes(p1.t) &&
                p2 && p2.t === 'OP' && p2.v === '-' && p3 && p3.t === 'VAR' && p3.v === k.v && p4 && p4.t === 'OF') {
              this.next(); this.next();
              this.flag('apply-arg-scope');
              return { k: 'apply', f: node, arg: { k: 'add', terms: [arg, { k: p1.t === 'NUM' ? 'num' : 'var', v: p1.v, letter: p1.letter }], ops: ['+', p0.v] } };
            }
            return { k: 'apply', f: node, arg };
          }
          this.i = save;
        }
        // "f prime of x", "y tilde of t", "N sub G of s": postfix, then application
        if (k.letter && this.r('R8') && !this.noOfApplication && this.peek() && ['POST', 'SUB'].includes(this.peek().t)) {
          const save = this.i;
          const withPost = this.applyPostfixes(node);
          if (this.at('OF') && this.peek(1) && this.peek(1).t !== 'REL') {
            this.next();
            this.applyArgMode = true;
            const arg = this.parseFuncArg(true);
            this.applyArgMode = false;
            if (arg) return { k: 'apply', f: withPost, arg };
          }
          this.i = save;
        }
        return node;
      }
      case 'DIFF': {
        this.next();
        const d = this.applyPostfixes({ k: 'diff', v: k.v, elem: k.elem });
        // "my ds is a d theta dz": after "ds =", differentials multiply (an area or volume element)
        const element = this.toks.length > 2 && this.toks[0].t === 'DIFF' && this.toks[1].t === 'REL' && this.i > 3;
        if (this.at('DIFF') && !this.inIntegral && !element && !k.elem) { const d2 = this.next(); return { k: 'frac', num: d, den: this.applyPostfixes({ k: 'diff', v: d2.v }) }; }
        return d;
      }
      case 'ETHE': {
        this.next();
        this.baseIsE = true;
        const exp = this.parseExponent();
        this.baseIsE = false;
        return { k: 'pow', b: { k: 'var', v: 'e' }, e: exp || { k: 'raw', v: '' } };
      }
      case 'FUNC': return this.parseFunc();
      case 'LOGBASE': {
        this.next();
        const sv = this.noOfApplication; this.noOfApplication = true; const base = this.parseAtom(); this.noOfApplication = sv;
        const hasOf = this.at('OF');
        if (hasOf) this.next();
        const arg = this.parseFuncArg(hasOf);
        return { k: 'func', f: '\\log', sub: base, arg, of: hasOf };
      }
      case 'QTY': return this.parseQuantity();
      case 'LPAR': case 'PAREN': {
        this.next();
        if (k.binom) this.flag('times-scope');
        const close = k.v === '[' ? ']' : k.v === '\\{' ? '\\}' : k.v === '\\langle' ? ' \\rangle' : ')';
        const open = k.v === '\\langle' ? '\\langle ' : k.v || '(';
        const inner = this.withStop((t) => t.t === 'RPAR' || t.t === 'PAREN', () => this.parseSequence0());
        if (this.at('RPAR') || this.at('PAREN')) this.next(); else this.flag('unclosed-paren');
        return { k: 'group', e: inner || { k: 'raw', v: '' }, open, close, compl: k.compl };
      }
      case 'ABS': case 'NORM': {
        this.next();
        if (this.at('OF')) this.next();
        let inner;
        const endAhead = this.toks.slice(this.i).findIndex(t => t.t === 'ABSEND');
        let lenStop = -1;
        // R22: "the length of a x minus b squared" -> |ax - b|^2, "the length of u cross v" -> |u \times v|
        if (/length|magnitude|norm/i.test(k.src || '') && !this.at('QTY') && endAhead < 0 && this.r('R22')) {
          const T = this.toks; let e = this.i, ops = 0, bad = false;
          for (; e < T.length && !['REL', 'COMMA', 'AND', 'RPAR'].includes(T[e].t); e++) { const u = T[e]; if (u.t === 'OP' && ['+', '-', '\\times'].includes(u.v)) ops++; else if (!['VAR', 'NUM', 'POST', 'SUB'].includes(u.t)) { bad = true; break; } }
          const sq = T[e - 1] && T[e - 1].t === 'POST' && /^\^[23]$/.test(T[e - 1].v);
          const innerPow = T.slice(this.i, e - 1).some(u => u.t === 'POST' && /^\^/.test(u.v));
          const cross = T.slice(this.i, e).some(u => u.t === 'OP' && u.v === '\\times');
          if (!bad && ops >= 1 && e > this.i && !innerPow && (sq || cross)) lenStop = sq ? e - 1 : e;
        }
        if (lenStop >= 0) inner = this.withStop((t, p) => p.i >= lenStop, () => this.parseAdditive());
        else if (this.at('QTY')) inner = this.parseQuantity().e;
        else if (endAhead >= 0 || (k.t === 'ABS' && /absolute value/.test(k.src || '') && this.r('R2'))) {
          // "absolute value of x minus 3 [end absolute value]" -> |x - 3|: the bars hold the whole sum
          // up to "end absolute value", a relation, or the next absolute value
          const svb = this.inEvalBar; this.inEvalBar = true;
          inner = this.withStop((t, p) => ['ABSEND', 'REL', 'COMMA', 'PLUSC', 'EVAL'].includes(t.t) || (t.t === 'OP' && p.toks[p.i + 1] && p.toks[p.i + 1].t === 'ABS'), () => this.parseAdditive());
          this.inEvalBar = svb;
          if (this.at('ABSEND')) this.next();
          else if (inner && inner.k === 'add') this.flag('abs-scope');
        } else if (k.weak || this.at('VAR')) {
          // "length a squared" = |a|^2: the bars close before a power word
          inner = this.parseAtom();
          while (inner && this.at('SUB')) { this.next(); inner = { k: 'sub', b: inner, s: this.parseSubscript() }; }
          while (inner && this.at('VAR') && this.peek().letter && this.peek().v.length === 1 && inner.k !== 'apply') inner = { k: 'mul', l: inner, r: this.parseAtom(), op: 'implicit' };
        } else inner = this.parseFactorChain();
        if (!inner) return null;
        return { k: 'abs', e: inner, norm: k.t === 'NORM' };
      }
      case 'SQRT': {
        const rootTok = this.next();
        if (this.at('OF')) this.next();
        let inner;
        if (rootTok.closed && this.at('LPAR')) { const g = this.parseAtom(); return { k: 'sqrt', e: g && g.k === 'group' ? g.e : g }; }
        const qspan = (() => { if (!this.at('QTY') || !this.r('R28')) return null; const rest = this.toks.slice(this.i + 1); const e = rest.findIndex(t => ['REL', 'COMMA'].includes(t.t)); return e < 0 ? rest : rest.slice(0, e); })();
        // v1.24: under a root, "the quantity a squared plus b squared" is the whole radicand, and
        // "the quantity x 2 minus x 1 squared plus the quantity y 2 minus y 1 squared" is a sum of squares
        if (qspan && qspan.length && !qspan.some(t => ['RPAR', 'OVER', 'ALLOVER', 'ALLPOST'].includes(t.t)) && (qspan.some(t => t.t === 'QTY') || (qspan[qspan.length - 1].t === 'POST' && qspan.filter(t => t.t === 'POST').length >= 2))) {
          if (!qspan.some(t => t.t === 'QTY')) this.next();
          inner = this.withStop((t) => ['REL', 'COMMA'].includes(t.t), () => this.parseAdditiveTight());
        } else if (this.at('QTY')) inner = this.parseQuantity().e;
        else if (this.r('R6') && this.sqrtGreedy()) { inner = this.withStop((t) => t.t === 'PLUSC' || t.quadOver, () => this.parseAdditiveTight()); this.flag('sqrt-scope'); }
        else { const st = this.i; inner = this.withStop((t, p) => t.t === 'ETHE' && p.i > st, () => this.parseFactorChain()); } // "root 2 pi e to the ...": e is outside
        if (!inner) return { k: 'raw', v: '\\sqrt{}' };
        return { k: 'sqrt', e: inner, idx: k.v };
      }
      case 'INT': return this.parseIntegral();
      case 'BIGOP': return this.parseBigOp();
      case 'LIM': return this.parseLimit();
      case 'PARTIAL': {
        this.next();
        if (this.at('OF')) this.next();
        if (k.wrt) { // "the y-th partial of p" -> \frac{\partial p}{\partial y}
          const what = this.parseFactor({});
          return { k: 'frac', num: { k: 'mul', l: { k: 'raw', v: '\\partial' }, r: what || { k: 'raw', v: '' }, op: 'implicit' }, den: { k: 'raw', v: '\\partial ' + k.wrt } };
        }
        // "partial f partial x" -> \frac{\partial f}{\partial x}
        const what = this.parseFactor({});
        const num = { k: 'mul', l: { k: 'raw', v: '\\partial' }, r: what || { k: 'raw', v: '' }, op: 'implicit' };
        if (this.at('PARTIAL') || (this.at('WRT'))) {
          this.next(); if (this.at('WRT')) this.next();
          const by = this.parseFactor({});
          return { k: 'frac', num, den: { k: 'mul', l: { k: 'raw', v: '\\partial' }, r: by || { k: 'raw', v: '' }, op: 'implicit' } };
        }
        return num;
      }
      case 'DERIV': case 'PDERIV': {
        this.next();
        const d = k.t === 'PDERIV' ? '\\partial' : 'd';
        // "derivative with respect to x of f" / "derivative of f with respect to x"
        if (this.at('WRT')) {
          this.next(); const sv = this.noOfApplication; this.noOfApplication = true; const v = this.parseAtom(); this.noOfApplication = sv; if (this.at('OF')) this.next();
          const f = this.parseFactorChain();
          const o1 = k.order && k.order > 1 ? '^{' + k.order + '}' : '';
          return { k: 'mul', l: { k: 'frac', num: { k: 'raw', v: d + o1 }, den: { k: 'raw', v: d + ' ' + latexOf(v) + o1 } }, r: f ? { k: 'group', e: f, open: '(', close: ')' } : { k: 'raw', v: '' }, op: 'implicit' };
        }
        if (this.at('OF')) this.next();
        // v1.19: "the derivative of x times y minus 60 with respect to y": when "with respect to"
        // closes the phrase, everything up to it is what is differentiated
        let f = null; const sv0 = this.i;
        if (this.r('R24')) {
          let w = -1;
          for (let j = this.i; j < this.toks.length; j++) {
            const t = this.toks[j];
            if (t.t === 'WRT') { w = j; break; }
            if (['REL', 'COMMA', 'AND', 'DERIV', 'PDERIV', 'INT', 'LIM', 'BIGOP', 'PLUSC', 'WORD', 'EVAL', 'ALLOVER', 'DIFF', 'PARTIAL'].includes(t.t)) break;
          }
          if (w > this.i && this.toks.slice(this.i, w).some((t) => (t.t === 'OP' && t.v !== '+' && t.v !== '-') || t.t === 'OVER')) {
            try { f = this.withStop((t) => t.t === 'WRT', () => this.parseAdditive()); } catch (e) { f = null; }
            if (!f || !this.at('WRT')) { f = null; this.i = sv0; }
          }
        }
        if (!f) {
          f = this.withStop((t) => t.t === 'WRT', () => this.parseFactorChain());
          if (f && !this.at('OVER')) f = this.withStop((t) => t.t === 'WRT', () => this.extendDerivArg(f));
        }
        const ord = k.order && k.order > 1 ? '^{' + k.order + '}' : '';
        if (this.at('WRT')) {
          this.next(); const sv = this.noOfApplication; this.noOfApplication = true; const v = this.parseAtom(); this.noOfApplication = sv;
          const gap = d === 'd' ? '' : ' '; // "\partial y", never "\partialy"
          const den = { k: 'raw', v: d + gap + latexOf(v) + ord };
          // dy/dx for a single letter; d/dx(x^2) for anything bigger
          if (!f || f.k === 'var') return { k: 'frac', num: { k: 'raw', v: d + ord + (f ? gap + latexOf(f) : '') }, den };
          return { k: 'mul', l: { k: 'frac', num: { k: 'raw', v: d + ord }, den }, r: { k: 'group', e: f, open: '(', close: ')' }, op: 'implicit' };
        }
        if (ord && f && (f.k === 'var' || f.k === 'apply')) {
          const pv = "''" + (k.order === 3 ? "'" : '');
          return f.k === 'apply' ? { k: 'apply', f: { k: 'post', e: f.f, v: pv }, arg: f.arg } : { k: 'post', e: f, v: pv };
        }
        // "the derivative of x squared" -> \frac{d}{dx}(x^2); a prime on a power would read as x^{2'}
        if (!f) return null;
        let g = f;
        // "derivative of 1 over t" -> \frac{d}{dt}\frac{1}{t}
        if (this.at('OVER') && this.peek(1) && this.peek(1).t !== 'DIFF') { this.next(); const den = this.parseDenominator(g); if (den) g = { k: 'frac', num: g, den }; g = this.extendDerivArg(g); }
        // "the derivative of u v is u prime v plus u v prime": a product of function names
        if (g.k === 'mul' && g.op === 'implicit' && g.l.k === 'var' && g.r.k === 'var' && /^[uvfgh]$/.test(g.l.v) && /^[uvfgh]$/.test(g.r.v)) return { k: 'post', e: { k: 'group', e: g, open: '(', close: ')' }, v: "'" };
        if (g.k === 'var' && g.v === 'C') return { k: 'mul', l: { k: 'frac', num: { k: 'raw', v: d }, den: { k: 'raw', v: d + 'x' } }, r: { k: 'group', e: { k: 'var', v: 'c' }, open: '(', close: ')' }, op: 'implicit', dop: true };
        if (g.k === 'var') return { k: 'post', e: g, v: "'" };
        if (g.k === 'apply' && g.f.k === 'var' && g.arg.k !== 'apply') return { k: 'apply', f: { k: 'post', e: g.f, v: "'" }, arg: g.arg };
        // "the derivative of secant is secant tangent": the argument was not said; a teacher writes x
        for (const bf of bareTrig(g)) { bf.arg = { k: 'var', v: 'x', letter: true }; this.flag('implied-argument'); }
        // v1.50: "the second derivative of sine x": the order goes on the operator (it was dropped: a first derivative on screen)
        const op = { k: 'frac', num: { k: 'raw', v: d + ord }, den: { k: 'raw', v: d + guessVariable(g) + ord } };
        // fractions and nested functions are written right after d/dx, without parentheses
        if (g.k === 'frac' || g.k === 'apply' || (g.k === 'func' && g.arg && g.arg.k === 'group')) return { k: 'mul', l: op, r: g, op: 'implicit', dop: true };
        return { k: 'mul', l: op, r: { k: 'group', e: g, open: '(', close: ')' }, op: 'implicit', dop: true };
      }
      case 'PREFIX': {
        this.next();
        if (this.at('OF')) this.next();
        const e = this.parseFactor();
        return { k: 'prefix', p: k.v, e: e || { k: 'raw', v: '' } };
      }
      case 'NEG': {
        this.next(); const e = this.parseFactor();
        // "negative 1 to the n" -> (-1)^n: the sign is part of the base when a number is raised to a power
        if (e && e.k === 'pow' && e.b.k === 'num' && e.b.v === '1') return { k: 'pow', b: { k: 'group', e: { k: 'neg', op: '-', e: e.b }, open: '(', close: ')' }, e: e.e };
        return e ? { k: 'neg', op: '-', e } : null;
      }
      case 'EVAL': { const b = this.parseEvalBar(null); return b; }
      case 'INNER': {
        this.next(); const a = this.parseFactorChain(); if (this.at('AND') || this.at('COMMA')) this.next(); const b = this.parseFactorChain();
        return { k: 'raw', v: '\\langle ' + latexOf(a) + ', ' + latexOf(b) + ' \\rangle' };
      }
      case 'WRAP': {
        // v1.23 (R26): "the ceiling of x", "the power set of A", "the real part of z"
        this.next(); if (this.at('OF')) this.next();
        const e = this.withStop((t) => ['REL', 'COMMA', 'AND', 'WORD'].includes(t.t), () => this.parseTerm());
        if (!e) return { k: 'raw', v: '' };
        let inner = latexOf(e);
        if (k.post && !isAtomic(e)) inner = '(' + inner + ')';
        return { k: 'raw', v: k.open + inner + k.close, wrap: true };
      }
      case 'BINOF': {
        // v1.23 (R26): "the union of A and B", "the cartesian product of A and B"
        this.next(); if (this.at('OF')) this.next();
        const a = this.withStop((t) => ['AND', 'REL', 'COMMA'].includes(t.t), () => this.parseTerm());
        if (this.at('AND')) this.next();
        const b = this.withStop((t) => ['REL', 'COMMA', 'AND'].includes(t.t), () => this.parseTerm());
        return { k: 'mul', l: a || { k: 'raw', v: '' }, r: b || { k: 'raw', v: '' }, op: k.v };
      }
      case 'DOTPROD': {
        this.next(); const a = this.parseFactor(); if (this.at('AND')) this.next(); const b = this.parseFactor();
        return { k: 'mul', l: a || { k: 'raw', v: '' }, r: b || { k: 'raw', v: '' }, op: k.v || '\\cdot' };
      }
      default: return null;
    }
  }

  // R21: what is inside P( ), E( ), Var( ), Cov( ), \Phi( )
  parseEvent(k) {
    this.next(); // "of"
    const kind = k.statFn || (k.v === '\\phi' ? 'Phi' : k.v.toUpperCase());
    const sv = this.noOfApplication;
    const isFn = (t, o) => !!t && t.t === 'VAR' && (!!t.statFn || (!!t.letter && /^[pe]$/i.test(t.v))) && !!o && o.t === 'OF';
    const unit = () => {
      if (isFn(this.peek(), this.peek(1))) return this.parsePostfix();
      const neg = (this.at('OP') && this.peek().v === '-') || this.at('NEG');
      if (neg) this.next();
      this.noOfApplication = true; const u = this.parsePostfix(); this.noOfApplication = sv;
      return u && neg ? { k: 'neg', op: '-', e: u } : u;
    };
    const cap = (n, re) => { if (n && n.k === 'var' && n.letter && re.test(n.v)) n.v = n.v.toUpperCase(); else if (n && (n.k === 'post' || n.k === 'accent')) cap(n.e, re); return n; };
    const done = (arg, f) => ({ k: 'apply', f: { k: 'var', v: f }, arg, prob: true });
    const INEQ = ['<', '>', '\\leq', '\\geq', '\\le', '\\ge', '\\neq'];
    const EV = /^[a-hj-w]$/, RV = /^[xyz]$/;
    if (kind === 'Phi') {
      if (!(this.at('NUM') || this.at('NEG') || (this.at('OP') && this.peek().v === '-') || (this.at('VAR') && /^[zx]$/.test(this.peek().v)))) return null;
      const u = unit(); return u ? done(u, '\\Phi') : null;
    }
    if (kind === 'Cov') {
      const a = unit(); if (!a || !(this.at('AND') || this.at('COMMA'))) return null;
      this.next(); const b = unit(); if (!b) return null;
      return done({ k: 'list', items: [a, b] }, '\\mathrm{Cov}');
    }
    if (kind === 'E' || kind === 'Var') {
      const f = kind === 'E' ? 'E' : '\\mathrm{Var}';
      // at the start of a statement, "E of a x plus b equals ..." takes the whole left side
      const start = this.i - 2; let greedy = false;
      if (start === 0 || ['COMMA', 'AND'].includes(this.toks[start - 1].t)) {
        let j = this.i, ops = 0;
        for (; j < this.toks.length; j++) {
          const t = this.toks[j];
          if (t.t === 'REL') break;
          if (isFn(t, this.toks[j + 1])) { ops = -99; break; }
          if (t.t === 'OP' && ['+', '-'].includes(t.v)) ops++; else if (!['NUM', 'VAR', 'POST', 'SUB'].includes(t.t)) { ops = -99; break; }
        }
        greedy = ops >= 1 && j < this.toks.length && !this.toks[j].given;
      }
      // a bare "e of x" is an expectation only when the statement looks like statistics
      // (in a calculus lecture it is usually a misheard "e to the x")
      if (!k.statFn && !greedy) {
        const T = this.toks; let fns = 0; for (let j = 0; j + 1 < T.length; j++) if (isFn(T[j], T[j + 1])) fns++;
        if (!(fns >= 2 || T.some(t => t.statFn || (t.t === 'REL' && t.given) || ['BIGOP', 'INT'].includes(t.t) || t.v === '\\mu'))) return null;
      }
      let arg;
      if (greedy) { this.noOfApplication = true; arg = this.withStop((t) => t.t === 'REL', () => this.parseAdditive()); this.noOfApplication = sv; }
      else {
        arg = unit();
        // "E of x y", "E of a x": a second letter is part of the product
        let n = 0;
        while (arg && n++ < 2 && this.at('VAR') && this.peek().letter && !(this.peek(1) && this.peek(1).t === 'OF') && !isFn(this.peek(), this.peek(1))) { const b = unit(); if (!b) break; arg = { k: 'mul', l: arg, r: b, op: 'implicit' }; }
      }
      if (!arg) return null;
      if (this.at('REL') && this.peek().given) { this.next(); const b = unit(); if (b) arg = { k: 'rel', parts: [arg, b], ops: ['\\mid'] }; }
      return done(arg, f);
    }
    // P( )
    let a = unit(); if (!a) return null;
    let found = !!k.statFn || (a.k === 'post' && a.v === '^c') || (a.k === 'var' && /^\\text/.test(a.v))
      || this.toks.some(t => (t.t === 'REL' && t.given) || t.ev);
    const setOps = (x) => {
      while (this.at('OP') && ['\\cap', '\\cup'].includes(this.peek().v)) {
        const svi = this.i; const op = this.next().v; const b = unit(); if (!b) { this.i = svi; break; }
        cap(b, EV); x = x.k === 'add' ? { k: 'add', terms: [...x.terms, b], ops: [...x.ops, op] } : { k: 'add', terms: [x, b], ops: ['+', op] }; found = true;
      }
      return x;
    };
    a = setOps(a);
    if (this.at('REL') && this.peek().given) {
      this.next(); let b = unit(); if (!b) return null;
      b = setOps(b); cap(b, EV);
      a = { k: 'rel', parts: [a, b], ops: ['\\mid'] }; found = true;
    } else if (this.at('REL') && INEQ.includes(this.peek().v) && ((a.k === 'var' && (!a.letter || RV.test(a.v))) || ['num', 'accent', 'neg'].includes(a.k))) {
      const parts = [a], ops = [];
      while (this.at('REL') && INEQ.includes(this.peek().v) && parts.length < 3) { const svi = this.i; const op = this.next().v; const b = unit(); if (!b) { this.i = svi; break; } ops.push(op); parts.push(b); }
      if (ops.length) { cap(parts.length === 3 ? parts[1] : (parts[0].k === 'num' ? parts[1] : parts[0]), RV); a = { k: 'rel', parts, ops }; found = true; }
    } else if (this.at('REL') && this.peek().v === '=' && !this.peek().weak && a.k === 'var' && /^[xyz]$/i.test(a.v) && !this.toks.slice(0, this.i).some(t => ['BIGOP', 'INT'].includes(t.t))) {
      // "P of x equals 3", "P of x equals k equals ...": the event X = 3 (a single value, then the statement goes on or ends)
      const v = this.peek(1), aft = this.peek(2);
      const single = v && (v.t === 'NUM' || (v.t === 'VAR' && v.letter));
      const endOk = !aft || ['REL', 'COMMA', 'AND', 'RPAR'].includes(aft.t) || (aft.t === 'OP' && ['+', '-'].includes(aft.v) && isFn(this.peek(3), this.peek(4)));
      if (single && endOk) { this.next(); const b = unit(); cap(a, RV); a = { k: 'rel', parts: [a, b], ops: ['='] }; found = true; }
    }
    if (!found) return null;
    cap(a, EV);
    if (a.k === 'rel' && a.ops[0] === '\\mid') cap(a.parts[0], EV);
    return done(a, 'P');
  }

  parseSequence0() { // inside parentheses: allow commas
    const items = [];
    let guard = 0;
    while (!this.stopped() && guard++ < 50) {
      if (this.at('COMMA') || this.at('AND')) { this.next(); continue; }
      const s = this.i; const e = this.parseRelation(); if (e) items.push(e);
      if (this.i === s) break;
    }
    if (!items.length) return null;
    return items.length === 1 ? items[0] : { k: 'list', items };
  }

  sqrtGreedy() {
    // "square root of 1 minus x squared" -> sqrt(1 - x^2) when the clip ends
    // or a relation follows the sum
    let j = this.i, sawAdd = false, depth = 0;
    // "the square root of s 1 squared over n 1 plus s 2 squared over n 2": two like fractions under one root
    {
      let e = this.i; const T = this.toks; while (T[e] && !['REL', 'COMMA', 'AND', 'RPAR', 'PLUSC'].includes(T[e].t)) e++;
      const span = T.slice(this.i, e); const ov = span.map((t, q) => (t.t === 'OVER' ? q : -1)).filter(q => q >= 0); const ad = span.map((t, q) => (t.t === 'OP' && ['+', '-'].includes(t.v) ? q : -1)).filter(q => q >= 0);
      if (ov.length === 2 && ad.length === 1 && ov[0] < ad[0] && ad[0] < ov[1] && span[0].t === 'VAR' && span[1] && span[1].t === 'SUB' && span[ad[0] + 1] && span[ad[0] + 1].t === 'VAR' && span[ad[0] + 1].v === span[0].v
        && span[ad[0] + 2] && span[ad[0] + 2].t === 'SUB' && !span.some(t => ['SQRT', 'INT', 'QTY', 'LPAR', 'FUNC'].includes(t.t))) return true;
    }
    for (; j < this.toks.length; j++) {
      const t = this.toks[j];
      if (t.t === 'OP' && ['+', '-'].includes(t.v)) { sawAdd = true; continue; }
      // "root of (minus 2) squared plus (minus 4) squared plus 8 squared": a closed group with no sum inside it does not end the radicand
      if (t.t === 'LPAR') { depth++; continue; }
      if (t.t === 'RPAR' && depth > 0 && !sawAdd) { depth--; continue; }
      if (['REL', 'COMMA', 'AND', 'RPAR', 'PLUSC'].includes(t.t)) break;
      if (t.t === 'OVER' && sawAdd) continue;
      if (['OVER', 'SQRT', 'INT', 'QTY'].includes(t.t)) return false;
      if (t.t === 'ETHE' && j > this.i && ['NUM', 'VAR', 'POST'].includes(this.toks[j - 1].t)) return false; // "root 2 pi e to the ..."
      // "the square root of x times x plus 4" -> \sqrt{x(x+4)}
      if (t.t === 'OP' && t.v === '*' && j === this.i + 1 && this.toks[j - 1].t === 'VAR' && this.toks[j + 1] && this.toks[j + 1].t === 'VAR' && this.toks[j + 1].v === this.toks[j - 1].v
        && this.toks[j + 2] && this.toks[j + 2].t === 'OP' && ['+', '-'].includes(this.toks[j + 2].v) && this.toks[j + 3] && this.toks[j + 3].t === 'NUM') continue;
      if (t.t === 'OP' && t.v === '*') return false;
    }
    return sawAdd;
  }

  funcArgGreedy(isLog) {
    const t0 = this.peek();
    // "ln of 4x minus 3", "cos of 1 minus e to the 2x"; for logs also "ln x plus 5" (a log's argument
    // is almost always the whole linear expression)
    if (!t0 || !(t0.t === 'NUM' || (isLog && t0.t === 'VAR' && t0.letter))) return false;
    let ops = 0, j = this.i;
    for (; j < this.toks.length; j++) {
      const t = this.toks[j];
      if (['REL', 'COMMA', 'AND', 'DIFF', 'PLUSC'].includes(t.t)) break;
      if (isLog && j > this.i && (t.t === 'EVAL' || (t.t === 'FROM' && !this.toks.slice(0, this.i).some(u => ['INT', 'BIGOP', 'LIM'].includes(u.t))))) break; // "ln of y to the 4th plus 1 from 0 to 2"
      if (isLog && t.t === 'OVER' && /divided/i.test(t.src || '') && j > this.i) break; // "ln of 4x minus 3, divided by 4"
      if (['FUNC', 'INT', 'OVER', 'ALLOVER', 'SQRT', 'QTY', 'LPAR', 'BIGOP', 'LIM', 'WORD', 'FILLER'].includes(t.t)) return false;
      if (t.t === 'OP' && ['+', '-'].includes(t.v)) {
        ops++; const n = this.toks[j + 1]; if (!n || !['NUM', 'VAR', 'ETHE'].includes(n.t)) return false;
        if (t0.t === 'VAR' && n.t !== 'NUM') return false;
        // "ln x plus 5" is ln(x+5), but "ln x plus 5 x" is two terms
        if (t0.t === 'VAR' && !((!this.toks[j + 2] || ['REL', 'COMMA', 'AND', 'DIFF', 'PLUSC', 'OVER', 'RPAR', 'EVAL', 'FROM'].includes(this.toks[j + 2].t)))) return false;
      }
      else if (t.t === 'OP') return false;
    }
    const span = this.toks.slice(this.i, j);
    return ops >= 1 && ops <= 2 && span.some(t => t.t === 'VAR' || t.t === 'ETHE');
  }

  parseAdditiveTight() { return this.parseAdditive(); }

  parseQuantity() {
    this.next(); // QTY
    // R2: "the quantity A B squared": a power word right before the end closes the quantity
    const closeLater = this.toks.slice(this.i).some(t => t.t === 'RPAR');
    const inner = this.withStop((t, p) => {
      if (t.t === 'RPAR') return true;
      if (t.t === 'ALLOVER' && !closeLater && p.r('R28')) return true; // v1.24: "the quantity ... all over 2"
      // an unclosed quantity ends where a teacher's closing parenthesis would go:
      // before "equals", before "times the quantity", before "over 2" / "over the quantity"
      if (!closeLater && p.i > p.qtyStart && p.qtyDepthHasOp()) {
        const nx = p.toks[p.i + 1];
        if (t.t === 'REL') return true;
        if (t.t === 'OP' && t.v === '*' && nx && nx.t === 'QTY') return true;
        // v1.23: "the quantity n minus 1 times d [equals ...]" -> (n - 1)d: one factor after "times" closes it
        if (t.t === 'OP' && t.v === '*' && /times/i.test(t.src || '') && nx && ['VAR', 'NUM'].includes(nx.t) && p.qtyHasSum()) {
          const n2 = p.toks[p.i + 2];
          if (!n2 || ['REL', 'COMMA', 'AND'].includes(n2.t) || (n2.t === 'OP' && ['+', '-'].includes(n2.v))) return true;
        }
        if (t.t === 'OVER' && nx && (nx.t === 'NUM' || nx.t === 'QTY')) return true;
        // v1.24: "the quantity x minus mu over sigma [equals ...]": one letter after "over" at the end is the denominator
        if (t.t === 'OVER' && nx && nx.t === 'VAR' && p.qtyHasSum() && p.r('R28')) { const n2 = p.toks[p.i + 2]; if (!n2 || ['REL', 'COMMA'].includes(n2.t)) return true; }
      }
      if ((t.t === 'POST' && (t.v === '^2' || t.v === '^3' || t.v === '^{-1}' || t.v === '^T' || t.v === '!')) || t.t === 'ALLPOST' || t.t === 'POW') {
        const nx = p.toks[p.i + 1];
        const closesQuantity = !nx || ['REL', 'COMMA', 'AND', 'OP', 'RPAR', 'OVER'].includes(nx.t) && !(nx.t === 'OP' && nx.v === '*' && false);
        // v1.24: "the quantity negative b plus or minus the square root of b squared minus 4ac over 2a": the power belongs to the root
        { const b1 = p.toks[p.i - 2], b2 = p.toks[p.i - 3]; if (p.r('R28') && t.t === 'POST' && ((b1 && b1.t === 'SQRT') || (b1 && b1.t === 'OF' && b2 && b2.t === 'SQRT'))) return false; }
        // v1.31: "the quantity 3 times 1 half squared minus 1": only a product so far and a sum goes on, so the power is the last factor's
        if (closesQuantity && p.qtyDepthHasOp() && !(p.r('R28') && !closeLater && t.t === 'POST' && /^\^[23]$/.test(t.v) && !p.qtyHasSum() && nx && nx.t === 'OP' && /^[+-]$/.test(nx.v))) return true;
        // "the quantity x y squared" -> (xy)^2: a product named as a quantity is squared as a whole
        if (!closeLater && t.t === 'POST' && p.i - p.qtyStart >= 2 && (!nx || ['REL', 'COMMA'].includes(nx.t))) return true;
        // "the quantity 1 plus r over n to the n t": an unclosed quantity closes before a final power
        if (!closeLater && t.t === 'POW' && p.qtyDepthHasOp()) {
          let q = p.i + 1, cnt = 0;
          while (p.toks[q] && ['NUM', 'VAR', 'ORD', 'POWEND', 'NEG'].includes(p.toks[q].t)) { q++; cnt++; }
          if (cnt >= 1 && cnt <= 3 && (!p.toks[q] || ['REL', 'COMMA', 'AND', 'AS'].includes(p.toks[q].t))) return true;
          // v1.24: "the quantity x minus h to the second power plus k": the word "power" ends the exponent
          if (p.r('R28') && cnt >= 1 && cnt <= 2 && p.toks[q - 1].t === 'POWEND' && p.toks[q] && p.toks[q].t === 'OP') return true;
        }
        return false;
      }
      return false;
    }, () => { this.qtyStart = this.i; return this.parseRelation(); });
    if (this.at('RPAR')) this.next();
    const node = { k: 'group', e: inner || { k: 'raw', v: '' }, open: '(', close: ')' };
    if (this.at('ALLPOST')) { const p = this.next(); return { k: 'post', e: node, v: p.v }; }
    return this.applyPostfixes(node);
  }

  qtyHasSum() {
    for (let j = this.qtyStart || 0; j < this.i; j++) { const t = this.toks[j]; if (t.t === 'OP' && ['+', '-', '\\pm'].includes(t.v)) return true; }
    return false;
  }

  qtyDepthHasOp() {
    for (let j = this.qtyStart || 0; j < this.i; j++) {
      const t = this.toks[j];
      if (t.t === 'OP' || t.t === 'OVER') return true;
    }
    return false;
  }

  parseFuncArg(explicitOf) {
    if (this.at('QTY') || this.at('LPAR') || this.at('PAREN')) return this.parseAtom();
    if (this.at('FUNC')) return this.parseFunc();
    if (explicitOf && ((this.at('OP') && this.peek().v === '-') || this.at('NEG'))) { this.next(); const a = this.parseFactorChain({}); return a ? { k: 'neg', op: '-', e: a } : null; }
    const save = this.inFuncArg;
    this.inFuncArg = true;
    // argument: implicit product of atoms ("sine 2 pi x"), no "of"-chains beyond nested functions
    const a = this.parseFactorChain({ noFunc: !explicitOf, noDiff: true, applyArg: this.applyArgMode });
    this.inFuncArg = save;
    // "f of x comma y" -> f(x, y)
    if (a && explicitOf && this.at('COMMA') && this.peek(1) && ['VAR', 'NUM'].includes(this.peek(1).t) && (!this.peek(2) || ['REL', 'RPAR'].includes(this.peek(2).t) || this.peek(2).t === 'COMMA')) {
      const items = [a];
      while (this.at('COMMA') && this.peek(1) && ['VAR', 'NUM'].includes(this.peek(1).t)) { this.next(); items.push(this.parseFactor()); }
      return { k: 'list', items };
    }
    return a;
  }

  parseFunc() {
    const k = this.next();
    let pow = k.inv ? '-1' : null;
    // "sine squared x", "sine inverse of x", "sine to the n of x"
    if (this.at('POST') && ['^2', '^3', '^{-1}'].includes(this.peek().v)) pow = this.next().v.slice(1).replace(/^\{|\}$/g, '');
    else if (this.at('POW')) {
      this.next();
      const e = this.at('ORD') ? { k: 'num', v: this.next().v } : this.withStop((t) => t.t === 'OF', () => this.parseFactor());
      pow = e ? latexOf(e) : '';
      if (this.at('POWEND')) this.next();
    }
    const explicitOf = this.at('OF');
    // "secant tan", "cosecant cotangent": two trig names in a row are a product whose argument was not said
    if (!explicitOf && this.at('FUNC') && TRIG.test(k.v) && TRIG.test(this.peek().v) && !k.inv && !this.peek().inv && !/ of$/.test(k.src || '') && this.r('R8')) return { k: 'func', f: k.v, pow, arg: null };
    if (explicitOf) this.next();
    // "the natural log of 4x minus 3", "cosine of 1 minus e to the 2x": a linear expression that starts
    // with a number and runs to the end of the statement is the whole argument
    const isLog = /^\\(ln|log)$/.test(k.v);
    if ((explicitOf || / of$/.test(k.src || '') || isLog) && !pow && this.r('R8') && this.funcArgGreedy(isLog)) {
      const svb = this.inEvalBar; this.inEvalBar = true;
      const a = this.withStop((t) => ['REL', 'COMMA', 'AND', 'DIFF', 'PLUSC', 'EVAL'].includes(t.t) || (isLog && t.t === 'FROM') || (isLog && t.t === 'OVER' && /divided/i.test(t.src || '')), () => this.parseAdditive());
      this.inEvalBar = svb;
      if (a) { this.flag('func-arg-scope'); return { k: 'func', f: k.v, pow, arg: a.k === 'add' ? { k: 'group', e: a, open: '(', close: ')' } : a, of: true }; }
    }
    // R22: "the determinant of a plus b" -> \det(a + b)
    if (k.v === '\\det' && (explicitOf || / of$/.test(k.src || '')) && this.r('R22') && this.at('VAR') && this.peek(1) && this.peek(1).t === 'OP' && ['+', '-'].includes(this.peek(1).v)
      && this.peek(2) && this.peek(2).t === 'VAR' && (!this.peek(3) || ['REL', 'COMMA', 'AND'].includes(this.peek(3).t))) {
      const a = this.parseAdditive(); if (a) return { k: 'func', f: k.v, pow, arg: { k: 'group', e: a, open: '(', close: ')' }, of: true };
    }
    let arg = this.parseFuncArg(explicitOf);
    // "sine pi over 3": a standard angle stays inside the function
    if (arg && this.at('OVER') && this.peek(1) && this.peek(1).t === 'NUM' && /\\pi/.test(latexOf(arg)) && !k.numGreedy) {
      this.next(); const d = this.parseFactor(); arg = { k: 'frac', num: arg, den: d };
    }
    return { k: 'func', f: k.v, pow, arg, of: explicitOf };
  }

  parseIntegral() {
    const k = this.next();
    const node = { k: 'int', op: k.v, lo: null, hi: null, body: null, diffs: [], src: k.src };
    if (this.at('REGION')) { this.next(); if (this.at('VAR') && this.peek(1) && this.peek(1).t === 'OF') node.lo = { k: 'var', v: this.next().v }; }
    // "over 0 to 1" means from 0 to 1; "over C of" is a region
    if (this.at('OVER') && this.peek(1) && this.peek(2) && this.peek(2).t === 'TO') { this.next(); this.parseBounds(node); }
    if (this.at('OVER')) { this.next(); const sv = this.noOfApplication; this.noOfApplication = true; node.lo = this.withStop((t) => t.t === 'OF', () => this.parseFactor()); this.noOfApplication = sv; }
    if (this.at('FROM') || (this.at('NUM') || this.at('VAR') || (this.at('OP') && this.peek().v === '-')) && this.hasToAhead(true)) {
      if (this.at('FROM')) this.next();
      this.parseBounds(node);
    }
    if (this.at('OF') || k.of) { if (this.at('OF')) this.next(); }
    const prev = this.inIntegral;
    this.inIntegral = true;
    if (this.at('OP') && this.peek().v === '*') this.next(); // "integral of the function times e to the ..."
    // "integrate e to the 7x minus 3 [dx]": when the integrand is nothing but e to a linear expression,
    // the whole expression is the exponent (e^{7x-3}); "e^{7x} - 3" would be said with a pause or "the quantity"
    if (this.at('ETHE') && this.r('R3')) {
      let j = this.i + 1; const T = this.toks;
      if (T[j] && (T[j].t === 'NEG' || (T[j].t === 'OP' && T[j].v === '-'))) j++;
      if (T[j] && T[j].t === 'NUM' && T[j + 1] && T[j + 1].t === 'VAR' && T[j + 1].letter && T[j + 2] && T[j + 2].t === 'OP' && ['+', '-'].includes(T[j + 2].v)
        && T[j + 3] && T[j + 3].t === 'NUM' && (!T[j + 4] || ['DIFF', 'REL', 'COMMA', 'AND', 'PLUSC'].includes(T[j + 4].t))) this.eLinearExp = true;
    }
    if (this.at('INT')) node.body = this.parseIntegral();
    else if (this.at('DIFF') && this.peek(1) && this.peek(1).t === 'OVER') { this.inIntegral = false; node.body = this.parseAdditive(); }
    else node.body = this.withStop((t) => t.t === 'DIFF', () => this.parseAdditive());
    this.inIntegral = prev;
    // "integral of 1 over x squared from 1 to infinity dx": bounds said after the integrand
    if (!node.lo && this.at('FROM') && this.hasToAhead()) { this.next(); this.parseBounds(node); }
    while (this.at('DIFF')) { const d = this.next(); node.diffs.push(d.v); if (d.dot) node.dotDiff = true; }
    if (!node.diffs.length && k.wrt && node.body) node.diffs.push(k.wrt); // "the integral with respect to x of ..."
    // "the integral of x squared dx from 0 to 1"
    if (!node.lo && this.at('FROM') && this.hasToAhead()) { this.next(); this.parseBounds(node); }
    // "M dx plus N dy": a sum of terms that each carry their own differential
    if (node.diffs.length && node.body && this.at('OP') && ['+', '-'].includes(this.peek().v) && this.diffAheadInStatement()) {
      const terms = [{ k: 'mul', l: node.body, r: { k: 'raw', v: '\\, ' + node.diffs.map(d => 'd' + d).join(' \\, ') }, op: 'implicit' }]; const ops = ['+'];
      this.inIntegral = true;
      while (this.at('OP') && ['+', '-'].includes(this.peek().v) && this.diffAheadInStatement()) {
        const op = this.next().v;
        const t = this.withStop((x) => x.t === 'DIFF', () => this.parseTerm());
        const ds = []; while (this.at('DIFF')) ds.push(this.next().v);
        terms.push({ k: 'mul', l: t || { k: 'raw', v: '' }, r: { k: 'raw', v: '\\, ' + ds.map(d => 'd' + d).join(' \\, ') }, op: 'implicit' }); ops.push(op);
      }
      this.inIntegral = prev;
      node.body = { k: 'add', terms, ops }; node.diffs = []; node.multiDiff = true;
    }
    // R20: "the antiderivative of cos x" -> \int \cos x \, dx. Fill in the missing differential
    // from the integrand's variable (x, then t, u, theta, ..., else the first letter used).
    const diffLater = this.toks.slice(this.i).some(t => t.t === 'DIFF') || hasDiff(node.body);
    if (!node.diffs.length && !node.multiDiff && node.body && node.body.k !== 'int' && !diffLater && this.r('R20')) {
      // "the antiderivative of secant squared ... is tangent x": the function's argument was not said;
      // borrow the variable from what follows, else x
      const bfs = bareTrig(node.body);
      if (bfs.length) {
        const ahead = this.toks.slice(this.i, this.i + 8).find(t => t.t === 'VAR' && t.letter && /^[a-z]$/.test(t.v) && !['c', 'e', 'd'].includes(t.v));
        for (const bf of bfs) bf.arg = { k: 'var', v: ahead ? ahead.v : 'x', letter: true };
        this.flag('implied-argument');
      }
      node.diffs.push(guessVariable(node.body));
      node.inferredDx = true;
    }
    if (node.body && node.body.k === 'int' && !node.diffs.length) { /* nested integral took the diffs */ }
    return node;
  }

  parseBound() {
    // upper bound: a sum of simple terms; "pi over two" ok; stop before the integrand when
    // the next thing is clearly a new factor ("x of t squared": stop at OF)
    return this.parseAdditiveBounded();
  }

  parseAdditiveBounded() {
    const first = this.withStop((t) => t.t === 'FUNC' || t.t === 'ETHE', () => this.parseFactorChain({ maxAtoms: 1 }));
    if (!first) return null;
    let node = first;
    // "2 pi" as a bound
    if (node.k === 'num' && this.at('VAR') && this.peek().v === '\\pi') { this.next(); node = { k: 'mul', l: node, r: { k: 'var', v: '\\pi' }, op: 'implicit' }; }
    if (this.at('OVER')) { this.next(); const d = this.parseFactor(); node = { k: 'frac', num: node, den: d }; }
    return node;
  }

  parseBounds(node) {
    this.inIntegralBound = true; const sv = this.noOfApplication; this.noOfApplication = true;
    node.lo = this.withStop((t) => t.t === 'TO' || t.t === 'AND', () => this.parseAdditive());
    if (this.at('TO') || this.at('AND')) this.next();
    node.hi = this.withStop((t) => t.t === 'OF' || t.t === 'DIFF', () => this.parseBound());
    // "from 0 to 1 minus x of ...": a two-term upper bound right before "of" or the next integral
    if (node.hi && this.at('OP') && ['+', '-'].includes(this.peek().v) && this.peek(1) && ['VAR', 'NUM'].includes(this.peek(1).t) && this.peek(2) && (this.peek(2).t === 'OF' || (this.peek(2).t === 'INT' && /of$/i.test(this.peek(2).src || '')))) {
      const op = this.next().v; const r = this.parseAtom(); node.hi = { k: 'add', terms: [node.hi, r], ops: ['+', op] };
    }
    this.inIntegralBound = false; this.noOfApplication = sv;
  }

  diffAheadInStatement() {
    for (let j = this.i; j < this.toks.length; j++) { const t = this.toks[j]; if (['REL', 'COMMA', 'AND', 'INT'].includes(t.t)) return false; if (t.t === 'DIFF') return true; }
    return false;
  }

  hasToAhead(noFrom) {
    for (let j = this.i; j < Math.min(this.toks.length, this.i + 6); j++) {
      const t = this.toks[j];
      const btw = [this.toks[this.i - 1], this.toks[this.i]].some(x => x && x.t === 'FROM' && /between/i.test(x.src || ''));
      if (t.t === 'TO' || (t.t === 'AND' && btw)) return true;
      if (['OF', 'REL', 'INT', 'COMMA'].includes(t.t)) return false;
      if (noFrom && t.t === 'FROM' && j > this.i) return false;
    }
    return false;
  }

  parseBigOp() {
    const k = this.next();
    const node = { k: 'bigop', op: k.v, lo: null, hi: null, body: null };
    if (k.over || this.at('OVER')) {
      if (this.at('OVER')) this.next();
      node.lo = this.withStop((t) => t.t === 'OF', () => this.parseRelation());
    } else if (k.from || this.at('FROM') || this.at('AS')) {
      if (this.at('FROM') || this.at('AS')) this.next();
      this.noOfApplication = true;
      node.lo = this.withStop((t) => t.t === 'TO', () => this.parseRelation());
      if (this.at('TO')) { this.next(); node.hi = this.withStop((t) => t.t === 'OF', () => this.parseFactor()); }
      this.noOfApplication = false;
    }
    if (this.at('OF')) this.next();
    node.body = this.withStop((t) => !!t.sumOver, () => this.parseTerm());
    // R21: "the sum of x i over n" -> \frac{\sum x_i}{n}
    if (node.body && this.at('OVER') && this.peek().sumOver) { this.next(); const den = this.parseAdditive(); if (den) return { k: 'frac', num: node, den }; }
    // "the sum of 1 over 2 to the n from n equals 1 to infinity": bounds said after the body
    if (!node.lo && node.body && this.at('FROM') && this.peek(1) && this.peek(1).t === 'VAR' && this.peek(2) && this.peek(2).t === 'REL' && this.peek(2).v === '=') {
      this.next();
      this.noOfApplication = true;
      node.lo = this.withStop((t) => t.t === 'TO', () => this.parseRelation0());
      if (this.at('TO')) { this.next(); node.hi = this.parseFactor(); }
      this.noOfApplication = false;
    }
    return node;
  }

  parseLimit() {
    const k = this.next();
    const node = { k: 'lim', v: null, to: null, body: null, op: k.v };
    // "the limit of x squared as x approaches 2": the body is said before the variable
    if (!this.at('AS')) {
      let j = this.i; while (this.toks[j] && !['AS', 'REL', 'COMMA', 'LIM', 'INT'].includes(this.toks[j].t)) j++;
      const a = this.toks[j];
      if (a && a.t === 'AS' && j > this.i && this.toks[j + 1] && this.toks[j + 1].t === 'VAR' && this.toks[j + 2] && (this.toks[j + 2].t === 'TO' || (this.toks[j + 2].t === 'REL' && this.toks[j + 2].v === '\\to'))) {
        if (this.at('OF')) this.next();
        const body = this.withStop((t) => t.t === 'AS', () => this.parseAdditive());
        if (this.at('AS')) {
          this.next();
          this.noOfApplication = true;
          node.v = this.withStop((t) => t.t === 'REL' || t.t === 'TO', () => this.parseFactorChain());
          this.next();
          node.to = this.withStop((t) => t.t === 'OF' || t.t === 'SIDE' || t.t === 'REL', () => this.parseSigned());
          this.noOfApplication = false;
          if (this.at('SIDE')) { node.side = this.next().v; if (node.to) node.to = { k: 'post', e: node.to, v: '^' + node.side }; }
          node.body = body;
          return node;
        }
      }
    }
    if (this.at('AS') || this.at('OF') && false) this.next();
    if (this.at('VAR') || this.at('DIFF')) {
      this.noOfApplication = true;
      node.v = this.withStop((t) => t.t === 'REL' || t.t === 'TO', () => this.parseFactorChain());
      if (this.at('REL') && ['\\to', '='].includes(this.peek().v)) this.next();
      else if (this.at('TO')) this.next();
      node.to = this.withStop((t) => t.t === 'OF' || t.t === 'SIDE' || (t.t === 'OP' && this.peek(1) && this.peek(1).t === 'OF'), () => this.parseSigned());
      this.noOfApplication = false;
      // one-sided limits: "from the right", "0 plus of ..." -> 0^+
      if (this.at('SIDE')) { node.side = this.next().v; }
      else if (this.at('OP') && ['+', '-'].includes(this.peek().v) && this.peek(1) && this.peek(1).t === 'OF') { node.side = this.next().v; }
      if (node.side && node.to) node.to = { k: 'post', e: node.to, v: '^' + node.side };
    }
    if (this.at('OF')) this.next();
    node.body = this.parseAdditive();
    return node;
  }
}

/* ----------------------------------------------------------------------- */
/* Step 5. Tree -> LaTeX                                                     */
/* ----------------------------------------------------------------------- */

const PREC = { seq: 0, rel: 1, add: 2, neg: 3, mul: 4, frac: 9, pow: 9, atom: 10 };
function prec(n) {
  if (!n) return 10;
  switch (n.k) {
    case 'seq': case 'list': return 0;
    case 'rel': return 1;
    case 'add': return 2;
    case 'neg': return 3;
    case 'mul': return 4;
    case 'int': case 'bigop': case 'lim': case 'evalbar': return 3;
    case 'func': return !n.arg || n.of || isAtomic(n.arg) ? 8 : 4;
    case 'prefix': return 4;
    default: return 10;
  }
}
const TRIG = /^\\(sin|cos|tan|sec|csc|cot)$/;
// trig functions said without their argument ("secant squared", "secant tan")
function bareTrig(n, out = []) {
  if (!n || typeof n !== 'object') return out;
  if (n.k === 'int') return out;
  if (n.k === 'func' && !n.arg && TRIG.test(n.f)) out.push(n);
  for (const v of Object.values(n)) if (v && typeof v === 'object') Array.isArray(v) ? v.forEach(x => bareTrig(x, out)) : bareTrig(v, out);
  return out;
}
function trigArgVars(n, out = []) {
  if (!n || typeof n !== 'object') return out;
  if (n.k === 'func' && n.arg && TRIG.test(n.f) && n.arg.k === 'var') out.push(n.arg.v);
  for (const v of Object.values(n)) if (v && typeof v === 'object') Array.isArray(v) ? v.forEach(x => trigArgVars(x, out)) : trigArgVars(v, out);
  return out;
}
function gcd(a, b) { return b ? gcd(b, a % b) : a; }
function endsWithNumber(n) {
  if (!n) return false;
  if (n.k === 'num') return true;
  if (n.k === 'mul' || (n.k === 'add')) return endsWithNumber(n.k === 'mul' ? n.r : n.terms[n.terms.length - 1]);
  if (n.k === 'neg') return endsWithNumber(n.e);
  return false;
}
function hasDiff(n) {
  if (!n || typeof n !== 'object') return false;
  if (n.k === 'diff') return true;
  return Object.values(n).some(v => v && typeof v === 'object' && (Array.isArray(v) ? v.some(hasDiff) : hasDiff(v)));
}
function guessVariable(body) {
  const seen = [];
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (n.k === 'var' && (n.letter || /^\\(theta|phi|tau|rho)$/.test(n.v)) && !['e', 'i', 'C'].includes(n.v)) seen.push(n.v);
    if (n.k === 'apply') { walk(n.arg); return; } // in f(t), t is the variable, not f
    for (const v of Object.values(n)) if (v && typeof v === 'object') Array.isArray(v) ? v.forEach(walk) : walk(v);
  };
  walk(body);
  for (const pref of ['x', 't', 'u', '\\theta', 'y', 's', 'r', 'z']) if (seen.includes(pref)) return pref;
  return seen[0] || 'x';
}
function isSimple(n) { return n && (n.k === 'num' || n.k === 'var' || n.k === 'sub' || n.k === 'diff'); }
function isAtomic(n) { return n && ['num', 'var', 'sub', 'accent', 'group', 'post', 'pow', 'sqrt', 'abs', 'frac', 'diff', 'binom', 'apply'].includes(n.k); }

function wrap(n, minPrec) {
  const s = latexOf(n);
  return prec(n) < minPrec ? '(' + s + ')' : s;
}
function brace(s) { return s.length === 1 || /^\\[a-zA-Z]+$/.test(s) ? s : '{' + s + '}'; }

function latexOf(n) {
  if (!n) return '';
  switch (n.k) {
    case 'num': return n.v;
    case 'var': return n.v;
    case 'raw': return n.v;
    case 'diff': return 'd' + (n.v.startsWith('\\') ? n.v : n.v);
    case 'seq': return n.items.map(latexOf).join(n.items.some(x => x.k === 'rel') ? ', \\quad ' : ', ');
    case 'list': return n.items.map(latexOf).join(n.items.every(x => ['num', 'var'].includes(x.k)) && n.items.length === 2 && n.sub ? ',' : ', ');
    case 'rel': {
      let s = latexOf(n.parts[0]);
      for (let k = 0; k < n.ops.length; k++) s += ' ' + n.ops[k] + ' ' + latexOf(n.parts[k + 1]);
      return s.trim();
    }
    case 'add': {
      let s = '';
      n.terms.forEach((t, k) => {
        const op = n.ops[k];
        const body = (op === '-' || op === '\\mp' || op === '\\pm') && t.k === 'add' ? '(' + latexOf(t) + ')' : wrap(t, (op === '-' && k > 0) ? 3 : 3);
        if (k === 0) s += (op === '+' ? '' : op + ' ') + body;
        else s += ' ' + op + ' ' + (t.k === 'neg' ? '(' + latexOf(t) + ')' : body);
      });
      return s;
    }
    case 'neg': return n.op + (n.op.startsWith('\\') ? ' ' : '') + wrap(n.e, 3);
    case 'mul': {
      const l = wrap(n.l, 4); let r = ['int', 'bigop', 'lim'].includes(n.r.k) ? latexOf(n.r) : wrap(n.r, n.op === 'implicit' ? 5 : 5);
      if (n.r.k === 'neg') r = '(' + latexOf(n.r) + ')';
      // v1.22: after a differential, the next factor is set apart: dz \, r \, dr \, d\theta
      const endsDiff = (x) => !!x && (x.k === 'diff' || (x.k === 'mul' && endsDiff(x.r)) || (x.k === 'raw' && /^\\, d[a-zA-Z\\]+$/.test(x.v)));
      if (n.op === 'implicit' && endsDiff(n.l) && !(n.r.k === 'raw' && /^\\,/.test(n.r.v))) return l + ' \\, ' + r;
      if (n.op === 'implicit' && n.r.k === 'diff' && /\\, [^ ]+$/.test(l)) return l + ' \\, ' + r;
      // v1.22: "minus y dx" in a line integral is -y \, dx; "lambda del g" is \lambda \nabla g
      if (n.op === 'implicit' && (n.r.k === 'diff' || (n.r.k === 'raw' && /^\\, d/.test(n.r.v))) && n.l.k === 'neg' && n.l.e && ['var', 'sub', 'num'].includes(n.l.e.k)) return latexOf(n.l) + (n.r.k === 'raw' ? n.r.v : ' \\, ' + r);
      if (n.op === 'implicit' && n.r.k === 'prefix' && /^\\nabla/.test(n.r.p) && n.r.e && ['var', 'sub'].includes(n.r.e.k)) r = latexOf(n.r);
      // "1 half cosine 2 theta", "f of t sine n t": a function of a plain product needs no parentheses around it
      if (n.op === 'implicit' && n.r.k === 'func' && n.r.arg && n.r.arg.k === 'mul' && n.r.arg.op === 'implicit' && /^\(/.test(r) && /^[0-9a-zA-Z\\ ]+$/.test(latexOf(n.r.arg))) r = latexOf(n.r);
      // "a times a transpose b": a spoken product of letters needs no parentheses
      if (n.op === 'times' && n.r.k === 'mul' && n.r.op === 'implicit' && /^[a-zA-Z\\]/.test(latexOf(n.r)) && !/^\\(frac|sqrt|int|sum|lim|sin|cos|tan|ln|log)/.test(latexOf(n.r)) && n.l.k !== 'num') r = latexOf(n.r);
      // "7 thirds times the derivative of ..." -> \frac{7}{3} \cdot \frac{d}{dx} ...
      if (n.r.dop && (n.op === 'times' || n.op === 'implicit')) return l + (n.op === 'times' ? ' \\cdot ' : ' ') + latexOf(n.r);
      // a differential after a factor gets a thin space: a \, d\theta \, dz
      if (n.op === 'implicit' && n.r.k === 'diff' && !/^d/.test(l) ) return l + ' \\, ' + r;
      if (n.op === 'implicit' && n.r.k === 'diff' && n.l.k === 'diff') return l + ' \\, ' + r;
      if (n.op === 'times' || n.op === 'implicit') {
        const funcLeft = (x) => x.k === 'func' && !(x.arg && x.arg.k === 'group') && !(x.of && !isSimple(x.arg)) || (x.k === 'mul' && funcLeft(x.r));
        // an explicit "times" between two fractions, two powers or two terms ("x times x", "2x times 3x")
        // is written with a dot; "3 times x" stays 3x and "a times the quantity" stays a(...)
        const pw = (x) => x.k === 'pow' || (x.k === 'post' && /^\^/.test(x.v));
        const spokenDot = n.op === 'times' && ((n.l.k === 'frac' && n.r.k === 'frac') || (pw(n.l) && pw(n.r) && latexOf(n.l.k === 'pow' ? n.l.b : n.l.e) === latexOf(n.r.k === 'pow' ? n.r.b : n.r.e)) || (n.l.k === 'var' && n.r.k === 'var' && n.l.v === n.r.v)
          || (n.l.k === 'var' && n.r.k === 'pow' && n.r.b.k === 'var' && n.r.b.v === n.l.v && ['add', 'num'].includes(n.r.e.k)));
        const needDot = spokenDot || (/[0-9.]$/.test(l) && /^([0-9.]|\\frac)/.test(r)) || (n.l.k === 'frac' && n.l.num.k === 'num' && n.l.den.k === 'num' && /^[0-9]/.test(r)) || (n.op === 'times' && /^[0-9.]/.test(r))
          || (n.op === 'times' && n.r.k !== 'diff' && !/^\(/.test(r) && funcLeft(n.l) && !(n.l.k === 'func' && n.l.f === '\\det' && n.r.k === 'func' && n.r.f === '\\det'));
        if (spokenDot && n.r.k === 'mul') return l + ' \\cdot ' + latexOf(n.r);
        if (needDot) return l + ' \\cdot ' + r;
        const sep = /\\[a-zA-Z]+$/.test(l) && /^[a-zA-Z]/.test(r) ? ' ' : '';
        return l + sep + r;
      }
      return l + ' ' + n.op + ' ' + r;
    }
    case 'frac': {
      // a fraction bar already groups: "the quantity x plus 1 over 2" is \frac{x+1}{2}, not \frac{(x+1)}{2}
      const bare = (x) => (x.k === 'group' && x.open === '(' && x.close === ')' && x.e ? x.e : x);
      let numL = latexOf(bare(n.num));
      // v1.24: a numerator that is one parenthesis from end to end loses it too
      if (numL[0] === '(' && numL[numL.length - 1] === ')') { let d = 0, whole = true; for (let q = 0; q < numL.length - 1; q++) { if (numL[q] === '(') d++; else if (numL[q] === ')') d--; if (d === 0) { whole = false; break; } } if (whole) numL = numL.slice(1, -1); }
      return '\\frac{' + numL + '}{' + latexOf(bare(n.den)) + '}';
    }
    case 'pow': {
      const b = n.b.k === 'func' || n.b.k === 'frac' ? '(' + latexOf(n.b) + ')' : wrap(n.b, 10);
      const bb = ['sub', 'pow', 'post', 'accent'].includes(n.b.k) && n.b.k !== 'sub' ? '{' + latexOf(n.b) + '}' : b;
      return bb + '^{' + latexOf(n.e) + '}';
    }
    case 'post': {
      const e = n.e;
      let b = e.k === 'frac' && n.v.startsWith('^') ? '(' + latexOf(e) + ')' : wrap(e, 10);
      if (n.v.startsWith('^') && (e.k === 'pow' || e.k === 'post' && e.v.startsWith('^'))) b = '(' + latexOf(e) + ')'; // (x^2)^2, as on a board
      if (n.v === '^2' || n.v === '^3') return b + '^{' + n.v.slice(1) + '}';
      if (n.v === '^T') return b + '^{T}';
      if (!n.v.startsWith('^') && (e.k === 'pow' || (e.k === 'post' && e.v.startsWith('^')))) b = '{' + latexOf(e) + '}';
      if (n.v.startsWith("'") && e.k === 'post' && e.v.startsWith("'")) b = '{' + latexOf(e) + '}';
      return b + n.v;
    }
    case 'sub': {
      if (n.b.k === 'sub') return latexOf(n.b.b) + '_{' + latexOf(n.b.s) + '_{' + latexOf(n.s) + '}}';
      const b = ['post', 'pow'].includes(n.b.k) ? '{' + latexOf(n.b) + '}' : wrap(n.b, 10);
      return b + '_{' + (n.s.k === 'list' ? n.s.items.map(latexOf).join(',') : latexOf(n.s)) + '}';
    }
    case 'accent': {
      const m = { bar: '\\bar', hat: '\\hat', tilde: '\\tilde', vec: '\\vec', dot: '\\dot', ddot: '\\ddot' }[n.a];
      if (n.e.k === 'sub') return m + '{' + latexOf(n.e.b) + '}_{' + latexOf(n.e.s) + '}';
      return m + '{' + latexOf(n.e) + '}';
    }
    case 'group': return (n.open === '\\{' ? '\\{' : n.open) + latexOf(n.e) + (n.close === '\\}' ? '\\}' : n.close);
    case 'evalbar': return (n.e ? latexOf(n.e) + ' ' : '') + '\\Big|_{' + latexOf(n.lo) + '}' + (n.hi ? '^{' + latexOf(n.hi) + '}' : '');
    case 'abs': return n.norm ? '\\|' + latexOf(n.e) + '\\|' : '|' + latexOf(n.e) + '|';
    case 'sqrt': return '\\sqrt' + (n.idx ? '[' + n.idx + ']' : '') + '{' + latexOf(n.e) + '}';
    case 'binom': return '\\binom{' + latexOf(n.n) + '}{' + latexOf(n.r) + '}';
    case 'apply': {
      if (n.prob) return latexOf(n.f) + '(' + latexOf(n.arg) + ')';
      const letters = []; const walk = (x) => { if (x.k === 'mul' && x.op === 'implicit') { walk(x.l); walk(x.r); } else letters.push(x); };
      walk(n.arg);
      if (letters.length > 1 && letters.length <= 3 && letters.every(x => x.k === 'var' && x.letter)) return latexOf(n.f) + '(' + letters.map(latexOf).join(', ') + ')';
      return latexOf(n.f) + (n.arg.k === 'group' ? latexOf(n.arg) : '(' + latexOf(n.arg) + ')');
    }
    case 'func': {
      let s = n.f + (n.sub ? '_' + brace(latexOf(n.sub)) : '') + (n.pow ? '^' + brace(n.pow) : '');
      if (!n.arg) return s;
      if (n.arg.k === 'group') return s + latexOf(n.arg);
      if (n.of && !isSimple(n.arg) && n.arg.k !== 'abs' && !(n.arg.k === 'apply' && n.f === '\\dim')) return s + '(' + latexOf(n.arg) + ')';
      if (isAtomic(n.arg) && !(n.arg.k === 'frac')) return s + ' ' + latexOf(n.arg);
      if (n.arg.k === 'mul' && !n.of && n.f === '\\det') return s + '(' + latexOf(n.arg) + ')';
      if (n.arg.k === 'mul' && !n.of) return s + ' ' + latexOf(n.arg);
      return s + '(' + latexOf(n.arg) + ')';
    }
    case 'apply2': return '';
    case 'prefix': return n.p + latexOf(n.e);
    case 'int': {
      let s = n.op;
      if (n.lo) s += '_' + brace(latexOf(n.lo));
      if (n.hi) s += '^' + brace(latexOf(n.hi));
      const body = n.body ? (n.diffs.length && n.body.k === 'add' ? '(' + latexOf(n.body) + ')' : latexOf(n.body)) : '';
      const diffs = n.diffs.map(d => 'd' + d).join(' \\, ');
      return (s + ' ' + body + (diffs ? (n.dotDiff ? ' \\cdot ' : ' \\, ') + diffs : '')).trim();
    }
    case 'bigop': {
      let s = n.op;
      if (n.lo) s += '_' + brace(latexOf(n.lo));
      if (n.hi) s += '^' + brace(latexOf(n.hi));
      return s + (n.body ? ' ' + wrap(n.body, 4) : '');
    }
    case 'lim': {
      let s = n.op || '\\lim';
      if (n.v) s += '_{' + latexOf(n.v) + ' \\to ' + latexOf(n.to) + '}';
      return s + (n.body ? ' ' + latexOf(n.body) : '');
    }
    default: return '';
  }
}

/* ----------------------------------------------------------------------- */
/* Step 6. Confidence and alternatives (R18)                                 */
/* ----------------------------------------------------------------------- */

const PENALTY = { 'over-denominator-scope': 0.8, 'over-numerator-scope': 0.75, 'exponent-scope': 0.85, 'times-scope': 0.8,
  'sqrt-scope': 0.85, 'number-number': 0.5, 'dangling-op': 0.6, 'dangling-over': 0.6, 'unclosed-paren': 0.8 };

function parseMath(toks, opts) {
  // "x times the natural log of 5 minus x times the natural log of 2 dx": an integrand read out after its
  // integral sign was already written. The differential closes the whole expression, not the last factor.
  const lastRel = toks.map(t => t.t).lastIndexOf('REL');
  if (on(opts, 'R28') && toks.length >= 4 && toks[toks.length - 1].t === 'DIFF' && !toks[toks.length - 1].elem
    && toks.filter(t => t.t === 'DIFF').length === 1 && toks.slice(lastRel + 1).some(t => t.t === 'OP' && /^times$/i.test((t.src || '').trim()))
    && !toks.some(t => ['INT', 'DERIV', 'PDERIV', 'PARTIAL', 'COMMA', 'AND', 'LIM', 'BIGOP', 'EVAL'].includes(t.t)) && !toks.slice(lastRel + 1).some(t => t.t === 'OVER')
    && toks.slice(0, lastRel + 1).every(t => t.t !== 'REL' || t.v === '=')
    && !['OP', 'OF', 'POW', 'SUB', 'DOT'].includes(toks[toks.length - 2].t) && !(toks[toks.length - 2].t === 'VAR' && toks[toks.length - 2].v === 'd')) {
    const r = parseMath(toks.slice(0, -1), opts);
    return { ...r, latex: `${r.latex} \\, d${toks[toks.length - 1].v}` };
  }
  // "ds equals the square root of ... dt": a differential on the left, a root on the right, the closing differential stands outside the root (v1.29)
  if (on(opts, 'R28') && lastRel === 1 && toks.length >= 6 && toks[0].t === 'DIFF' && toks[1].v === '=' && /root/.test(toks[2].src || '') && toks[toks.length - 1].t === 'DIFF'
    && !['OP', 'OF', 'POW', 'SUB', 'DOT', 'OVER'].includes(toks[toks.length - 2].t) && !toks.slice(2, -1).some(t => ['DIFF', 'INT', 'COMMA', 'AND', 'REL'].includes(t.t))) {
    const r = parseMath(toks.slice(0, -1), opts);
    return { ...r, latex: `${r.latex} \\, d${toks[toks.length - 1].v}` };
  }
  const p = new Parser(toks, opts);
  // R15b needs to know whether "over" closes the expression: compute once here
  markNumeratorGreedy(toks, opts);
  const tree = p.parseSequence();
  let latex = tidy(latexOf(tree));
  let conf = 1;
  for (const f of p.flags) conf *= f.startsWith('skipped') ? 0.7 : (PENALTY[f] || 0.9);
  return { latex, confidence: Math.round(conf * 100) / 100, flags: p.flags };
}

// R15b: "b minus a over n" -> \frac{b-a}{n}. The numerator takes the whole sum
// when (1) the "over" is the only one in its expression, (2) the term just
// before it is not a bare number, (3) the denominator is a single atom that
// ends the expression, and (4) the sum before it has at least one plus/minus.
function markNumeratorGreedy(toks, opts) {
  if (!on(opts, 'R15')) return;
  const ends = (t) => !t || ['REL', 'COMMA', 'AND', 'RPAR'].includes(t.t);
  // split into expression spans by REL/COMMA
  let start = 0;
  for (let j = 0; j <= toks.length; j++) {
    if (j === toks.length || ends(toks[j])) {
      const span = toks.slice(start, j);
      const overs = span.map((t, k) => (t.t === 'OVER' ? k : -1)).filter(k => k >= 0);
      // quadratic formula: "negative b plus or minus the square root of b squared minus 4 a c [all] over 2 a"
      // -> the square root closes before "over", and the whole top goes over 2a
      const pmAt = span.findIndex(t => t.t === 'OP' && t.v === '\\pm');
      if (pmAt >= 0 && span[pmAt + 1] && span[pmAt + 1].t === 'SQRT') {
        const ov = span.findIndex((t, q) => q > pmAt && (t.t === 'OVER' || t.t === 'ALLOVER'));
        if (ov >= 0 && span.slice(pmAt + 2, ov).some(t => t.t === 'OP' && ['+', '-'].includes(t.v))) {
          span[ov].quadOver = true;
          if (span[ov].t === 'OVER') span[ov].numGreedy = true;
          start = j + 1; continue;
        }
      }
      if (overs.length === 1 && (span[overs[0]].sumOver || span[overs[0]].tightNum)) { start = j + 1; continue; }
      if (overs.length === 1) {
        const o = overs[0];
        let before = span.slice(0, o);
        const after = span.slice(o + 1);
        // inside a limit body ("the limit as x approaches 2 of x squared minus 4 over x minus 2")
        // the whole body is the numerator: a teacher writes one fraction
        // the LIM may sit in this span, or just before it ("... approaches 2 of ..." starts after the \to)
        let li = before.findIndex(t => t.t === 'LIM');
        const afterTo = li < 0 && start > 0 && toks[start - 1].t === 'REL' && toks[start - 1].v === '\\to';
        let inLim = false;
        if (li >= 0 || afterTo) {
          const of = before.findIndex((t, q) => q > li && t.t === 'OF');
          if (of >= 0 && !before.slice(of + 1).some(t => ['INT', 'SQRT', 'BIGOP', 'LIM', 'QTY', 'LPAR', 'FUNC'].includes(t.t))) { before = before.slice(of + 1); inLim = true; }
        }
        const hasAdd = before.some(t => t.t === 'OP' && ['+', '-'].includes(t.v)) && !(before[0] && before[0].t === 'OP' && before.filter(t => t.t === 'OP' && ['+', '-'].includes(t.v)).length === 1);
        const prevTok = before[before.length - 1];
        const prev2 = before[before.length - 2];
        const lastIsNum = prevTok && ((prevTok.t === 'NUM' && !(prev2 && prev2.t === 'SUB')) || prevTok.t === 'POST' && /^\^/.test(prevTok.v));
        const lastIsFunc = before.some(t => ['INT', 'SQRT', 'BIGOP', 'LIM', 'QTY', 'LPAR'].includes(t.t));
        const denSingle = (after.length === 1 && ['NUM', 'VAR'].includes(after[0].t)) || (after.length === 2 && after[0].v === '\\Delta')
          || (after.length === 2 && after[0].t === 'NUM' && after[1].t === 'ALLPOST');
        let limGreedy = inLim && before.some(t => t.t === 'VAR');
        // K-12 board convention: a sum over a sum is one fraction ("x plus 1 over x minus 1",
        // "y 2 minus y 1 over x 2 minus x 1", "6 minus 2 over 4 minus 2"); "plus or minus" on top too
        const afterAdd = after.some(t => t.t === 'OP' && ['+', '-'].includes(t.v)) && after[0] && ['VAR', 'NUM'].includes(after[0].t);
        // (not "x bar plus or minus z star sigma over root n": a margin of error is added to the mean)
        const pm = before.some(t => t.t === 'OP' && t.v === '\\pm') && !(after[0] && after[0].t === 'SQRT');
        if (!lastIsFunc && (hasAdd || pm) && (afterAdd || pm) && !after.some(t => ['INT', 'BIGOP', 'LIM', 'DIFF', 'PLUSC', 'ELLIPSIS'].includes(t.t))
          && !before.some(t => ['DIFF', 'FUNC', 'ELLIPSIS'].includes(t.t))) limGreedy = true;
        if ((hasAdd || (pm && limGreedy)) && (limGreedy || (!lastIsNum && !lastIsFunc && denSingle))) { span[o].numGreedy = true; if (limGreedy) span[o].limWhole = true; }
      }
      else if (overs.length >= 2) {
        // rational expressions: "x plus 3 over x plus 5 plus 6 over x squared ...": a binomial over a
        // binomial in the same letter is one fraction
        const o = overs[0]; const b = span.slice(0, o), a = span.slice(o + 1);
        const lin = (x) => x[0] && x[0].t === 'VAR' && x[0].letter && x[1] && x[1].t === 'OP' && ['+', '-'].includes(x[1].v) && x[2] && x[2].t === 'NUM';
        if (b.length === 3 && lin(b) && lin(a) && a[0].v === b[0].v && a[3] && a[3].t === 'OP' && ['+', '-'].includes(a[3].v)) { span[o].numGreedy = true; span[o].limWhole = true; }
      }
      start = j + 1;
    }
  }
}

/* ----------------------------------------------------------------------- */
/* Physics and chemistry (R23): rewrites on the text before the lexer.      */
/* From the physics/chemistry test thread's measured proposal (S1..S7):     */
/* ln spelled "l n", pH / pKa / K_a, [X] concentrations, reaction arrows    */
/* between species, chemical formulas and ions, Delta G / H / S, and units  */
/* after a number written as symbols (9.8 m/s^2). Each rewritten piece is   */
/* a slot the grammar carries as one symbol; the LaTeX is put back after.   */
/* ----------------------------------------------------------------------- */

const SCI_UNIT = {
  meter: 'm', meters: 'm', metre: 'm', metres: 'm', second: 's', seconds: 's', kilogram: 'kg', kilograms: 'kg',
  gram: 'g', grams: 'g', newton: 'N', newtons: 'N', joule: 'J', joules: 'J', kilojoule: 'kJ', kilojoules: 'kJ', watt: 'W', watts: 'W',
  mole: 'mol', moles: 'mol', mol: 'mol', kelvin: 'K', kelvins: 'K', liter: 'L', liters: 'L', litre: 'L', litres: 'L',
  milliliter: 'mL', milliliters: 'mL', atmosphere: 'atm', atmospheres: 'atm', atm: 'atm', kilopascal: 'kPa', kilopascals: 'kPa',
  pascal: 'Pa', pascals: 'Pa', coulomb: 'C', coulombs: 'C', volt: 'V', volts: 'V', nanometer: 'nm', nanometers: 'nm',
  centimeter: 'cm', centimeters: 'cm', kilometer: 'km', kilometers: 'km', molar: 'M', hertz: 'Hz', amp: 'A', amps: 'A',
  ampere: 'A', amperes: 'A', ohm: '\\Omega', ohms: '\\Omega', tesla: 'T', teslas: 'T', hour: 'h', hours: 'h', minute: 'min', minutes: 'min',
};
// one unit at tok[i]: [latex, next index] or null
function oneUnit(tok, i) {
  let w = (tok[i] || '').toLowerCase(), pre = '', j = i;
  if (w === 'cubic' || w === 'square') { pre = w === 'cubic' ? '^{3}' : '^{2}'; j++; w = (tok[j] || '').toLowerCase(); }
  if (w === 'electron' && /^volts?$/i.test(tok[j + 1] || '')) return ['eV', j + 2];
  if (/^degrees?$/.test(w) && /^(celsius|centigrade)$/i.test(tok[j + 1] || '')) return ['^\\circ C', j + 2];
  if (!SCI_UNIT[w]) return null;
  let u = SCI_UNIT[w]; j++;
  const nx = (tok[j] || '').toLowerCase();
  if (nx === 'squared') { u += '^{2}'; j++; } else if (nx === 'cubed') { u += '^{3}'; j++; } else u += pre;
  return [u, j];
}
function unitGroup(tok, i) {
  const us = []; let j = i, r;
  while ((r = oneUnit(tok, j))) { us.push(r[0]); j = r[1]; }
  return us.length ? [us, j] : null;
}
// "9.8 meters per second squared" -> slot; returns [latex, next index] or null
function unitsAt(tok, i) {
  // "0.05 per second", "per molar per second": a rate constant's units
  if ((tok[i] || '').toLowerCase() === 'per' && /^(seconds?|minutes?|molar|hours?)$/i.test(tok[i + 1] || '')) {
    const inv = []; let j = i;
    while ((tok[j] || '').toLowerCase() === 'per') { const g = unitGroup(tok, j + 1); if (!g) break; inv.push(...g[0]); j = g[1]; }
    if (inv.length) return [`\\,\\mathrm{${inv.map((u) => `${u}^{-1}`).join('\\,')}}`, j];
  }
  const num = unitGroup(tok, i); if (!num) return null;
  let [top, j] = num; const bottom = [];
  while ((tok[j] || '').toLowerCase() === 'per') {
    // "joules per k per mole": a lone k after "per" is kelvin
    if (/^k$/i.test(tok[j + 1] || '')) { bottom.push('K'); j += 2; continue; }
    const g = unitGroup(tok, j + 1); if (!g) break; bottom.push(...g[0]); j = g[1];
  }
  if (top.length === 1 && top[0] === '^\\circ C' && !bottom.length) return ['^\\circ\\mathrm{C}', j];
  const join = (a) => a.join('\\cdot ');
  let body = join(top);
  if (bottom.length) body += '/' + (bottom.length > 1 ? `(${join(bottom)})` : bottom[0]);
  return [`\\,\\mathrm{${body}}`, j];
}

function sciRewrite(text) {
  let t = ` ${text} `;
  const slots = [];
  const put = (latex) => { slots.push(latex); return ` zqslot${String.fromCharCode(97 + slots.length - 1)} `; };
  t = t.replace(/\b[Ll] [Nn]\b/g, 'ln');
  { // S7 units after a number
    const tk = t.trim().split(/\s+/), o = [];
    for (let i = 0; i < tk.length; i++) {
      o.push(tk[i]);
      if (/^\d+(\.\d+)?$/.test(tk[i])) { const u = unitsAt(tk, i + 1); if (u) { o.push(put(u[0])); i = u[1] - 1; } }
    }
    t = ` ${o.join(' ')} `;
  }
  // v1.24: "u v minus the integral of v du" is integration by parts, not an ion
  if (/\b(integral|integrate|antiderivative|d ?[uv]\b)/i.test(t)) t = t.replace(/\b[Uu] [Vv]\b(?= (?:minus|plus)\b)/g, () => put('uv'));
  t = ` ${physRewrite(t, put, slots)} `; // physics quantities (physics.js)
  // chemistry (formulas, ions, [X], arrows, pH and K, Delta G/H/S, E naught, kinetics): chemistry.js
  const ch = chemRewrite(t, put);
  t = chemLetters(ch.text, put, ch);
  return { text: t.replace(/\s+/g, ' ').trim(), slots };
}

function sciMark(text) {
  const { text: t, slots } = sciRewrite(text);
  if (!slots.length) return { text: t, slots, back: (x) => x };
  const marked = t.replace(/zqslot([a-z])/g, (m, c) => `capital Z sub ${c.charCodeAt(0) - 96 + 90}`);
  const back = (x) => String(x).replace(/Z_\{?(\d+)\}?/g, (m, n) => { const k = Number(n) - 91; return k >= 0 && k < slots.length ? ` ${slots[k]} ` : m; })
    .replace(/capital Z sub (\d+)/gi, (m, n) => { const k = Number(n) - 91; return k >= 0 && k < slots.length ? slots[k] : m; })
    .replace(/\s+/g, ' ').trim()
    // a unit right after "10 to the negative 19" ends the exponent: 10^{-19}\,\mathrm{C}
    .replace(/\^\{([^{}]*?)\s*(\\,\\mathrm\{(?:[^{}]|\{[^{}]*\})*\})\s*\}/g, '^{$1}$2');
  return { text: marked, slots, back };
}

// R24: multivariable lecture speech (from the hard-lecture board checks).
function lectureLex(toks, opts) {
  if (!on(opts, 'R24')) return;
  const W = (t) => ({ t: 'WORD', src: t.src });
  const isW = (t) => t && t.t === 'WORD';
  const L = () => ({ t: 'LPAR', src: '', implied: true }), R = () => ({ t: 'RPAR', src: '', implied: true });
  const isLetter = (t) => t && t.t === 'VAR' && t.letter;
  // v1.19: "partial credit", "a partial answer": before a plain word, partial is a word
  for (let k = 0; k + 1 < toks.length; k++) if (toks[k].t === 'PARTIAL' && isW(toks[k + 1]) && !isMathNoun(toks[k + 1])) toks[k] = W(toks[k]);
  // v1.18: "the lower limit and the upper limit of the integral" are bounds being talked about, not lim
  for (let k = 1; k < toks.length; k++) if (toks[k].t === 'LIM' && isW(toks[k - 1]) && /^(lower|upper)$/i.test(toks[k - 1].src || '')) toks[k] = W(toks[k]);
  // "from 0 to the square root of 1 minus x squared": "to the" is the bound, not a power
  for (let k = 1; k + 1 < toks.length; k++) {
    if (toks[k].t === 'POW' && toks[k + 1].t === 'SQRT' && /^to the$/i.test(toks[k].src || '')) {
      let f = k - 1; while (f >= 0 && k - f <= 4 && !['FROM', 'TO', 'EVAL'].includes(toks[f].t)) f--;
      if (f >= 0 && k - f <= 4 && ['FROM', 'EVAL'].includes(toks[f].t)) toks[k] = { t: 'TO', src: toks[k].src };
    }
    // "the directional derivative": words
    if (toks[k].t === 'DERIV' && toks[k - 1].t === 'WORD' && /^directional$/i.test(toks[k - 1].src || '')) toks[k] = { t: 'WORD', src: toks[k].src };
    // "from minus infinity to plus infinity"
    if (toks[k].t === 'OP' && toks[k].v === '+' && toks[k - 1].t === 'TO' && toks[k + 1].t === 'VAR' && toks[k + 1].v === '\\infty') { toks.splice(k, 1); k--; }
  }
  const stEnd = (t) => !t || ['REL', 'AND', 'COMMA', 'WORD', 'FILLER', 'RPAR'].includes(t.t);
  // v1.13: phrases from the said-aloud pass over the hard lectures
  const wsrc = (t, re) => t && (t.t === 'WORD' || t.t === 'FILLER') && re.test((t.src || '').trim());
  const mathStart = (t) => t && ['VAR', 'NUM', 'FUNC', 'DIFF', 'SQRT', 'LPAR', 'ETHE'].includes(t.t);
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k], nx = toks[k + 1], pv = toks[k - 1];
    // v1.15 (the first unseen lectures, opened for tuning on 16 Dec)
    // "2x minus lambda y y equals zero": a letter said twice right before "equals" is a stumble
    if (isLetter(t) && isLetter(nx) && nx.v === t.v && toks[k + 2] && toks[k + 2].t === 'REL' && pv && pv.t === 'VAR' && pv.v !== t.v) { toks.splice(k, 1); k--; continue; }
    // "g equals c becomes x y equals three": "becomes" between two equations separates them
    if (t.t === 'REL' && /^becomes$/i.test((t.src || '').trim()) && toks.slice(Math.max(0, k - 4), k).some(u => u.t === 'REL' && u.v === '=')
      && toks.slice(k + 1, k + 5).some(u => u.t === 'REL' && u.v === '=')) { toks[k] = { t: 'COMMA', src: t.src, implied: true }; continue; }
    // "dx transpose x will b[e] dx transpose x plus ...": Chrome-text repair can turn "be" into the letter
    if (wsrc(t, /^will$/i) && isLetter(nx) && nx.v === 'b' && pv && ['VAR', 'POST', 'RPAR', 'NUM', 'DIFF'].includes(pv.t) && toks[k + 2] && ['DIFF', 'NUM', 'FUNC', 'SQRT'].includes(toks[k + 2].t)) {
      toks.splice(k, 2, { t: 'REL', v: '=', src: 'will be' }); continue;
    }
    // "dx squared is gonna equal ..."
    if (t.t === 'REL' && t.v === '=' && wsrc(nx, /^(gonna|going to)$/i) && toks[k + 2] && toks[k + 2].t === 'REL' && toks[k + 2].v === '=') { toks.splice(k + 1, 2); continue; }
    // "it will be b n that will be 2 over pi times ...": the value of a named coefficient
    if (wsrc(t, /^that$/i) && nx && nx.t === 'REL' && /^will be$/i.test((nx.src || '').trim()) && isLetter(pv) && mathStart(toks[k + 2])) {
      toks.splice(k, 1);
      if (isLetter(toks[k - 2]) && /^[abc]$/.test(toks[k - 2].v) && pv.v === 'n') toks.splice(k - 1, 0, { t: 'SUB', src: '', implied: true });
      continue;
    }
    // "x plus dx squared minus x squared": the difference of squares of a shifted value, (x + dx)^2 - x^2
    if (isLetter(t) && nx && nx.t === 'OP' && nx.v === '+' && toks[k + 2] && (toks[k + 2].t === 'DIFF' ? toks[k + 2].v === t.v : (isLetter(toks[k + 2]) && toks[k + 2].v === 'h'))
      && toks[k + 3] && toks[k + 3].t === 'POST' && /^\^[23]$/.test(toks[k + 3].v) && toks[k + 4] && toks[k + 4].t === 'OP' && toks[k + 4].v === '-' && isLetter(toks[k + 5]) && toks[k + 5].v === t.v
      && toks[k + 6] && toks[k + 6].t === 'POST' && toks[k + 6].v === toks[k + 3].v && !(pv && ['VAR', 'NUM', 'OP', 'OF', 'POW'].includes(pv.t))) {
      toks.splice(k + 3, 0, R()); toks.splice(k, 0, L()); k += 4; continue;
    }
    // line integral "... M dx plus <N> dy": when N is a sum it is one group
    if (t.t === 'DIFF' && nx && nx.t === 'OP' && nx.v === '+' && toks.slice(0, k).some((u, i) => u.t === 'REGION' || (u.t === 'INT' && (u.v === '\\oint' || wsrc(toks[i + 1], /^(along|around)$/i))))) {
      let e = k + 2, ops = 0, depth = 0;
      while (toks[e] && !['DIFF', 'REL', 'COMMA', 'AND', 'WORD', 'FILLER', 'INT'].includes(toks[e].t) && e - k < 16) {
        if (toks[e].t === 'OP' && ['+', '-'].includes(toks[e].v) && e > k + 2 && !['ETHE', 'POW', 'OP'].includes(toks[e - 1].t)) ops++;
        e++;
      }
      if (toks[e] && toks[e].t === 'DIFF' && ops >= 1 && toks[k + 2].t !== 'LPAR') { toks.splice(e, 0, R()); toks.splice(k + 2, 0, L()); k += 2; continue; }
    }
    // v1.14 (tuning lectures 2)
    // "x equals t, y equals t, t from zero to one over root two": the repeated letter starts a range
    if (t.t === 'REL' && t.v === '=' && isLetter(nx) && isLetter(toks[k + 2]) && toks[k + 2].v === nx.v && toks[k + 3] && toks[k + 3].t === 'FROM' && !/between/i.test(toks[k + 3].src || '')
      && !toks.slice(0, k).some(u => ['INT', 'BIGOP', 'LIM', 'EVAL'].includes(u.t))) {
      toks.splice(k + 3, 0, { t: 'WORD', src: 'goes' }); toks.splice(k + 2, 0, { t: 'COMMA', src: '', implied: true }); k += 2; continue;
    }
    // "dx is dt, dy is dt": two substitutions, not a quotient
    if (t.t === 'DIFF' && nx && nx.t === 'REL' && nx.v === '=' && toks[k + 2] && toks[k + 2].t === 'DIFF' && toks[k + 3] && toks[k + 3].t === 'DIFF' && toks[k + 4] && toks[k + 4].t === 'REL' && toks[k + 4].v === '=') {
      toks.splice(k + 3, 0, { t: 'COMMA', src: '', implied: true }); k += 3; continue;
    }
    // "the integral along minus C 3 of ...": the curve can carry a sign and a number
    if (t.t === 'INT' && !t.implied && wsrc(nx, /^(along|around|over)$/i)) {
      let j = k + 2; const neg = toks[j] && toks[j].t === 'OP' && toks[j].v === '-'; if (neg) j++;
      if (isLetter(toks[j]) && toks[j + 1] && toks[j + 1].t === 'SUB' && toks[j + 2] && toks[j + 2].t === 'NUM' && toks[j + 3] && toks[j + 3].t === 'OF') {
        if (/^around$/i.test(nx.src)) t.v = '\\oint';
        toks.splice(k + 1, j + 3 - (k + 1), { t: 'REGION', src: nx.src }, { t: 'VAR', v: (neg ? '-' : '') + toks[j].v + '_{' + toks[j + 2].v + '}', src: toks.slice(k + 2, j + 3).map(x => x.src).join(' ') }); continue;
      }
    }
    // "the value of f at p1" -> f(p_1)
    if (wsrc(t, /^value$/i) && nx && nx.t === 'OF' && isLetter(toks[k + 2]) && /^[fghFGH]$/.test(toks[k + 2].v) && wsrc(toks[k + 3], /^at$/i) && isLetter(toks[k + 4])) {
      let e = k + 5; if (toks[e] && toks[e].t === 'SUB' && toks[e + 1] && toks[e + 1].t === 'NUM') e += 2;
      const a = (pv && pv.t === 'FILLER' && /^the$/i.test((pv.src || '').trim())) ? k - 1 : k;
      toks.splice(a, e - a, toks[k + 2], L(), ...toks.slice(k + 4, e), R()); continue;
    }
    // "[the] probability [that] Y2 is heads given Y1 is heads", "probability X equal to i given Y1 is heads",
    // "the probability Y1 is heads and X equal to i": events said in words -> P(Y_2 = H \mid Y_1 = H), P(Y_1 = H, X = i)
    if (wsrc(t, /^probability$/i) && nx) {
      const ev = (j) => {
        if (!isLetter(toks[j])) return null;
        let e = j + 1; if (toks[e] && toks[e].t === 'SUB' && toks[e + 1] && toks[e + 1].t === 'NUM') e += 2; else if (toks[e] && toks[e].t === 'NUM' && /^\d$/.test(String(toks[e].v))) { toks.splice(e, 0, { t: 'SUB', src: '', implied: true }); e += 2; }
        const r = toks[e]; if (!r || !((r.t === 'REL' && r.v === '=') || wsrc(r, /^(equal|equals)$/i))) return null;
        let v = e + 1; if (wsrc(r, /^equal$/i) && toks[v] && toks[v].t === 'TO') v++;
        const x = toks[v]; if (!x) return null;
        let val;
        if (wsrc(x, /^(heads?|tails?)$/i)) val = { t: 'VAR', v: /^h/i.test(x.src) ? 'H' : 'T', src: x.src, letter: true };
        else if ((isLetter(x) || x.t === 'NUM') && !(toks[v + 1] && ['POW', 'POST', 'OVER', 'OF', 'SUB'].includes(toks[v + 1].t))) val = x; else return null;
        return { end: v + 1, out: [...toks.slice(j, e), { t: 'REL', v: '=', src: r.src }, val] };
      };
      let j = k + 1; if (wsrc(toks[j], /^that$/i)) j++;
      const e1 = ev(j);
      if (e1) {
        let q = e1.end, link = null;
        if (toks[q] && ((toks[q].t === 'REL' && toks[q].given) || wsrc(toks[q], /^given$/i))) { link = { t: 'REL', v: '\\mid', given: true, src: toks[q].src }; q++; if (wsrc(toks[q], /^that$/i)) q++; }
        else if (toks[q] && toks[q].t === 'AND') { link = { t: 'COMMA', src: toks[q].src, implied: true }; q++; }
        const e2 = link ? ev(q) : null;
        // one event alone: heads / tails, or a random variable X, Y, Z or a subscripted one ("the probability p is 0.5" is p = 0.5)
        const coin = /^(heads?|tails?)$/i.test(e1.out[e1.out.length - 1].src || '');
        const rv = /^[xyz]$/i.test(toks[j].v || '') || e1.out.length > 3;
        if (e2 || coin || rv) {
          const a = (pv && pv.t === 'FILLER' && /^the$/i.test((pv.src || '').trim())) ? k - 1 : k;
          const out = [{ t: 'VAR', v: 'P', src: 'probability' }, L(), ...e1.out, ...(e2 ? [link, ...e2.out] : []), R()];
          toks.splice(a, (e2 ? e2.end : e1.end) - a, ...out); k = a + out.length - 1; continue;
        }
      }
    }
    // "[the] probability that X is equal to k [is ...]" -> P(X = k)
    if (wsrc(t, /^probability$/i) && wsrc(nx, /^that$/i) && isLetter(toks[k + 2]) && toks[k + 3] && toks[k + 3].t === 'REL') {
      let e = k + 4; while (toks[e] && !['REL', 'AND', 'COMMA', 'WORD', 'FILLER', 'INT', 'BIGOP'].includes(toks[e].t)) e++;
      if (e > k + 4) {
        const a = (pv && pv.t === 'FILLER' && /^the$/i.test((pv.src || '').trim())) ? k - 1 : k;
        toks.splice(a, e - a, { t: 'VAR', v: 'P', src: 'probability' }, L(), ...toks.slice(k + 2, e), R()); continue;
      }
    }
    // "N mu sigma squared": the normal family
    if (isLetter(t) && /^n$/i.test(t.v) && nx && nx.t === 'VAR' && nx.v === '\\mu' && toks[k + 2] && toks[k + 2].t === 'VAR' && toks[k + 2].v === '\\sigma' && toks[k + 3] && toks[k + 3].t === 'POST' && toks[k + 3].v === '^2') {
      toks.splice(k, 4, { t: 'VAR', v: 'N', src: t.src }, L(), nx, { t: 'COMMA', src: '', implied: true, tight: true }, toks[k + 2], toks[k + 3], R()); k += 6; continue;
    }
    // "p x of 2", "f x of x": a PMF / density named after its random variable
    if (isLetter(t) && /^[pf]$/.test(t.v) && isLetter(nx) && /^[xy]$/.test(nx.v) && toks[k + 2] && toks[k + 2].t === 'OF' && toks[k + 3]
      && ((isLetter(toks[k + 3]) && toks[k + 3].v === nx.v) || (t.v === 'p' && ['NUM'].includes(toks[k + 3].t) || (t.v === 'p' && isLetter(toks[k + 3]) && toks[k + 3].v === 'k')))
      && !(pv && ['NUM', 'SUB', 'OP', 'POW'].includes(pv.t))) {
      toks.splice(k + 1, 0, { t: 'SUB', src: '', implied: true });
      if (pv && pv.t === 'VAR') { toks.splice(k, 0, { t: 'COMMA', src: '', implied: true }); k++; }
      k += 2; continue;
    }
    // "the derivative of the tangent of x": the article does not end the derivative
    if (t.t === 'DERIV' && wsrc(nx, /^the$/i) && toks[k + 2] && toks[k + 2].t === 'FUNC') { toks.splice(k + 1, 1); continue; }
    // "f small sub x", "small f sub x", "big F of x": the size word is about the letter
    if (wsrc(t, /^(small|little|big)$/i) && ((isLetter(pv) && nx && nx.t === 'SUB') || (isLetter(nx) && toks[k + 2] && ['SUB', 'OF'].includes(toks[k + 2].t)))) { toks.splice(k, 1); k--; continue; }
    // "dr [here] stands for dx i plus ...", "let's write u for [that] secant x plus tangent x": a definition
    if (wsrc(t, /^stands$/i) && nx && (wsrc(nx, /^for$/i) || (nx.t === 'NUM' && nx.v === '4')) && mathStart(toks[k + 2])) {
      let b = k - 1; if (toks[b] && toks[b].t === 'FILLER') b--;
      if (toks[b] && ['VAR', 'DIFF'].includes(toks[b].t)) { toks.splice(b + 1, k + 2 - (b + 1), { t: 'REL', v: '=', src: 'stands for' }); k = b + 1; continue; }
    }
    if (wsrc(t, /^write$/i) && isLetter(nx) && toks[k + 2] && wsrc(toks[k + 2], /^for$/i)) {
      let j = k + 3; if (wsrc(toks[j], /^(that|this|the)$/i)) j++;
      if (mathStart(toks[j])) { toks.splice(k + 2, j - (k + 2), { t: 'REL', v: '=', src: 'for' }); toks.splice(k, 1); continue; }
    }
    // "... divided by n, which is my x n bar"
    if (t.t === 'REL' && /^which is$/i.test((t.src || '').trim()) && wsrc(nx, /^my$/i) && mathStart(toks[k + 2])) { toks.splice(k + 1, 1); continue; }
    // "omega, that is the square root of k over m, that would be ten": the value continues the equation
    if (wsrc(t, /^that$/i) && wsrc(nx, /^would$/i) && wsrc(toks[k + 2], /^be$/i) && toks[k + 3] && toks[k + 3].t === 'NUM' && toks.slice(Math.max(0, k - 12), k).some(u => u.t === 'REL' && u.v === '=') && pv && ['VAR', 'NUM', 'RPAR'].includes(pv.t)) {
      toks.splice(k, 3, { t: 'REL', v: '=', src: 'that would be' }); continue;
    }
    // "x as a function of time is ..."
    if (isLetter(t) && nx && nx.t === 'AS' && toks[k + 2] && toks[k + 2].t === 'VAR' && toks[k + 2].v === 'a' && wsrc(toks[k + 3], /^function$/i) && toks[k + 4] && toks[k + 4].t === 'OF'
      && toks[k + 5] && (wsrc(toks[k + 5], /^time$/i) || isLetter(toks[k + 5])) && toks[k + 6] && toks[k + 6].t === 'REL') { toks.splice(k + 1, 5); continue; }
    // "is a constant a times cosine ...": the constant's name is what is written
    if ((wsrc(t, /^a constant$/i) || (t.t === 'VAR' && /^a constant$/i.test((t.src || '').trim()))) && isLetter(nx) && toks[k + 2] && (toks[k + 2].t === 'FUNC' || (toks[k + 2].t === 'OP' && toks[k + 2].v === '*'))) { toks.splice(k, 1); k--; continue; }
    // "... times x minus x0 minus y minus y0 equals 0": the second difference is a group too (point-slope form)
    if (t.t === 'OP' && t.v === '-' && isLetter(nx) && toks[k + 2] && toks[k + 2].t === 'OP' && toks[k + 2].v === '-' && isLetter(toks[k + 3]) && toks[k + 3].v === nx.v
      && toks[k + 4] && toks[k + 4].t === 'SUB' && toks[k + 5] && toks[k + 5].t === 'NUM' && toks[k + 5].v === '0' && stEnd(toks[k + 6])
      && k >= 5 && toks[k - 1].t === 'NUM' && toks[k - 1].v === '0' && toks[k - 2].t === 'SUB' && isLetter(toks[k - 3]) && toks[k - 3].v !== nx.v && toks[k - 4].t === 'OP' && toks[k - 4].v === '-' && isLetter(toks[k - 5]) && toks[k - 5].v === toks[k - 3].v) {
      toks.splice(k + 6, 0, R()); toks.splice(k + 1, 0, L()); k += 7; continue;
    }
  }
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k], pv = toks[k - 1];
    // "omega equals the square root of k over m": a root of one letter over another holds the fraction
    if (t.t === 'SQRT' && !t.v && isLetter(toks[k + 1]) && toks[k + 2] && toks[k + 2].t === 'OVER' && isLetter(toks[k + 3]) && toks[k + 1].v !== toks[k + 3].v && stEnd(toks[k + 4])) {
      toks.splice(k + 4, 0, R()); toks.splice(k + 1, 0, { t: 'QTY', src: '', implied: true }); k += 5; continue;
    }
    // "a cosine omega t plus phi": the phase belongs inside
    if (t.t === 'FUNC' && /^\\(sin|cos)$/.test(t.v) && toks[k + 1] && ((toks[k + 1].t === 'VAR' && toks[k + 1].v === '\\omega') || toks[k + 1].t === 'NUM') && isLetter(toks[k + 2]) && toks[k + 2].v === 't'
      && toks[k + 3] && toks[k + 3].t === 'OP' && ['+', '-'].includes(toks[k + 3].v) && toks[k + 4] && toks[k + 4].t === 'VAR' && /^\\(phi|varphi|delta|alpha|theta)$/.test(toks[k + 4].v) && stEnd(toks[k + 5])) {
      toks.splice(k + 5, 0, R()); toks.splice(k + 1, 0, L()); k += 6; continue;
    }
    // quantum: "h bar over i", "h over i" -> \frac{\hbar}{i}; "minus h squared over 2 m" -> -\frac{\hbar^2}{2m}
    if (t.t === 'VAR' && t.v === 'h' && !(pv && ['VAR', 'NUM', 'SUB'].includes(pv.t))) {
      let j = k + 1; if (toks[j] && toks[j].t === 'POST' && toks[j].v === 'bar') j++;
      if (toks[j] && toks[j].t === 'OVER' && toks[j + 1] && toks[j + 1].t === 'VAR' && toks[j + 1].v === 'i' && /^i$/i.test(toks[j + 1].src || '')) {
        toks.splice(k, j + 2 - k, { t: 'VAR', v: '\\frac{\\hbar}{i}', src: toks.slice(k, j + 2).map(x => x.src).join(' ') });
        continue;
      }
      if (toks[j] && toks[j].t === 'POST' && toks[j].v === '^2' && toks[j + 1] && toks[j + 1].t === 'OVER' && toks[j + 2] && toks[j + 2].t === 'NUM' && toks[j + 2].v === '2' && toks[j + 3] && toks[j + 3].t === 'VAR' && toks[j + 3].v === 'm') {
        toks.splice(k, j + 4 - k, { t: 'VAR', v: '\\frac{\\hbar^{2}}{2m}', src: toks.slice(k, j + 4).map(x => x.src).join(' ') }); continue;
      }
    }
    // Fourier coefficients: "b n equals ...", "a n is ..."
    if (isLetter(t) && /^[abc]$/.test(t.v) && isLetter(toks[k + 1]) && toks[k + 1].v === 'n' && toks[k + 2] && toks[k + 2].t === 'REL' && toks[k + 2].v === '='
      && (k === 0 || ['WORD', 'FILLER', 'AND', 'COMMA'].includes(pv.t)) && !/^a$/.test(t.src || '')) {
      toks.splice(k + 1, 0, { t: 'SUB', src: '', implied: true }); k += 2; continue;
    }
  }
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k], nx = toks[k + 1], pv = toks[k - 1];
    // line integrals: "the [line] integral along / around C of ...", "the closed integral over C of ..."
    if (t.t === 'INT' && !t.implied) {
      if (pv && pv.t === 'WORD' && /^(line|contour|path)$/i.test(pv.src || '')) toks[k - 1] = { t: 'FILLER', src: pv.src };
      if (pv && pv.t === 'WORD' && /^closed$/i.test(pv.src || '')) { toks[k - 1] = { t: 'FILLER', src: pv.src }; t.v = '\\oint'; }
      if (nx && nx.t === 'WORD' && /^(along|around)$/i.test(nx.src || '') && isLetter(toks[k + 2]) && toks[k + 3] && toks[k + 3].t === 'OF') {
        if (/^around$/i.test(nx.src)) t.v = '\\oint';
        toks[k + 1] = { t: 'REGION', src: nx.src };
      }
      continue;
    }
    // "F dot dr"
    if (t.t === 'DOT' && /^dot$/i.test(t.src || '') && isLetter(pv) && nx && nx.t === 'DIFF' && !(toks[k + 2] && toks[k + 2].t === 'DIFF') && toks.slice(0, k).some(u => u.t === 'INT')) { nx.dot = true; toks.splice(k, 1); k--; continue; }
    // "1 minus x squared to the three halves": a power said right after a power is on the whole sum
    if (t.t === 'POW' && pv && pv.t === 'POST' && /^\^[23]$/.test(pv.v) && nx && (nx.t === 'FRAC' || (nx.t === 'NEG' && toks[k + 2] && toks[k + 2].t === 'FRAC'))) {
      let a = k - 1, ops = 0;
      while (a >= 0 && (['VAR', 'NUM', 'POST'].includes(toks[a].t) || (toks[a].t === 'OP' && ['+', '-'].includes(toks[a].v)))) { if (toks[a].t === 'OP') ops++; a--; }
      a++;
      if (ops >= 1 && toks[a].t !== 'OP' && (a === 0 || !['POW', 'SUB', 'OF', 'DOT'].includes(toks[a - 1].t) || (toks[a - 1].t === 'OF' && toks[a - 2] && toks[a - 2].t === 'FRAC'))) { toks.splice(k, 0, R()); toks.splice(a, 0, L()); k += 2; continue; }
    }
    // "y minus x squared y minus y cubed over 3 from 0 to ...": in an antiderivative being evaluated,
    // "y cubed over 3" is its own term (power rule), not the whole line over 3
    if (t.t === 'OVER' && pv && pv.t === 'POST' && /^\^\d$/.test(pv.v) && isLetter(toks[k - 2]) && nx && nx.t === 'NUM' && nx.v === pv.v.slice(1)
      && toks[k - 3] && toks[k - 3].t === 'OP' && ['+', '-'].includes(toks[k - 3].v) && toks[k + 2] && ['FROM', 'EVAL'].includes(toks[k + 2].t)) { t.tightNum = true; continue; }
    // "t goes from 0 to 1", "y ranges from 0 to root x", "r between 0 and 1" -> 0 \le t \le 1
    if ((isLetter(t) || (on(opts, 'R25') && t.t === 'VAR' && /^\\(theta|phi|rho|tau)$/.test(t.v))) && (k === 0 || ['WORD', 'FILLER', 'AND', 'COMMA'].includes(pv.t))) {
      // "x was varying from 1 to x 1", "t is going from 0 to 2" (v1.28)
      if (nx && nx.t === 'REL' && /^(is|was|will be)$/i.test((nx.src || '').trim()) && toks[k + 2] && toks[k + 2].t === 'WORD' && /^(going|ranging|running|varying)$/i.test(toks[k + 2].src || '') && toks[k + 3] && toks[k + 3].t === 'FROM') toks.splice(k + 1, 1);
      let f = k + 1; const verb = toks[f] && toks[f].t === 'WORD' && /^(goes|ranges|runs|varies|going|ranging|running|varying)$/i.test(toks[f].src || '');
      if (verb) f++;
      const fr = toks[f];
      if (fr && fr.t === 'FROM' && (verb ? !/between/i.test(fr.src || '') : /between/i.test(fr.src || ''))) {
        const sep = verb ? 'TO' : 'AND';
        let m = f + 1; while (toks[m] && toks[m].t !== sep && !['REL', 'COMMA', 'WORD', 'INT', 'OF', 'DIFF'].includes(toks[m].t) && m - f < 8) m++;
        if (toks[m] && toks[m].t === sep && m > f + 1) {
          let e = m + 1; while (toks[e] && !['REL', 'COMMA', 'WORD', 'FILLER', 'AND', 'INT', 'OF', 'DIFF', 'TO', 'FROM'].includes(toks[e].t)) e++;
          if (e > m + 1 && !toks.slice(0, k).some(u => ['INT', 'BIGOP', 'LIM', 'EVAL'].includes(u.t))) {
            const lo = toks.slice(f + 1, m), hi = toks.slice(m + 1, e);
            const out = [...lo, { t: 'REL', v: '\\le', src: toks.slice(k + 1, f + 1).map(x => x.src).join(' ') }, t, { t: 'REL', v: '\\le', src: toks[m].src }, ...hi];
            toks.splice(k, e - k, ...out); k += out.length - 1; continue;
          }
        }
      }
    }
    // "d of x transpose x equals ...", "d of A B": the differential of a product
    if (t.t === 'VAR' && t.v === 'd' && nx && nx.t === 'OF' && (k === 0 || !['VAR', 'NUM', 'POST', 'SUB'].includes(pv.t))) {
      let e = k + 2; while (toks[e] && ['VAR', 'POST'].includes(toks[e].t)) e++;
      const n = toks.slice(k + 2, e).filter(u => u.t === 'VAR').length;
      if (n >= 2 && (!toks[e] || toks[e].t === 'REL')) { toks.splice(e, 0, R()); toks.splice(k + 2, 0, L()); k = e + 1; continue; }
    }
    // "the tangent plane", "tangent to the curve", "dimension one higher": the words
    if (t.t === 'FUNC' && /^tangents?$/i.test(t.src || '') && nx && (isW(nx) || nx.t === 'TO' || nx.t === 'FILLER')) { toks[k] = W(t); continue; }
    if (t.t === 'FUNC' && t.v === '\\dim' && (!nx || nx.t === 'NUM' || isW(nx))) { toks[k] = W(t); continue; }
    // "two partial derivatives", "these three partial derivatives"
    if (t.t === 'PARTIAL' && nx && ((isW(nx) && /^derivatives$/i.test(nx.src || '')) || (nx.t === 'DERIV' && /derivatives/i.test(nx.src || '')))) {
      toks[k] = W(t); toks[k + 1] = W(nx); if (pv && pv.t === 'NUM') toks[k - 1] = W(pv); continue;
    }
    // "the partial derivative with respect to x" -> \frac{\partial}{\partial x}
    if (t.t === 'PARTIAL' && nx && nx.t === 'DERIV' && toks[k + 2] && toks[k + 2].t === 'WRT' && toks[k + 3] && toks[k + 3].t === 'VAR' && toks[k + 3].letter) {
      const v = toks[k + 3].v;
      toks.splice(k, 4, { t: 'VAR', v: '\\frac{\\partial}{\\partial ' + v + '}', src: toks.slice(k, k + 4).map(x => x.src).join(' ') }); continue;
    }
    // "a vector field", "a vector space": words, not \vec{a}
    if (t.t === 'VAR' && /^a$/i.test(t.src || '') && nx && nx.t === 'POST' && nx.v === 'vec' && isW(toks[k + 2]) && /^(fields?|spaces?|valued|function|quantity|calculus)$/i.test(toks[k + 2].src || '')) { toks[k] = W(t); toks[k + 1] = W(nx); continue; }
    // "an integral of a vector field", "the sum of two functions", "this integral represents ...": the words
    if ((t.t === 'INT' || t.t === 'BIGOP') && !t.implied && /(integral|sum|summation)( of)?$/i.test(t.src || '')) {
      let j = k + 1; if (toks[j] && toks[j].t === 'OF') j++;
      const a = toks[j], b = toks[j + 1];
      const article = a && ((a.t === 'VAR' && /^a$/i.test(a.src || '')) || a.t === 'NUM' || (isW(a) && /^(the|their|some|all|these|those|any|each|such)$/i.test(a.src || '')));
      if ((article && isW(b) && !(a.t === 'NUM' && /^(times|over)$/i.test(b.src || '')))
        || (j === k + 1 && isW(a) && !/ of$/i.test(t.src || '') && /^(represents?|measures?|computes?|converges?|diverges?|exists?|depends|gives)$/i.test(a.src || ''))) {
        toks[k] = W(t); if (a.t !== 'WORD' && article) toks[j] = W(a); continue;
      }
    }
    // "f of x y z", "f sub x of x0 y0": a function of several variables
    if (t.t === 'OF' && pv && nx) {
      let h = k - 1; if (toks[h].t === 'POST' && toks[h].v === "'") h--;
      if (toks[h] && toks[h].t === 'VAR' && toks[h - 1] && toks[h - 1].t === 'SUB') h -= 2;
      const head = toks[h];
      // v1.23: also u(x, t), psi(x, t), P(n, k) and C(n, r) (counting)
      const greekHead = head && head.t === 'VAR' && GREEK_FN.has(head.v);
      const countHead = head && head.t === 'VAR' && head.letter && /^[pcPC]$/.test(head.v);
      if (!head || head.t !== 'VAR' || !((head.letter && /^[fghuvFGHUV]$/.test(head.v)) || greekHead || countHead)) continue;
      const args = []; let j = k + 1, fam = null, subPat = null;
      while (toks[j] && toks[j].t === 'VAR' && toks[j].letter && /^[a-z]$/.test(toks[j].v) && args.length < 4) {
        const v = toks[j].v;
        const f = countHead ? ('nkrm'.includes(v) ? 'nk' : null)
          : 'xyzt'.includes(v) ? 'xyz' : 'uvw'.includes(v) && !/^[uv]$/i.test(head.v) ? 'uvw' : 'st'.includes(v) ? 'st' : null;
        if (args.length && args[args.length - 1].v === v && args[args.length - 1].len === 1) { args[args.length - 1].at = j; j++; continue; } // "f of x x y": a repeated letter is a stumble
        if (!f || (fam && f !== fam) || args.some(a => a.v === v)) break;
        let len = 1, sp = '';
        if (toks[j + 1] && toks[j + 1].t === 'SUB' && toks[j + 2] && toks[j + 2].t === 'NUM') { len = 3; sp = toks[j + 2].v; }
        else if (toks[j + 1] && toks[j + 1].t === 'POST' && /^_/.test(toks[j + 1].v)) { len = 2; sp = toks[j + 1].v; }
        if (subPat !== null && sp !== subPat) break;
        fam = f; subPat = sp; args.push({ v, at: j, len }); j += len;
      }
      const after = toks[j];
      if (args.length < 2 || (after && ['POW', 'POST', 'VAR', 'NUM', 'SUB', 'OF', 'DIFF'].includes(after.t))) continue;
      const out = [L()];
      args.forEach((a, n) => { if (n) out.push({ t: 'COMMA', src: '', implied: true, argSep: true }); out.push(...toks.slice(a.at, a.at + a.len)); });
      out.push(R());
      toks.splice(k + 1, j - (k + 1), ...out); k += out.length; continue;
    }
  }
  // "x prime of t squared plus y prime of t squared": the square is on each derivative (arc length)
  const hits = [];
  for (let k = 0; k + 4 < toks.length; k++) if (toks[k].t === 'VAR' && toks[k].letter && toks[k + 1].t === 'POST' && toks[k + 1].v === "'" && toks[k + 2].t === 'OF' && toks[k + 3].t === 'VAR' && toks[k + 3].letter && toks[k + 4].t === 'POST' && toks[k + 4].v === '^2') hits.push(k);
  if (hits.length >= 2) for (const k of hits.reverse()) toks.splice(k + 2, 2, L(), toks[k + 3], R());
}

// Integrals said the long way round (from Ben's double-integral video).
function intLex(toks, opts) {
  if (!on(opts, 'R10')) return;
  const isVar = (t) => t && t.t === 'VAR' && t.letter && /^[a-z]$/.test(t.v);
  // "it says dy dx", "it is no longer dy dx, it is now dx dy": in talk about a double integral two
  // differentials in a row are the order of integration, not a derivative
  const said = toks.map(t => t.src || '').join(' ');
  const pairs = []; for (let k = 0; k + 1 < toks.length; k++) if (toks[k].t === 'DIFF' && toks[k + 1].t === 'DIFF') pairs.push(k);
  if (pairs.length && (/\b(double integral|iterated integral|order of integration|inner integral|outer integral|reorder(ed|ing)?)\b/i.test(said)
    || pairs.some(a => pairs.some(b => toks[a].v === toks[b + 1].v && toks[a + 1].v === toks[b].v)))) for (const k of pairs) { toks[k].elem = true; toks[k + 1].elem = true; }
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    // "this double integral says dy dx", "the inner integral was easy": the word, not the sign
    if (t.t === 'INT' && !t.implied && /integral$/i.test(t.src || '') && toks[k + 1] && toks[k + 1].t === 'WORD' && /^(says?|said|was|were|has|had|have|that|which|where|because|here|there|first|before|after|can|could|will|would|should|means?|becomes?|looks?|tells?|we|i|you|they|it|so|but|now)$/i.test(toks[k + 1].src || '')) { toks[k] = { t: 'WORD', src: t.src }; continue; }
    // "the integral [from 0 to 2] with respect to y of y cubed" -> the differential goes at the end;
    // "integrate e to the x with respect to x [from 0 to 1]" -> dx where it was said
    if (t.t === 'WRT' && isVar(toks[k + 1])) {
      let p = k - 1; while (p >= 0 && !['INT', 'REL', 'COMMA', 'DERIV', 'PDERIV'].includes(toks[p].t)) p--;
      if (p < 0 || toks[p].t !== 'INT') continue;
      const boundsOnly = toks.slice(p + 1, k).every(u => ['FROM', 'TO', 'NUM', 'VAR', 'NEG', 'OVER', 'FRAC', 'SQRT'].includes(u.t)) && (k === p + 1 || toks[p + 1].t === 'FROM');
      if (boundsOnly && toks[k + 2] && toks[k + 2].t === 'OF') { toks[p].wrt = toks[k + 1].v; toks.splice(k, 2); k--; }
      else if (k > p + 1 && !boundsOnly) toks.splice(k, 2, { t: 'DIFF', v: toks[k + 1].v, src: 'with respect to ' + toks[k + 1].src });
      continue;
    }
    // "the double integral from x equals 0 to 8 and y equals cube root of x to 2 of ...":
    // two sets of bounds, outer first
    if (t.t === 'INT' && toks[k + 1] && toks[k + 1].t === 'FROM' && isVar(toks[k + 2]) && toks[k + 3] && toks[k + 3].t === 'REL' && toks[k + 3].v === '=') {
      let of = k + 4; while (toks[of] && !['OF', 'DIFF', 'COMMA', 'INT', 'WORD'].includes(toks[of].t)) of++;
      if (!toks[of] || toks[of].t !== 'OF') continue;
      let a = -1;
      for (let j = k + 4; j < of - 3; j++) if (toks[j].t === 'AND' && isVar(toks[j + 1]) && toks[j + 2].t === 'REL' && toks[j + 2].v === '=') { a = j; break; }
      const to1 = toks.slice(k + 4, a < 0 ? of : a).some(u => u.t === 'TO');
      if (a < 0) { if (to1 && t.v === '\\int') toks.splice(k + 2, 2); continue; }
      if (!to1 || !toks.slice(a + 3, of).some(u => u.t === 'TO')) continue;
      toks.splice(a, 3, { t: 'INT', v: '\\int', src: 'and' }, { t: 'FROM', src: toks[a + 1].src + ' from' });
      toks.splice(k + 2, 2);
      toks[k] = { ...t, v: '\\int' };
    }
  }
}

function tidy(s) {
  return s.replace(/\s+/g, ' ').replace(/\( /g, '(').replace(/ \)/g, ')').replace(/(\\(?:sum|prod)_(?:\{[^{}]*\}|\w)\^)\{\(([^(){}]*)\)\}/g, '$1{$2}').replace(/_\{\(([a-z] [+-] \d)\)\}/g, '_{$1}').replace(/\^\{\((\\frac\{\d+\}\{\d+\})\)\}/g, '^{$1}').trim();
}

/* ----------------------------------------------------------------------- */
/* Public API                                                                */
/* ----------------------------------------------------------------------- */

function parseWithOptions(toks, opts) {
  return parseMath(toks.map(t => ({ ...t })), opts);
}

// Alternative readings for ambiguous scope: re-parse with the opposite choice.
function alternativesFor(toks, opts, main) {
  const alts = [];
  const tries = [];
  if (main.flags.some(f => f.startsWith('over-'))) tries.push({ ...opts, disable: [...(opts.disable || []), 'R15'] });
  if (main.flags.includes('exponent-scope')) tries.push({ ...opts, tightExponent: true });
  if (main.flags.includes('times-scope')) tries.push({ ...opts, disable: [...(opts.disable || []), 'R16'] });
  if (main.flags.includes('sqrt-scope')) tries.push({ ...opts, disable: [...(opts.disable || []), 'R6'] });
  for (const o of tries) {
    const noR16 = o.disable && o.disable.includes('R16');
    const r = parseWithOptions(noR16 ? toks.filter(t => !t.implied || t.t === 'SUB') : toks, o);
    if (r.latex !== main.latex && !alts.includes(r.latex)) alts.push(r.latex);
  }
  return alts;
}

function convert(transcript, options = {}) {
  try {
    const opts = options || {};
    wordingOn = on(opts, 'R28');
    bareExponent = false; bareFraction = false;
    // v1.55 (Apple Speech ends every piece with a full stop or question mark): sentence punctuation stands apart from the
    // last word before any rule reads the text ("60 hertz." lost its unit, "x from 0 to 8?" its bounds)
    if (/[A-Za-z\d)][.;!?]+(?:\s|$)/.test(String(transcript || ''))) transcript = String(transcript).replace(/([A-Za-z\d)])([.;!?]+)(?=\s|$)/g, '$1 $2');
    // v1.53 (Ben's iPhone, Apple Speech): "x squared yZDZDXDY" is y z dz dx dy: a run of differentials glued to the letters before it
    if (/d[xyztruvsw] ?d[xyztruvsw]/i.test(String(transcript || ''))) transcript = unglueDiffs(String(transcript));
    if (/, ?d ?, ?[xyztruvsw]\b/i.test(String(transcript || '')) || /, ?[a-z] D[XYZTRUVSW]\b|, ?D[XYZTRUVSW]\b/.test(String(transcript || ''))) transcript = spelledDiffs(String(transcript));
    // v1.34 (real Chrome, 8.01 / 18.06): "488 plus or minus one gram": a number word after plus-or-minus before a unit is the number
    if (wordingOn && /\bplus (?:or )?minus (?:one|two|three|four|five|six|seven|eight|nine|ten) [a-z]+/i.test(String(transcript || ''))) transcript = String(transcript).replace(/\b(plus (?:or )?minus) (one|two|three|four|five|six|seven|eight|nine|ten) (?=(?:kilo|centi|milli|micro|nano)?(?:gram|meter|metre|second|newton|joule|watt|volt|amp|ohm|kelvin|degree|percent|liter|litre|mole|hertz|pascal)s?\b)/gi, (m, pm, w) => pm + ' ' + (['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'].indexOf(w.toLowerCase()) + 1) + ' ');
    if (/\b(integrals?|integrate[sd]?|integrating|sum|summation|sigma|summing|add(?:ing)? up|limit|derivative|differentiat\w+|partial\w*)\b/i.test(String(transcript || ''))) { // before the units rewrite reads "2 second" as seconds
      const t0 = String(transcript).replace(/,/g, ' , ').replace(/\s+/g, ' ').trim();
      // v1.55: "1st one from one to two , 2nd one from two to three": the recognizer's ordinals and number words, read as said
      const n0 = /\bintegra/i.test(t0) && /\b(?:1st|2nd|3rd)\b|\b(?:from|to) (?:one|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(t0) ? integralWords(t0) : t0;
      const t1 = frameOperator(frameIntegral(splitBounds(n0)));
      if (t1 !== n0) transcript = t1;
    }
    // v1.58: number words before a unit of measure ("the radius is five centimeters"), as the digit already is
    if (wordingOn && /\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve) (?:kilo|centi|milli|micro|nano)?(?:gram|meter|metre|newton|joule|watt|volt|ohm|amp|pascal|coulomb|hertz|liter|litre)/i.test(String(transcript || ''))) transcript = String(transcript).replace(/(?<=\b(?:is|are|was|of|equals|about|by|has) )(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?= (?:kilo|centi|milli|micro|nano)?(?:grams?|meters?|metres?|newtons?|joules?|watts?|volts?|ohms?|amps?|pascals?|coulombs?|hertz|liters?|litres?)\b(?!'))/gi, (m) => String(NUM_WORD[m.toLowerCase()]));
    const sci = on(opts, 'R23') ? sciMark(String(transcript || '')) : null;
    if (sci && sci.slots.length) {
      const segs = convert(sci.text, { ...opts, disable: [...(opts.disable || []), 'R23'], debug: true });
      return segs.map((x) => (x.type === 'math' ? { ...x, latex: sci.back(x.latex), spoken: sci.back(x.spoken || ''), alternatives: (x.alternatives || []).map(sci.back) } : { ...x, text: (/^\s/.test(x.text) ? ' ' : '') + sci.back(x.text) + (/\s$/.test(x.text) ? ' ' : '') }));
    }
    const toks = lex(sci ? sci.text : transcript, opts);
    const segs = segmentTokens(toks, opts);
    const out = [];
    for (const s of segs) {
      const spoken = s.toks.map(t => t.src).filter(Boolean).join(' ').replace(/ ([,.;:!?])/g, '$1').replace(/^([,.;:!?])\s*/, '$1 ').trim();
      if (s.type === 'text') { if (spoken.trim()) out.push({ type: 'text', text: /^[,.;:!?]/.test(spoken) ? spoken : spoken }); continue; }
      let mtoks = s.toks.filter(t => !t.bridge);
      // "... antiderivative of x cubed, 10 x to the 4th, and also let's say 1 over x squared":
      // a bare expression right after a list of antiderivatives is the next one
      const pm = out.length >= 2 ? out[out.length - 2] : null, pt = out[out.length - 1];
      if (on(opts, 'R20') && pm && pm.type === 'math' && pt && pt.type === 'text' && /\\int/.test(pm.latex) && !/=/.test(pm.latex)
        && /\b(and|also|say|next|then|how about|what about)\b/i.test(pt.text) && pt.text.trim().split(/\s+/).length <= 6
        // v1.39: "... dx and this is x cubed over 3", "and remember that this gives us ...": words that say a result follows, not another integrand
        && !/\b(is|was|gives?|gets?|this|that|which|it|becomes?|remember|recall|know)\b/i.test(pt.text)
        && !mtoks.some(t => ['REL', 'INT'].includes(t.t)) && mtoks.some(t => t.t === 'VAR')) {
        mtoks = [{ t: 'INT', v: '\\int', src: 'antiderivative', implied: true }, ...mtoks];
      }
      const main = parseWithOptions(mtoks, opts);
      if (!main.latex) { out.push({ type: 'text', text: spoken }); continue; }
      // "x cubed over 3, I'm going to evaluate it at 0 and at b": a bar with nothing in front belongs
      // to the expression just before it
      if (/^\\Big\|/.test(main.latex) && out.length >= 2 && out[out.length - 1].type === 'text' && out[out.length - 2].type === 'math'
        && out[out.length - 1].text.trim().split(/\s+/).length <= 8 && !/\\Big\|/.test(out[out.length - 2].latex)) {
        const pm2 = out[out.length - 2];
        pm2.latex = pm2.latex + ' ' + main.latex; pm2.flags = [...(pm2.flags || []), 'evalbar-joined'];
        out.push({ type: 'text', text: spoken });
        continue;
      }
      const alternatives = opts.noAlternatives ? [] : alternativesFor(mtoks, opts, main);
      if (bareFraction) main.latex = main.latex.replace(/(\\(?:arc(?:tan|sin|sec)|(?:tan|sin|sec)\^\{-1\}))\((\\frac\{[a-z]\}\{[a-z]\})\)/g, '$1 $2');
      if (bareExponent) main.latex = main.latex.replace(/e\^\{\(([^(){}]*\\(?:log|ln)[^(){}]*)\)\}/g, 'e^{$1}');
      out.push({ type: 'math', latex: main.latex, spoken, confidence: main.confidence, alternatives, flags: main.flags });
    }
    // "the point 3 comma 4", "the vertex is at 1 comma negative 4" -> (3, 4): a pair of numbers
    // after a word that names a point is an ordered pair
    for (let k = 1; k < out.length; k++) {
      const m = out[k], pv = out[k - 1];
      if (m.type === 'math' && pv.type === 'text' && /(point|pair|vector|vertex|vertex is|is at|located at|solution is|coordinates are|coordinates|intercept is|intercept at|interval|interval from)\s*$/i.test(pv.text.trim())
        && /^-?[\d.]+, -?[\d.]+$/.test(m.latex)) {
        m.latex = (/interval( from)?\s*$/i.test(pv.text.trim()) && !/open/i.test(pv.text) ? '[' + m.latex + ']' : '(' + m.latex + ')');
      }
    }
    // spacing between segments for display
    for (let k = 0; k < out.length - 1; k++) if (out[k].type === 'text' && !/\s$/.test(out[k].text)) out[k].text += ' ';
    for (let k = 1; k < out.length; k++) if (out[k].type === 'text' && !/^[\s,.;:!?]/.test(out[k].text) && out[k - 1].type === 'math') out[k].text = ' ' + out[k].text;
    return out;
  } catch (e) { if (options && options.debug) throw e;
    return [{ type: 'text', text: String(transcript || '') }];
  }
}

function spokenToLatex(text, options = {}) {
  const segs = convert(text, options);
  const math = segs.filter(s => s.type === 'math');
  if (!math.length) return { latex: '', confidence: 0, alternatives: [], flags: [], segments: segs };
  const latex = math.map(s => s.latex).join(', \\quad ');
  const confidence = Math.round(math.reduce((a, s) => a * s.confidence, 1) * 100) / 100;
  // alternatives: vary one segment at a time
  const alternatives = [];
  math.forEach((s, k) => {
    for (const a of s.alternatives) alternatives.push(math.map((x, j) => (j === k ? a : x.latex)).join(', \\quad '));
  });
  const flags = [...new Set(math.flatMap(s => s.flags || []))];
  return { latex, confidence, alternatives, flags, segments: segs };
}

const converter = { id: 'grammar', name: 'Spoken-math grammar v1', convert };

// v1.23 (R26): every area of math, after the topic passes. Guards for the shared tables (WRAP, BINOF),
// propositional logic, Z/nZ, named groups S_n, intervals, preimages, two-argument gcd/lcm/max/min.
// v1.24 (R28): math words inside ordinary sentences stay words ("a prime example", "that goes for all of
// you", "a third of the class", "times are tough", "I will be in my office", "give you a second to think").
function plainLex(toks) {
  const W = (t) => ({ t: 'WORD', src: t.src });
  const plain = (t) => !t || t.t === 'WORD' || t.t === 'FILLER';
  const low = (t) => String((t && t.src) || '').toLowerCase();
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k], pv = toks[k - 1], nx = toks[k + 1], n2 = toks[k + 2];
    if (t.t === 'VAR' && low(t) === 'a' && nx && nx.t === 'POST' && low(nx) === 'prime' && n2 && n2.t === 'WORD' && (!pv || !['VAR', 'NUM', 'OP', 'OF', 'POST', 'OVER'].includes(pv.t))) { toks[k] = W(t); toks[k + 1] = W(nx); continue; }
    if (t.t === 'PREFIX' && /forall/.test(t.v || '') && nx && (nx.t === 'OF' || nx.t === 'WORD' || nx.t === 'FILLER')) { toks[k] = W(t); continue; }
    if (t.t === 'FRAC' && /^(a|one) (half|third|quarter|fourth|fifth|tenth)$/.test(low(t)) && nx && nx.t === 'OF' && n2 && plain(pv) && (low(n2) === 'the' ? toks[k + 3] && toks[k + 3].t === 'WORD' : n2.t === 'WORD')) { toks[k] = W(t); continue; }
    // "n will be one of the roots", "x is two of those": a count of things, not n = 1
    if (t.t === 'NUM' && /^(one|two|three|four|five|six|seven|eight|nine|ten)$/.test(low(t)) && nx && nx.t === 'OF' && n2
      && (/^(them|these|those|us|you)$/.test(low(n2)) || (/^(the|these|those|its|our|my|your|their|his|her)$/.test(low(n2)) && toks[k + 3] && ((toks[k + 3].t === 'WORD' && low(toks[k + 3]).length > 2) || (toks[k + 3].t === 'NUM' && /^[a-z]+$/.test(low(toks[k + 3])) && toks[k + 4] && toks[k + 4].t === 'WORD' && low(toks[k + 4]).length > 2))))) {
      toks[k] = W(t); if (toks[k + 3] && toks[k + 3].t === 'NUM') toks[k + 3] = W(toks[k + 3]);
      if (pv && pv.t === 'REL' && /^(is|are|was|will be|would be|must be|can be|could be|has to be|should be|might be|may be)$/.test(low(pv))) toks[k - 1] = W(pv);
      continue;
    }
    // "that's an h, not a natural log": the article before a function's name, after "not"
    if (t.t === 'VAR' && low(t) === 'a' && nx && nx.t === 'FUNC' && pv && /^(not|zqwordnot)$/i.test(low(pv)) && ['POST', 'WORD'].includes(pv.t)) { toks[k] = W(t); toks[k - 1] = W(pv); toks[k + 1] = W(nx); continue; }
    if (t.t === 'OP' && low(t) === 'times' && plain(pv) && nx && nx.t === 'REL' && /^(are|were|have)$/.test(low(nx))) { toks[k] = W(t); toks[k + 1] = W(nx); continue; }
    if (t.t === 'VAR' && t.src === 'I' && plain(pv) && nx && ((nx.t === 'WORD' && /^(will|am|have|had|think|want|need|hope|would|can|could|should|was|do|did|see|know|guess|mean)$/.test(low(nx))) || (nx.t === 'REL' && /^will be$/.test(low(nx))))) {
      toks[k] = W(t);
      if (nx.t === 'REL') { toks[k + 1] = W(nx); if (n2 && n2.t === 'REL' && low(n2) === 'in' && plain(toks[k + 3])) toks[k + 2] = W(n2); }
      continue;
    }
    if (t.t === 'VAR' && low(t) === 'a' && nx && nx.t === 'ORD' && /^(second|minute|moment)$/.test(low(nx)) && n2 && (n2.t === 'TO' || n2.t === 'WORD') && plain(pv)) { toks[k] = W(t); toks[k + 1] = W(nx); if (n2.t === 'TO' && plain(toks[k + 3])) toks[k + 2] = W(n2); continue; }
  }
  return toks;
}
function areaLex(toks, opts) {
  if (!on(opts, 'R26')) return;
  const W = (t) => ({ t: 'WORD', src: t.src });
  const isLetter = (t) => t && t.t === 'VAR' && t.letter;
  const atom = (t) => t && (t.t === 'VAR' || t.t === 'NUM');
  const mathStart = (t) => t && ['VAR', 'NUM', 'LPAR', 'QTY', 'FUNC', 'PREFIX', 'SQRT', 'ABS', 'NEG', 'WRAP', 'BINOF', 'FRAC'].includes(t.t);
  const ends = (t) => !t || ['REL', 'COMMA', 'AND', 'WORD', 'FILLER', 'OP', 'RPAR', 'PUNCT'].includes(t.t);
  const wsrc = (t, re) => t && t.t === 'WORD' && re.test(t.src || '');
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    let a = k + 1; if (toks[a] && toks[a].t === 'OF') a++;
    // a named operator needs math after it; strict ones need exactly one letter or symbol
    if (t.t === 'WRAP' || t.t === 'BINOF') {
      const x = toks[a];
      // "of the order of 0.1", "on the order of": the order of magnitude, not |0.1|
      const magnitude = t.strict && toks[k - 1] && ((toks[k - 1].t === 'OF') || (toks[k - 1].t === 'WORD' && /^on$/i.test(toks[k - 1].src || '')) || (toks[k - 1].t === 'FILLER' && toks[k - 2] && (toks[k - 2].t === 'OF' || /^on$/i.test(toks[k - 2].src || ''))));
      const ok = t.t === 'WRAP' ? (t.strict ? (atom(x) && ends(toks[a + 1]) && !magnitude) : mathStart(x))
        : (mathStart(x) && toks.slice(a, a + 6).some(u => u.t === 'AND'));
      if (!ok) { toks[k] = W(t); continue; }
    }
    // "the gcd of a and b", "the max of x and y" -> \gcd(a, b)
    if (t.t === 'FUNC' && /^\\(gcd|max|min|operatorname\{lcm\})$/.test(t.v) && (toks[k + 1] && toks[k + 1].t === 'OF' || / of$/.test(t.src || ''))
      && atom(toks[a]) && toks[a + 1] && toks[a + 1].t === 'AND' && atom(toks[a + 2]) && ends(toks[a + 3])) {
      toks.splice(k + 1, a + 3 - (k + 1), { t: 'LPAR', src: '', implied: true }, toks[a], { t: 'COMMA', src: '', implied: true }, toks[a + 2], { t: 'RPAR', src: '', implied: true });
      continue;
    }
    // "the inverse image of U under f", "the preimage of U under f" -> f^{-1}(U); "the image of U under f" -> f(U)
    if ((wsrc(t, /^(preimage|pre-image)$/i) || (t.t === 'WRAP' && /im/.test(t.open)) || (wsrc(t, /^inverse$/i) || (t.t === 'POST' && t.v === '^{-1}'))) ) {
      let q = k + 1; let inv = /pre/i.test(t.src || '') || t.v === '^{-1}' || /^inverse$/i.test(t.src || '');
      if (inv && !/pre/i.test(t.src || '')) { if (!(wsrc(toks[q], /^image$/i) || (toks[q] && toks[q].t === 'WRAP' && /im/.test(toks[q].open)))) continue; q++; }
      if (toks[q] && toks[q].t === 'OF') q++;
      if (atom(toks[q]) && wsrc(toks[q + 1], /^under$/i) && isLetter(toks[q + 2])) {
        const f = toks[q + 2], U = toks[q];
        const out = [{ ...f }, ...(inv ? [{ t: 'POST', v: '^{-1}', src: 'inverse' }] : []), { t: 'LPAR', src: '', implied: true }, U, { t: 'RPAR', src: '', implied: true }];
        const s0 = toks[k - 1] && toks[k - 1].t === 'FILLER' && /^the$/i.test((toks[k - 1].src || '').trim()) ? k - 1 : k;
        toks.splice(s0, q + 3 - s0, ...out); k = s0 + out.length - 1; continue;
      }
    }
    // "Z mod n Z" -> \mathbb{Z}/n\mathbb{Z}
    if (isLetter(t) && /^z$/i.test(t.v) && toks[k + 1] && toks[k + 1].t === 'OP' && toks[k + 1].v === '\\bmod' && atom(toks[k + 2]) && isLetter(toks[k + 3]) && /^z$/i.test(toks[k + 3].v)) {
      toks.splice(k, 4, { t: 'VAR', v: '\\mathbb{Z}/' + toks[k + 2].v + '\\mathbb{Z}', src: 'Z mod ' + toks[k + 2].src + ' Z' }); continue;
    }
    // "the symmetric group S n", "the dihedral group D 4", "the cyclic group Z 6" -> S_n, D_4, Z_6
    if (wsrc(t, /^groups?$/i) && isLetter(toks[k + 1]) && atom(toks[k + 2]) && toks[k + 2].t !== 'VAR' || (wsrc(t, /^groups?$/i) && isLetter(toks[k + 1]) && isLetter(toks[k + 2]) && /^[nmk]$/i.test(toks[k + 2].v) && ends(toks[k + 3]))) {
      toks.splice(k + 2, 0, { t: 'SUB', src: '', implied: true }); toks[k + 1] = { ...toks[k + 1], v: toks[k + 1].v.toUpperCase(), capital: true }; continue;
    }
    // "the closed interval a b", "the open interval from 0 to 1" -> [a, b], (0, 1)
    if (wsrc(t, /^(closed|open|half open)$/i) && wsrc(toks[k + 1], /^interval$/i)) {
      let q = k + 2; if (toks[q] && toks[q].t === 'FROM') q++;
      const x = toks[q]; let r = q + 1; if (toks[r] && ['TO', 'AND', 'COMMA'].includes(toks[r].t)) r++;
      const y = toks[r];
      const val = (u) => u && (atom(u) || (u.t === 'VAR' && u.v === '\\infty'));
      if (val(x) && val(y) && ends(toks[r + 1])) {
        const closed = /^closed$/i.test(t.src || '');
        toks.splice(k, r + 1 - k, { t: 'LPAR', v: closed ? '[' : '(', src: '', implied: true }, x, { t: 'COMMA', src: '', implied: true }, y, { t: 'RPAR', v: closed ? ']' : ')', src: '', implied: true });
        continue;
      }
    }
  }
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k], nx = toks[k + 1];
    // "the absolute value of z squared", "the modulus of z squared": |z|^2 (the same number as |z^2|, written the board's way)
    if (t.t === 'ABS' && atom(nx) && toks[k + 2] && toks[k + 2].t === 'POST' && toks[k + 2].v === '^2' && ends(toks[k + 3]) && !(toks[k + 3] && toks[k + 3].t === 'OP')) {
      toks.splice(k + 2, 0, { t: 'ABSEND', src: '', implied: true }); k += 3; continue;
    }
    // "d A equals r d r d theta": an area or volume element named on the left is a differential, so the
    // differentials on the right multiply (not dr/dtheta)
    if (k === 0 && t.t === 'VAR' && t.v === 'd' && isLetter(nx) && /^[asvlm]$/i.test(nx.v) && toks[k + 2] && toks[k + 2].t === 'REL' && toks[k + 2].v === '='
      && toks.slice(k + 3).filter(u => u.t === 'DIFF').length >= 2) {
      toks.splice(k, 2, { t: 'DIFF', v: nx.v, src: 'd ' + nx.src }); continue;
    }
    // "the residue of f at z naught" -> Res(f, z_0)
    if (wsrc(t, /^residue$/i) && nx && nx.t === 'OF' && isLetter(toks[k + 2]) && wsrc(toks[k + 3], /^at$/i) && atom(toks[k + 4])) {
      let e = k + 5; if (toks[e] && toks[e].t === 'POST' && /^_/.test(toks[e].v)) e++; else if (toks[e] && toks[e].t === 'SUB' && atom(toks[e + 1])) e += 2;
      else if (isLetter(toks[k + 4]) && toks[e] && toks[e].t === 'NUM' && ends(toks[e + 1])) { toks.splice(e, 0, { t: 'SUB', src: '', implied: true }); e += 2; }
      const s0 = toks[k - 1] && toks[k - 1].t === 'FILLER' ? k - 1 : k;
      toks.splice(s0, e - s0, { t: 'VAR', v: '\\operatorname{Res}', src: 'residue' }, { t: 'LPAR', src: '', implied: true }, toks[k + 2], { t: 'COMMA', src: '', implied: true }, ...toks.slice(k + 4, e), { t: 'RPAR', src: '', implied: true });
      continue;
    }
    // "the projection of v onto u" -> proj_u v
    if (wsrc(t, /^projection$/i) && nx && nx.t === 'OF' && isLetter(toks[k + 2]) && wsrc(toks[k + 3], /^onto$/i) && isLetter(toks[k + 4])) {
      const s0 = toks[k - 1] && toks[k - 1].t === 'FILLER' ? k - 1 : k;
      toks.splice(s0, k + 5 - s0, { t: 'VAR', v: '\\operatorname{proj}_{' + toks[k + 4].v + '} ' + toks[k + 2].v, src: 'projection' });
      continue;
    }
    // second partials: "partial squared u partial x squared", "the second partial (derivative) of u with respect to x"
    const pv2 = (u) => u && u.t === 'POST' && u.v === '^2';
    if (t.t === 'PARTIAL' && pv2(nx) && isLetter(toks[k + 2])) {
      let q = k + 3; if (toks[q] && toks[q].t === 'OVER') q++;
      if (toks[q] && toks[q].t === 'PARTIAL' && isLetter(toks[q + 1])) {
        let den, e;
        if (pv2(toks[q + 2])) { den = '\\partial ' + toks[q + 1].v + '^2'; e = q + 3; }
        else if (toks[q + 2] && toks[q + 2].t === 'PARTIAL' && isLetter(toks[q + 3])) { den = '\\partial ' + toks[q + 1].v + ' \\partial ' + toks[q + 3].v; e = q + 4; }
        if (den) { toks.splice(k, e - k, { t: 'VAR', v: '\\frac{\\partial^2 ' + toks[k + 2].v + '}{' + den + '}', src: 'second partial' }); continue; }
      }
    }
    if (t.t === 'ORD' && String(t.v) === '2' && nx && (nx.t === 'PDERIV' || nx.t === 'PARTIAL')) {
      let q = k + 2; if (toks[q] && toks[q].t === 'OF') q++;
      if (isLetter(toks[q]) && toks[q + 1] && toks[q + 1].t === 'WRT' && isLetter(toks[q + 2])) {
        const s0 = toks[k - 1] && toks[k - 1].t === 'FILLER' ? k - 1 : k;
        toks.splice(s0, q + 3 - s0, { t: 'VAR', v: '\\frac{\\partial^2 ' + toks[q].v + '}{\\partial ' + toks[q + 2].v + '^2}', src: 'second partial' });
        continue;
      }
    }
  }
  // propositional logic: only the letters p, q, r, s, and a connective said -> not, and, or as symbols
  const letters = toks.filter(isLetter);
  const logic = letters.length >= 1 && letters.every(u => /^[pqrs]$/i.test(u.v)) && !toks.some((u, j) => u.t === 'NUM' || (u.t === 'OF' && !(toks[j - 1] && toks[j - 1].t === 'WORD' && /^negation$/i.test(toks[j - 1].src || ''))))
    && toks.some(u => (u.t === 'WORD' && /^(or|not)$/i.test(u.src || '')) || (u.t === 'POST' && /^not$/i.test((u.src || '').trim())) || (u.t === 'REL' && /Rightarrow|iff|equiv/.test(u.v)) || (u.t === 'WORD' && /^negation$/i.test(u.src || '')));
  if (logic) {
    for (let k = 0; k < toks.length; k++) {
      const t = toks[k], nx = toks[k + 1];
      const notWord = (t.t === 'POST' && /^not$/i.test((t.src || '').trim())) || (t.t === 'WORD' && /^not$/i.test(t.src || ''));
      if (notWord && nx && (isLetter(nx) || ['LPAR', 'QTY'].includes(nx.t))) { toks[k] = { t: 'PREFIX', v: '\\neg ', src: t.src }; continue; }
      if (t.t === 'WORD' && /^negation$/i.test(t.src || '') && nx && nx.t === 'OF') { toks.splice(k, 2, { t: 'PREFIX', v: '\\neg ', src: 'negation of' }); if (toks[k - 1] && toks[k - 1].t === 'FILLER') { toks.splice(k - 1, 1); k--; } continue; }
      if (t.t === 'WORD' && /^or$/i.test(t.src || '') && k > 0) { toks[k] = { t: 'OP', v: '\\vee', src: 'or' }; continue; }
      if (t.t === 'AND' && k > 0 && nx) { toks[k] = { t: 'OP', v: '\\wedge', src: 'and' }; continue; }
    }
  }
}

// R25 (v1.22): vector calculus notation, from MIT 18.02 vector calculus lectures (line integrals,
// Green, flux, divergence theorem, curl, Stokes).
function vectorLex(toks, opts) {
  const W = (t) => ({ t: 'WORD', src: t.src });
  const isLetter = (t) => t && t.t === 'VAR' && t.letter;
  const talk = (t) => !t || ['WORD', 'FILLER', 'COMMA', 'AND'].includes(t.t);
  if (!on(opts, 'R25')) {
    for (let k = 0; k < toks.length; k++) if (toks[k].t === 'ANGLE' || (toks[k].t === 'PREFIX' && toks[k].bare)) toks[k] = W(toks[k]);
    return;
  }
  // "f of x1 and y1 is ...", "f of x and y equals": the arguments of one function
  for (let k = 0; k + 4 < toks.length; k++) {
    const f = toks[k];
    if (!(isLetter(f) && /^[fghFGH]$/.test(f.v) && toks[k + 1].t === 'OF')) continue;
    const arg = (q) => { if (!isLetter(toks[q])) return -1; let e = q + 1; if (toks[e] && toks[e].t === 'SUB' && toks[e + 1] && ['NUM', 'VAR'].includes(toks[e + 1].t)) e += 2; return e; };
    const ends = []; let q = k + 2, e = arg(q);
    while (e > 0) { ends.push(e); if (toks[e] && (toks[e].t === 'AND' || (toks[e].t === 'COMMA' && toks[e + 1] && toks[e + 1].t === 'AND'))) { q = e + (toks[e].t === 'AND' ? 1 : 2); e = arg(q); } else break; }
    const last = ends[ends.length - 1];
    if (ends.length >= 2 && ends.length <= 3 && (!toks[last] || toks[last].t === 'REL')) {
      for (let j = last - 1; j > k + 2; j--) if (toks[j].t === 'AND') toks[j] = { t: 'COMMA', src: toks[j].src };
      let lastNow = last;
      for (let j = last - 1; j > k + 2; j--) if (toks[j].t === 'COMMA' && toks[j + 1] && toks[j + 1].t === 'COMMA') { toks.splice(j, 1); lastNow--; }
      if (toks.slice(k + 2, lastNow).some(u => u.t === 'SUB')) { toks.splice(lastNow, 0, { t: 'RPAR', src: '', implied: true }); toks.splice(k + 2, 0, { t: 'LPAR', src: '', implied: true }); }
    }
  }
  // "my vector field is xi plus yj": Whisper and Chrome fuse "x i" into the Greek letter xi
  for (let k = 0; k + 2 < toks.length; k++) {
    if (!(toks[k].t === 'VAR' && toks[k].v === '\\xi' && /^xi$/.test(toks[k].src || ''))) continue;
    const after = toks.slice(k + 1, k + 5);
    if (after[0] && after[0].t === 'OP' && ['+', '-'].includes(after[0].v) && after.some(u => isLetter(u) && /^[jk]$/.test(u.v))) {
      toks.splice(k, 1, { t: 'VAR', v: 'x', letter: true, src: 'x' }, { t: 'VAR', v: 'i', letter: true, src: 'i' });
    }
  }
  // "a vector field with components p and q" -> the vector <p, q>
  for (let k = 0; k + 3 < toks.length; k++) {
    const t = toks[k];
    if (!((isLetter(t) || t.t === 'WORD') && /^a$/.test(t.src || '') && toks[k + 1] && /^vector$/i.test((toks[k + 1].src || '').trim()))) continue;
    let j = k + 2; if (toks[j] && /^field$/i.test((toks[j].src || '').trim())) j++;
    if (toks[j] && /^with$/i.test((toks[j].src || '').trim()) && toks[j + 1] && /^(components|coordinates)$/i.test((toks[j + 1].src || '').trim())) {
      toks.splice(k, j - k, { t: 'WORD', src: 'vector' }); // the vector rule below reads "vector with components ..."
    }
  }
  // "partial partial x of f" -> \frac{\partial f}{\partial x}; a stutter "of of" counts once
  for (let k = 0; k + 2 < toks.length; k++) {
    if (!(toks[k].t === 'PARTIAL' && toks[k + 1].t === 'PARTIAL' && isLetter(toks[k + 2]) && /^[xyzt]$/.test(toks[k + 2].v))) continue;
    let j = k + 3; if (toks[j] && toks[j].t === 'OF') { j++; if (toks[j] && toks[j].t === 'OF') { toks.splice(j, 1); } }
    if (j > k + 3 && isLetter(toks[j]) && (!toks[j + 1] || !['SUB', 'OF', 'POST'].includes(toks[j + 1].t))) {
      const f = toks[j]; toks.splice(j - 1, 2); toks.splice(k + 1, 0, f); k += 3;
      // "partial partial x of f partial partial y of f": a list of components, not a product
      if (toks[k + 1] && toks[k + 1].t === 'PARTIAL' && toks[k + 2] && toks[k + 2].t === 'PARTIAL') toks.splice(k + 1, 0, { t: 'COMMA', src: '', implied: true });
    } else if (j === k + 3 && (!toks[j] || !['VAR', 'NUM', 'LPAR', 'FUNC', 'SQRT', 'QTY', 'SUB', 'POST'].includes(toks[j].t))) {
      toks.splice(k, 3, { t: 'VAR', v: '\\frac{\\partial}{\\partial ' + toks[k + 2].v + '}', src: 'partial partial ' + toks[k + 2].src });
      if (toks[k + 1] && toks[k + 1].t === 'PARTIAL' && toks[k + 2] && toks[k + 2].t === 'PARTIAL') toks.splice(k + 1, 0, { t: 'COMMA', src: '', implied: true });
    }
  }
  // "my vector field P Q R": the components named one after the other
  for (let k = 1; k + 3 < toks.length; k++) {
    if (!(/^field$/i.test((toks[k].src || '').trim()) && /^vector$/i.test((toks[k - 1].src || '').trim()))) continue;
    let j = k + 1; while (isLetter(toks[j]) && /^[a-z]$/i.test(toks[j].src || '') && j - k <= 3) j++;
    if (j - k - 1 >= 2 && j - k - 1 <= 3 && talk(toks[j])) {
      const items = toks.slice(k + 1, j); const out = [{ t: 'LPAR', v: '\\langle', src: '', implied: true }];
      items.forEach((u, q) => { if (q) out.push({ t: 'COMMA', src: '', vec: true }); out.push(u); });
      out.push({ t: 'RPAR', src: '', implied: true, angle: true });
      toks.splice(k + 1, j - k - 1, ...out); k = j;
    }
  }
  // "del dot a vector field": the operator on its own
  for (let k = 0; k + 1 < toks.length; k++) {
    if (toks[k].t === 'PREFIX' && /^del$/i.test((toks[k].src || '').trim()) && toks[k + 1].t === 'DOT' && talk(toks[k + 2])) toks.splice(k, 2, { t: 'VAR', v: '\\nabla \\cdot', src: 'del dot' });
  }
  // "n dS equals ... dx dy", "dV equals dz dx dy": an area or volume element on the left, so the
  // differentials on the right multiply (not dz/dx)
  for (let k = 0; k + 2 < toks.length; k++) {
    const t = toks[k];
    if (!(t.t === 'DIFF' && /^[sva]$/i.test(t.v) && toks[k + 1].t === 'REL' && toks[k + 1].v === '=' && (k === 0 || talk(toks[k - 1]) || (k === 1 && isLetter(toks[0])) || (toks[k - 1].t === 'POST' && toks[k - 1].v === 'hat')))) continue;
    for (let q = k + 2; q < toks.length && !['REL', 'INT', 'AND'].includes(toks[q].t); q++) if (toks[q].t === 'DIFF' && toks[q + 1] && toks[q + 1].t === 'DIFF') toks[q] = { ...toks[q], elem: true };
  }
  // "curl F", "div F", "the laplacian": an operator only when math follows it.
  // "the gradient is perpendicular to the level curve", "the curl measures rotation": words
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k], nx = toks[k + 1];
    if (t.t !== 'PREFIX' || !(t.bare || /^(the )?(gradient|grad)$/i.test((t.src || '').trim()))) continue;
    if (talk(nx) || (nx.t === 'REL' && talk(toks[k + 2]))) toks[k] = W(t);
  }
  // "take a vector and add it", "a vector field": the article, not \vec{a}
  for (let k = 0; k + 1 < toks.length; k++) {
    const t = toks[k], nx = toks[k + 1];
    if (isLetter(t) && /^a$/.test(t.src || '') && nx.t === 'POST' && nx.v === 'vec' && (!toks[k - 1] || talk(toks[k - 1]) || toks[k - 1].t === 'REL') && talk(toks[k + 2])) { toks[k] = W(t); toks[k + 1] = W(nx); }
  }
  // "angle bracket x comma y angle bracket" -> \langle x, y \rangle
  for (let k = 0; k < toks.length; k++) {
    if (toks[k].t !== 'ANGLE') continue;
    let e = k + 1; while (toks[e] && !['ANGLE', 'REL', 'WORD', 'FILLER'].includes(toks[e].t)) e++;
    const commas = toks.slice(k + 1, e).filter(u => u.t === 'COMMA').length;
    if (!commas || e === k + 1) { toks[k] = W(toks[k]); continue; }
    const close = { t: 'RPAR', src: toks[e] && toks[e].t === 'ANGLE' ? toks[e].src : '', implied: true, angle: true };
    if (toks[e] && toks[e].t === 'ANGLE') toks[e] = close; else toks.splice(e, 0, close);
    toks[k] = { t: 'LPAR', v: '\\langle', src: toks[k].src };
    for (let q = k + 1; q < e; q++) if (toks[q].t === 'COMMA') toks[q] = { ...toks[q], vec: true };
    k = e;
  }
  // a list of components: "the vector f sub x comma f sub y", "the vector with components a and b",
  // and after "F equals", "r of t equals", "grad f equals" (a vector on the left)
  const itemEnd = (k) => { // end (exclusive) of a component starting at k
    let e = k; while (toks[e] && !['COMMA', 'AND', 'REL', 'WORD', 'FILLER', 'LPAR', 'RPAR', 'INT', 'BIGOP'].includes(toks[e].t)) e++;
    return e;
  };
  const compList = (k, andOk) => { // items separated by commas (and a final "and" when andOk)
    const items = []; let p = k;
    while (items.length < 4) {
      const e = itemEnd(p); if (e === p) return null;
      items.push([p, e]);
      if (toks[e] && toks[e].t === 'COMMA' && toks[e + 1] && !talk(toks[e + 1])) { p = e + 1; continue; }
      if (andOk && toks[e] && toks[e].t === 'AND' && toks[e + 1] && !talk(toks[e + 1])) { p = e + 1; continue; }
      break;
    }
    if (items.length < 2 || items.length > 3) return null;
    // a vector times dx dy: "negative f sub x, negative f sub y, 1 dx dy" keeps the differentials outside
    const last = items[items.length - 1];
    if (!toks.slice(items[0][0], items[0][1]).some(u => u.t === 'DIFF')) {
      let d = last[0]; while (d < last[1] && toks[d].t !== 'DIFF') d++;
      if (d > last[0]) last[1] = d;
    }
    return items;
  };
  const wrapList = (a, items) => {
    const end = items[items.length - 1][1];
    for (let q = items.length - 1; q >= 1; q--) { const sep = items[q][0] - 1; toks[sep] = { t: 'COMMA', src: toks[sep].src, vec: true }; }
    toks.splice(end, 0, { t: 'RPAR', src: '', implied: true, angle: true });
    toks.splice(a, 0, { t: 'LPAR', v: '\\langle', src: '', implied: true });
    // "the vector minus f sub x, minus f sub y, 1 dx dy": an area element after the vector
    if (toks[end + 2] && toks[end + 2].t === 'DIFF' && toks[end + 3] && toks[end + 3].t === 'DIFF') toks[end + 2] = { ...toks[end + 2], elem: true };
  };
  const vecLeft = (k) => { // tokens before "=" at k name a vector
    const p = toks[k - 1], pp = toks[k - 2];
    if (!p) return false;
    if (isLetter(p) && /^[fgrvnu]$/i.test(p.v) && (!pp || talk(pp) || (pp.t === 'PREFIX' && /nabla/.test(pp.v)))) return true;
    if (p.t === 'POST' && /hat|vec/.test(p.v) && isLetter(pp)) return true;
    if (p.t === 'PREFIX' && /^\\nabla $/.test(p.v) && /^del$/i.test((p.src || '').trim()) && (!pp || talk(pp))) return true;
    if (p.t === 'DIFF' && p.v === 'r') return true;
    if (p.t === 'RPAR' || isLetter(p)) { // r of t, r prime of t
      let q = k - 1; while (q >= 0 && q > k - 6 && toks[q].t !== 'OF') q--;
      return q > 0 && toks[q].t === 'OF' && ((isLetter(toks[q - 1]) && /^[rv]$/i.test(toks[q - 1].v)) || (toks[q - 1].t === 'POST' && /'/.test(toks[q - 1].v) && isLetter(toks[q - 2]) && /^[rv]$/i.test(toks[q - 2].v)));
    }
    return false;
  };
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    // "the vector 1 comma 2 comma 3": the numbers were read as a point
    if (((t.t === 'POST' && t.v === 'vec') || t.t === 'WORD') && /^vector$/i.test((t.src || '').trim()) && (!toks[k - 1] || talk(toks[k - 1]) || toks[k - 1].t === 'REL')
      && toks[k + 1] && toks[k + 1].t === 'VAR' && /^\(.*,.*\)$/.test(toks[k + 1].v) && /comma/i.test(toks[k + 1].src || '') && !(toks[k - 1] && /^(column|row)$/i.test((toks[k - 1].src || '').trim()))) {
      const from = toks[k - 1] && toks[k - 1].t === 'FILLER' && /^the$/i.test((toks[k - 1].src || '').trim()) ? k - 1 : k;
      toks.splice(from, k + 1 - from); toks[from] = { ...toks[from], v: '\\langle ' + toks[from].v.slice(1, -1) + ' \\rangle' }; k = from; continue;
    }
    // "the vector a comma b", "vector a comma b"
    if (((t.t === 'POST' && t.v === 'vec') || t.t === 'WORD') && /^vector$/i.test((t.src || '').trim()) && (!toks[k - 1] || talk(toks[k - 1]) || ['REL', 'PREFIX'].includes(toks[k - 1].t))) {
      let a = k + 1;
      if (toks[a] && toks[a].t === 'WORD' && /^with$/i.test(toks[a].src) && toks[a + 1] && /^(components|coordinates|entries)$/i.test(toks[a + 1].src || '')) a += 2;
      const items = compList(a, a > k + 1);
      if (items) {
        const from = toks[k - 1] && toks[k - 1].t === 'FILLER' && /^the$/i.test((toks[k - 1].src || '').trim()) ? k - 1 : k;
        // the words "the vector" go only when the vector is the right side of an equation
        const rel = toks[from - 1] && toks[from - 1].t === 'REL';
        if (rel && !(toks[from - 2] && !talk(toks[from - 2]))) { for (let q = from; q < a; q++) toks[q] = W(toks[q]); k = a; wrapList(a, items); continue; }
        toks.splice(from, a - from); const shift = a - from;
        items.forEach(it => { it[0] -= shift; it[1] -= shift; });
        wrapList(from, items); k = from; continue;
      }
    }
    // "F equals M comma N", "r prime of t equals negative sine t comma cosine t"
    if (t.t === 'REL' && t.v === '=' && !t.weak && vecLeft(k)) {
      const items = compList(k + 1, false);
      const end = items && items[items.length - 1][1];
      if (items && (!toks[end] || ['WORD', 'FILLER', 'COMMA'].includes(toks[end].t)) && !toks.slice(k + 1, end).some(u => u.t === 'OVER')) { wrapList(k + 1, items); continue; }
    }
  }
  // second partial derivatives: "f sub x x", "u sub y y" -> f_{xx}, u_{yy} (mixed "g sub x y" stays g_x y: too often a product)
  for (let k = 1; k + 2 < toks.length; k++) {
    const b = toks[k - 1], a1 = toks[k + 1], a2 = toks[k + 2], nx = toks[k + 3];
    if (toks[k].t === 'SUB' && isLetter(b) && isLetter(a1) && isLetter(a2) && /^[xyzt]$/.test(a1.v) && a2.v === a1.v
      && (!nx || ['OP', 'REL', 'COMMA', 'AND', 'WORD', 'FILLER', 'RPAR', 'OF'].includes(nx.t))) {
      toks.splice(k + 1, 2, { t: 'VAR', v: a1.v + a2.v, src: a1.src + ' ' + a2.src });
    }
  }
  // unit vectors i, j, k: "x i plus y j plus z k", "cosine t i plus sine t j" -> x\hat{i} + y\hat{j} + z\hat{k}
  const unitAt = [];
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    if (!(isLetter(t) && /^[ijk]$/.test(t.v))) continue;
    if (toks[k + 1] && toks[k + 1].t === 'POST' && toks[k + 1].v === 'hat') continue;
    const nx = toks[k + 1], pv = toks[k - 1];
    const endOk = !nx || ['OP', 'REL', 'COMMA', 'AND', 'WORD', 'FILLER', 'RPAR', 'OVER', 'DOTPROD'].includes(nx.t);
    const startOk = !pv || ['VAR', 'NUM', 'RPAR', 'POST', 'DIFF', 'OP', 'REL', 'SUB', 'FRAC', 'NEG', 'WORD', 'FILLER', 'COMMA', 'LPAR'].includes(pv.t);
    if (endOk && startOk && !(nx && nx.t === 'OP' && nx.v === '\\times' && false)) unitAt.push(k);
  }
  // vector context: a chain of two different unit vectors joined by plus/minus/cross/equals,
  // with only math between them ("x i plus y j"); "I make k shots" is talk
  const mathTok = (u) => !['WORD', 'FILLER', 'COMMA', 'AND', 'INT', 'BIGOP', 'LIM', 'ELLIPSIS'].includes(u.t) && !(u.t === 'REL' && u.weak);
  const chains = []; let cur = [];
  unitAt.forEach((k, n) => {
    const prev = cur[cur.length - 1];
    const between = prev === undefined ? null : toks.slice(prev + 1, k);
    if (prev !== undefined && between.every(mathTok) && between.some(u => (u.t === 'OP' && ['+', '-', '\\times'].includes(u.v)) || u.t === 'NEG' || u.t === 'REL') && between.length <= 12) cur.push(k);
    else { if (cur.length) chains.push(cur); cur = [k]; }
  });
  if (cur.length) chains.push(cur);
  const units = [];
  for (const ch of chains) {
    if (new Set(ch.map(k => toks[k].v)).size < 2) continue;
    if (ch.some(k => /^I$/.test(toks[k].src || '') && (talk(toks[k + 1]) && (!toks[k - 1] || talk(toks[k - 1]))))) continue;
    units.push(ch);
  }
  for (const ch of units.slice().reverse()) {
    const order = ch.map(k => toks[k].v).join('');
    const componentForm = /^i?j?k?$/.test(order);
    for (let n = ch.length - 1; n >= 0; n--) {
      const k = ch[n]; const t = toks[k];
      // written as the plain letter, like the reference transcripts ("z x i + z y j + x k"); after a
      // function's argument a thin space keeps "cos t i" from reading as cos(ti)
      const b = toks[k - 1] && toks[k - 1].t === 'SUB' && !toks[k - 1].src ? k - 2 : k - 1;
      const afterFunc = toks[b] && toks[b].t === 'VAR' && toks[b - 1] && toks[b - 1].t === 'FUNC';
      toks[k] = { t: 'VAR', v: (afterFunc ? '\\, ' : '') + t.v, src: t.src, unit: true, chainEnd: n === ch.length - 1, chainStart: n === 0, comp: componentForm };
    }
  }
  // drop the subscript the lexer guessed for "cosine t i"
  for (let k = toks.length - 1; k > 0; k--) if (toks[k].unit && toks[k - 1].t === 'SUB' && !toks[k - 1].src) toks.splice(k - 1, 1);
  if (units.length) {
    // "div of x i plus y j plus z k": the operator takes the whole vector
    for (let k = 0; k + 2 < toks.length; k++) {
      const ofIn = / of$/i.test((toks[k].src || '').trim());
      if (!(toks[k].t === 'PREFIX' && /cdot|times|div|curl/.test(toks[k].v) && (toks[k + 1].t === 'OF' || ofIn))) continue;
      const b = ofIn && toks[k + 1].t !== 'OF' ? k + 1 : k + 2;
      let e = b; while (toks[e] && !['REL', 'WORD', 'FILLER', 'COMMA', 'AND', 'INT', 'DIFF'].includes(toks[e].t)) e++;
      const span = toks.slice(b, e);
      if (span.some(u => u.unit) && span.some(u => (u.t === 'OP' && ['+', '-'].includes(u.v)))) {
        toks.splice(e, 0, { t: 'RPAR', src: '', implied: true }); toks.splice(b, 0, { t: 'LPAR', src: '', implied: true });
      }
    }
    // a component that is a sum gets parentheses: "R sub y minus Q sub z i" -> (R_y - Q_z)\hat{i}
    const us = []; toks.forEach((u, q) => { if (u.unit && u.comp) us.push(q); });
    for (let n = us.length - 1; n >= 0; n--) {
      const u = us[n];
      let s = !toks[u].chainStart ? us[n - 1] + 1 : u - 1;
      if (!toks[u].chainStart) { if (toks[s] && toks[s].t === 'OP' && ['+', '-'].includes(toks[s].v)) s++; }
      else { while (s >= 0 && !['REL', 'WORD', 'FILLER', 'COMMA', 'LPAR', 'OF', 'PREFIX'].includes(toks[s].t)) s--; s++; if (toks[s] && (toks[s].t === 'NEG' || (toks[s].t === 'OP' && toks[s].v === '-'))) s++; }
      const span = toks.slice(s, u);
      const inner = span.slice(1).some((x, q) => x.t === 'OP' && ['+', '-'].includes(x.v) && !['POW', 'OP', 'SUB'].includes(span[q].t));
      if (inner && span.every(x => !['REL', 'WORD', 'FILLER', 'INT', 'LPAR', 'RPAR', 'COMMA'].includes(x.t))) {
        toks.splice(u, 0, { t: 'RPAR', src: '', implied: true }); toks.splice(s, 0, { t: 'LPAR', src: '', implied: true });
      }
    }
  }
}

export { spokenToLatex, convert, lex, cleanText };
export default converter;
