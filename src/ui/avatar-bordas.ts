/**
 * Bordas do avatar (estilo "borda de armadura"): um aro de metal com enfeites que saem para fora do círculo
 * (crista ou coroa em cima, asas dos lados, placa com gema embaixo). Desenhadas num quadro de 400×400 com o
 * avatar (280) no meio. Cada borda é uma receita (`Borda`): quanto mais alta a liga, mais enfeite.
 * As animações usam as classes `avx-*` do site. Desenhos próprios do Trivia VLR.
 */
export interface TemaBorda {
  /** Metal: claro, médio e escuro. */
  metal: [string, string, string];
  gema: string;
  brilho: string;
}

export interface Borda {
  tema: TemaBorda;
  /** Penas de cada lado (0 = sem asas) e o comprimento da maior. */
  penas: number;
  pena: number;
  /** Picos em cima: 0, 1, 3 ou 5 (cinco = coroa) e a altura do pico do meio. */
  picos: number;
  pico: number;
  /** Espessura do aro. */
  aro: number;
  /** Tamanho da gema de baixo. */
  gema: number;
  /** Gemas presas no aro. */
  rebites?: number;
  /** Asas de cristal (pontudas) em vez de penas. */
  cristal?: boolean;
  /** Halo pulsando em volta. */
  aura?: boolean;
  /** Raios de luz atrás (a borda mais alta). */
  raios?: boolean;
}

const T = (metal: [string, string, string], gema: string, brilho: string): TemaBorda => ({ metal, gema, brilho });

export const TEMAS_BORDA = {
  ferro: T(['#a9a39c', '#5f5a55', '#25221f'], '#8c8279', '#b8b0a8'),
  bronze: T(['#f3c9a0', '#b9743a', '#5e3414'], '#ff8a3d', '#ffb36b'),
  prata: T(['#ffffff', '#aeb9c9', '#4a5568'], '#6fd0ff', '#cfe9ff'),
  ouro: T(['#fff3a6', '#e0a100', '#7a5200'], '#ff4d5e', '#ffd84d'),
  platina: T(['#d9fffb', '#3fb8b0', '#0f4f55'], '#b6fff4', '#7df3e6'),
  diamante: T(['#f3e6ff', '#b07cff', '#3d1f8f'], '#8fe3ff', '#d6b8ff'),
  ascendente: T(['#d8ffe6', '#2fbf71', '#0c5131'], '#f6ff7a', '#7dffb0'),
  imortal: T(['#ffd0d6', '#d81b4a', '#5c0a1c'], '#ffd84d', '#ff7a86'),
  radiante: T(['#fffdf0', '#ffd95a', '#a56a00'], '#ffffff', '#fff3a6'),
  /** Indique um amigo: ouro rosado com gema rosa. */
  anfitriao: T(['#ffe9dc', '#e8917a', '#7a3326'], '#ff4d8d', '#ffb3c7'),
} satisfies Record<string, TemaBorda>;

/** A receita de cada peça de `SKINS.borda` (pelo id). */
export const BORDAS: Record<string, Borda> = {
  anfitriao1: { tema: TEMAS_BORDA.anfitriao, penas: 0, pena: 0, picos: 1, pico: 22, aro: 14, gema: 12 },
  anfitriao2: { tema: TEMAS_BORDA.anfitriao, penas: 3, pena: 54, picos: 3, pico: 30, aro: 16, gema: 15, rebites: 2 },
  anfitriao3: { tema: TEMAS_BORDA.anfitriao, penas: 5, pena: 78, picos: 5, pico: 40, aro: 18, gema: 18, rebites: 4, aura: true },
  ferro: { tema: TEMAS_BORDA.ferro, penas: 0, pena: 0, picos: 0, pico: 0, aro: 14, gema: 9, rebites: 4 },
  bronze: { tema: TEMAS_BORDA.bronze, penas: 0, pena: 0, picos: 1, pico: 20, aro: 14, gema: 11 },
  prata: { tema: TEMAS_BORDA.prata, penas: 2, pena: 40, picos: 1, pico: 24, aro: 15, gema: 12 },
  ouro: { tema: TEMAS_BORDA.ouro, penas: 3, pena: 52, picos: 3, pico: 28, aro: 16, gema: 14 },
  platina: { tema: TEMAS_BORDA.platina, penas: 4, pena: 62, picos: 3, pico: 32, aro: 16, gema: 15, rebites: 2 },
  diamante: { tema: TEMAS_BORDA.diamante, penas: 4, pena: 72, picos: 3, pico: 36, aro: 17, gema: 16, rebites: 2, cristal: true },
  ascendente: { tema: TEMAS_BORDA.ascendente, penas: 5, pena: 76, picos: 5, pico: 36, aro: 17, gema: 17, rebites: 4 },
  imortal: { tema: TEMAS_BORDA.imortal, penas: 6, pena: 84, picos: 5, pico: 40, aro: 18, gema: 18, rebites: 4, aura: true },
  radiante: { tema: TEMAS_BORDA.radiante, penas: 7, pena: 92, picos: 5, pico: 44, aro: 19, gema: 19, rebites: 6, aura: true, raios: true },
};

/** Lado do quadro com borda; o avatar (280) fica no meio. */
export const QUADRO_BORDA = 400;
const C = QUADRO_BORDA / 2;
/** Raio do meio do aro (o avatar tem raio 140). */
const R = 146;

const rad = (g: number) => (g * Math.PI) / 180;
const polar = (r: number, graus: number): [number, number] => [C + r * Math.cos(rad(graus)), C + r * Math.sin(rad(graus))];
const p = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`;

/** Uma pena do lado direito: nasce no aro, no ângulo `a` (0 = direita, -90 = cima), e abre para fora e para cima. */
function pena(a: number, para: number, len: number, larg: number, cristal: boolean): { folha: string; veio: string } {
  const [bx, by] = polar(R + 2, a);
  const dir = rad(para);
  const dx = Math.cos(dir), dy = Math.sin(dir), nx = -dy, ny = dx;
  const tx = bx + dx * len, ty = by + dy * len;
  const folha = cristal
    ? `M${p(bx + nx * larg, by + ny * larg)} L${p(bx + dx * len * 0.55 + nx * larg * 1.25, by + dy * len * 0.55 + ny * larg * 1.25)} L${p(tx, ty)} L${p(bx + dx * len * 0.5 - nx * larg * 0.9, by + dy * len * 0.5 - ny * larg * 0.9)} L${p(bx - nx * larg, by - ny * larg)}Z`
    : `M${p(bx + nx * larg, by + ny * larg)} Q${p(bx + dx * len * 0.6 + nx * larg * 1.9, by + dy * len * 0.6 + ny * larg * 1.9)} ${p(tx, ty)} Q${p(bx + dx * len * 0.5 - nx * larg * 0.5, by + dy * len * 0.5 - ny * larg * 0.5)} ${p(bx - nx * larg, by - ny * larg)}Z`;
  return { folha, veio: `M${p(bx, by)} L${p(bx + dx * len * 0.78, by + dy * len * 0.78)}` };
}

let serie = 0;
/** O desenho da borda (vai por cima do avatar, num svg de viewBox 0 0 400 400). */
export function bordaSvg(b: Borda): string {
  const id = `bd${(++serie).toString(36)}`;
  const [claro, medio, escuro] = b.tema.metal;
  const metal = `url(#${id}m)`;
  const traco = `stroke="${escuro}" stroke-width="2.5" stroke-linejoin="round"`;

  // Asas: as penas se abrem em leque do lado (de um pouco abaixo do meio até perto do topo); a do meio é a maior.
  let asas = '';
  if (b.penas > 0) {
    // Nascem ao longo do aro (de pouco abaixo do meio até perto do topo) e todas apontam para cima e para
    // fora, cada vez mais em pé e mais compridas: o conjunto forma uma asa aberta, não espinhos.
    const de = 14, ate = -50;
    const folhas: string[] = [], veios: string[] = [];
    for (let i = 0; i < b.penas; i++) {
      const t = b.penas === 1 ? 0.6 : i / (b.penas - 1);
      const f = pena(de + (ate - de) * t, -22 - 42 * t, b.pena * (0.42 + 0.58 * t), b.cristal ? 11 : 13, !!b.cristal);
      folhas.push(f.folha);
      veios.push(f.veio);
    }
    // De baixo para cima, para as de cima ficarem na frente.
    const lado = `<path d="${folhas.join(' ')}" fill="${metal}" ${traco}/><path d="${veios.join(' ')}" stroke="${escuro}" stroke-width="1.5" opacity=".45" fill="none"/>`;
    asas = `<g>${lado}</g><g transform="translate(${QUADRO_BORDA} 0) scale(-1 1)">${lado}</g>`;
  }

  // Crista: um pico, três, ou coroa de cinco (com gema no do meio).
  const alturas = b.picos === 1 ? [[0, 1]] : b.picos === 3 ? [[-14, 0.55], [0, 1], [14, 0.55]] : b.picos === 5 ? [[-25, 0.4], [-13, 0.68], [0, 1], [13, 0.68], [25, 0.4]] : [];
  const crista = alturas
    .map(([g, k]) => {
      const [x, y] = polar(R + b.aro / 2 - 2, -90 + g);
      const l = 10 + k * 3;
      return `M${p(x - l, y + 5)} L${p(x + g * 0.25, y - b.pico * k)} L${p(x + l, y + 5)}Z`;
    })
    .join(' ');
  const topo = C - R - b.aro / 2;
  const gemaTopo = b.picos >= 3 ? `<path d="M${C} ${topo - b.pico * 0.62} l6 8 l-6 9 l-6 -9Z" fill="${b.tema.gema}" stroke="${escuro}" stroke-width="2" class="avx-pulsa"/>` : '';

  // Embaixo: a placa com a gema.
  const g = b.gema, y0 = C + R - 4;
  const placa = `<path d="M${C - g * 2.5} ${y0} L${C + g * 2.5} ${y0} L${C + g * 1.35} ${y0 + 8 + g} L${C} ${y0 + 13 + g * 1.3} L${C - g * 1.35} ${y0 + 8 + g}Z" fill="${metal}" ${traco}/>
    <path d="M${C} ${y0 + 3} L${C + g} ${y0 + 6 + g * 0.5} L${C} ${y0 + 9 + g} L${C - g} ${y0 + 6 + g * 0.5}Z" fill="${b.tema.gema}" stroke="${escuro}" stroke-width="2"/>
    <path d="M${C} ${y0 + 3} L${C + g} ${y0 + 6 + g * 0.5} L${C} ${y0 + 6 + g * 0.5}Z" fill="#fff" opacity=".45"/>`;

  const n = b.rebites ?? 0;
  const angs = n === 2 ? [150, 30] : n === 4 ? [140, 40, 215, 325] : n === 6 ? [140, 40, 180, 0, 215, 325] : [];
  const rebites = angs
    .map((a) => {
      const [x, y] = polar(R, a);
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(b.aro * 0.3).toFixed(1)}" fill="${b.tema.gema}" stroke="${escuro}" stroke-width="2"/>`;
    })
    .join('');
  const aura = b.aura ? `<circle cx="${C}" cy="${C}" r="${R + b.aro / 2 + 4}" fill="none" stroke="${b.tema.brilho}" stroke-width="10" opacity=".4" class="avx-pulsa"/>` : '';
  const raios = b.raios
    ? `<g fill="${b.tema.brilho}" opacity=".5" class="avx-pulsa">${[-90, -128, -52, -160, -20].map((a) => {
        const [x1, y1] = polar(R, a - 3), [x2, y2] = polar(R, a + 3), [x3, y3] = polar(a === -90 ? 198 : 192, a);
        return `<path d="M${p(x1, y1)} L${p(x3, y3)} L${p(x2, y2)}Z"/>`;
      }).join('')}</g>`
    : '';
  return `<defs><linearGradient id="${id}m" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${claro}"/><stop offset=".45" stop-color="${medio}"/><stop offset=".7" stop-color="${claro}"/><stop offset="1" stop-color="${escuro}"/></linearGradient></defs>
    ${raios}${aura}${asas}
    ${crista ? `<path d="${crista}" fill="${metal}" ${traco}/>` : ''}
    <circle cx="${C}" cy="${C}" r="${R}" fill="none" stroke="${escuro}" stroke-width="${b.aro + 5}"/>
    <circle cx="${C}" cy="${C}" r="${R}" fill="none" stroke="${metal}" stroke-width="${b.aro}"/>
    <circle cx="${C}" cy="${C}" r="${R - b.aro / 2 + 2.5}" fill="none" stroke="#000" stroke-width="2" opacity=".35"/>
    <circle cx="${C}" cy="${C}" r="${R + b.aro / 2 - 3}" fill="none" stroke="#fff" stroke-width="1.5" opacity=".5"/>
    ${rebites}${gemaTopo}${placa}`;
}
