/**
 * Bordas do avatar: molduras de metal que saem para fora do círculo, cada uma com um tema próprio
 * (a forja do Ferro, o gladiador do Bronze, as espadas da Prata, a coroa e os louros do Ouro, a tecnologia
 * da Platina, os cristais do Diamante, as asas do Ascendente, o demônio do Imortal e o sol do Radiante).
 * Desenhadas num quadro de 440×440 com o avatar (280) no meio. Desenhos próprios do Trivia VLR.
 */
interface Tema {
  /** Metal: claro, médio e escuro. */
  metal: [string, string, string];
  /** Esmalte (a segunda cor): claro e escuro. */
  esmalte: [string, string];
  gema: string;
  brilho: string;
}

const T = (metal: [string, string, string], esmalte: [string, string], gema: string, brilho: string): Tema => ({ metal, esmalte, gema, brilho });
const TEMAS = {
  ferro: T(['#c2bbb2', '#6a645e', '#1d1a18'], ['#7a5646', '#2a1a12'], '#ff9a4d', '#ff8a3d'),
  bronze: T(['#f8d3ab', '#b9743a', '#48260d'], ['#c2462a', '#4a1208'], '#ffb347', '#ffb36b'),
  prata: T(['#ffffff', '#aab6c8', '#343d4e'], ['#4f86e0', '#13265a'], '#7fd8ff', '#cfe9ff'),
  ouro: T(['#fff6b0', '#e2a300', '#664200'], ['#dc3550', '#5a0c19'], '#ff5a6e', '#ffd84d'),
  platina: T(['#e0fffb', '#45bcb3', '#0a3f45'], ['#16707c', '#04262d'], '#8dfff2', '#4dfde9'),
  diamante: T(['#f7eeff', '#b488ff', '#2f1675'], ['#7fd6ff', '#3a3fd0'], '#c9f4ff', '#c7a6ff'),
  ascendente: T(['#dcffe9', '#32c176', '#07412a'], ['#0d8a57', '#052e1c'], '#f6ff7a', '#7dffb0'),
  imortal: T(['#ffc2cb', '#d81b4a', '#45060f'], ['#5a1146', '#12030c'], '#ffd84d', '#ff3d5e'),
  radiante: T(['#ffffff', '#ffe07a', '#a86a00'], ['#fff6d0', '#e29a00'], '#ffffff', '#fff0a0'),
  fogo: T(['#ffe2b0', '#e56a1c', '#360c04'], ['#ffb02e', '#a81c0c'], '#ffe45c', '#ff7a1f'),
  fenix: T(['#fff6cf', '#ffb300', '#5e1d00'], ['#ff7a1f', '#b3200e'], '#ffffff', '#ffb84d'),
  anfitriao: T(['#fff0e6', '#eb9a82', '#6c2a1b'], ['#e0407a', '#5c0f2c'], '#ff6fa3', '#ffb3c7'),
} satisfies Record<string, Tema>;

/** Lado do quadro com borda; o avatar (280) fica no meio. */
export const QUADRO_BORDA = 440;
const C = QUADRO_BORDA / 2;
/** Raio do meio do aro (o avatar tem raio 140) e o raio de fora. */
const R = 146;
const F = 155;

const rad = (g: number) => (g * Math.PI) / 180;
const pol = (r: number, graus: number): [number, number] => [C + r * Math.cos(rad(graus)), C + r * Math.sin(rad(graus))];
const p = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`;
const pp = (r: number, a: number) => p(...pol(r, a));
const espelho = (s: string) => `<g>${s}</g><g transform="translate(${QUADRO_BORDA} 0) scale(-1 1)">${s}</g>`;

/** As cores prontas para usar num desenho (os degradês levam o id da borda). */
interface Tinta extends Tema {
  m: string;
  e: string;
  cl: string;
  es: string;
  traco: string;
}

/** Lâmina (pena, chifre, folha, caco): nasce em (bx,by), aponta para `dir`, com a metade de cima chanfrada. */
function lam(t: Tinta, bx: number, by: number, dir: number, len: number, larg: number, fill: string, reta = false): string {
  const dx = Math.cos(rad(dir)), dy = Math.sin(rad(dir)), nx = dy, ny = -dx;
  const P = (f: number, s: number) => p(bx + dx * len * f + nx * larg * s, by + dy * len * f + ny * larg * s);
  const corpo = reta ? `M${P(0, 1)} L${P(0.5, 1.2)} L${P(1, 0)} L${P(0.42, -0.85)} L${P(0, -1)}Z` : `M${P(0, 1)} Q${P(0.55, 1.9)} ${P(1, 0.15)} Q${P(0.5, -0.35)} ${P(0, -1)}Z`;
  const chanfro = reta ? `M${P(0, 1)} L${P(0.5, 1.2)} L${P(1, 0)} L${P(0, 0)}Z` : `M${P(0, 1)} Q${P(0.55, 1.9)} ${P(1, 0.15)} Q${P(0.5, 0.55)} ${P(0, 0)}Z`;
  return `<path d="${corpo}" fill="${fill}" ${t.traco}/><path d="${chanfro}" fill="#fff" opacity=".3"/>`;
}

/** Gema lapidada (losango com facetas). */
function gema(t: Tinta, x: number, y: number, r: number, cls = ''): string {
  return `<g${cls ? ` class="${cls}"` : ''}><path d="M${x} ${y - r * 1.15} L${x + r} ${y} L${x} ${y + r * 1.15} L${x - r} ${y}Z" fill="${t.gema}" stroke="${t.es}" stroke-width="2"/>
    <path d="M${x} ${y - r * 1.15} L${x + r} ${y} L${x} ${y}Z" fill="#fff" opacity=".6"/><path d="M${x} ${y + r * 1.15} L${x - r} ${y} L${x} ${y}Z" fill="#000" opacity=".22"/></g>`;
}

/** Estrelinha de quatro pontas. */
const estrela = (x: number, y: number, r: number) =>
  `<path d="M${x} ${y - r} L${x + r * 0.25} ${y - r * 0.25} L${x + r} ${y} L${x + r * 0.25} ${y + r * 0.25} L${x} ${y + r} L${x - r * 0.25} ${y + r * 0.25} L${x - r} ${y} L${x - r * 0.25} ${y - r * 0.25}Z"/>`;
const faiscas = (pts: number[][], cor = '#fff') => `<g fill="${cor}" class="avx-pulsa">${pts.map(([x, y, r]) => estrela(x, y, r) + estrela(QUADRO_BORDA - x, y, r)).join('')}</g>`;

/** Faixa em arco por fora do aro (testeira, base de coroa). */
function faixa(t: Tinta, meia: number, alt: number, fill: string, centro = -90): string {
  const arco = (r: number, a1: number, a2: number) => {
    const pts: string[] = [];
    const n = Math.max(2, Math.round(Math.abs(a2 - a1) / 4));
    for (let i = 0; i <= n; i++) pts.push(pp(r, a1 + ((a2 - a1) * i) / n));
    return pts.join(' L');
  };
  return `<path d="M${arco(F + alt, centro - meia, centro + meia)} L${pp(F - 1, centro + meia + 6)} L${arco(F - 4, centro + meia, centro - meia)} L${pp(F - 1, centro - meia - 6)}Z" fill="${fill}" ${t.traco}/>`;
}

/** O aro: base escura, metal, friso de esmalte, entalhes e reflexo. */
function aro(t: Tinta, esp = 18, entalhes = 36): string {
  return `<circle cx="${C}" cy="${C}" r="${R}" fill="none" stroke="${t.es}" stroke-width="${esp + 5}"/>
    <circle cx="${C}" cy="${C}" r="${R}" fill="none" stroke="${t.m}" stroke-width="${esp}"/>
    <circle cx="${C}" cy="${C}" r="${R}" fill="none" stroke="${t.e}" stroke-width="${(esp * 0.3).toFixed(1)}"/>
    <circle cx="${C}" cy="${C}" r="${R}" fill="none" stroke="${t.es}" stroke-width="${(esp * 0.3).toFixed(1)}" stroke-dasharray="3 ${((2 * Math.PI * R) / entalhes - 3).toFixed(2)}" opacity=".7"/>
    <circle cx="${C}" cy="${C}" r="${R - esp / 2 + 2}" fill="none" stroke="#000" stroke-width="3" opacity=".4"/>
    <path d="M${pp(R + esp / 2 - 3, 200)} A${R + esp / 2 - 3} ${R + esp / 2 - 3} 0 0 1 ${pp(R + esp / 2 - 3, 340)}" fill="none" stroke="#fff" stroke-width="2.2" opacity=".65" stroke-linecap="round"/>`;
}

/** Escudo de baixo: placa de esmalte, placa de metal e a gema. */
function escudo(t: Tinta, g = 16): string {
  const y0 = C + R - 6;
  const placa = (k: number, alt: number, fill: string) =>
    `<path d="M${C - g * 2.6 * k} ${y0} L${C + g * 2.6 * k} ${y0} L${C + g * 1.5 * k} ${y0 + (9 + g) * alt} L${C} ${y0 + (15 + g * 1.35) * alt} L${C - g * 1.5 * k} ${y0 + (9 + g) * alt}Z" fill="${fill}" ${t.traco}/>`;
  return `${placa(1.28, 1.12, t.e)}${placa(1, 1, t.m)}<path d="M${C - g * 2.6} ${y0} L${C + g * 2.6} ${y0} L${C + g * 2.2} ${y0 + 5} L${C - g * 2.2} ${y0 + 5}Z" fill="#fff" opacity=".35"/>${gema(t, C, y0 + 8 + g * 0.6, g * 0.8)}`;
}

/** Espigão facetado no topo, com gema. */
function espigao(t: Tinta, h: number): string {
  const topo = C - F, w = 9 + h * 0.2, base = topo + 12, ombro = topo - h * 0.28, ponta = topo - h;
  return `<path d="M${C} ${base} L${C - w} ${ombro} L${C} ${ponta} L${C + w} ${ombro}Z" fill="${t.m}" ${t.traco}/>
    <path d="M${C} ${base} L${C - w} ${ombro} L${C} ${ponta}Z" fill="#fff" opacity=".32"/><path d="M${C} ${base} L${C + w} ${ombro} L${C} ${ponta}Z" fill="#000" opacity=".18"/>${gema(t, C, ombro, w * 0.5, 'avx-pulsa')}`;
}

/** Asa em três camadas (já espelhada): penas de metal atrás, de esmalte no meio e claras na frente. */
function asas(t: Tinta, n: number, L: number, reta = false, de = 12, ate = -46): string {
  const camada = (q: number, k: number, larg: number, fill: string, desloca: number) => {
    let s = '';
    for (let i = 0; i < q; i++) {
      const u = q === 1 ? 0.6 : i / (q - 1);
      const [x, y] = pol(R, de + (ate - de) * u + desloca);
      s += lam(t, x, y, -14 - 48 * u, L * k * (0.45 + 0.55 * u), larg, fill, reta);
    }
    return s;
  };
  const passo = n > 1 ? (de - ate) / (n - 1) / 2 : 0;
  return espelho(camada(n, 1, 14, t.m, 0) + (n > 1 ? camada(n - 1, 0.66, 11, t.e, -passo) : '') + camada(n, 0.4, 8, t.cl, passo * 0.3));
}

/** Caudas (já espelhadas): lâminas para baixo e para fora, ao lado do escudo. */
function caudas(t: Tinta, n: number, reta = false): string {
  let s = '';
  for (let i = 0; i < n; i++) {
    const [x, y] = pol(R, 62 - i * 20);
    s += lam(t, x, y, 52 - i * 22, 52 + i * 14, 10, i ? t.e : t.m, reta);
  }
  return espelho(s);
}

/** Gemas redondas presas no aro. */
function rebites(t: Tinta, angs: number[], r = 6): string {
  return angs.map((a) => {
    const [x, y] = pol(R, a);
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r + 2.5}" fill="${t.m}" stroke="${t.es}" stroke-width="2"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="${t.gema}"/><circle cx="${(x - r * 0.3).toFixed(1)}" cy="${(y - r * 0.3).toFixed(1)}" r="${(r * 0.35).toFixed(1)}" fill="#fff" opacity=".8"/>`;
  }).join('');
}

const aura = (id: string) => `<circle cx="${C}" cy="${C}" r="${C}" fill="url(#${id}h)" class="avx-pulsa"/>`;

// ---------------------------------------------------------------------------------------------------------
// As bordas. Cada uma devolve o que vai atrás do aro e o que vai na frente.
// ---------------------------------------------------------------------------------------------------------
/** `n`: a divisão (1 a 3); a cada divisão a borda ganha peças, e na 3 está completa. */
type Desenho = (t: Tinta, id: string, n: number) => { tras: string; frente: string; aro?: string };

/** Ferro: a engrenagem da forja, com parafusos e brasa. */
const ferro: Desenho = (t, _id, n) => {
  let dentes = '';
  const q = n === 1 ? 8 : 16;
  for (let k = 0; k < q; k++) {
    const a = (k * 360) / q + 11.25;
    dentes += `<path d="M${pp(150, a - 6.5)} L${pp(173, a - 4)} L${pp(173, a + 4)} L${pp(150, a + 6.5)}Z" fill="${t.m}" ${t.traco}/><path d="M${pp(168, a - 4)} L${pp(173, a - 4)} L${pp(173, a + 4)} L${pp(168, a + 4)}Z" fill="#fff" opacity=".25"/>`;
  }
  const parafusos = [0, 45, 135, 180, 225, 315].map((a) => {
    const [x, y] = pol(R, a);
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="6.5" fill="${t.metal[1]}" stroke="${t.es}" stroke-width="2"/><path d="M${p(x - 4, y - 2)} L${p(x + 4, y + 2)}" stroke="${t.es}" stroke-width="2"/>`;
  }).join('');
  const riscos = `<path d="M${pp(150, 250)} L${pp(142, 262)} M${pp(151, 20)} L${pp(143, 30)} M${pp(149, 110)} L${pp(144, 122)}" stroke="${t.es}" stroke-width="1.6" opacity=".7"/>`;
  const placa = `<path d="M${C - 40} 72 L${C - 28} 38 L${C + 28} 38 L${C + 40} 72Z" fill="${t.e}" ${t.traco}/><path d="M${C - 28} 38 L${C + 28} 38 L${C + 31} 46 L${C - 31} 46Z" fill="#fff" opacity=".22"/>
    <circle cx="${C - 24}" cy="62" r="3" fill="${t.metal[0]}"/><circle cx="${C + 24}" cy="62" r="3" fill="${t.metal[0]}"/>${gema(t, C, 56, 9, 'avx-pulsa')}`;
  return { tras: dentes, frente: parafusos + riscos + (n === 3 ? placa : '') + escudo(t, 11 + n) };
};

/** Bronze: o elmo do gladiador, com a crina em leque. */
const bronze: Desenho = (t, _id, n) => {
  let crina = '';
  const leque = n === 1 ? 22 : 44;
  for (let g = -leque; g <= leque; g += 11) {
    const [x, y] = pol(F - 4, -90 + g);
    crina += lam(t, x, y, -90 + g * 1.25, (n === 1 ? 40 : 58) - Math.abs(g) * 0.55, 9, Math.round(g / 11) % 2 ? t.m : t.e);
  }
  // Lâminas de machado dos lados: duas pontas retas, uma para cima e outra para baixo.
  const [mx, my] = pol(R, -2);
  const machado = espelho(lam(t, mx, my, -34, 62, 15, t.m, true) + lam(t, mx, my + 8, 30, 50, 13, t.m, true) + lam(t, mx, my + 2, -4, 34, 9, t.e, true));
  return { tras: crina + (n === 3 ? machado : ''), frente: faixa(t, n === 1 ? 30 : 50, 10, t.m) + rebites(t, [-128, -52], 4) + gema(t, C, C - F - 3, 8) + escudo(t, 14) };
};

/** Prata: duas espadas cruzadas atrás do aro e asas curtas. */
const prata: Desenho = (t, _id, n) => {
  const a = -52;
  const dx = Math.cos(rad(a)), dy = Math.sin(rad(a)), nx = -dy, ny = dx;
  const Q = (r: number, s: number) => p(C + dx * r + nx * s, C + dy * r + ny * s);
  const espada = `<path d="M${Q(120, 11)} L${Q(196, 11)} L${Q(226, 0)} L${Q(196, -11)} L${Q(120, -11)}Z" fill="${t.m}" ${t.traco}/><path d="M${Q(120, 0)} L${Q(226, 0)} L${Q(196, -11)} L${Q(120, -11)}Z" fill="#fff" opacity=".4"/>
    <path d="M${Q(-150, 6)} L${Q(-204, 6)} L${Q(-204, -6)} L${Q(-150, -6)}Z" fill="${t.e}" ${t.traco}/>
    <path d="M${Q(-158, 30)} L${Q(-170, 34)} L${Q(-172, -34)} L${Q(-158, -30)}Z" fill="${t.m}" ${t.traco}/>
    <circle cx="${(C - dx * 212).toFixed(1)}" cy="${(C - dy * 212).toFixed(1)}" r="10" fill="${t.m}" ${t.traco}/><circle cx="${(C - dx * 212).toFixed(1)}" cy="${(C - dy * 212).toFixed(1)}" r="4.5" fill="${t.gema}"/>`;
  return { tras: (n !== 2 ? asas(t, n === 1 ? 2 : 3, n === 1 ? 48 : 62, false, 22, -22) : '') + (n >= 2 ? espelho(espada) : ''), frente: faixa(t, 30, 9, t.e) + espigao(t, 22 + n * 4) + rebites(t, [180, 0], 5) + escudo(t, 15) };
};

/** Ouro: coroa, ramos de louro e a fita. */
const ouro: Desenho = (t, _id, n) => {
  let louro = '';
  for (let a = 66; a >= (n === 1 ? 6 : -50); a -= 11.6) {
    const [x, y] = pol(F - 2, a), [x2, y2] = pol(F - 5, a - 5.8);
    louro += lam(t, x, y, a - 52, 44, 9.5, t.m) + lam(t, x2, y2, a - 84, 28, 7, t.cl);
  }
  const fita = espelho(`<path d="M${C + 26} ${C + 150} L${C + 96} ${C + 176} L${C + 82} ${C + 190} L${C + 104} ${C + 206} L${C + 40} ${C + 192}Z" fill="${t.e}" ${t.traco}/><path d="M${C + 26} ${C + 150} L${C + 96} ${C + 176} L${C + 90} ${C + 182} L${C + 30} ${C + 162}Z" fill="#fff" opacity=".25"/>`);
  let coroa = '';
  const pts: string[] = [pp(F + 4, -122)];
  [[-26, 34], [-13, 46], [0, 62], [13, 46], [26, 34]].forEach(([g, h], i, v) => {
    const [x, y] = pol(F + 4, -90 + g);
    pts.push(p(x + g * 0.3, y - h));
    if (i < v.length - 1) pts.push(pp(F + 10, -90 + g + 6.5));
    coroa += `<circle cx="${(x + g * 0.3).toFixed(1)}" cy="${(y - h).toFixed(1)}" r="${g ? 5 : 6.5}" fill="${g ? t.cl : t.gema}" stroke="${t.es}" stroke-width="2"/>`;
  });
  pts.push(pp(F + 4, -58));
  const corpo = `<path d="M${pts.join(' L')} L${pp(F - 4, -58)} L${pp(F - 4, -90)} L${pp(F - 4, -122)}Z" fill="${t.m}" ${t.traco}/>`;
  const topo = n === 3 ? corpo + faixa(t, 33, 8, t.e) + coroa + gema(t, C, C - F - 22, 7, 'avx-pulsa') + rebites(t, [-112, -68], 3.5) : faixa(t, 26, 8, t.e) + espigao(t, 18 + n * 6);
  return { tras: espelho(louro) + (n >= 2 ? fita : ''), frente: topo + escudo(t, 13 + n) };
};

/** Platina: armadura tecnológica, com aletas retas e barras de energia. */
const platina: Desenho = (t, _id, n) => {
  let aletas = '';
  [[34, 30, 46], [14, 8, 66], [-8, -14, 74], [-30, -36, 58]].slice(n === 1 ? 1 : 0, n === 1 ? 3 : 4).forEach(([a, d, L]) => {
    const [x, y] = pol(R, a);
    aletas += lam(t, x, y, d, L, 12, t.m, true) + lam(t, x, y, d, L * 0.6, 7, t.e, true);
  });
  const antena = (() => {
    const [x, y] = pol(F - 4, -74);
    return lam(t, x, y, -62, 70, 10, t.m, true) + lam(t, x, y, -62, 40, 6, t.cl, true);
  })();
  const pe = (() => {
    const [x, y] = pol(R, 64);
    return lam(t, x, y, 70, 50, 10, t.m, true);
  })();
  const energia = `<circle cx="${C}" cy="${C}" r="168" fill="none" stroke="${t.brilho}" stroke-width="5" stroke-dasharray="30 101.95" stroke-dashoffset="-51" stroke-linecap="round" class="avx-pulsa"/>`;
  const nos = [-150, -30, 150, 30].map((a) => {
    const [x, y] = pol(R, a);
    return `<path d="M${p(x - 9, y)} L${p(x - 4.5, y - 8)} L${p(x + 4.5, y - 8)} L${p(x + 9, y)} L${p(x + 4.5, y + 8)} L${p(x - 4.5, y + 8)}Z" fill="${t.es}" stroke="${t.metal[0]}" stroke-width="1.5"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.5" fill="${t.brilho}" class="avx-pulsa"/>`;
  }).join('');
  const visor = `<path d="M${C - 34} ${C - F + 8} L${C - 20} ${C - F - 22} L${C} ${C - F - 6} L${C + 20} ${C - F - 22} L${C + 34} ${C - F + 8}Z" fill="${t.e}" ${t.traco}/><path d="M${C - 9} ${C - F - 4} L${C} ${C - F - 30} L${C + 9} ${C - F - 4} L${C} ${C - F + 8}Z" fill="${t.brilho}" stroke="${t.es}" stroke-width="2" class="avx-pulsa"/>`;
  return { tras: (n === 3 ? energia : '') + espelho(aletas + (n >= 2 ? antena : '') + (n === 3 ? pe : '')), frente: nos + visor + escudo(t, 13 + n), aro: aro(t, 18, 24) };
};

/** Diamante: cacos de cristal crescendo para todos os lados. */
const diamante: Desenho = (t, id, n) => {
  const cacos = [[-76, 50, 10, 4], [-62, 86, 14, 2], [-48, 60, 10, -6], [-34, 98, 15, 0], [-20, 64, 11, 6], [-6, 46, 9, 0], [12, 34, 8, 0], [48, 54, 11, 4], [66, 36, 8, 0]];
  let s = '';
  cacos.forEach(([a, L0, w, tilt], i) => {
    if (n === 1 && i % 2 === 0) return;
    const L = n === 3 ? L0 : L0 * (n === 2 ? 0.82 : 0.7);
    const [x, y] = pol(R - 2, a);
    s += `<g opacity=".95">${lam(t, x, y, a + tilt, L, w, i % 3 === 0 ? t.e : i % 3 === 1 ? t.m : t.cl, true)}</g>`;
  });
  const [tx, ty] = pol(R, -90);
  const meio = lam(t, tx, ty, -90, 78, 16, t.e, true);
  const frente = [[-104, 22], [-76, 22], [118, 16], [62, 16]].map(([a, L]) => lam(t, ...pol(F - 6, a), a, L, 7, t.cl, true)).join('');
  return { tras: (n === 3 ? aura(id) : '') + espelho(s) + (n >= 2 ? meio : ''), frente: frente + gema(t, C, C - F - 6, 9, 'avx-pulsa') + rebites(t, [180, 0], 5) + escudo(t, 14 + n) + (n === 3 ? faiscas([[70, 110, 7], [40, 250, 5], [140, 34, 5]]) : '') };
};

/** Ascendente: asas grandes e as setas subindo. */
const ascendente: Desenho = (t, id, n) => {
  let setas = '';
  for (let k = 0; k < n; k++) {
    const y = C - F + 2 - k * 19, w = 30 - k * 7;
    setas += `<path d="M${C - w} ${y + 8} L${C} ${y - 14} L${C + w} ${y + 8} L${C + w - 9} ${y + 14} L${C} ${y - 1} L${C - w + 9} ${y + 14}Z" fill="${k === 1 ? t.e : k ? t.cl : t.m}" ${t.traco}/>`;
  }
  return { tras: (n === 3 ? aura(id) : '') + asas(t, 3 + n, 64 + n * 15) + caudas(t, n - 1), frente: faixa(t, 42, 8, t.e) + setas + rebites(t, n === 1 ? [180, 0] : [150, 30, 212, 328]) + escudo(t, 14 + n) };
};

/** Imortal: chifres, asas de morcego e brasas. */
const imortal: Desenho = (t, id, n) => {
  const [b1x, b1y] = pol(150, -72), [b2x, b2y] = pol(150, -46);
  const chifre = `<path d="M${p(b1x, b1y)} C${p(b1x + 26, b1y - 46)} ${p(b1x + 80, b1y - 34)} ${p(b1x + 86, b1y - 78)} C${p(b1x + 112, b1y - 22)} ${p(b2x + 30, b2y - 6)} ${p(b2x, b2y)}Z" fill="${t.m}" ${t.traco}/>
    <path d="M${p(b1x, b1y)} C${p(b1x + 26, b1y - 46)} ${p(b1x + 80, b1y - 34)} ${p(b1x + 86, b1y - 78)} C${p(b1x + 84, b1y - 30)} ${p(b1x + 40, b1y - 12)} ${p(b1x + 12, b1y + 8)}Z" fill="#fff" opacity=".28"/>
    <path d="M${p(b1x + 24, b1y - 22)} L${p(b2x + 14, b2y - 14)} M${p(b1x + 48, b1y - 34)} L${p(b2x + 34, b2y - 30)} M${p(b1x + 68, b1y - 48)} L${p(b2x + 46, b2y - 50)}" stroke="${t.es}" stroke-width="2" opacity=".6" fill="none"/>`;
  const [px, py] = pol(150, -14), [qx, qy] = pol(150, 22);
  const T1 = [C + 212, C - 118], T2 = [C + 216, C - 34], T3 = [C + 200, C + 44];
  const asa = `<path d="M${p(px, py)} L${p(T1[0], T1[1])} Q${p(T1[0] - 22, T1[1] + 52)} ${p(T2[0], T2[1])} Q${p(T2[0] - 26, T2[1] + 44)} ${p(T3[0], T3[1])} Q${p(T3[0] - 30, T3[1] + 6)} ${p(qx, qy)}Z" fill="${t.e}" ${t.traco}/>
    <path d="M${p(px, py)} L${p(T1[0], T1[1])} Q${p(T1[0] - 22, T1[1] + 52)} ${p(T2[0], T2[1])}Z" fill="#fff" opacity=".1"/>
    ${[T1, T2, T3].map((q) => `<path d="M${p(px - 4, py + 10)} L${p(q[0], q[1])}" stroke="${t.es}" stroke-width="8" stroke-linecap="round"/><path d="M${p(px - 4, py + 10)} L${p(q[0], q[1])}" stroke="${t.m}" stroke-width="4.5" stroke-linecap="round"/>`).join('')}
    ${[T1, T2, T3].map((q) => `<circle cx="${q[0]}" cy="${q[1]}" r="4" fill="${t.gema}" stroke="${t.es}" stroke-width="1.5"/>`).join('')}`;
  const olho = `<path d="M${C - 22} ${C - F + 6} L${C} ${C - F - 34} L${C + 22} ${C - F + 6} L${C} ${C - F + 16}Z" fill="${t.e}" ${t.traco}/><path d="M${C - 9} ${C - F - 4} Q${C} ${C - F - 18} ${C + 9} ${C - F - 4} Q${C} ${C - F + 8} ${C - 9} ${C - F - 4}Z" fill="${t.gema}" stroke="${t.es}" stroke-width="1.6" class="avx-pulsa"/><path d="M${C} ${C - F - 11} L${C} ${C - F + 2}" stroke="${t.es}" stroke-width="2.4"/>`;
  return { tras: (n === 3 ? aura(id) : '') + espelho((n >= 2 ? asa : '') + chifre) + caudas(t, n === 1 ? 1 : 2), frente: olho + rebites(t, [150, 30, 212, 328]) + escudo(t, 15 + n) + (n === 3 ? faiscas([[60, 150, 5], [86, 60, 4], [44, 300, 4], [150, 22, 3.5]], t.gema) : '') };
};

/** Radiante: o sol girando atrás, asas de luz e a coroa. */
const radiante: Desenho = (t, id) => {
  let sol = '';
  for (let k = 0; k < 20; k++) {
    const a = k * 18, r = k % 2 ? 188 : 218;
    sol += `<path d="M${pp(150, a - 5)} L${pp(r, a)} L${pp(150, a + 5)}Z"/>`;
  }
  const raios = `<g fill="${t.brilho}" opacity=".6">${sol}<animateTransform attributeName="transform" type="rotate" from="0 ${C} ${C}" to="360 ${C} ${C}" dur="50s" repeatCount="indefinite"/></g>`;
  const chifres = espelho(lam(t, ...pol(F - 4, -72), -60, 52, 9, t.m) + lam(t, ...pol(F - 4, -58), -44, 34, 8, t.e));
  const halo = `<ellipse cx="${C}" cy="${C - F - 62}" rx="34" ry="9" fill="none" stroke="${t.es}" stroke-width="8"/><ellipse cx="${C}" cy="${C - F - 62}" rx="34" ry="9" fill="none" stroke="${t.cl}" stroke-width="4.5" class="avx-pulsa"/>`;
  return {
    tras: aura(id) + raios + asas(t, 7, 112) + caudas(t, 2) + chifres,
    frente: faixa(t, 46, 9, t.e) + halo + espigao(t, 46) + rebites(t, [150, 30, 212, 328]) + escudo(t, 19) + faiscas([[56, 120, 8], [36, 262, 6], [128, 30, 6], [92, 372, 5]]),
  };
};

/** Anfitrião (Indique um amigo): coração no topo e laço embaixo; cresce com o nível. */
const anfitriao = (nivel: 1 | 2 | 3): Desenho => (t, id) => {
  const s = 12 + nivel * 3, x = C, y = C - F - s * 0.9;
  const coracao = `<path d="M${x} ${y + s} C${x - s * 1.7} ${y - s * 0.1} ${x - s * 0.85} ${y - s * 1.3} ${x} ${y - s * 0.4} C${x + s * 0.85} ${y - s * 1.3} ${x + s * 1.7} ${y - s * 0.1} ${x} ${y + s}Z" fill="${t.gema}" stroke="${t.es}" stroke-width="2.4" class="avx-pulsa"/><path d="M${x - s * 0.75} ${y - s * 0.35} q${s * 0.2} ${-s * 0.4} ${s * 0.5} ${-s * 0.2}" stroke="#fff" stroke-width="2.5" fill="none" stroke-linecap="round" opacity=".8"/>`;
  const laco = espelho(`<path d="M${C + 22} ${C + 150} L${C + 80 + nivel * 6} ${C + 168} L${C + 68 + nivel * 6} ${C + 182} L${C + 86 + nivel * 6} ${C + 198} L${C + 34} ${C + 188}Z" fill="${t.e}" ${t.traco}/>`);
  const tras = (nivel === 3 ? aura(id) : '') + asas(t, nivel * 2, 40 + nivel * 22) + laco + (nivel >= 2 ? caudas(t, nivel - 1) : '');
  const frente = faixa(t, 22 + nivel * 8, 8, t.e) + (nivel === 3 ? espelho(lam(t, ...pol(F - 4, -68), -56, 40, 8, t.m)) : '') + coracao + (nivel >= 2 ? rebites(t, nivel === 3 ? [150, 30, 212, 328] : [180, 0], 5) : '') + escudo(t, 12 + nivel * 2) + (nivel === 3 ? faiscas([[60, 120, 7], [40, 260, 5], [130, 34, 5]]) : '');
  return { tras, frente };
};

/** Uma labareda: três línguas (vermelha, laranja e amarela) saindo de (bx,by) para `dir`. */
function labareda(t: Tinta, bx: number, by: number, dir: number, len: number, larg: number, vira = 1): string {
  const lingua = (k: number, fill: string, extra = '') => {
    const L = len * k, W = larg * (0.55 + 0.45 * k);
    const dx = Math.cos(rad(dir)), dy = Math.sin(rad(dir)), nx = dy * vira, ny = -dx * vira;
    const P = (f: number, s: number) => p(bx + dx * L * f + nx * W * s, by + dy * L * f + ny * W * s);
    return `<path d="M${P(0, 1)} C${P(0.3, 1.7)} ${P(0.55, 0.1)} ${P(1, 0.55)} C${P(0.72, -0.2)} ${P(0.38, -1.6)} ${P(0, -1)}Z" fill="${fill}"${extra}/>`;
  };
  return lingua(1, '#e2311c', ` ${t.traco}`) + lingua(0.7, '#ff8a1f') + `<g class="avx-pulsa">${lingua(0.42, '#ffe45c')}</g>`;
}

/** Labaredas em volta do aro, de `a1` a `a2` graus, puxando para cima (como fogo de verdade). */
function fogueira(t: Tinta, a1: number, a2: number, q: number, len: number, larg: number): string {
  let s = '';
  for (let k = 0; k < q; k++) {
    const a = a1 + ((a2 - a1) * k) / Math.max(1, q - 1);
    const L = len * (0.72 + 0.28 * Math.abs(Math.sin(k * 2.4 + 1)));
    // Quanto mais para o lado, mais a labareda dobra para cima.
    const [x, y] = pol(R + 2, a);
    s += labareda(t, x, y, a + (-90 - a) * 0.35, L, larg, k % 2 ? 1 : -1);
  }
  return s;
}

/** Sequência de dias: do aro em brasa (1) à fênix (5). */
const fogo = (nivel: number): Desenho => (t, id) => {
  const brasa = `<circle cx="${C}" cy="${C}" r="${R}" fill="none" stroke="${t.gema}" stroke-width="3" stroke-dasharray="2 14" opacity=".9" class="avx-pulsa"/>`;
  const fagulhas = (pts: number[][]) => `<g fill="${t.gema}" class="avx-pulsa">${pts.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/><circle cx="${QUADRO_BORDA - x}" cy="${y - 14}" r="${r * 0.8}"/>`).join('')}</g>`;
  if (nivel === 1) return { tras: fogueira(t, -112, -68, 3, 44, 12), frente: brasa + escudo(t, 12) };
  if (nivel === 2) return { tras: fogueira(t, -150, -30, 7, 56, 13), frente: brasa + rebites(t, [180, 0], 5) + escudo(t, 14) };
  if (nivel === 3) return { tras: fogueira(t, -200, 20, 13, 68, 14), frente: brasa + rebites(t, [180, 0], 5) + escudo(t, 15) + fagulhas([[70, 96, 4], [110, 40, 3]]) };
  if (nivel === 4)
    return {
      tras: aura(id) + fogueira(t, -236, 56, 19, 84, 15) + fogueira(t, -160, -20, 6, 50, 10),
      frente: brasa + rebites(t, [150, 30, 212, 328]) + espigao(t, 30) + escudo(t, 17) + fagulhas([[58, 110, 5], [96, 40, 4], [40, 200, 3.5]]),
    };
  // Fênix: asas de fogo, o penacho em cima e a cauda embaixo.
  const penacho = [-18, 0, 18].map((g) => lam(t, ...pol(F - 4, -90 + g), -90 + g * 1.6, g ? 44 : 64, 9, g ? t.e : t.m)).join('');
  const cauda = lam(t, ...pol(R, 90), 90, 62, 12, t.e) + espelho(lam(t, ...pol(R, 72), 64, 66, 11, t.m) + lam(t, ...pol(R, 54), 40, 54, 10, t.e));
  return {
    tras: aura(id) + fogueira(t, -150, -30, 9, 70, 13) + asas(t, 7, 112) + cauda,
    frente: brasa + faixa(t, 40, 9, t.e) + penacho + gema(t, C, C - F - 4, 9, 'avx-pulsa') + rebites(t, [150, 30, 212, 328]) + escudo(t, 18) + faiscas([[56, 120, 7], [36, 262, 5], [128, 30, 5]], t.gema),
  };
};

const DESENHOS: Record<string, { tema: Tema; desenho: Desenho; n: number }> = {
  anfitriao1: { tema: TEMAS.anfitriao, desenho: anfitriao(1), n: 1 },
  anfitriao2: { tema: TEMAS.anfitriao, desenho: anfitriao(2), n: 2 },
  anfitriao3: { tema: TEMAS.anfitriao, desenho: anfitriao(3), n: 3 },
  radiante: { tema: TEMAS.radiante, desenho: radiante, n: 3 },
  faisca: { tema: TEMAS.fogo, desenho: fogo(1), n: 1 },
  chama: { tema: TEMAS.fogo, desenho: fogo(2), n: 2 },
  fogueira: { tema: TEMAS.fogo, desenho: fogo(3), n: 3 },
  incendio: { tema: TEMAS.fogo, desenho: fogo(4), n: 3 },
  fenix: { tema: TEMAS.fenix, desenho: fogo(5), n: 3 },
};
// As ligas com divisão: "bronze1", "bronze2", "bronze3"...
for (const [k, desenho] of Object.entries({ ferro, bronze, prata, ouro, platina, diamante, ascendente, imortal })) {
  for (const n of [1, 2, 3]) DESENHOS[`${k}${n}`] = { tema: TEMAS[k as keyof typeof TEMAS], desenho, n };
}

/** Existe desenho para essa peça de `SKINS.borda`? */
export const temBorda = (idPeca: string): boolean => idPeca in DESENHOS;

let serie = 0;
/** O desenho da borda (vai por cima do avatar, num svg de viewBox 0 0 440 440); vazio se a peça não tem. */
export function bordaSvg(idPeca: string): string {
  const d = DESENHOS[idPeca];
  if (!d) return '';
  const id = `bd${(++serie).toString(36)}`;
  const [claro, medio, escuro] = d.tema.metal;
  const t: Tinta = { ...d.tema, m: `url(#${id}m)`, e: `url(#${id}e)`, cl: claro, es: escuro, traco: `stroke="${escuro}" stroke-width="2.2" stroke-linejoin="round"` };
  const r = d.desenho(t, id, d.n);
  return `<defs><linearGradient id="${id}m" x1="0" y1="0" x2=".85" y2="1"><stop offset="0" stop-color="${claro}"/><stop offset=".42" stop-color="${medio}"/><stop offset=".62" stop-color="${claro}"/><stop offset="1" stop-color="${escuro}"/></linearGradient>
    <linearGradient id="${id}e" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${d.tema.esmalte[0]}"/><stop offset="1" stop-color="${d.tema.esmalte[1]}"/></linearGradient>
    <radialGradient id="${id}h"><stop offset=".62" stop-color="${d.tema.brilho}" stop-opacity="0"/><stop offset=".68" stop-color="${d.tema.brilho}" stop-opacity=".6"/><stop offset="1" stop-color="${d.tema.brilho}" stop-opacity="0"/></radialGradient>
    <filter id="${id}s" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="4" stdDeviation="4" flood-color="#000" flood-opacity=".55"/></filter></defs>
    <g filter="url(#${id}s)">${r.tras}${r.aro ?? aro(t)}${r.frente}</g>`;
}
