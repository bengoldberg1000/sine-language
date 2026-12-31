// Chemistry as teachers say it -> the board's notation (part of grammar rule R23).
//
// Called from grammar.js sciRewrite() on the text before the lexer. Each piece of
// chemistry notation it recognizes becomes a slot (put(latex) returns a placeholder
// word the grammar carries as one symbol), so the grammar still does the algebra
// around it: "K a equals the concentration of H plus times the concentration of A
// minus over the concentration of H A" -> K_a = [H^+][A^-] / [HA].
//
// What it reads (cases: tools/stress/chemistry.json, chemistry-lectures.json):
//  - formulas and ions, spelled ("H 2 O", "S O 4 2 minus", "C a O H 2") or as
//    Chrome writes them ("H2O", "NaCl", "Fe3+", "pH", "Ka"); element names with a
//    charge ("iron 3 plus", "copper plus 2") or a state ("zinc solid"); isotopes
//    ("carbon 14"); states (s) (l) (g) (aq); reaction and equilibrium arrows
//  - concentrations [X], [X]_t, [X]_0, by formula or name ("the hydronium ion
//    concentration"), and fractions of them (K_c, K_a, Henderson-Hasselbalch)
//  - pH, pOH, pK_a, K_a, K_b, K_w, K_sp, K_c, K_p, Q; Delta G/H/S with naught,
//    formation, reaction, universe/system/surroundings; E naught, E cell
//  - kinetics: rate laws, d[A]/dt, t_{1/2}, E_a, k_{-1}, e^{-E_a/RT}
//  - letter case from chemistry context: R T, n F E, ln K / ln Q, T Delta S
//  - ICE-table fractions ("x squared over 0.10 minus x"), electron
//    configurations ("1 s 2 2 s 2 2 p 6"), d orbitals ("d x squared minus y squared")
// Plain chemistry talk ("sodium reacts with water") stays words.

const EL1 = new Set('H B C N O F P S K V Y I W U'.split(' '));
// two-letter elements read from spelled letters; Co, No, Hf, Sn, Cs, Nb etc. left out (C O is carbon monoxide)
const EL2 = new Set(['He', 'Li', 'Be', 'Ne', 'Na', 'Mg', 'Al', 'Si', 'Cl', 'Ar', 'Ca', 'Sc', 'Ti', 'Cr', 'Mn', 'Fe', 'Ni', 'Cu', 'Zn', 'Ga', 'Ge', 'As', 'Se', 'Br', 'Kr', 'Rb', 'Sr', 'Ag', 'Cd', 'Sn', 'Sb', 'Xe', 'Ba', 'Pt', 'Au', 'Hg', 'Pb', 'Bi', 'Rn', 'Ra', 'Co']);
// from spelled letters only these (common in intro chemistry, rarely letter pairs in physics)
const EL2_SPELLED = new Set(['Li', 'Na', 'Mg', 'Al', 'Cl', 'Ca', 'Cr', 'Mn', 'Fe', 'Ni', 'Cu', 'Zn', 'Br', 'Ag', 'Ba', 'Pb', 'Hg']);
// two-letter elements that are also physics letter pairs ("m g" weight): need a formula after them
const EL2_SHY = new Set(['Mg', 'Ni', 'Cr', 'Ba', 'Hg']);
const NAMES = {
  hydrogen: 'H', helium: 'He', lithium: 'Li', beryllium: 'Be', boron: 'B', carbon: 'C', nitrogen: 'N', oxygen: 'O', fluorine: 'F', neon: 'Ne',
  sodium: 'Na', magnesium: 'Mg', aluminum: 'Al', aluminium: 'Al', silicon: 'Si', phosphorus: 'P', sulfur: 'S', sulphur: 'S', chlorine: 'Cl', argon: 'Ar',
  potassium: 'K', calcium: 'Ca', chromium: 'Cr', manganese: 'Mn', iron: 'Fe', cobalt: 'Co', nickel: 'Ni', copper: 'Cu', zinc: 'Zn',
  bromine: 'Br', silver: 'Ag', tin: 'Sn', iodine: 'I', barium: 'Ba', platinum: 'Pt', gold: 'Au', mercury: 'Hg', lead: 'Pb', uranium: 'U', radium: 'Ra',
};
const ANION_NAMES = { chloride: 'Cl^-', bromide: 'Br^-', iodide: 'I^-', fluoride: 'F^-', oxide: 'O^{2-}', sulfide: 'S^{2-}' };
// species named in words, for concentrations ("the hydronium ion concentration")
const SPECIES_NAMES = { hydronium: 'H_3O^+', hydroxide: 'OH^-', hydrogen: 'H^+', proton: 'H^+', protons: 'H^+' };
const POLY = [['C', 'H', 3, 'C', 'O', 'O'], ['N', 'H', 4], ['N', 'O', 3], ['N', 'O', 2], ['S', 'O', 4], ['S', 'O', 3], ['P', 'O', 4], ['C', 'O', 3], ['Cl', 'O', 3], ['Cl', 'O', 4], ['Mn', 'O', 4], ['Cr', 'O', 4], ['O', 'H'], ['C', 'N']];
const NUMW = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', eleven: '11', twelve: '12', eighteen: '18' };
const ELEMENT_MOLECULES = new Set(['H2', 'O2', 'N2', 'Cl2', 'F2', 'Br2', 'I2', 'O3', 'P4', 'S8']);
const PAIRS = new Set(['HA', 'HB', 'HF', 'HI', 'CO', 'NO', 'KI', 'KF', 'HX', 'OH', 'CN', 'BH']);
const STATE = { solid: 's', liquid: 'l', gas: 'g', gaseous: 'g', aqueous: 'aq' };
const ARROW = /^(yields|yield|produces|produce|forms|form|gives|give|goes|go|going|decomposes|decompose|arrow|reacts)$/i;

const low = (x) => String(x || '').toLowerCase();
const isNum = (x) => /^\d+$/.test(x) || Object.prototype.hasOwnProperty.call(NUMW, low(x));
const numOf = (x) => (/^\d+$/.test(x) ? x : NUMW[low(x)]);
const SLOT = /^zqslot[a-z]$/;

// ---------- formulas ----------

// Parse letters/numbers spelled out as one species starting at tok[i].
// Returns { end, parts:[{el}|{n}], charge } or null.
function spelled(tok, i, { any = false, chem = true } = {}) {
  const parts = []; let j = i;
  while (j < tok.length) {
    const t = tok[j], n = tok[j + 1];
    if (/^[a-z]$/i.test(t) && n && /^[a-z]$/i.test(n)) {
      const two = t.toUpperCase() + n.toLowerCase();
      if (chem && EL2_SPELLED.has(two)) {
        // "M g" only with more formula after it ("M g C l 2", "M g 2 plus", "M g O")
        const after = tok[j + 2];
        if (!EL2_SHY.has(two) || (after && (/^[a-z]$/i.test(after) && (two !== 'Cr' || /^o$/i.test(after)) || isNum(after) || /^(plus|minus|solid|aqueous)$/i.test(after)))) {
          parts.push({ el: two }); j += 2; continue;
        }
      }
    }
    if (/^[a-z]$/i.test(t)) {
      const T = t.toUpperCase();
      const generic = /^[ABX]$/.test(T) && (any || (parts.length && parts[parts.length - 1].el === 'H'));
      if (EL1.has(T) || generic || (any && /^[A-Z]$/.test(T))) { parts.push({ el: T }); j++; continue; }
    }
    if (parts.length && isNum(t) && !/^(one)$/i.test(t)) { parts.push({ n: numOf(t) }); j++; continue; }
    break;
  }
  if (!parts.some((p) => p.el)) return null;
  let charge = '';
  const w = low(tok[j]);
  if (w === 'plus' || w === 'minus' || w === 'negative' || w === 'positive') {
    const after = low(tok[j + 1]);
    const addition = after && (isNum(after) && !(['plus', 'minus'].includes(low(tok[j + 2])) || !tok[j + 2])) || (/^[a-z]$/.test(after) && after !== 'a') || [...EL2].some((e) => low(e) === after) || NAMES[after] || after === 'water';
    const pm = w === 'plus' && (after === 'minus' || after === 'or');
    const single = parts.filter((p) => p.el).length === 1;
    // one letter with a charge: only the common ions (H+, F-, I-, K+, O 2-, S 2-, N 3-); "v plus" is algebra
    if (!any && single && parts.length === 1 && parts[0].el.length === 1 && !/^[HFIK]$/.test(parts[0].el) && !(/^[ONS]$/.test(parts[0].el) && /^[23]$/.test(numOf(after) || ''))) return { end: j, parts, charge: '' };
    if (single && parts.length === 2 && parts[0].el && parts[0].el.length === 1 && !/^[HFIKONSCAB]$/.test(parts[0].el)) return { end: j, parts, charge: '' };
    // "C a plus 2" / "lithium plus 1": the size after the sign (one element only)
    if (!pm && single && /^[23]$/.test(after) && (w === 'plus' || w === 'minus') && !/^(over|times)$/.test(low(tok[j + 2]))
        && (!tok[j + 2] || /^(plus|minus|and|or|ions?|is|has|would|goes|to|yields|gives|solid|aqueous|in|over|times|zqslot[a-z])$/.test(low(tok[j + 2])) || ARROW.test(tok[j + 2]))) {
      charge = `${after === '1' ? '' : after}${w === 'plus' ? '+' : '-'}`; j += 2;
    } else if (!pm && (!addition || after === 'plus' || after === 'minus' || after === 'and' || after === 'or')) {
      // "S O 4 2 minus" (two numbers) and "F e 3 plus" (one element) end in the charge size
      const last = parts[parts.length - 1], prev = parts[parts.length - 2];
      const mag = last.n && (prev.n || single) ? parts.pop().n : '';
      charge = `${mag === '1' ? '' : mag}${w === 'plus' || w === 'positive' ? '+' : '-'}`; j++;
    }
  }
  return { end: j, parts, charge };
}

// Polyatomic groups with a count: Ca(OH)_2, (NH_4)_2SO_4, Ca(NO_3)_2.
function groupParts(parts) {
  const out = [];
  for (let k = 0; k < parts.length; k++) {
    const p = parts[k];
    // two numbers in a row: the first closes a polyatomic group, the second counts it
    if (p.n && parts[k + 1] && parts[k + 1].n) {
      for (const g of POLY) {
        const L = g.length; const seg = out.slice(-L + 1);
        const want = g.slice(0, -1);
        if (typeof g[L - 1] === 'number' && String(g[L - 1]) === p.n && seg.length === want.length && seg.every((q, z) => q.el === want[z])) {
          out.splice(out.length - want.length, want.length, { group: [...want.map((e) => ({ el: e })), { n: p.n }], n: parts[k + 1].n });
          k++; break;
        }
      }
      if (out[out.length - 1] && out[out.length - 1].group) continue;
    }
    // metal + O H + count: Ca(OH)_2, Fe(OH)_3
    if (p.n && out.length >= 3 && out[out.length - 1].el === 'H' && out[out.length - 2].el === 'O' && out[out.length - 3].el && out[out.length - 3].el !== 'O' && out[out.length - 3].el !== 'H' && /^[23]$/.test(p.n) && out.length === 3) {
      out.splice(out.length - 2, 2, { group: [{ el: 'O' }, { el: 'H' }], n: p.n }); continue;
    }
    out.push(p);
  }
  return out;
}

function speciesLatex(s) {
  const one = (p) => (p.el ? p.el : p.group ? `(${p.group.map(one).join('')})_${p.n.length > 1 ? `{${p.n}}` : p.n}` : (p.n.length > 1 ? `_{${p.n}}` : `_${p.n}`));
  const body = groupParts(s.parts).map(one).join('').replace(/_(\d)(?=[A-Z(]|$)/g, '_$1');
  const ch = s.charge;
  return body + (ch ? (ch.length > 1 ? `^{${ch}}` : `^${ch}`) : '');
}

// Chrome-written formula: "H2O", "NaCl", "C6H12O6", "Fe3+", "(NH4)2SO4", "Ca(OH)2".
function fusedFormula(w0, chem) {
  let w = w0;
  // the first word of a line can come lowercased ("h2SO4"), lone letters too ("h+")
  if (/^\d*[a-z\d]+$/.test(w) && /[a-z]\d/.test(w) && (w.match(/[a-z]/g) || []).length >= 2) w = w.toUpperCase();
  else if (/^\d*[a-z]/.test(w) && /\d/.test(w) && /[A-Z\d+-]/.test(w.replace(/^\d+/, '').slice(1))) {
    // a lowercase letter is a symbol of its own unless it ends a two-letter element ("Na", "Cl")
    w = w.replace(/[a-z]/g, (c, k) => (k > 0 && /[A-Z]/.test(w[k - 1]) && EL2.has(w[k - 1] + c) ? c : c.toUpperCase()));
  }
  if (/^[a-z][+-]$/.test(w)) w = w.toUpperCase();
  const m = /^(\d*)((?:\(?[A-Z][a-z]?\d*\)?\d*)+)(\d?[+-])?$/.exec(w);
  if (!m) return null;
  const [, coef, body, chg] = m;
  const els = body.match(/[A-Z][a-z]?/g) || [];
  if (!els.every((e) => EL1.has(e) || EL2.has(e))) return null;
  const hasDigit = /\d/.test(body), mixed = /[a-z]/.test(body);
  if (!hasDigit && !chg && !(mixed && els.length >= 2) && !(chem && els.length >= 2 && !/^(OK|US|IT|IS|AS|IN|ON|NO|SO|BY|IF|OF|OH|HI|PS|PC|TV|CPU|GPS|USB|ICU|CPR|BS)$/.test(body))) return null;
  if (/^[A-Z]\d+$/.test(body) && !chg && !chem) return null; // "P1", "V2": physics/gas-law names
  let latex = body.replace(/\)(\d+)/g, (x, n) => `)_${n.length > 1 ? `{${n}}` : n}`).replace(/([A-Za-z])(\d+)/g, (x, l, n) => `${l}_${n.length > 1 ? `{${n}}` : n}`);
  if (chg) {
    let mag = chg.slice(0, -1), sign = chg.slice(-1);
    // "Fe3+": one element, the digit is the charge size; "H3O+", "NH4+": a count
    if (!mag && els.length === 1 && /_\d$/.test(latex) && !/\)/.test(latex)) { mag = latex.slice(-1); latex = latex.slice(0, -2); }
    latex += mag && mag !== '1' ? `^{${mag}${sign}}` : `^${sign}`;
  }
  return { coef, latex };
}
// lowercase fused formula (the first word of a line comes lowercased): only well-known ones
const KNOWN_LOWER = new Set(['h2o', 'co2', 'o2', 'h2', 'n2', 'nh3', 'ch4', 'hcl', 'naoh', 'nacl', 'h2so4', 'hno3', 'c6h12o6', 'h2o2', 'so2', 'no2', 'n2o4', 'caco3', 'kcl', 'h3o', 'nh4']);

// ---------- context ----------

function contextOf(t) {
  const has = (re) => re.test(t);
  const kin = has(/\b(rate|rates|half life|t (one|a|sub one) half|activation|arrhenius|first order|second order|zero order|rate constant|k t|half-life)\b/i) || has(/\be (sub )?a (over|divided by) r\b/i) || has(/\b[a-z] (naught|nought|sub 0|0|t)\b.*\bk t\b/i);
  const thermo = has(/\bdelta [ghsue] (naught|nought|not|knot|standard|of formation|f|sub f|reaction|rxn|universe|univ|system|sys|surroundings|surr)\b|\b(enthalpy|entropy|gibbs|free energy|internal energy|spontaneous|heat|reaction|equilibrium constant)\b|\b(n f e|q minus w|q plus w|q rev|q reversible|p delta v|t delta s)\b/i) || has(/\br t (l n|ln|natural log|log)\b/i)
    || (t.match(/\bdelta [ghseu]\b/gi) || []).length >= 2;
  const echem = has(/\b(e (naught|nought|not|knot)|e cell|cell|cathode|anode|faraday|n f|nernst|volts?|electrons?|reduction|oxidation)\b/i);
  return { kin, thermo, echem };
}

// ---------- main ----------

export function chemRewrite(text, put, { thermoGate } = {}) {
  let t = ` ${text} `;
  const lat = new Map(); // slot word -> its LaTeX
  const put0 = put;
  put = (latex) => { const s = put0(latex); lat.set(s.trim(), latex); return s; };
  const L = (s) => lat.get(s) || s;
  const sp = new Set(); // slots that are species (for arrows, states, brackets)
  const putSp = (latex) => { const s = put(latex); sp.add(s.trim()); return s; };

  // Chrome's spellings of chemistry words
  // reverse rate constant "k 1 over k minus 1" before "k minus" can read as a potassium ion
  t = t.replace(/\blittle k\b/gi, 'k');
  if (/\bk (?:sub )?(1|one|2|two)\b/i.test(t) || /\bk minus (?:1|one) times (?:the |this )?concentration\b/i.test(t)) t = t.replace(/\bk (?:sub )?minus (1|one)\b(?= (?:times|over|plus|and|equals|is)\b| *$)/gi, () => ` ${put('k_{-1}')} `);
  // "delta G of a reaction", "the change in enthalpy"
  t = t.replace(/\b(delta [ghs]) of (?:a|the) reaction\b/gi, '$1').replace(/\b(?:the )?change in (enthalpy|entropy|gibbs free energy|free energy)\b(?! delta [ghs]\b)/gi, (m, w) => `delta ${/enthalpy/i.test(w) ? 'h' : /entropy/i.test(w) ? 's' : 'g'}`);
  // "delta energy" is Delta E; "the wave function squared" is psi squared
  t = t.replace(/\b(?:the )?(?:delta|change in) energy\b/gi, () => ` ${put('\\Delta E')} `).replace(/\b(?:the )?wave ?function squared\b/gi, 'psi squared');
  // percent yield equals actual over theoretical times 100
  t = t.replace(/\bpercent yield (equals|is equal to|is) (?:the )?actual(?: yield)? (?:over|divided by) (?:the )?theoretical(?: yield)?\b/gi, (m, e) => ` ${put('\\%\\text{ yield}')} equals ${put('\\frac{actual}{theoretical}')} `);
  t = t.replace(/\b(pH|PH|Ph)\b/g, ' p h ').replace(/\bpOH\b/gi, ' p o h ').replace(/\bp[Kk]([abw])\b/g, ' p k $1 ')
    .replace(/\bK(a|b|w|c|p|sp|eq)\b/g, ' K $1 ').replace(/\bk(a|b|w|sp)\b(?= *(=|equals|is|times|$))/g, ' K $1 ').replace(/\bK s p\b/gi, ' K sp ').replace(/\bk sub (sp|eq)\b/gi, ' K $1 ')
    .replace(/\bwith an? (\d|one|two|three) (plus|minus|positive|negative) charge\b/gi, '$1 $2').replace(/\bwith an? (plus|minus|positive|negative) (\d|one|two|three) charge\b/gi, '$2 $1')
    .replace(/Δ\s*/g, ' delta ').replace(/[→⟶]/g, ' yields ').replace(/[⇌⇄↔]/g, ' equilibrium arrow ').replace(/\b(naught|nought|knot)\b/gi, 'naught')
    .replace(/\[([A-Za-z0-9+\-]+)\]/g, ' the concentration of $1 ');
  // "p H equals minus log of H plus": the log in a pH or pOH is always of a concentration, said or not (30 Dec, iPhone run)
  t = t.replace(/\b(p (?:o )?h +(?:equals|is equal to|is|=) +(?:minus|negative) +(?:the )?log(?: base (?:10|ten))? +(?:of )?)(?!the concentration)(h plus|h 3 o plus|hydronium|o h minus|hydroxide)(?! +concentration)(?= *$| +(?:and|so|which|where|,|\.))/gi, '$1the concentration of $2');
  const raw0 = t;

  const strong = /\b(concentration|aqueous|molar|molarity|ions?|hydronium|hydroxide|equilibrium|yields|produces|reacts to form|decomposes (?:into|to)|precipitate|acid|base|buffer|titration|redox|cathode|anode|oxidation|reduction|electrons?|moles?)\b/i.test(t)
    || /\b(p h|p o h|p k [abw]|K (sp|eq))\b/i.test(t) || /\bK (a|b|w|c|p)\b(?= (?:equals|is|times|over)\b| =)/i.test(t);
  const fusedAny = t.split(/\s+/).some((w) => { const f = fusedFormula(w.replace(/[.,;:!?]+$/, ''), false); return f && (/\d|[+-]$/.test(w) || /[a-z]/.test(w)); });

  // fused formulas first ("H2O", "Fe3+", "6H2O"), with "SO4 2-" charge pieces
  {
    const tk = t.trim().split(/\s+/), o = [];
    for (let i = 0; i < tk.length; i++) {
      const w = tk[i].replace(/[.,;:!?]+$/, '');
      let f = fusedFormula(w, strong || fusedAny);
      if (!f && KNOWN_LOWER.has(w) && (strong || fusedAny || !/^[a-z]\d$/.test(w))) f = fusedFormula(w.toUpperCase().replace(/CL/g, 'Cl').replace(/NA/g, 'Na').replace(/^H3O$/, 'H3O'), true);
      if (f && /^[A-Z]$/.test(f.latex)) f = null;
      if (f) {
        let latex = f.latex;
        const nx = tk[i + 1] || '';
        const nx2 = tk[i + 2] || '';
        if (/^\d?[+-]$/.test(nx) && !/\^/.test(latex) && (nx.length > 1 || !nx2 || /^[+\-→]$|^(yields|and|aqueous|plus|minus|is|in|equilibrium|arrow|concentration)$/i.test(nx2))) { latex += nx.length > 1 ? `^{${nx}}` : `^${nx}`; i++; }
        if (f.coef) o.push(f.coef);
        o.push(putSp(latex)); continue;
      }
      o.push(tk[i]);
    }
    t = ` ${o.join(' ').replace(/\s+/g, ' ')} `;
  }

  // electron configurations: "1 s 2 2 s 2 2 p 6", "1 s squared 2 s squared 2 p 4"
  t = t.replace(/(?:\b(?:[1-7]|one|two|three|four|five|six|seven) [spdf] (?:\d{1,2}|squared|one|two|three|four|five|six|ten)\b ?){2,}/gi, (m) => {
    const g = [...m.matchAll(/([1-7]|one|two|three|four|five|six|seven) ([spdf]) (\d{1,2}|squared|one|two|three|four|five|six|ten)/gi)].map(([, n, l, e]) => `${numOf(n) || n}${l.toLowerCase()}^{${e === 'squared' ? 2 : numOf(e) || e}}`);
    return ` ${put(g.join(''))} `;
  });
  t = t.replace(/\b(?:(neon|argon|helium|krypton|xenon) core|(n e|a r|h e) in brackets) ([1-7]) ([spdf]) (\d{1,2})\b/gi, (m, nm, sp2, n, l, e) => {
    const core = nm ? { neon: 'Ne', argon: 'Ar', helium: 'He', krypton: 'Kr', xenon: 'Xe' }[low(nm)] : sp2.replace(/ /, '').replace(/^(.)(.)$/, (x, a, b) => a.toUpperCase() + b.toLowerCase());
    return ` ${put(`[${core}]${n}${l.toLowerCase()}^{${e}}`)} `;
  });
  // d orbitals
  t = t.replace(/\bd x squared minus y squared\b/gi, () => ` ${put('d_{x^2-y^2}')} `);
  if (/\bd_\{x\^2/.test(raw0) || /\b(orbitals?|degenerate|d_\{x)/i.test(t) || /zqslot/.test(t)) {
    t = t.replace(/\bd z squared\b/gi, () => ` ${put('d_{z^2}')} `);
  }
  // crystal field splitting
  t = t.replace(/\b(?:delta o|delta octahedral|delta sub o|(?:the )?octahedral crystal field splitting energy)\b/gi, () => ` ${put('\\Delta_o')} `);

  // pH family and equilibrium constants
  const kpCtx = /\bK ?p\b|partial pressure/i.test(t);
  t = t.replace(/\bp ?o ?h\b/gi, () => put('pOH')).replace(kpCtx ? /\bp ?h\b(?! (\d|two|three)\b)/gi : /\bp ?h\b/gi, () => put('pH'));
  t = t.replace(/\bp ?k ?(a|b|w)\b/gi, (m, s) => put(`pK_${s.toLowerCase()}`));
  t = t.replace(/\bK (sp|eq)\b/gi, (m, s) => ` ${put(`K_{${s.toLowerCase()}}`)} `);
  t = t.replace(/\bK (w)\b/gi, (m, s) => ` capital K sub ${s.toLowerCase()} `);
  if (!/\bchoose\b/i.test(t)) t = t.replace(/\bK (a|b|c|p)\b(?= (?:equals|is|times|over|plus|minus|of|value|values|and|for)\b| =| *$)/gi, (m, s) => ` capital K sub ${s.toLowerCase()} `);

  const ctx = contextOf(t);
  if ([...lat.values()].includes('k_{-1}')) ctx.kin = true;
  const thermo = thermoGate || ctx.thermo;
  const gasCtx = /\b(p total|partial pressures?|mole fraction|total pressure|dalton)\b/i.test(t);
  // "E not" (Chrome's spelling of E naught) next to math
  t = t.replace(/\be not\b(?= (minus|plus|equals|is|cell|of|for|over|times)\b| *$)/gi, 'e naught').replace(/(\b(equals|minus|plus|is) )e not\b/gi, '$1e naught');
  // "delta g will be less than 0"
  t = t.replace(/\b(?:will be|is going to be|would be|has to be|must be) (less|greater) than\b/gi, 'is $1 than');
  t = t.replace(/\b(?:is|will be|is going to be|would be) (?:a |much |a lot )?(bigger|larger|greater|smaller) (?:number |value )?than\b(?= (?:\d|[a-z]\b|zqslot|negative|minus|zero|one\b|capital))/gi, (m, w) => `is ${/smaller/i.test(w) ? 'less' : 'greater'} than`);
  t = t.replace(/\b(going to|goes to|yields|forms|gives) (?:an |the )intermediate(?:,)? (?=[a-z] )/gi, '$1 ');
  // "at p H 7", "a p H of 4.5": a pH value is pH = 7
  t = t.replace(/\s+/g, ' ').replace(/(?:\b(?:a|the) )?(zqslot[a-z]) (?:of )?(\d+(?:\.\d+)?|\d+ point \d+)(?= *$| (?:solution|buffer|and|so|or|then|which|at|in)\b)/g, (m, a, n) => (/^p(H|OH)$/.test(L(a)) ? ` ${a} equals ${n}` : m));
  // partial charges: "a delta plus on our hydrogen"
  t = t.replace(/\b(a|the) delta (plus|minus|positive|negative)\b(?! (\d|[a-z]|one|two)\b)/gi, (m, a, s2) => `${a} ${put(`\\delta^${/plus|positive/i.test(s2) ? '+' : '-'}`)} `);
  // atoms (Bohr / Rydberg): R_H, Z_eff, n_i, n_f, Planck's constant in a formula
  if (/\b(rydberg|r h|r sub h|z effective|z eff|planck['\u2019]?s constant|binding energy|ionization energy)\b/i.test(t)) {
    t = t.replace(/\b(?:the )?rydberg constant\b|\br (?:sub )?h\b(?= (over|times|all|divided|and)\b)/gi, () => ` ${put('R_H')} `);
    t = t.replace(/\bz (?:effective|eff)\b/gi, () => ` ${put('Z_{eff}')} `).replace(/\bz (?=squared\b)/gi, ' capital Z ');
    t = t.replace(/\bn (initial|final|i|f)\b(?= squared\b)/gi, (m, w) => ` ${put(`n_${w[0].toLowerCase()}`)} `);
    t = t.replace(/\b(over|times|divided by|by) planck['\u2019]?s constant\b/gi, '$1 h');
    // "times 1 over n final squared minus 1 over n initial squared": the bracket multiplies
    t = t.replace(/\s+/g, ' ').replace(/\btimes (?:the quantity )?1 over (zqslot[a-z]|\d) squared minus 1 over (zqslot[a-z]|\d) squared\b/gi, (m, a, b) => ` times ${put(`\\left(\\frac{1}{${L(a)}^2}-\\frac{1}{${L(b)}^2}\\right)`)} `);
  }
  t = t.replace(/\b(h c|h times c) (over|divided by) (?:the )?wavelength\b/gi, '$1 $2 lambda');
  // kinetics: rate, half life, [A]_t, [A]_0, Delta[A]
  if (ctx.kin || /\brate\b/i.test(t)) {
    t = t.replace(/^ *(?:so |and |then )?(?:the )?rate(?: law)? (?:equals|is equal to|is|would be|will be|would equal|will equal)(?: then)?(?: (?:the )?rate (?:equals|is))?(?= (?:k|minus|negative|1|one|the|d)\b)/i, () => ` ${put('\\text{rate}')} equals `);
    t = t.replace(/\bt (?:sub )?(?:one half|a half|1 half|half)\b/gi, () => ` ${put('t_{1/2}')} `);
    t = t.replace(/^ *(?:so |and )?(?:the )?half(?:-| )life (?:(?:for|of) (?:a |the )?(?:first|second|zero|zeroth)[- ]order (?:process|reaction) )?(?:t (?:sub )?one half )?(?:equals|is equal to|is)(?= (?:\d|l n|ln|the natural|1|one)\b)/i, () => ` ${put('t_{1/2}')} equals `);
    // "rate equals k A to the m B to the n": letters after k in a rate law are concentrations
    t = t.replace(/\s+/g, ' ').replace(/(\\text\{rate\}|zqslot[a-z]) equals k((?: (?:sub )?(?:\d|one|two))?)((?: [a-d](?: to the (?:[a-z]|\d+|first|second)(?: power)?)?){1,3})(?= *$| (?:where|plus|minus|and|so)\b)/i, (m, r, sub, rest) => {
      if (!/^zqslot/.test(r) || !/\\text\{rate\}/.test(L(r))) return m;
      const parts = [...rest.matchAll(/([a-d])(?: to the ([a-z]|\d+|first|second)(?: power)?)?/gi)].map(([, x, p]) => `[${x.toUpperCase()}]${p ? `^${p === 'first' ? 1 : p === 'second' ? 2 : p}` : ''}`);
      const k = sub.trim() ? `k_${numOf(sub.trim().replace(/^sub /, '')) || sub.trim().replace(/^sub /, '')}` : 'k';
      return `${r} equals ${put(k + parts.join(''))} `;
    });
    // the original concentration / number of nuclei / activity in first- and second-order laws
    t = t.replace(/\b(?:the )?(?:original|initial) concentration(?: of (?:the )?(?:material|reactant|a))?\b/gi, () => ` ${put('[A]_0')} `);
    t = t.replace(/\s+/g, ' ').replace(/\b1 over k times (zqslot[a-z])\b/gi, (m, a) => (L(a) === '[A]_0' ? ` ${put('\\frac{1}{k[A]_0}')} ` : m));
    // "minus parentheses 1 over [A]_t minus 1 over [A]_0 equals minus k t": the bracket closes before equals
    t = t.replace(/\b(minus|negative) (?:parentheses|parenthesis|open paren|bracket) ((?:(?!equals|is equal to)\S+ ){2,20}?)(equals|is equal to)\b/i, (m, sg, body, eq) => `${sg} open paren ${body}close paren ${eq}`);
    t = t.replace(/\b(?:our |the )?(?:rate|decay) constant (?=times\b)/gi, 'k ');
    t = t.replace(/\b(?:the |our )?(?:original|initial) number of nuclei\b/gi, () => ` ${put('N_0')} `).replace(/\b(times|by) (?:the |our )?number of nuclei\b/gi, (m, w) => `${w} ${put('N')} `);
    t = t.replace(/^ *(?:so |and )?(?:the |our )?original activity (?=(?:is going to be equal to|is equal to|equals|is)\b)/i, () => ` ${put('A_0')} `);
    // "k 1 times n o squared", "k 2 times o 2", "k minus 1 times n 2 o 2": spelled species after a rate constant
    t = t.replace(/\s+/g, ' ').replace(/\b(k (?:sub )?(?:\d|one|two)|zqslot[a-z]) times ((?:[a-z] (?:[2-6] )?){1,5})(?=squared\b|over\b|times\b|plus\b|minus\b|and\b|is\b|$)/gi, (m, k, sp0) => {
      if (/^zqslot/.test(k) && L(k) !== 'k_{-1}') return m;
      const w = sp0.trim().split(' ');
      let f = '', ok = true;
      for (let j = 0; j < w.length; j++) {
        if (/^\d$/.test(w[j])) { f += `_${w[j]}`; continue; }
        const two = w[j].toUpperCase() + (w[j + 1] || '').toLowerCase();
        if (/^[a-z]$/.test(w[j + 1] || '') && EL2_SPELLED.has(two)) { f += two; j++; continue; }
        if (!EL1.has(w[j].toUpperCase())) { ok = false; break; }
        f += w[j].toUpperCase();
      }
      if (!ok || w.length < 1 || (w.length === 1 && !/^[o]$/i.test(w[0]))) return m;
      return `${k} times ${putSp(`[${f}]`)} `;
    });
    if (/\be to the (?:minus|negative) k t\b/i.test(t)) {
      t = t.replace(/\b(?:the )?(?:original|initial) (number of (?:nuclei|atoms)|activity)\b/gi, (m, w) => ` ${put(/activity/i.test(w) ? 'A_0' : 'N_0')} `);
      t = t.replace(/^ *(?:so |and )?(?:the )?(number of (?:nuclei|atoms)|activity)(?: at (?:some |any )?time(?: t)?)? (?:equals?|is equal to|is) /i, (m, w) => ` ${put(/activity/i.test(w) ? 'A' : 'N')} equals `);
    }
    if (/\bk t\b|\bk times t\b|\bnaught\b/i.test(t) && !/\bconcentration\b/i.test(t)) {
      t = t.replace(/\ba (?:sub )?(t|naught|nought|0|zero)\b/gi, (m, w) => ` ${put(`[A]_${w === 't' ? 't' : '0'}`)} `);
    }
  }
  t = t.replace(/\ba (naught|nought) concentration\b/gi, () => ` ${put('[A]_0')} `);
  // the change in X over the change in time; delta of [X]
  t = t.replace(/\b(?:the )?change in time\b/gi, ' delta t ');
  // partial pressures: "P N H 3", "the partial pressure of N 2", "P total", "P A" with mole fractions
  t = t.replace(/\b(?:the )?partial pressure of (?:the )?/gi, ' zqpp ');
  if (gasCtx || /\bK p\b/i.test(t)) {
    t = t.replace(/\bp total\b/gi, () => ` ${put('P_{total}')} `).replace(/\bx total\b/gi, () => ` ${put('X_{total}')} `);
    t = t.replace(/\b([px]) (?:sub )?([ab])\b(?! (?:plus|minus) (?:\d|one|two)\b)/gi, (m, l, a) => ` ${put(`${l.toUpperCase()}_${a.toUpperCase()}`)} `);
  }
  // ICE tables: "x squared over 0.10 minus x" -> x^2/(0.10 - x); "over 1 minus 2 x squared" -> (1-2x)^2
  t = t.replace(/\b(over|divided by) (?:the quantity )?(\d*\.\d+|\d+) (minus|plus) (\d+ )?x( squared)?\b(?! (?:times|over|plus|minus|squared)\b)/gi, (m, o, n, pm, c, sq) => {
    if (!/\./.test(n) && !/\b(K|concentration|equilibrium|ice|partial pressure|products?|reactants?)\b/i.test(t)) return m;
    const d = `${n}${pm === 'minus' ? '-' : '+'}${c ? c.trim() : ''}x`;
    return ` ${o} ${put(sq ? `(${d})^2` : d)} `;
  });
  t = t.replace(/\bx times (?:the quantity )?(\d*\.\d+|\d+) (plus|minus) x (over|divided by)\b/gi, (m, n, pm, o) => ` ${put(`x(${n}${pm === 'plus' ? '+' : '-'}x)`)} ${o} `);
  t = t.replace(/\b(\d*\.\d+) (plus|minus) x x (over|divided by)\b/gi, (m, n, pm, o) => ` ${put(`(${n}${pm === 'plus' ? '+' : '-'}x)x`)} ${o} `);
  // q rev, q p
  if (thermo) t = t.replace(/\bq (rev|reversible)\b/gi, () => ` ${put('q_{rev}')} `).replace(/\bq (?:sub )?p\b(?! \w+ )/gi, () => ` ${put('q_p')} `);
  // moles of electrons / Faraday's constant in a formula
  if (ctx.echem) t = t.replace(/\b(?:the )?(?:number of )?moles of electrons (?=equals|is equal to|times)/gi, ' n ');
  // acid and base in a buffer ratio: [base]/[acid]
  t = t.replace(/\b(?:(?:the|a|an) )?(?:concentration of )?(?:the |your |our )?(conjugate base|base|acid) (over|divided by) (?:the )?(?:concentration of )?(?:the |your |our )?(conjugate base|base|acid)\b/gi, (m, a, o, b) => {
    if (!/\b(log|p h|p k a|zqslot)/i.test(t) || low(a) === low(b)) return m;
    const w = (x) => `[\\text{${/base/i.test(x) ? 'base' : 'acid'}}]`;
    return ` ${put(`\\frac{${w(a)}}{${w(b)}}`)} `;
  });
  // thermodynamic state functions
  if (thermo || ctx.echem) {
    const SUBS = { 'of formation': 'f', f: 'f', 'sub f': 'f', reaction: 'rxn', rxn: 'rxn', universe: 'univ', univ: 'univ', system: 'sys', sys: 'sys', surroundings: 'surr', surr: 'surr', vaporization: 'vap', vap: 'vap', fusion: 'fus', fus: 'fus' };
    t = t.replace(/\bdelta ([GHSUE])\b( (of formation|f|sub f|reaction|rxn|universe|univ|system|sys|surroundings|surr|vaporization|vap|fusion|fus)\b)?( (naught|not|standard)\b)?( (of formation|f|sub f|reaction|rxn)\b)?/gi, (m, l, a, s1, b, n, c, s2) => {
      const L = l.toUpperCase();
      if (L === 'E' && !ctx.echem && !thermo) return m;
      const sub = SUBS[low(s1 || s2 || '')];
      // "delta e" with a lowercase reading (physics energy change) is left to the grammar unless chemistry
      return ` ${put(`\\Delta ${L}${sub ? `_{${sub}}` : ''}${n ? '^\\circ' : ''}`)} `;
    });
  }
  // E naught / E cell / cathode / anode
  t = t.replace(/\be (?:naught (?:of the |for the |of a )?(cell|cathode|anode|red|reduction|ox|oxidation)|(cell|cathode|anode) naught)\b/gi, (m, a, b) => ` ${put(`E^\\circ_{${{ reduction: 'red', oxidation: 'ox' }[low(a || b)] || low(a || b)}}`)} `);
  t = t.replace(/\be naught\b/gi, () => ` ${put('E^\\circ')} `);
  t = t.replace(/\be cell\b/gi, () => ` ${put('E_{cell}')} `);

  // chemistry context gate: from here on, only sentences that are chemistry
  const chem = strong || fusedAny || sp.size > 0 || /zqslot/.test(t) && /\b(concentration|yields|equilibrium)\b/i.test(t)
    || new RegExp(`\\b[hcnofpskib] (\\d+ )?[a-z]?\\s*(\\d+ )?(yields|produces|reacts to form|forms|is in equilibrium with|equilibrium arrow|double arrow|equilibrium)\\b`, 'i').test(t)
    || /\b[chno] \d+ [chno] \d+ [chno]\b/i.test(t)
    || /\b([a-z] ){1,3}((\d+|one|two|three|four|five|six) )?(gas|aqueous|solid|liquid|a q)\b/i.test(t)
    || /\b[hcnos] (one|two|three|four|five|six|eight|twelve) [hcnos]\b/i.test(t)
    || /\b([a-z] ){1,3}((\d+|one|two|three|four|five|six) ){0,2}(plus|minus|negative)\b(?! (\d|[a-z](?! q\b)|the|one|two|three|four|negative|minus)\b)/i.test(t) && !/\b(equals|squared|cubed|over|times|of)\b/i.test(t)
    || /\b[hcnofpskib] \d+ (goes to|go to|gives)\b/i.test(t) || /\b(goes to|go to|gives) (\d+ )?[hcnofpskib] ([hcnofpskib] )?\d+\b/i.test(t)
    || new RegExp(`\\b(${[...EL2_SPELLED].filter((e) => !EL2_SHY.has(e)).map((e) => `${e[0]} ${e[1]}`).join('|')})\\b`, 'i').test(t)
    || /\b(m g (c l|o|s o|2 plus))\b/i.test(t)
    || /\b(hydronium|hydroxide|chloride|iodide|bromide|sodium|potassium|calcium|magnesium|zinc|copper|iron|silver|lithium|aluminum)\b.*\b(plus|minus|solid|aqueous|ions?)\b/i.test(t)
    || /\b(carbon|uranium|nitrogen|oxygen|hydrogen|iodine|cobalt|radium|potassium) \d{2,3}\b/i.test(t)
    || /\b[a-z] (plus|minus) (yields|goes to|is in equilibrium with|double arrow|equilibrium arrow)\b/i.test(t)
    || /\b(rate law|rate equals|the rate is|half life|activation energy|rate constant)\b/i.test(t);
  const chemCtx = chem;
  if (!chem && !thermo && !ctx.echem && !ctx.kin) return { text: t.replace(/\s+/g, ' ').trim(), chem: false, ...ctx, thermo };

  let tok = t.trim().split(/\s+/);
  const out = [];
  const conc = (latex, sub = '') => putSp(`[${latex}]${sub}`);
  // "at time t", "at time 0", "initial", "original"
  const timeSub = (k) => {
    const a = low(tok[k]), b = low(tok[k + 1]), c = low(tok[k + 2]), d = low(tok[k + 3]);
    if (a === 'at' && b === 'time' && /^(t|0|zero)$/.test(c)) return [c === 't' ? '_t' : '_0', 3];
    if (a === 'at' && /^(some|a|any|particular)$/.test(b) && /^(time|particular)$/.test(c) && d === 't') return ['_t', 4];
    if (a === 'at' && b === 'some' && c === 'time' && d === 't') return ['_t', 4];
    if (a === 'at' && b === 'time' && c === 't') return ['_t', 3];
    return ['', 0];
  };
  const speciesAt = (k, any) => {
    const w = low(tok[k]);
    if (SPECIES_NAMES[w] && !(w === 'hydrogen' && low(tok[k + 1]) !== 'ion' && low(tok[k + 1]) !== 'ions')) {
      let e = k + 1; if (/^ions?$/.test(low(tok[e]))) e++;
      return { latex: SPECIES_NAMES[w], end: e };
    }
    if (SLOT.test(tok[k]) && sp.has(tok[k])) {
      let e = k + 1; if (/^ions?$/.test(low(tok[e]))) e++;
      return { latex: null, slot: tok[k], end: e };
    }
    const s = spelled(tok, k, { any, chem: true });
    if (s) { let e = s.end; if (/^ions?$/.test(low(tok[e]))) e++; return { latex: speciesLatex(s), end: e }; }
    return null;
  };
  const putConc = (spc, sub) => {
    if (spc.latex) return conc(spc.latex, sub);
    return putSp(`[${L(spc.slot)}]${sub}`);
  };
  const kp = /\bK p\b|capital K sub p|zqpp/i.test(t);
  for (let i = 0; i < tok.length; i++) {
    const lw = low(tok[i]);
    // partial pressure of X: P_X
    if (lw === 'zqpp' || (kp && lw === 'p' && i > 0)) {
      const s2 = speciesAt(i + 1, true);
      if (s2) { out.push(putSp(`P_{${s2.latex || L(s2.slot)}}`)); i = s2.end - 1; continue; }
      if (lw === 'zqpp') { out.push('the partial pressure of'); continue; }
    }
    // the change in [X] / delta of [X]
    if ((lw === 'change' && low(tok[i + 1]) === 'in') || (lw === 'delta' && /^(of|the)$/.test(low(tok[i + 1])))) {
      let k2 = i + 2; if (low(tok[k2]) === 'the') k2++;
      if (/^concentrations?$/.test(low(tok[k2])) && low(tok[k2 + 1]) === 'of') {
        const s2 = speciesAt(k2 + 2, true);
        if (s2) {
          if (low(out[out.length - 1]) === 'the') out.pop();
          out.push(putSp(`\\Delta[${s2.latex || L(s2.slot)}]`)); i = s2.end - 1; continue;
        }
      }
    }
    // A minus / B plus as the ions of a generic acid, next to a plus or an arrow
    if (/^[abx]$/.test(lw) && /^(minus|plus)$/.test(low(tok[i + 1])) && (/^(plus|yields|arrow|with)$/.test(low(tok[i - 1])) || (sp.has(tok[i - 1]) && /rightarrow|rightleftharpoons/.test(L(tok[i - 1])))) && !tok[i + 2]) {
      out.push(putSp(`${lw.toUpperCase()}^${low(tok[i + 1]) === 'plus' ? '+' : '-'}`)); i++; continue;
    }
    // the concentration of X [at time t] / the initial concentration of X / X concentration
    const initW = /^(initial|original|starting)$/;
    let k = i, init = false;
    if (lw === 'the' || lw === 'your' || lw === 'our' || lw === 'a' || lw === 'this') k++;
    if (initW.test(low(tok[k]))) { init = true; k++; }
    if (/^concentrations?$/.test(low(tok[k])) && /^(of|in)$/.test(low(tok[k + 1]))) {
      let s0 = k + 2; if (/^(the|your|our)$/.test(low(tok[s0]))) s0++;
      if (/^intermediate$/.test(low(tok[s0]))) s0++;
      const s = speciesAt(s0, true);
      if (s) {
        let [sub, used] = timeSub(s.end);
        if (init) sub = '_0';
        out.push(putConc(s, sub)); i = s.end + used - 1; continue;
      }
    }
    if (lw === 'concentration' && /^(of|in)$/.test(low(tok[i + 1])) && i > 0) {
      const s = speciesAt(i + 2, true);
      if (s) { const [sub, used] = timeSub(s.end); out.push(putConc(s, sub)); i = s.end + used - 1; continue; }
    }
    {
      let s0 = i; if (/^(the|your|our)$/.test(lw)) s0++;
      const s = speciesAt(s0, true);
      if (s && /^concentrations?$/.test(low(tok[s.end]))) { out.push(putConc(s, '')); i = s.end; continue; }
    }
    // element name + charge / state / isotope
    if (NAMES[lw]) {
      const sym = NAMES[lw], a = low(tok[i + 1]), b = low(tok[i + 2]);
      if (/^\d{2,3}$/.test(a) && Number(a) > 3 && !/^(percent|degrees|grams|moles|kelvin)$/.test(b)) { out.push(putSp(`^{${a}}${sym}`)); i++; continue; }
      const signW = (x) => x === 'plus' || x === 'minus';
      if (/^[1-4]$/.test(numOf(a) || '') && signW(b) && !(low(tok[i + 3]) && /^\d+$/.test(low(tok[i + 3])) && !signW(low(tok[i + 4])))) {
        const n = numOf(a); out.push(putSp(`${sym}^{${n === '1' ? '' : n}${b === 'plus' ? '+' : '-'}}`.replace('^{+}', '^+').replace('^{-}', '^-'))); i += 2; continue;
      }
      if (signW(a) && /^[1-4]$/.test(numOf(b) || '')) {
        const n = numOf(b); out.push(putSp(`${sym}^{${n === '1' ? '' : n}${a === 'plus' ? '+' : '-'}}`.replace('^{+}', '^+').replace('^{-}', '^-'))); i += 2; continue;
      }
      if (a === 'plus' && (!tok[i + 2] || /^(or|and|ions?|has|would|is)$/.test(b))) { out.push(putSp(`${sym}^+`)); i++; continue; }
      if (STATE[a]) { out.push(putSp(`${sym}(${STATE[a]})`)); i++; continue; }
    }
    // spelled species (2+ parts, a charge, or a two-letter element)
    let s = spelled(tok, i, { chem: true });
    // One letter with a charge right after "over", "divided by", "times" or "to the" is algebra
    // ("r to the n plus 2 over n plus 2" in a lecture that also says "concentration"), not an ion.
    if (s && s.charge && s.parts.length === 1 && s.parts[0].el && s.parts[0].el.length === 1 && i > 0
        && (/^(over|by|times)$/.test(low(tok[i - 1])) || (low(tok[i - 1]) === 'the' && i > 1 && low(tok[i - 2]) === 'to'))) s = null;
    // letter pairs with no count are formulas only when well known ("H A", "C O"; not "n F", "R T", "P V")
    const bare = s && !s.charge && s.parts.every((p) => p.el && p.el.length === 1);
    const pair = bare && s.parts.length === 2 && !PAIRS.has(s.parts.map((p) => p.el).join(''));
    const lone = s && !s.charge && s.parts.length === 2 && s.parts[0].el && s.parts[1].n && !ELEMENT_MOLECULES.has(`${s.parts[0].el}${s.parts[1].n}`);
    if (s && !pair && !lone && !(bare && s.parts.length >= 3 && !/O|H|C/.test(s.parts.map((p) => p.el).join(''))) && (s.parts.length > 1 || s.charge || s.parts[0].el.length === 2)) {
      // "a plus b" style algebra is not a species
      out.push(putSp(speciesLatex(s))); i = s.end - 1; continue;
    }
    // an electron: "e minus" (not "e minus 1": the number e)
    if (lw === 'e' && low(tok[i + 1]) === 'minus' && !/^(\d|x|t|k|the|r|delta)/.test(low(tok[i + 2]))) { out.push(putSp('e^-')); i++; continue; }
    out.push(tok[i]);
  }
  t = ` ${out.join(' ').replace(/\s+/g, ' ')} `;
  // "2 electrons" / "an electron" in a reaction
  if (/\b(yields|goes to|gives|arrow|produces)\b/i.test(t)) {
    t = t.replace(/\bplus (\d+|two|an|one) electrons?\b/gi, (m, n) => `plus ${/^(an|one)$/i.test(n) ? '' : numOf(n) || n} ${putSp('e^-')}`);
  }
  // states after a species
  t = t.replace(/(zqslot[a-z]) (solid|liquid|gas|gaseous|aqueous|a q)\b/gi, (m, s, w) => (sp.has(s) ? ` ${putSp(`${L(s)}(${STATE[low(w)] || 'aq'})`)} ` : m));
  t = t.replace(/(zqslot[a-z]) ([slg])\b(?= *$| (plus|and|yields|goes|gives|is|double|equilibrium)\b)/gi, (m, s, w) => (sp.has(s) ? ` ${putSp(`${L(s)}(${low(w)})`)} ` : m));

  // fractions of concentrations: "[A]^2 times [B] over [C]" -> \frac{}{}
  {
    const POW = '(?: (?:squared|cubed|to the (?:power )?(?:minus |negative )?(?:[a-z]|\\d+(?: over \\d+)?|one half)|raised to the (?:power )?(?:of )?(?:minus |negative )?(?:[a-z]|\\d+(?: over \\d+)?|one half)))?';
    const TERM = `zqslot[a-z]${POW}`;
    const PROD = `${TERM}(?: (?:times |and |into )?${TERM})*`;
    const re = new RegExp(`(${PROD}) (?:all )?(?:over|divided by) (?:the )?(${PROD})`, 'gi');
    const termLatex = (x) => x.trim().split(/ (?:times|and|into) | (?=zqslot)/).map((y) => {
      const m = /^(zqslot[a-z])(.*)$/.exec(y.trim()); if (!m) return y;
      const p = m[2].trim();
      let e = '';
      if (/^squared$/.test(p)) e = '2'; else if (/^cubed$/.test(p)) e = '3';
      else if (p) {
        let v = p.replace(/^(to|raised to) the (power )?(of )?/, '').trim();
        const neg = /^(minus|negative) /.test(v); v = v.replace(/^(minus|negative) /, '');
        v = v === 'one half' ? '1/2' : v.replace(/ over /, '/');
        e = `${neg ? '-' : ''}${v}`;
      }
      return `${L(m[1])}${e ? `^{${e}}` : ''}`;
    }).join('');
    t = t.replace(re, (m, a, b) => {
      const ok = (x) => x.match(/zqslot[a-z]/g).every((s) => sp.has(s) && /^(\[|P_\{)/.test(L(s)));
      if (!ok(a) || !ok(b)) return m;
      return ` ${putSp(`\\frac{${termLatex(a)}}{${termLatex(b)}}`)} `;
    });
  }

  t = t.replace(/\s+/g, ' ').replace(/\b(?:our|your) (?=zqslot)/gi, '');
  // arrows: only between species ("delta t goes to 0" is a limit, "the equilibrium shifts" is talk)
  const SPX = '(zqslot[a-z]|[a-z])';
  t = t.replace(new RegExp(`\\b${SPX} (is in equilibrium with|in equilibrium with|equilibrium arrow|double arrow|equilibrium) (?=((?:\\d+|one|two|three|four|five|six) )?${SPX}\\b)`, 'gi'), (m, a) => `${a} ${put('\\rightleftharpoons')} `);
  t = t.replace(new RegExp(`\\b${SPX} (yields|goes to|go to|going to|gives|produces|reacts to form|forms|decomposes to|decomposes into|arrow|to) (?=((?:\\d+|one|two|three|four|five|six) )?${SPX}\\b)`, 'gi'), (m, a, w, n, b) => {
    if (low(w) === 'to' && !(sp.has(a) && /zqslot/.test(t))) return m;
    return `${a} ${put('\\rightarrow')} `;
  });
  // element names written as symbols inside a reaction ("zinc plus copper 2 plus goes to zinc 2 plus plus copper")
  if (/\\rightarrow|\\rightleftharpoons/.test([...lat.values()].join(' ')) || /\b(double bar|double line)\b/i.test(t)) {
    const tk2 = t.trim().split(' ');
    const near = (x) => x && (/^(plus|\d+|bar|line)$/.test(low(x)) || (SLOT.test(x) && sp.has(x)) || (SLOT.test(x) && /rightarrow|rightleftharpoons/.test(L(x))));
    for (let k = 0; k < tk2.length; k++) {
      const sym = NAMES[low(tk2[k])];
      if (sym && (near(tk2[k - 1]) || near(tk2[k + 1]))) tk2[k] = putSp(sym).trim();
    }
    t = ` ${tk2.join(' ')} `;
    // a name before the arrow now has species on both sides
    t = t.replace(new RegExp(`\\b${SPX} (yields|goes to|go to|gives|produces|forms) (?=(\\d+ )?${SPX}\\b)`, 'gi'), (m, a) => `${a} ${put('\\rightarrow')} `);
  }
  // ln of a ratio: "l n of K 2 over K 1", "the natural log of [A]_t over [A]_0"
  {
    const kK = /\bdelta h\b|\\Delta H/i.test(t + [...lat.values()].join(' ')) && !/\b(e a|activation)\b/i.test(t) ? 'K' : 'k';
    const ARG = '(zqslot[a-z]|[kq] (?:sub )?(?:1|2|one|two)|[a-z])';
    const arg = (x) => {
      x = x.trim();
      if (SLOT.test(x)) return L(x);
      const m = /^([kq]) (?:sub )?(1|2|one|two)$/i.exec(x);
      if (m) return `${low(m[1]) === 'k' ? kK : 'Q'}_${numOf(m[2])}`;
      return x;
    };
    t = t.replace(new RegExp(`\\b(?:the )?(l n|ln|natural log|log)(?: of)?(?: the)? ${ARG} (?:over|divided by) ${ARG}(?= (equals|is|=|minus|plus)\\b| *$)`, 'gi'), (m, f, a, b) => {
      if (!(chemCtx || ctx.kin || thermo) || (/^[a-z]$/i.test(a) && /^[a-z]$/i.test(b))) return m;
      return ` ${put(`\\${/log$/i.test(f) && !/natural/i.test(f) ? 'log' : 'ln'}\\frac{${arg(a)}}{${arg(b)}}`)} `;
    });
    // "times the quantity 1 over T 2 minus 1 over T 1", "times 1 over n f squared minus 1 over n i squared"
    t = t.replace(/\b(?:times )?(?:the quantity )?1 over (?:t|temperature) (?:sub )?(2|two) minus 1 over (?:t|temperature) (?:sub )?(1|one)\b/gi, () => ` ${put('\\left(\\frac{1}{T_2}-\\frac{1}{T_1}\\right)')} `);
    t = t.replace(/\btimes (?:the quantity )?1 over (zqslot[a-z]|\d) squared minus 1 over (zqslot[a-z]|\d) squared\b/gi, (m, a, b) => ` ${put(`\\left(\\frac{1}{${L(a)}^2}-\\frac{1}{${L(b)}^2}\\right)`)} `);
  }
  // "k 1 times n o squared": a species right after a rate constant is its concentration
  t = t.replace(/\s+/g, ' ').replace(/(\bk (?:sub )?(?:\d|one|two)|zqslot[a-z]) times (zqslot[a-z])\b/g, (m, k, x) => {
    if (/^zqslot/.test(k) && !/^k_/.test(L(k))) return m;
    if (!sp.has(x) || /^[\[\\^]/.test(L(x)) || /[+\-]\}?$|\(/.test(L(x))) return m;
    return `${k} times ${putSp(`[${L(x)}]`)}`;
  });
  // "k 1 times the concentration of A and the concentration of B": "and" between concentrations is a product
  t = t.replace(/\s+/g, ' ').replace(/(times (zqslot[a-z])) and (?=(zqslot[a-z])\b)/g, (m, a, x, y) => (/^\[/.test(L(x)) && /^\[/.test(L(y)) ? `${a} ` : m));
  // "decomposes into H2O and O2": in a reaction, "and" between species is a plus
  if (/\\rightarrow|\\rightleftharpoons/.test([...lat.values()].join(' '))) t = t.replace(/(zqslot[a-z]) and (?=(?:\d+ )?zqslot)/g, (m, a) => (sp.has(a) ? `${a} plus ` : m));
  // cell notation
  t = t.replace(/(zqslot[a-z]) (?:double line|double bar) (?=zqslot)/gi, (m, a) => `${a} ${put('||')} `).replace(/(zqslot[a-z]) (?:line|bar|vertical line) (?=zqslot)/gi, (m, a) => `${a} ${put('|')} `);
  return { text: t.replace(/\s+/g, ' ').trim(), chem: true, ...ctx, thermo, lat };
}

// Letter case and chemistry symbols said as letters, after the species pass.
// Works on the text with slots in place; emits "capital X" which the grammar reads.
export function chemLetters(text, put0, { chem, thermo, kin, echem, lat = new Map() }) {
  let t = ` ${text} `;
  const put = (latex) => { const s = put0(latex); lat.set(s.trim(), latex); return s; };
  const L = (s) => lat.get(s) || s;
  const C = (l) => ` capital ${l.toUpperCase()} `;
  const kinStrong = /\b(e a|e sub a|activation|rate constant|arrhenius|k t|zqslot[a-z] over r t)\b/i.test(t) && kin;
  // gas laws: P 1 V 1 over T 1
  if ((t.match(/\b[pvtn] (?:sub )?[12]\b/gi) || []).length >= 3 && new Set((t.match(/\b[pvt](?= (?:sub )?[12]\b)/gi) || []).map(low)).size >= 2) t = t.replace(/\b([pvt]) (?:sub )?([12])\b/gi, (m, l, n) => `${C(l)}sub ${n} `);
  t = t.replace(/^ *r (equals|is) (?=\d+(\.\d+)? (zqslot|liters?|joules?))/i, (m, w) => `${C('R')}${w} `);
  // formal charge = V - L - S/2
  if (/\bformal charge (equals|is)\b|\bf c equals v minus l\b/i.test(t)) {
    t = t.replace(/\b(?:formal charge|f c) (equals|is)\b/i, (m, w) => `${C('F')}${C('C')}${w}`).replace(/\b([vls])\b(?= (minus|plus)| *$)/gi, (m, l) => C(l)).replace(/\b(half|1 over 2|one half) s\b/gi, (m, h) => `${h}${C('S')}`);
  }
  if (!(chem || thermo || kin || echem)) return t.replace(/\s+/g, ' ').trim();
  // gas constant and temperature: "R T", "n R T", "over R" (thermo)
  if (thermo || kin || echem || /\b(p v|n r t|l n|ln|natural log|gas|kelvin|zqslot)\b/i.test(t)) t = t.replace(/\b(r) (t)\b/gi, (m, a, b, off, whole) => (/\bp $/i.test(whole.slice(0, off)) && !/\bv\b/i.test(whole) ? m : `${C('R')}${C('T')}`));
  if (thermo || kin || /\b(gas|kelvin|pressure|volume)\b/i.test(t)) {
    t = t.replace(/\b(over|divided by) r\b(?! t\b)/gi, (m, w) => `${w}${C('R')}`);
    t = t.replace(/\b(minus|negative|plus|equals) t (?=zqslot|delta\b)/gi, (m, w) => `${w}${C('T')}`);
  }
  if (thermo && !kinStrong) t = t.replace(/\b(over|divided by) t\b(?! (sub )?(1|2)\b)/gi, (m, w) => `${w}${C('T')}`);
  if (echem || thermo) {
    t = t.replace(/\bn (?:times )?f\b(?! of\b)/gi, () => ` ${put('n\\,F')} `);
    t = t.replace(/\bf (equals|is) (?=\d+ (zqslot|coulombs))/i, (m, w) => `${C('F')}${w} `);
    t = t.replace(/(zqslot[a-z]) e\b(?! to\b)/gi, (m, f) => `${f}${C('E')}`);
    t = t.replace(/^ *e (equals|is)\b/i, (m, w) => `${C('E')}${w}`);
  }
  // "K equals [C]^2 / [A][B]": the equilibrium constant
  t = t.replace(/^(\s*)k (equals|is equal to|is)\s+(zqslot[a-z])\b/i, (m, sp0, w, a) => (/^(\\frac\{\[|\[)/.test(L(a)) ? `${sp0}${C('K')}${w} ${a}` : m));
  if (thermo) t = t.replace(/\bp delta v\b/gi, () => ` ${C('P')} ${put('\\Delta V')} `).replace(/\bdelta v\b/gi, () => ` ${put('\\Delta V')} `);
  // ln/log of K and Q (equilibrium), K and Q comparisons
  if ((!kin || thermo || echem) && !kinStrong) {
    t = t.replace(/\b(l n|ln|log|natural log of|natural log|log of|ln of)( the)? ([kq])\b(?! (sub|t|1|2)\b)/gi, (m, f, th, l) => `${f}${C(l)}`);
    t = t.replace(/\b([kq]) (is less than|is greater than|equals|is equal to|over) ([kq])\b/gi, (m, a, w, b) => (low(a) !== low(b) ? `${C(a)}${w}${C(b)}` : m));
    t = t.replace(/\bq over capital K\b/gi, () => `${C('Q')}over capital K`);
    t = t.replace(/^ *k (equals|is) e to the\b/i, (m, w) => `${C('K')}${w} e to the`);
  }
  // kinetics: E a, A e to the, k minus 1
  if (kin) {
    t = t.replace(/\b(?:capital )?e (?:sub )?a\b(?= (over|divided|by|is|equals)\b| *$)/gi, () => ` ${put('E_a')} `);
    t = t.replace(/\b(?:the )?activation energy (?=over|divided by)/gi, () => ` ${put('E_a')} `);
    t = t.replace(/\b(?:factor )?a (?=(times )?e to the\b)/gi, () => C('A'));
    if (!/concentration/i.test(t)) t = t.replace(/\b(l n|ln|natural log of|natural log|ln of) a\b(?! (t|naught|sub|0)\b)/gi, (m, f) => `${f}${C('A')}`);
  }
  if (kin || /\bconcentration\b|\bk (1|2|one|two)\b/i.test(t)) {
    if (/\bk (1|2|one|two)\b/i.test(t) || /zqslot|concentration/.test(t)) t = t.replace(/\bk minus (1|one)\b(?= (times|over|plus|and)\b| *$)/gi, () => ` ${put('k_{-1}')} `);
  }
  // "minus delta H naught over R times (1/T_2 - 1/T_1)": the bracket multiplies the fraction
  t = t.replace(/\b(minus|negative)\s+(zqslot[a-z])\s+(?:over|divided by)\s+(?:capital\s+R|r)\s+(?:times\s+)?(zqslot[a-z])\b/gi, (m, sg, a, b) => (/^\\left\(/.test(L(b)) ? ` minus ${put(`\\frac{${L(a)}}{R}${L(b)}`)} ` : m));
  return t.replace(/\s+/g, ' ').trim();
}
