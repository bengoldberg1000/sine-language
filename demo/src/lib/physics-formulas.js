// Standard physics formulas, written the way the board writes them (capitals included).
//
// Speech has no capitals, so "q equals c v" reaches the captions as q = cv. A physics
// student reads it as Q = CV at once, because it is a formula they know. This table is
// that knowledge: the standard equations of an intro physics course (mechanics, waves,
// thermodynamics, E&M, optics, modern physics), from the usual equation sheets, not from
// the test cases. capitals.js uses it: a finished formula that matches one of these,
// letter for letter with case ignored, takes its capitals from here.
//
// Each entry is one canonical form; common rearrangements that lecturers write are listed
// too. Letters a speaker names ("little m", "capital T") still win (capitals.js).

const FORMULAS = [
  // kinematics and forces
  'F=ma', 'F_{net}=ma', '\\sum F=ma', '\\vec{F}=m\\vec{a}', '\\vec{F}_{net}=m\\vec{a}', 'F=\\frac{dp}{dt}', '\\vec{F}=\\frac{d\\vec{p}}{dt}',
  'W=mg', 'F_g=mg', 'F_g=-mg', 'F=mg', 'F=-kx', 'F_s=-kx', '\\vec{F}=-k\\vec{x}', 'f_k=\\mu_kN', 'f_s=\\mu_sN', 'f_s\\leq\\mu_sN', 'f=\\mu N',
  'N=mg', 'N=mg\\cos\\theta', 'N-mg=0', 'T-mg=ma', 'mg-T=ma', 'T=mg', 'T=ma+mg', 'T=mg+ma', 'T=mg-ma', 'T=m(g+a)', 'T=m(g-a)', 'F_c=\\frac{mv^2}{r}', 'F=\\frac{mv^2}{r}', 'F=-bv', 'F_D=\\frac{1}{2}\\rho v^2C_DA',
  'F_x=ma_x', 'F_y=ma_y', 'F_N=mg',
  // energy, work, power, momentum
  'K=\\frac{1}{2}mv^2', 'KE=\\frac{1}{2}mv^2', 'U=mgh', 'PE=mgh', 'U_g=mgh', 'U=\\frac{1}{2}kx^2', 'U_s=\\frac{1}{2}kx^2', 'W=Fd', 'W=Fd\\cos\\theta',
  'W=\\vec{F}\\cdot\\vec{d}', 'W=F\\cdot d', 'W=\\int\\vec{F}\\cdot d\\vec{r}', 'W=\\int F\\cdot dr', 'W=\\int F\\,dx', 'W_{net}=\\Delta K', 'W=\\Delta K', 'E=K+U',
  'K_i+U_i=K_f+U_f', 'P=\\frac{W}{t}', 'P=\\frac{dW}{dt}', 'P=\\frac{\\Delta E}{\\Delta t}', 'P=Fv', 'P=\\vec{F}\\cdot\\vec{v}', 'P=F\\cdot v',
  'F=-\\frac{dU}{dx}', '\\vec{F}=-\\nabla U', 'F=-\\nabla U', 'J=F\\Delta t', 'J=\\Delta p', 'J=\\int F\\,dt', 'K=\\frac{p^2}{2m}', 'p=mv', '\\vec{p}=m\\vec{v}',
  'x_{cm}=\\frac{1}{M}\\sum m_ix_i', 'v_{cm}=\\frac{p}{M}', '\\Delta E=-f_kd',
  // rotation
  '\\tau=rF\\sin\\theta', '\\tau=I\\alpha', '\\sum\\tau=I\\alpha', '\\vec{\\tau}=I\\vec{\\alpha}', '\\vec{\\tau}=\\vec{r}\\times\\vec{F}', '\\tau=r\\times F',
  'I=mr^2', 'I=\\sum m_ir_i^2', 'I=\\int r^2\\,dm', 'I=\\frac{1}{12}ML^2', 'I=\\frac{1}{3}ML^2', 'I=\\frac{1}{2}MR^2', 'I=\\frac{2}{5}MR^2', 'I=\\frac{2}{3}MR^2', 'I=MR^2',
  'I=I_{cm}+Md^2', 'L=I\\omega', '\\vec{L}=\\vec{r}\\times\\vec{p}', 'L=r\\times p', 'L=mvr', '\\vec{\\tau}=\\frac{d\\vec{L}}{dt}', '\\tau=\\frac{dL}{dt}',
  'K=\\frac{1}{2}I\\omega^2', 'K_{rot}=\\frac{1}{2}I\\omega^2', 'I_1\\omega_1=I_2\\omega_2', 'v_{cm}=\\omega R', 'v_{cm}=R\\omega', 'T=\\frac{2\\pi}{\\omega}', 'T=\\frac{2\\pi r}{v}',
  // gravitation
  'F=\\frac{Gm_1m_2}{r^2}', 'F=\\frac{GMm}{r^2}', 'F_g=\\frac{Gm_1m_2}{r^2}', 'F_g=\\frac{GMm}{r^2}', 'g=\\frac{GM}{r^2}', 'U=-\\frac{GMm}{r}', 'U=-\\frac{Gm_1m_2}{r}',
  'v=\\sqrt{\\frac{GM}{r}}', 'v_{esc}=\\sqrt{\\frac{2GM}{R}}', 'v_{esc}=\\sqrt{\\frac{2GM}{r}}', 'T^2=\\frac{4\\pi^2}{GM}a^3', 'T^2=\\frac{4\\pi^2a^3}{GM}', 'T^2=\\frac{4\\pi^2}{GM}r^3',
  'E=-\\frac{GMm}{2r}', '\\vec{g}=-\\frac{GM}{r^2}\\hat{r}', '\\vec{F}=-\\frac{GMm}{r^2}\\hat{r}', '\\vec{F}=-\\frac{Gm_1m_2}{r^2}\\hat{r}',
  // oscillations and waves
  'x(t)=A\\cos(\\omega t+\\phi)', 'x=A\\cos(\\omega t+\\phi)', 'x(t)=A\\sin(\\omega t+\\phi)', 'x=A\\cos\\omega t', 'v(t)=-A\\omega\\sin(\\omega t+\\phi)',
  'T=2\\pi\\sqrt{\\frac{m}{k}}', 'T=2\\pi\\sqrt{\\frac{L}{g}}', '\\omega=\\sqrt{\\frac{g}{L}}', 'f=\\frac{1}{T}', 'T=\\frac{1}{f}', 'E=\\frac{1}{2}kA^2',
  'm\\ddot{x}+kx=0', 'm\\ddot{x}+b\\dot{x}+kx=0', 'v=\\sqrt{\\frac{T}{\\mu}}', '\\lambda_n=\\frac{2L}{n}', 'f_n=\\frac{nv}{2L}', 'f_n=\\frac{nv}{4L}', 'y(x,t)=A\\sin(kx-\\omega t)',
  'y=A\\sin(kx-\\omega t)', 'I=\\frac{P}{4\\pi r^2}', 'I=\\frac{P}{A}', '\\beta=10\\log\\frac{I}{I_0}', 'v=331+0.6T',
  // fluids
  '\\rho=\\frac{m}{V}', 'P=\\frac{F}{A}', 'P=P_0+\\rho gh', 'F_B=\\rho Vg', 'F_B=\\rho gV', 'A_1v_1=A_2v_2', 'Q=Av', 'P_1+\\frac{1}{2}\\rho v_1^2=P_2+\\frac{1}{2}\\rho v_2^2',
  'P+\\frac{1}{2}\\rho v^2+\\rho gh', 'P_1+\\frac{1}{2}\\rho v_1^2+\\rho gh_1=P_2+\\frac{1}{2}\\rho v_2^2+\\rho gh_2',
  // thermodynamics
  'PV=nRT', 'PV=Nk_BT', 'PV=NkT', '\\Delta U=Q-W', '\\Delta U=Q+W', 'dU=\\delta Q-\\delta W', 'Q=mc\\Delta T', 'Q=mL', 'W=\\int P\\,dV', 'W=-\\int P\\,dV', 'W=P\\Delta V',
  'W=nRT\\ln\\frac{V_f}{V_i}', '\\Delta S=\\frac{Q}{T}', '\\Delta S=\\int\\frac{dQ}{T}', 'dS=\\frac{dQ}{T}', 'S=k_B\\ln\\Omega', 'S=k\\ln\\Omega', 'S=k_B\\ln W',
  '\\eta=1-\\frac{T_C}{T_H}', 'e=1-\\frac{T_C}{T_H}', 'e=\\frac{W}{Q_H}', '\\eta=\\frac{W}{Q_H}', 'K_{avg}=\\frac{3}{2}k_BT', 'K=\\frac{3}{2}k_BT', 'v_{rms}=\\sqrt{\\frac{3k_BT}{m}}',
  'v_{rms}=\\sqrt{\\frac{3RT}{M}}', 'PV^\\gamma=C', '\\frac{Q}{t}=\\frac{kA\\Delta T}{L}', 'P=\\sigma AT^4', 'P=e\\sigma AT^4', '\\Delta L=\\alpha L_0\\Delta T', 'C_V=\\frac{3}{2}R',
  'U=\\frac{3}{2}nRT', 'U=\\frac{3}{2}Nk_BT',
  // electrostatics
  'F=\\frac{kq_1q_2}{r^2}', 'F=\\frac{kQq}{r^2}', 'F=\\frac{1}{4\\pi\\epsilon_0}\\frac{q_1q_2}{r^2}', 'F=qE', '\\vec{F}=q\\vec{E}', 'E=\\frac{F}{q}', '\\vec{E}=\\frac{\\vec{F}}{q}',
  'E=\\frac{kq}{r^2}', 'E=\\frac{kQ}{r^2}', 'E=\\frac{q}{4\\pi\\epsilon_0r^2}', 'E=\\frac{Q}{4\\pi\\epsilon_0r^2}', '\\vec{E}=\\frac{kq}{r^2}\\hat{r}', 'V=\\frac{kq}{r}', 'V=\\frac{kQ}{r}',
  '\\oint\\vec{E}\\cdot d\\vec{A}=\\frac{Q_{enc}}{\\epsilon_0}', '\\oint E\\cdot dA=\\frac{Q_{enc}}{\\epsilon_0}', '\\int E\\cdot dA=\\frac{Q_{enc}}{\\epsilon_0}',
  '\\Phi_E=EA\\cos\\theta', '\\Phi_E=\\int\\vec{E}\\cdot d\\vec{A}', '\\Phi_E=\\int E\\cdot dA', '\\Delta V=-\\int\\vec{E}\\cdot d\\vec{l}', '\\Delta V=-\\int E\\cdot dl',
  '\\vec{E}=-\\nabla V', 'E=-\\nabla V', 'E=-\\frac{dV}{dx}', 'U=qV', 'U=q\\Delta V', 'U=\\frac{kq_1q_2}{r}', 'C=\\frac{Q}{V}', 'Q=CV', 'C=\\frac{\\epsilon_0A}{d}', 'C=\\kappa\\frac{\\epsilon_0A}{d}',
  'U=\\frac{1}{2}CV^2', 'U=\\frac{1}{2}QV', 'U=\\frac{Q^2}{2C}', 'E=\\frac{\\sigma}{2\\epsilon_0}', 'E=\\frac{\\sigma}{\\epsilon_0}', 'E=\\frac{\\lambda}{2\\pi\\epsilon_0r}', '\\vec{p}=q\\vec{d}', 'dE=\\frac{k\\,dq}{r^2}',
  // circuits
  'V=IR', 'I=\\frac{V}{R}', 'R=\\frac{V}{I}', 'I=\\frac{dQ}{dt}', 'I=\\frac{\\Delta Q}{\\Delta t}', 'I=\\frac{Q}{t}', 'P=IV', 'P=VI', 'P=I^2R', 'P=\\frac{V^2}{R}',
  'R_{eq}=R_1+R_2', 'R_{eq}=R_1+R_2+R_3', '\\frac{1}{R_{eq}}=\\frac{1}{R_1}+\\frac{1}{R_2}', '\\frac{1}{R_{eq}}=\\frac{1}{R_1}+\\frac{1}{R_2}+\\frac{1}{R_3}',
  'C_{eq}=C_1+C_2', '\\frac{1}{C_{eq}}=\\frac{1}{C_1}+\\frac{1}{C_2}', 'R=\\frac{\\rho L}{A}', 'q(t)=Q(1-e^{-t/RC})', 'q(t)=Q_0e^{-t/RC}', 'Q(t)=Q_0e^{-t/RC}',
  'I(t)=I_0e^{-t/RC}', 'V(t)=V_0e^{-t/RC}', '\\tau=RC', '\\tau=\\frac{L}{R}', '\\sum V=0', '\\sum I=0', 'I_1=I_2+I_3', '\\mathcal{E}=I(R+r)', '\\mathcal{E}=IR', 'U=\\frac{1}{2}LI^2',
  '\\omega=\\frac{1}{\\sqrt{LC}}', 'I=nqv_dA', 'J=\\frac{I}{A}', 'V_{rms}=\\frac{V_0}{\\sqrt{2}}', 'I_{rms}=\\frac{I_0}{\\sqrt{2}}', 'Z=\\sqrt{R^2+(X_L-X_C)^2}', 'X_L=\\omega L', 'X_C=\\frac{1}{\\omega C}',
  // magnetism and induction
  '\\vec{F}=q\\vec{v}\\times\\vec{B}', 'F=qv\\times B', '\\vec{F}=q(\\vec{E}+\\vec{v}\\times\\vec{B})', 'F=q(E+v\\times B)', 'F=qvB\\sin\\theta', 'F=qvB', '\\vec{F}=I\\vec{L}\\times\\vec{B}',
  'F=IL\\times B', 'F=ILB\\sin\\theta', 'F=ILB', 'r=\\frac{mv}{qB}', '\\omega=\\frac{qB}{m}', 'B=\\frac{\\mu_0I}{2\\pi r}', 'B=\\mu_0nI', 'B=\\frac{\\mu_0I}{2R}', 'B=\\frac{\\mu_0NI}{2R}',
  '\\oint\\vec{B}\\cdot d\\vec{l}=\\mu_0I_{enc}', '\\oint B\\cdot dl=\\mu_0I_{enc}', '\\int B\\cdot dl=\\mu_0I_{enc}', '\\Phi_B=BA\\cos\\theta', '\\Phi_B=BA', '\\Phi_B=\\int\\vec{B}\\cdot d\\vec{A}', '\\Phi_B=\\int B\\cdot dA',
  '\\vec{\\tau}=\\vec{\\mu}\\times\\vec{B}', '\\tau=\\mu\\times B', '\\mu=NIA', '\\frac{F}{L}=\\frac{\\mu_0I_1I_2}{2\\pi d}', '\\oint\\vec{B}\\cdot d\\vec{A}=0', '\\oint B\\cdot dA=0',
  '\\mathcal{E}=-\\frac{d\\Phi_B}{dt}', '\\mathcal{E}=-N\\frac{d\\Phi_B}{dt}', '\\mathcal{E}=BLv', '\\mathcal{E}=-L\\frac{dI}{dt}', 'V=-L\\frac{dI}{dt}', 'L=\\frac{N\\Phi_B}{I}',
  '\\oint\\vec{E}\\cdot d\\vec{l}=-\\frac{d\\Phi_B}{dt}', '\\oint E\\cdot dl=-\\frac{d\\Phi_B}{dt}', '\\nabla\\cdot\\vec{E}=\\frac{\\rho}{\\epsilon_0}', '\\nabla\\cdot E=\\frac{\\rho}{\\epsilon_0}',
  '\\nabla\\cdot\\vec{B}=0', '\\nabla\\cdot B=0', '\\nabla\\times\\vec{E}=-\\frac{\\partial\\vec{B}}{\\partial t}', '\\nabla\\times E=-\\frac{\\partial B}{\\partial t}',
  '\\nabla\\times\\vec{B}=\\mu_0\\vec{J}+\\mu_0\\epsilon_0\\frac{\\partial\\vec{E}}{\\partial t}', '\\nabla\\times B=\\mu_0J+\\mu_0\\epsilon_0\\frac{\\partial E}{\\partial t}',
  'c=\\frac{1}{\\sqrt{\\mu_0\\epsilon_0}}', 'E=cB', 'B=\\frac{E}{c}', '\\vec{S}=\\frac{1}{\\mu_0}\\vec{E}\\times\\vec{B}', 'S=\\frac{1}{\\mu_0}E\\times B', 'I_d=\\epsilon_0\\frac{d\\Phi_E}{dt}',
  // optics
  'n=\\frac{c}{v}', 'c=f\\lambda', 'c=\\lambda f', 'f=\\frac{R}{2}', 'I=I_0\\cos^2\\theta', '\\theta=1.22\\frac{\\lambda}{D}', '\\tan\\theta_B=\\frac{n_2}{n_1}', '\\sin\\theta_c=\\frac{n_2}{n_1}',
  // relativity and modern physics
  'E=mc^2', 'E=\\gamma mc^2', 'E_0=mc^2', '\\Delta t=\\gamma\\Delta t_0', 'L=\\frac{L_0}{\\gamma}', 'E^2=(pc)^2+(mc^2)^2', 'E^2=p^2c^2+m^2c^4', 'p=\\gamma mv', 'K=(\\gamma-1)mc^2',
  'E=hf', 'E=h\\nu', 'E=\\hbar\\omega', 'E=\\frac{hc}{\\lambda}', '\\lambda=\\frac{h}{p}', 'p=\\frac{h}{\\lambda}', 'p=\\hbar k', 'p=\\frac{E}{c}', 'K_{max}=hf-\\phi', 'K_{max}=hf-W',
  '\\Delta x\\Delta p\\geq\\frac{\\hbar}{2}', '\\Delta E\\Delta t\\geq\\frac{\\hbar}{2}', '\\hat{H}\\psi=E\\psi', 'H\\psi=E\\psi', 'i\\hbar\\frac{\\partial\\psi}{\\partial t}=\\hat{H}\\psi',
  'i\\hbar\\frac{\\partial\\psi}{\\partial t}=H\\psi', '-\\frac{\\hbar^2}{2m}\\frac{d^2\\psi}{dx^2}+V\\psi=E\\psi', 'E_n=\\frac{n^2h^2}{8mL^2}', 'E_n=-\\frac{13.6}{n^2}', 'L=n\\hbar',
  '\\psi_n(x)=\\sqrt{\\frac{2}{L}}\\sin\\frac{n\\pi x}{L}', '\\psi_n(x)=\\sqrt{\\frac{2}{L}}\\sin(\\frac{n\\pi x}{L})', 'N(t)=N_0e^{-\\lambda t}', 'N=N_0e^{-\\lambda t}',
  '\\frac{1}{\\lambda}=R(\\frac{1}{n_1^2}-\\frac{1}{n_2^2})', '\\Delta\\lambda=\\frac{h}{mc}(1-\\cos\\theta)',
];

// Case-blind shape of a formula: spacing, sizing and optional braces removed.
export function skeleton(latex) {
  let s = String(latex)
    .replace(/\\(left|right|displaystyle|big|Big)\b/g, '').replace(/\\[,;:! ]/g, '').replace(/\s+/g, '')
    .replace(/\\(dfrac|tfrac)/g, '\\frac').replace(/\\times/g, '\\cdot').replace(/\\mathbf\{/g, '\\vec{').replace(/\\varepsilon/g, '\\epsilon')
    .replace(/\\varphi/g, '\\phi').replace(/\\mathcal\{E\}/g, '\\epsilon').replace(/\\le\b/g, '\\leq').replace(/\\ge\b/g, '\\geq');
  let prev;
  do { prev = s; s = s.replace(/\{([^{}\\]|\\[a-zA-Z]+)\}/g, '$1'); } while (s !== prev);
  return s.toLowerCase();
}

// Chemistry writes these with other letters (q for heat, Delta U = q + w): not used when the
// lecture is chemistry.
const PHYSICS_ONLY = new Set(['Q=mc\\Delta T', 'Q=mL', '\\Delta U=Q-W', '\\Delta U=Q+W', 'dU=\\delta Q-\\delta W', '\\Delta S=\\frac{Q}{T}', '\\Delta S=\\int\\frac{dQ}{T}', 'dS=\\frac{dQ}{T}']);

const BY_SHAPE = new Map();
for (const f of FORMULAS) if (!BY_SHAPE.has(skeleton(f))) BY_SHAPE.set(skeleton(f), f);

// The board's form of a formula the captions show, or null when it is not a standard one.
// chem: the lecture is chemistry (its own letter conventions win).
export function knownPhysics(latex, { chem = false } = {}) {
  const s = String(latex || '').trim();
  if (!s || s.length > 160) return null;
  let f = BY_SHAPE.get(skeleton(s)) || null;
  if (f) return chem && PHYSICS_ONLY.has(f) ? null : f;
  // The same formula for numbered objects: m_1 g - T = m_1 a_1 is mg - T = ma for block 1.
  // Take each letter's case from the standard form (letters it writes both ways are left alone).
  const plain = s.replace(/_\{?\d\}?/g, '');
  if (plain === s) return null;
  f = BY_SHAPE.get(skeleton(plain));
  if (!f || (chem && PHYSICS_ONLY.has(f))) return null;
  const bare = f.replace(/\\[a-zA-Z]+/g, ' ').replace(/_\{[^}]*\}|_./g, ' ');
  const up = new Set(), low = new Set();
  for (const c of bare.match(/[A-Za-z]/g) || []) (c === c.toUpperCase() ? up : low).add(c.toLowerCase());
  return s.replace(/\\[a-zA-Z]+|_\{[^}]*\}|_.|[a-z]/g, (m) => (m.length === 1 && up.has(m) && !low.has(m) ? m.toUpperCase() : m));
}

export const _formulas = FORMULAS;
