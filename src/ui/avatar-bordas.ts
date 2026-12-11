/**
 * Bordas do avatar (estilo "armadura de liga"): um aro de metal trabalhado com peças que saem para fora do
 * círculo: elmo com espigão e chifres em cima, asas em camadas dos lados, escudo com gema e caudas embaixo.
 * Desenhadas num quadro de 400×400 com o avatar (280) no meio. Cada borda é uma receita (`Borda`): quanto
 * mais alta a liga, mais peças. As animações usam as classes `avx-*` do site. Desenhos próprios do Trivia VLR.
 */
export interface TemaBorda {
  /** Metal: claro, médio e escuro. */
  metal: [string, string, string];
  /** Esmalte (a segunda cor, das peças de dentro): claro e escuro. */
  esmalte: [string, string];
  gema: string;
  brilho: string;
}

export interface Borda {
  tema: TemaBorda;
  /** Penas grandes de cada lado (0 = sem asas) e o comprimento da maior. */
  asas: number;
  pena: number;
  /** Altura do espigão do elmo. */
  espigao: number;
  /** Pares de chifres ao lado do espigão (0 a 2). */
  chifres: number;
  /** Pares de caudas ao lado do escudo de baixo (0 a 2). */
  caudas: number;
  /** Espessura do aro. */
  aro: number;
  /** Tamanho da gema de baixo. */
  gema: number;
  /** Gemas presas no aro. */
  rebites?: number;
  /** Peças de cristal (retas e pontudas) em vez de penas curvas. */
  cristal?: boolean;
  /** Halo de luz em volta. */
  aura?: boolean;
  /** Raios de luz atrás. */
  raios?: boolean;
  /** Faíscas piscando. */
  faiscas?: boolean;
}

const T = (metal: [string, string, string], esmalte: [string, string], gema: string, brilho: string): TemaBorda => ({ metal, esmalte, gema, brilho });

export const TEMAS_BORDA = {
  ferro: T(['#b9b2aa', '#6a645e', '#211e1b'], ['#7a5646', '#2d1c14'], '#d08a52', '#b8b0a8'),
  bronze: T(['#f6cfa6', '#b9743a', '#4e2a10'], ['#a2481f', '#3a1608'], '#ffb347', '#ffb36b'),
  prata: T(['#ffffff', '#aab6c8', '#3c4658'], ['#4f86e0', '#152a5a'], '#7fd8ff', '#cfe9ff'),
  ouro: T(['#fff6b0', '#e2a300', '#6e4800'], ['#dc3550', '#5a0c19'], '#ff5a6e', '#ffd84d'),
  platina: T(['#e0fffb', '#45bcb3', '#0c474d'], ['#1d8b97', '#06323a'], '#b6fff4', '#7df3e6'),
  diamante: T(['#f5eaff', '#b488ff', '#35197f'], ['#5868ff', '#181c72'], '#9be8ff', '#d6b8ff'),
  ascendente: T(['#dcffe9', '#32c176', '#094a2b'], ['#0d8a57', '#052e1c'], '#f6ff7a', '#7dffb0'),
  imortal: T(['#ffd3d9', '#dc1e4d', '#520817'], ['#5a1146', '#18040f'], '#ffd84d', '#ff7a86'),
  radiante: T(['#fffef2', '#ffdc62', '#9c6200'], ['#fff2bd', '#d98a00'], '#ffffff', '#fff3a6'),
  /** Indique um amigo: ouro rosado com esmalte rosa. */
  anfitriao: T(['#fff0e6', '#eb9a82', '#74301f'], ['#e0407a', '#5c0f2c'], '#ff6fa3', '#ffb3c7'),
} satisfies Record<string, TemaBorda>;

/** A receita de cada peça de `SKINS.borda` (pelo id). */
export const BORDAS: Record<string, Borda> = {
  anfitriao1: { tema: TEMAS_BORDA.anfitriao, asas: 2, pena: 36, espigao: 24, chifres: 0, caudas: 0, aro: 15, gema: 13 },
  anfitriao2: { tema: TEMAS_BORDA.anfitriao, asas: 4, pena: 62, espigao: 36, chifres: 1, caudas: 1, aro: 17, gema: 16, rebites: 2 },
  anfitriao3: { tema: TEMAS_BORDA.anfitriao, asas: 6, pena: 88, espigao: 44, chifres: 2, caudas: 2, aro: 18, gema: 18, rebites: 4, aura: true, faiscas: true },
  ferro: { tema: TEMAS_BORDA.ferro, asas: 0, pena: 0, espigao: 16, chifres: 0, caudas: 0, aro: 15, gema: 11, rebites: 4 },
  bronze: { tema: TEMAS_BORDA.bronze, asas: 2, pena: 34, espigao: 22, chifres: 0, caudas: 0, aro: 15, gema: 12 },
  prata: { tema: TEMAS_BORDA.prata, asas: 3, pena: 48, espigao: 28, chifres: 1, caudas: 0, aro: 16, gema: 13 },
  ouro: { tema: TEMAS_BORDA.ouro, asas: 4, pena: 60, espigao: 34, chifres: 1, caudas: 1, aro: 17, gema: 15 },
  platina: { tema: TEMAS_BORDA.platina, asas: 4, pena: 70, espigao: 38, chifres: 1, caudas: 1, aro: 17, gema: 16, rebites: 2 },
  diamante: { tema: TEMAS_BORDA.diamante, asas: 5, pena: 80, espigao: 42, chifres: 2, caudas: 1, aro: 18, gema: 17, rebites: 2, cristal: true, aura: true },
  ascendente: { tema: TEMAS_BORDA.ascendente, asas: 5, pena: 84, espigao: 42, chifres: 2, caudas: 2, aro: 18, gema: 17, rebites: 4, aura: true },
  imortal: { tema: TEMAS_BORDA.imortal, asas: 6, pena: 90, espigao: 44, chifres: 2, caudas: 2, aro: 19, gema: 18, rebites: 4, aura: true, faiscas: true },
  radiante: { tema: TEMAS_BORDA.radiante, asas: 7, pena: 96, espigao: 46, chifres: 2, caudas: 2, aro: 19, gema: 19, rebites: 4, aura: true, raios: true, faiscas: true },
};

/** Lado do quadro com borda; o avatar (280) fica no meio. */
export const QUADRO_BORDA = 400;
const C = QUADRO_BORDA / 2;
/** Raio do meio do aro (o avatar tem raio 140). */
const R = 146;

const rad = (g: number) => (g * Math.PI) / 180;
const polar = (r: number, graus: number): [number, number] => [C + r * Math.cos(rad(graus)), C + r * Math.sin(rad(graus))];
const p = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`;

/**
 * Uma lâmina (pena, chifre ou cauda): nasce em (bx,by), aponta para `dir` graus, com `len` de comprimento e
 * `larg` de meia largura na base. Sai com a metade de cima mais clara (o chanfro), para parecer metal dobrado.
 */
function lamina(bx: number, by: number, dir: number, len: number, larg: number, fill: string, escuro: string, reta = false): string {
  const dx = Math.cos(rad(dir)), dy = Math.sin(rad(dir)), nx = dy, ny = -dx; // n aponta para "cima" da lâmina (no lado direito)
  const P = (f: number, s: number) => p(bx + dx * len * f + nx * larg * s, by + dy * len * f + ny * larg * s);
  const corpo = reta
    ? `M${P(0, 1)} L${P(0.5, 1.2)} L${P(1, 0)} L${P(0.42, -0.85)} L${P(0, -1)}Z`
    : `M${P(0, 1)} Q${P(0.55, 1.9)} ${P(1, 0.15)} Q${P(0.5, -0.35)} ${P(0, -1)}Z`;
  const chanfro = reta ? `M${P(0, 1)} L${P(0.5, 1.2)} L${P(1, 0)} L${P(0, 0)}Z` : `M${P(0, 1)} Q${P(0.55, 1.9)} ${P(1, 0.15)} Q${P(0.5, 0.55)} ${P(0, 0)}Z`;
  return `<path d="${corpo}" fill="${fill}" stroke="${escuro}" stroke-width="2.2" stroke-linejoin="round"/><path d="${chanfro}" fill="#fff" opacity=".3"/>`;
}

let serie = 0;
/** O desenho da borda (vai por cima do avatar, num svg de viewBox 0 0 400 400). */
export function bordaSvg(b: Borda): string {
  const id = `bd${(++serie).toString(36)}`;
  const [claro, medio, escuro] = b.tema.metal;
  const [esmC, esmE] = b.tema.esmalte;
  const metal = `url(#${id}m)`, esmalte = `url(#${id}e)`;
  const traco = `stroke="${escuro}" stroke-width="2.2" stroke-linejoin="round"`;
  const fora = R + b.aro / 2; // raio de fora do aro
  const espelho = (lado: string) => `<g>${lado}</g><g transform="translate(${QUADRO_BORDA} 0) scale(-1 1)">${lado}</g>`;

  // ---- Asas: três camadas (as de trás grandes e de metal, as do meio de esmalte, as da frente curtas e claras).
  let asas = '';
  if (b.asas > 0) {
    const de = 12, ate = -46;
    const camada = (n: number, k: number, larg: number, fill: string, desloca: number) => {
      let s = '';
      for (let i = 0; i < n; i++) {
        const t = n === 1 ? 0.6 : i / (n - 1);
        const a = de + (ate - de) * t + desloca;
        const [x, y] = polar(R, a);
        s += lamina(x, y, -16 - 46 * t, b.pena * k * (0.45 + 0.55 * t), larg, fill, escuro, b.cristal);
      }
      return s;
    };
    const passo = b.asas > 1 ? (de - ate) / (b.asas - 1) / 2 : 0;
    asas = espelho(camada(b.asas, 1, 13, metal, 0) + (b.asas > 1 ? camada(b.asas - 1, 0.66, 10, esmalte, -passo) : '') + camada(b.asas, 0.4, 7.5, claro, passo * 0.3));
  }

  // ---- Caudas: lâminas para baixo e para fora, ao lado do escudo.
  let caudas = '';
  for (let i = 0; i < b.caudas; i++) {
    const [x, y] = polar(R, 62 - i * 20);
    caudas += lamina(x, y, 52 - i * 22, 34 + i * 12 + b.gema, 9, i ? esmalte : metal, escuro, b.cristal);
  }
  if (caudas) caudas = espelho(caudas);

  // ---- Elmo: testeira acompanhando o aro, chifres e o espigão facetado com gema.
  const topo = C - fora;
  let chifres = '';
  for (let i = 0; i < b.chifres; i++) {
    const g = 17 + i * 15;
    const [x, y] = polar(fora - 4, -90 + g);
    chifres += lamina(x, y, -90 + g + 12, b.espigao * (0.82 - i * 0.24) + 6, 9 - i, i ? esmalte : metal, escuro, b.cristal);
  }
  if (chifres) chifres = espelho(chifres);
  const arco = (r: number, a1: number, a2: number) => {
    const pts: string[] = [];
    for (let a = a1; a2 > a1 ? a <= a2 : a >= a2; a += a2 > a1 ? 4 : -4) pts.push(p(...polar(r, a)));
    return pts.join(' L');
  };
  const meia = 20 + b.chifres * 12;
  const testeira = `<path d="M${arco(fora + 9, -90 - meia, -90 + meia)} L${p(...polar(fora - 1, -90 + meia + 7))} L${arco(fora - 3, -90 + meia, -90 - meia)} L${p(...polar(fora - 1, -90 - meia - 7))}Z" fill="${esmalte}" ${traco}/>`;
  const h = b.espigao, w = 9 + h * 0.2, base = topo + 12, ombro = topo - h * 0.28, ponta = topo - h;
  const espigao = `<path d="M${C} ${base} L${C - w} ${ombro} L${C} ${ponta} L${C + w} ${ombro}Z" fill="${metal}" ${traco}/>
    <path d="M${C} ${base} L${C - w} ${ombro} L${C} ${ponta}Z" fill="#fff" opacity=".32"/>
    <path d="M${C} ${base} L${C + w} ${ombro} L${C} ${ponta}Z" fill="#000" opacity=".18"/>
    <path d="M${C} ${ombro - w * 0.75} L${C + w * 0.48} ${ombro} L${C} ${ombro + w * 0.8} L${C - w * 0.48} ${ombro}Z" fill="${b.tema.gema}" stroke="${escuro}" stroke-width="1.6" class="avx-pulsa"/>`;

  // ---- Escudo de baixo: placa de esmalte, placa de metal e a gema facetada.
  const g = b.gema, y0 = C + R - 6;
  const placa = (k: number, alt: number, fill: string) =>
    `<path d="M${C - g * 2.6 * k} ${y0} L${C + g * 2.6 * k} ${y0} L${C + g * 1.5 * k} ${y0 + (9 + g) * alt} L${C} ${y0 + (15 + g * 1.35) * alt} L${C - g * 1.5 * k} ${y0 + (9 + g) * alt}Z" fill="${fill}" ${traco}/>`;
  const gy = y0 + 7 + g * 0.55;
  const escudo = `${placa(1.28, 1.12, esmalte)}${placa(1, 1, metal)}
    <path d="M${C - g * 2.6} ${y0} L${C + g * 2.6} ${y0} L${C + g * 2.2} ${y0 + 5} L${C - g * 2.2} ${y0 + 5}Z" fill="#fff" opacity=".35"/>
    <path d="M${C} ${gy - g * 0.75} L${C + g * 0.95} ${gy} L${C} ${gy + g * 0.85} L${C - g * 0.95} ${gy}Z" fill="${b.tema.gema}" stroke="${escuro}" stroke-width="2"/>
    <path d="M${C} ${gy - g * 0.75} L${C + g * 0.95} ${gy} L${C} ${gy}Z" fill="#fff" opacity=".55"/>
    <path d="M${C} ${gy + g * 0.85} L${C - g * 0.95} ${gy} L${C} ${gy}Z" fill="#000" opacity=".2"/>`;

  // ---- Aro: base escura, metal, friso de esmalte, entalhes e luz.
  const aro = `<circle cx="${C}" cy="${C}" r="${R}" fill="none" stroke="${escuro}" stroke-width="${b.aro + 5}"/>
    <circle cx="${C}" cy="${C}" r="${R}" fill="none" stroke="${metal}" stroke-width="${b.aro}"/>
    <circle cx="${C}" cy="${C}" r="${R}" fill="none" stroke="${esmalte}" stroke-width="${(b.aro * 0.3).toFixed(1)}"/>
    <circle cx="${C}" cy="${C}" r="${R}" fill="none" stroke="${escuro}" stroke-width="${(b.aro * 0.3).toFixed(1)}" stroke-dasharray="3 ${((2 * Math.PI * R) / 36 - 3).toFixed(2)}" opacity=".7"/>
    <circle cx="${C}" cy="${C}" r="${R - b.aro / 2 + 2}" fill="none" stroke="#000" stroke-width="3" opacity=".4"/>
    <path d="M${p(...polar(fora - 3, 200))} A${fora - 3} ${fora - 3} 0 0 1 ${p(...polar(fora - 3, 340))}" fill="none" stroke="#fff" stroke-width="2.2" opacity=".65" stroke-linecap="round"/>`;

  const n = b.rebites ?? 0;
  const angs = n === 2 ? [180, 0] : n === 4 ? [150, 30, 212, 328] : [];
  const rebites = angs
    .map((a) => {
      const [x, y] = polar(R, a);
      const r = b.aro * 0.36;
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(r + 2.5).toFixed(1)}" fill="${metal}" stroke="${escuro}" stroke-width="2"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" fill="${b.tema.gema}"/><circle cx="${(x - r * 0.3).toFixed(1)}" cy="${(y - r * 0.3).toFixed(1)}" r="${(r * 0.35).toFixed(1)}" fill="#fff" opacity=".8"/>`;
    })
    .join('');

  const aura = b.aura ? `<circle cx="${C}" cy="${C}" r="${C}" fill="url(#${id}h)" class="avx-pulsa"/>` : '';
  const raios = b.raios
    ? `<g fill="${b.tema.brilho}" opacity=".55" class="avx-pulsa">${[-90, -118, -62, -146, -34, 180, 0].map((a) => {
        const [x1, y1] = polar(R, a - 3.5), [x2, y2] = polar(R, a + 3.5), [x3, y3] = polar(198, a);
        return `<path d="M${p(x1, y1)} L${p(x3, y3)} L${p(x2, y2)}Z"/>`;
      }).join('')}</g>`
    : '';
  const faiscas = b.faiscas
    ? `<g fill="#fff" class="avx-pulsa">${[[58, 96, 6], [342, 96, 6], [36, 232, 4.5], [364, 232, 4.5], [112, 30, 4], [288, 30, 4]]
        .map(([x, y, r]) => `<path d="M${x} ${y - r} L${x + r * 0.28} ${y - r * 0.28} L${x + r} ${y} L${x + r * 0.28} ${y + r * 0.28} L${x} ${y + r} L${x - r * 0.28} ${y + r * 0.28} L${x - r} ${y} L${x - r * 0.28} ${y - r * 0.28}Z"/>`)
        .join('')}</g>`
    : '';

  return `<defs><linearGradient id="${id}m" x1="0" y1="0" x2=".85" y2="1"><stop offset="0" stop-color="${claro}"/><stop offset=".42" stop-color="${medio}"/><stop offset=".62" stop-color="${claro}"/><stop offset="1" stop-color="${escuro}"/></linearGradient>
    <linearGradient id="${id}e" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${esmC}"/><stop offset="1" stop-color="${esmE}"/></linearGradient>
    <radialGradient id="${id}h"><stop offset=".7" stop-color="${b.tema.brilho}" stop-opacity="0"/><stop offset=".74" stop-color="${b.tema.brilho}" stop-opacity=".55"/><stop offset="1" stop-color="${b.tema.brilho}" stop-opacity="0"/></radialGradient></defs>
    ${aura}${raios}${asas}${caudas}${chifres}${testeira}
    ${aro}${rebites}${espigao}${escudo}${faiscas}`;
}
