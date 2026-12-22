// Physics quantities said aloud (19 Dec 2026, thread "Improve physics captions").
// Called from sciRewrite (grammar.js, R23) on the text before the lexer, with the same
// slot function: each rewritten quantity becomes one slot the grammar carries as a single
// symbol, and its LaTeX is put back afterwards.
//
//   "f net"  "w sub net"  "x center of mass"  "r equivalent"  "q enclosed"  -> F_{net} W_{net} x_{cm} R_{eq} Q_{enc}
//   "f k equals mu k n"  "a c equals"  "v x equals"  "phi b"  "k b t"         -> f_k = \mu_k N, a_c, v_x, \Phi_B, k_B T
//   "v 1 initial"  "v 1 x final"                                              -> v_{1i}, v_{1xf}
//   "d phi b d t"                                                             -> \frac{d\Phi_B}{dt}
//   "the emf"                                                                 -> \mathcal{E}
//
// Letters the board writes as capitals in these quantities (F_net, K_i, Q_H, T_C, I_enc, R_eq)
// are written that way here; capitals.js never lowers them.
// Case files: tools/stress/physics.json (gen-physics.mjs), board checks in physics-chemistry.json.

const GREEK_SUB = new Set(['mu', 'phi', 'theta', 'lambda', 'psi', 'omega', 'tau', 'sigma', 'rho', 'epsilon']);
const GREEK_TEX = (g, cap) => `\\${cap ? g[0].toUpperCase() + g.slice(1) : g}`;

// word subscripts: spoken words -> subscript text. Longest first.
const WORD_SUBS = [
  [['center', 'of', 'mass'], 'cm'], [['c', 'm'], 'cm'], [['cm'], 'cm'],
  [['net'], 'net'], [['average'], 'avg'], [['avg'], 'avg'], [['max'], 'max'], [['maximum'], 'max'], [['min'], 'min'], [['minimum'], 'min'],
  [['enclosed'], 'enc'], [['enc'], 'enc'], [['inside'], 'enc'],
  [['equivalent'], 'eq'], [['e', 'q'], 'eq'], [['eq'], 'eq'],
  [['initial'], 'i'], [['final'], 'f'],
  [['r', 'm', 's'], 'rms'], [['rms'], 'rms'],
  [['escape'], 'esc'], [['e', 's', 'c'], 'esc'], [['esc'], 'esc'],
  [['beat'], 'beat'], [['gravity'], 'g'], [['cold'], 'C'], [['hot'], 'H'],
  [['out'], 'out'], [['in'], 'in'],
];
// which letters take which word subscripts (others are left alone: "a net force", "x in the box")
const WORD_OK = (letter, sub) => {
  if (sub === 'in' || sub === 'out') return /^[wqpe]$/.test(letter);
  if (sub === 'C' || sub === 'H') return /^[tq]$/.test(letter);
  if (sub === 'eq') return /^[rclk]$/.test(letter);
  if (sub === 'cm') return /^[xyzvaip]$/.test(letter);
  if (sub === 'esc') return letter === 'v';
  if (sub === 'g') return letter === 'f';
  if (sub === 'beat') return letter === 'f';
  if (sub === 'enc') return /^[qi]$/.test(letter);
  if (sub === 'rms') return /^[vi]$/.test(letter);
  return true;
};
// letters written as capitals when they carry a physics subscript
const CAP = (letter, sub) => {
  if (letter === 'f') return !(sub === 'k' || (sub === 's' && FRICTION));
  if (/^[kuwqilbr]$/.test(letter)) return !(letter === 'k' && sub === 'b');
  if (letter === 't') return /^(c|h)$/i.test(sub);
  if (letter === 'c') return sub === 'eq' || /^\d$/.test(sub);
  if (letter === 'p') return /^(in|out)$/.test(sub);
  if (letter === 'e') return true;
  return false;
};
let FRICTION = false;

// single-letter subscripts: letter -> letters it takes
const LETTER_SUBS = {
  f: 'kscgnbdxyz', v: 'xyztif', a: 'xyzct', k: 'ifb', u: 'if', p: 'if', x: 'if', e: 'n', q: 'hc', t: 'ch', i: 'd',
};
const SUB_CAP = { f: 'nbd', q: 'hc', t: 'ch' };
const REL_NEXT = /^(equals|is|equal|=|plus|minus|over|times|divided|squared|cubed|\+|-|<|>|≤|≥)$/;
const MATHY = (w) => /^([a-z]|\d+(\.\d+)?|zqslot[a-z])$/.test(w) || GREEK_SUB.has(w) || /^(pi|naught|nought|sub|prime|squared|cubed|hat|bar|dot|vector)$/.test(w);

const GREEK_RE = 'alpha|beta|gamma|theta|lambda|mu|nu|rho|sigma|tau|phi|psi|omega|epsilon';
const SUM_OF = { forces: 'F', force: 'F', torques: '\\tau', torque: '\\tau', voltages: 'V', 'voltage drops': 'V', 'potential differences': 'V', currents: 'I', momenta: 'p', moments: '\\tau' };

// Phrases said in words that the grammar reads once they are respelled.
function physText(text, put) {
  let t = ` ${String(text).replace(/\s+/g, ' ').trim()} `;
  // "f, which is a vector," / "tau which is a vector" -> "f vector"; "vector f equals" -> "f vector equals"
  t = t.replace(new RegExp(`\\b([a-z]|${GREEK_RE})\\s*,?\\s+which is (?:a|also a) vector\\b\\s*,?`, 'gi'), '$1 vector ');
  t = t.replace(new RegExp(`\\bvector ((?![ijk] (?:plus|minus) (?:\\d+ )?[ijk]\\b)[a-z]|${GREEK_RE})\\b(?= (?:equals|is|plus|minus|times|cross|dot|over|and)\\b| *$)`, 'gi'), '$1 vector');
  // "the sum of the forces equals m a" -> \sum F = ma; "sigma f equals m a" -> \sum F
  t = t.replace(/\b(?:the )?(?:sum|summation) of (?:all )?(?:the )?(forces|force|torques|torque|voltages|voltage drops|potential differences|currents|momenta)\b(?: (?:on|around|in|acting on) (?:the )?(?:block|object|loop|system|body|mass|it|node|junction|circuit|that \w+))?/gi,
    (m, w) => ` ${put(`\\sum ${SUM_OF[w.toLowerCase()]}`)} `);
  t = t.replace(/(^ | (?:so|then|and|now|here|the|that|where) )sigma (f|tau|v)(?= (?:equals|is|=)\b)/gi, (m, pre, w) => `${pre}${put(`\\sum ${w.toLowerCase() === 'tau' ? '\\tau' : w.toUpperCase()}`)}`);
  // "in the negative j hat direction" -> "j hat" with the sign at the start of the expression
  t = t.replace(/\b(?:(?:is|are|pointing|points|point|acts|acting) )?in the (positive |plus |negative |minus )?([a-z]|theta|phi) hat direction\b/gi, (m, sign, l, off, str) => {
    const neg = /negative|minus/i.test(sign || '');
    return ` zqdir${neg ? 'neg' : 'pos'} times ${l} hat `;
  });
  if (/zqdir/.test(t)) {
    const w = t.trim().split(/\s+/);
    for (let i = 0; i < w.length; i++) {
      if (!/^zqdir/.test(w[i])) continue;
      const neg = w[i] === 'zqdirneg';
      if (neg) {
        // back to the start of the expression: the run of math words before the phrase
        let j = i - 1;
        while (j >= 0 && /^([a-z]|\d+|zqslot[a-z]|sub|times|squared|naught|prime|vector|bar|negative|minus)$/i.test(w[j]) && w[j + 1] !== 'times') j--;
        const at = j + 1;
        if (/^(negative|minus)$/i.test(w[at] || '')) { w.splice(at, 1); i--; } else { w.splice(at, 0, 'negative'); i++; }
      }
      w.splice(i, 1); i--;
    }
    t = ` ${w.join(' ')} `;
  }
  // "over r squared r hat": the unit vector multiplies the fraction
  t = t.replace(/\b(squared|cubed) (?=[a-z] hat\b)/gi, '$1 times ');
  // "e to the negative t over r c" -> e^{-t/RC} (a decay exponent keeps its fraction)
  t = t.replace(new RegExp(`\\be to the (negative|minus) ((?:[a-z]|${GREEK_RE})(?: (?:[a-z]|${GREEK_RE}))?) over ((?:\\d+ )?(?:[a-z]|${GREEK_RE})(?: (?:[a-z]|${GREEK_RE}))?)\\b(?! (?:squared|over|plus|minus|factorial|[a-z]\\b))`, 'gi'), (m, s, a, b) => {
    const g = (x) => x.split(' ').map((v) => (v.length > 1 && !/^\d/.test(v) ? `\\${v.toLowerCase()} ` : v)).join('').trim();
    let den = g(b);
    if (/^r c$/i.test(b)) den = 'RC';
    if (/^r l$|^l r$/i.test(b)) den = b.toUpperCase().replace(' ', '');
    return ` e to the ${put(`-${g(a)}/${den}`)} `;
  });
  // "delta lambda" is a change in lambda (\Delta\lambda); "little delta q" is \delta Q
  t = t.replace(new RegExp(`\\bdelta (${GREEK_RE})\\b`, 'gi'), (m, g) => ` ${put(`\\Delta\\${g.toLowerCase()}`)} `);
  t = t.replace(/\b(?:little|lowercase|small) delta ([qw])\b/gi, (m, l) => ` ${put(`\\delta ${l.toUpperCase()}`)} `);
  // "the commutator of x hat and p hat" -> [\hat{x}, \hat{p}]
  t = t.replace(/\b(?:the )?commutator of ([a-z])( hat)? (?:and|with|comma) ([a-z])( hat)?\b/gi, (m, a, ha, b, hb) => ` ${put(`[${ha ? `\\hat{${a.toLowerCase()}}` : a.toUpperCase()},${hb ? `\\hat{${b.toLowerCase()}}` : b.toUpperCase()}]`)} `);
  t = t.replace(/\b([a-z]) hat comma ([a-z]) hat commutator\b/gi, (m, a, b) => ` ${put(`[\\hat{${a.toLowerCase()}},\\hat{${b.toLowerCase()}}]`)} `);
  // "d p by d t" -> "d p d t" (the grammar reads that as dp/dt)
  t = t.replace(new RegExp(`\\bd ((?:[a-z]|${GREEK_RE})(?: (?:sub )?[a-z])?) by d ([a-z])\\b`, 'gi'), 'd $1 d $2');
  // "a 1 v 1 equals a 2 v 2": the area A_1, not the article
  t = t.replace(/(^ | (?:equals|is) )a ([12]) (?=v [12]\b)/gi, (m, pre, d) => `${pre}${put(`A_${d}`)} `);
  // "the derivative d omega z dt": the derivative is already written out
  t = t.replace(/\bderivative (?=d (?:[a-z]+ ){1,2}d ?t\b)/gi, '');
  return t.replace(/\s+/g, ' ').trim();
}

let CHEM_A = false, CHEM_FC = false;
export function physRewrite(text0, put, slots) {
  // "v1 x initial": a letter and its number written together
  const text = physText(String(text0).replace(/\b([a-zA-Z])(\d)\b(?= (?:sub )?[a-z] (?:initial|final|i|f)\b)/g, '$1 $2'), put);
  // components and centre-of-mass quantities said as one word: "vx final", "vy", "acm", "icm", "omega z"
  let ft = String(text)
    .replace(/\b([vp])([xyz]) (initial|final)\b/gi, (m, l, c, w) => put(`${l.toLowerCase()}_{${c.toLowerCase()}${w[0].toLowerCase()}}`))
    .replace(/\b([vp])([xyz])\b/gi, (m, l, c) => put(`${l.toLowerCase()}_${c.toLowerCase()}`))
    .replace(/\bfx equals m ax\b/gi, () => `${put('F_x')} equals m ${put('a_x')}`)
    .replace(/\b([vaixpk])cm\b/gi, (m, l) => put(`${l.toLowerCase() === 'i' ? 'I' : l.toLowerCase()}_{cm}`))
    .replace(/(?<!\b(?:sine|sin|cosine|cos|tangent|tan|of) )\b(omega|alpha|tau) ([xyz])\b(?! (?:equals|is|plus|minus|times|over|squared)\b)/gi, (m, g, c) => put(`\\${g.toLowerCase()}_${c.toLowerCase()}`))
    .replace(/(?<!\b(?:sine|sin|cosine|cos|tangent|tan|of) )\b(omega|alpha|tau) ([xyz])\b(?= (?:equals|is)\b)/gi, (m, g, c) => put(`\\${g.toLowerCase()}_${c.toLowerCase()}`));
  const tk = ft.trim().split(/\s+/);
  const lw = tk.map((w) => w.toLowerCase());
  FRICTION = /\b(friction|mu)\b/i.test(text);
  CHEM_A = /\ba (?:naught|zero|0)\b/i.test(text);
  CHEM_FC = /formal charge|\bequals v minus l\b/i.test(text);
  const out = [];
  let lhsSub = '';
  const subLatex = (letter, sub, greek) => {
    const cap = greek ? (letter === 'phi' && /^[eb]$/.test(sub)) : CAP(letter, sub);
    const base = greek ? GREEK_TEX(letter, cap) : (cap ? letter.toUpperCase() : letter);
    let s = sub;
    if (!greek && SUB_CAP[letter] && SUB_CAP[letter].includes(sub)) s = sub.toUpperCase();
    if (greek && letter === 'phi' && /^[eb]$/.test(sub)) s = sub.toUpperCase();
    if (letter === 'k' && sub === 'b') s = 'B';
    return `${base}_${s.length > 1 ? `{${s}}` : s}`;
  };
  const wordSubAt = (j) => {
    for (const [ws, sub] of WORD_SUBS) if (ws.every((w, k) => lw[j + k] === w)) return [sub, j + ws.length];
    return null;
  };
  for (let i = 0; i < tk.length; i++) {
    const w = lw[i], prev = lw[i - 1] || '', next = lw[i + 1] || '';
    // start of the formula: nothing mathy before, and not right after a relation or operator ("v equals a t")
    const atStart = i === 0 || (!MATHY(prev) && !/^(equals|is|equal|to|plus|minus|over|times|of|by|and|=|\+|-)$/.test(prev));
    // "the emf", "emf"
    if (w === 'emf') { out.push(put('\\mathcal{E}')); continue; }
    if (/^[a-z]$/.test(w) || GREEK_SUB.has(w)) {
      const greek = GREEK_SUB.has(w);
      // "v 1 initial", "v 1 x final", "v 2 f"
      const dsub = next === 'sub' && /^[0-9]$/.test(lw[i + 2] || '') ? 1 : 0;   // "v sub 1 x initial"
      if (!greek && /^[vpxmu]$/.test(w) && /^[0-9]$/.test(lw[i + 1 + dsub])) {
        let j = i + 2 + dsub, sub = lw[i + 1 + dsub], extra = '';
        if (/^[xyz]$/.test(lw[j] || '') && (wordSubAt(j + 1) || [])[0]?.match(/^[if]$/)) { extra = lw[j]; j++; }
        const ws = wordSubAt(j);
        const lt = /^[if]$/.test(lw[j] || '') && (!lw[j + 1] || REL_NEXT.test(lw[j + 1]) || /^(and|so|then)$/.test(lw[j + 1])) ? [lw[j], j + 1] : null;
        const hit = ws && /^[if]$/.test(ws[0]) ? ws : lt;
        if (hit) { out.push(put(`${w}_{${sub}${extra}${hit[0]}}`)); i = hit[1] - 1; continue; }
      }
      // word subscripts: "f net", "f sub net", "r equivalent", "x center of mass"
      {
        let j = i + 1; if (lw[j] === 'sub') j++;
        const ws = !greek && wordSubAt(j);
        if (ws && WORD_OK(w, ws[0]) && !/^(conditions?|values?|guess(es)?|data|answers?|points?|form|state|terms?|segment)$/.test(lw[ws[1]] || '') && !(w === 'a' && !REL_NEXT.test(lw[ws[1]] || '') && lw[ws[1]])
          && !((ws[0] === 'in' || ws[0] === 'out') && lw[ws[1]] && !REL_NEXT.test(lw[ws[1]]))) {
          out.push(put(subLatex(w, ws[0], false))); i = ws[1] - 1; continue;
        }
      }
      // single-letter subscripts
      const subs = greek ? ({ mu: 'ks', phi: 'eb', theta: 'cbir', lambda: 'n', psi: 'n', omega: 'n' })[w] : LETTER_SUBS[w];
      if (subs && /^[a-z]$/.test(next) && subs.includes(next)) {
        const after = lw[i + 2] || '';
        const lhs = atStart && /^(equals|is|=)$/.test(after);
        let ok = false;
        if (greek && w === 'mu') ok = true;                                   // mu k n, mu s
        else if (greek && w === 'phi') ok = !after || REL_NEXT.test(after) || after === 'd' || after === 'by' || prev === 'd'; // phi b, d phi b d t
        else if (greek) ok = (lhs && !/^(sine|sin|cosine|cos|tangent|tan|of)$/.test(prev)) || (/^(sine|sin|cosine|cos|tangent|tan)$/.test(prev) && (!after || /^(equals|=)$/.test(after)));
        else if (w === 'k' && next === 'b') ok = /^(t|ln|log|times|natural)$/.test(after);   // k b t, k b ln omega ("K b equals" is chemistry's base constant)
        else if (w === 'a' && next === 't' && CHEM_A) ok = false;                // [A]_t = [A]_0 e^{-kt}: concentration, not tangential acceleration
        else if (w === 'f' && next === 'c' && CHEM_FC) ok = false;               // formal charge FC = V - L - S/2
        else if ((w === 'q' || w === 't') && /^[hc]$/.test(next)) ok = (atStart || prev === 'over' || prev === 'minus') && (!after || REL_NEXT.test(after));
        else if (w === 'a' && /^[xyz]$/.test(next) && lhsSub === next) ok = prev === 'm' || atStart; // f x equals m a x
        else if (w === 'a' && /^[xyz]$/.test(next)) ok = false;                // "a x equals b" is A x = b
        else ok = lhs;
        if (ok) {
          if (lhs && /^[xyz]$/.test(next)) lhsSub = next;
          out.push(put(subLatex(w, next, greek))); i++; continue;
        }
      }
    }
    out.push(tk[i]);
  }
  let t = out.join(' ').replace(/\s+/g, ' ');
  // "d phi b d t", "d phi b by d t": a derivative of a slot
  t = t.replace(/\bd (zqslot([a-z])) (?:by )?d ?([a-z])\b/gi, (m, s, c, v) => {
    const k = c.charCodeAt(0) - 97;
    if (k < 0 || k >= slots.length) return m;
    slots[k] = `\\frac{d${slots[k]}}{d${v}}`;
    return s;
  });
  return t;
}
