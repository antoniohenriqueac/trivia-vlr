/**
 * Bordas do avatar (estilo "borda de nível"): um aro de metal com enfeites que saem para fora do círculo
 * (crista em cima, asas dos lados, gema embaixo). Desenhadas num quadro de 360×360 com o avatar (280) no
 * meio; quanto maior o nível (1 a 3), mais enfeite. As animações usam as classes `avx-*` do site.
 */
export interface TemaBorda {
  /** Metal: claro, médio e escuro. */
  metal: [string, string, string];
  gema: string;
  brilho: string;
}

export const TEMAS_BORDA: Record<string, TemaBorda> = {
  bronze: { metal: ['#f3c9a0', '#b9743a', '#5e3414'], gema: '#ff8a3d', brilho: '#ffb36b' },
  prata: { metal: ['#ffffff', '#aeb9c9', '#4a5568'], gema: '#6fd0ff', brilho: '#cfe9ff' },
  ouro: { metal: ['#fff3a6', '#e0a100', '#7a5200'], gema: '#ff4d5e', brilho: '#ffd84d' },
  ametista: { metal: ['#f0d9ff', '#a855f7', '#4c1d95'], gema: '#5dffb0', brilho: '#d9a8ff' },
  rubi: { metal: ['#ffd0d6', '#e11d48', '#6b0a1e'], gema: '#ffd84d', brilho: '#ff7a86' },
  gelo: { metal: ['#f2fdff', '#5cc8ff', '#155e8a'], gema: '#ffffff', brilho: '#a8e9ff' },
};

const C = 180;
const polar = (r: number, graus: number): [number, number] => [C + r * Math.cos((graus * Math.PI) / 180), C + r * Math.sin((graus * Math.PI) / 180)];
const p = (xy: [number, number]) => `${xy[0].toFixed(1)} ${xy[1].toFixed(1)}`;

/** Uma pena/lâmina saindo do aro, no ângulo `a` (0 = direita, -90 = cima), com a ponta puxada para cima. */
function lamina(a: number, len: number, larg: number): string {
  const b1 = polar(148, a + larg), b2 = polar(148, a - larg), ponta = polar(150 + len, a - larg * 1.6), meio = polar(150 + len * 0.45, a + larg * 0.9);
  return `M${p(b1)} Q${p(meio)} ${p(ponta)} L${p(b2)}Z`;
}

let serie = 0;
/** O desenho da borda (vai por cima do avatar, num svg de viewBox 0 0 360 360). */
export function bordaSvg(tema: TemaBorda, nivel: 1 | 2 | 3): string {
  const id = `bd${(++serie).toString(36)}`;
  const [claro, medio, escuro] = tema.metal;
  const metal = `url(#${id}m)`;
  // Asas: nível 2 tem três penas de cada lado; nível 3, cinco, maiores.
  const angulos = nivel === 1 ? [] : nivel === 2 ? [-18, -40, -62] : [8, -14, -36, -58, -78];
  const penas = angulos.map((a, i) => lamina(a, (nivel === 3 ? 46 : 30) - Math.abs(i - (angulos.length - 1) / 2) * (nivel === 3 ? 7 : 5), nivel === 3 ? 8 : 7)).join(' ');
  const asas = penas ? `<g fill="${metal}" stroke="${escuro}" stroke-width="2.5" stroke-linejoin="round"><path d="${penas}"/><path d="${penas}" transform="translate(360 0) scale(-1 1)"/></g>` : '';
  // Crista: um pico no nível 1, três no 2, coroa de cinco no 3.
  const picos = nivel === 1 ? [[0, 20]] : nivel === 2 ? [[-17, 16], [0, 30], [17, 16]] : [[-30, 14], [-15, 26], [0, 42], [15, 26], [30, 14]];
  const crista = picos
    .map(([dx, h]) => {
      const base = polar(150, -90 + dx * 0.42);
      return `M${(base[0] - 9).toFixed(1)} ${(base[1] + 4).toFixed(1)} L${base[0].toFixed(1)} ${(base[1] - h).toFixed(1)} L${(base[0] + 9).toFixed(1)} ${(base[1] + 4).toFixed(1)}Z`;
    })
    .join(' ');
  const gemaTopo = nivel >= 2 ? `<circle cx="180" cy="${nivel === 3 ? 22 : 30}" r="${nivel === 3 ? 7 : 5}" fill="${tema.gema}" stroke="${escuro}" stroke-width="2" class="avx-pulsa"/>` : '';
  // Embaixo: a placa com a gema (maior a cada nível).
  const g = 10 + nivel * 3;
  const placa = `<path d="M${180 - g * 2.4} 318 L${180 + g * 2.4} 318 L${180 + g * 1.3} ${326 + g} L180 ${332 + g * 1.25} L${180 - g * 1.3} ${326 + g}Z" fill="${metal}" stroke="${escuro}" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="M180 ${322 - g * 0.2} L${180 + g} ${326 + g * 0.35} L180 ${330 + g} L${180 - g} ${326 + g * 0.35}Z" fill="${tema.gema}" stroke="${escuro}" stroke-width="2"/>
    <path d="M180 ${322 - g * 0.2} L${180 + g} ${326 + g * 0.35} L180 ${326 + g * 0.35}Z" fill="#fff" opacity=".45"/>`;
  const rebites = nivel === 3 ? [45, 135, 225, 315].map((a) => `<circle cx="${polar(146, a)[0].toFixed(1)}" cy="${polar(146, a)[1].toFixed(1)}" r="5.5" fill="${tema.gema}" stroke="${escuro}" stroke-width="2"/>`).join('') : '';
  const aura = nivel === 3 ? `<circle cx="180" cy="180" r="158" fill="none" stroke="${tema.brilho}" stroke-width="10" opacity=".35" class="avx-pulsa"/>` : '';
  return `<defs><linearGradient id="${id}m" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${claro}"/><stop offset=".45" stop-color="${medio}"/><stop offset=".7" stop-color="${claro}"/><stop offset="1" stop-color="${escuro}"/></linearGradient></defs>
    ${aura}${asas}
    <path d="${crista}" fill="${metal}" stroke="${escuro}" stroke-width="2.5" stroke-linejoin="round"/>
    <circle cx="180" cy="180" r="146" fill="none" stroke="${escuro}" stroke-width="${12 + nivel * 2 + 5}"/>
    <circle cx="180" cy="180" r="146" fill="none" stroke="${metal}" stroke-width="${12 + nivel * 2}"/>
    <circle cx="180" cy="180" r="${146 - (12 + nivel * 2) / 2 + 2.5}" fill="none" stroke="#000" stroke-width="2" opacity=".35"/>
    <circle cx="180" cy="180" r="${146 + (12 + nivel * 2) / 2 - 3}" fill="none" stroke="#fff" stroke-width="1.5" opacity=".5"/>
    ${rebites}${gemaTopo}${placa}`;
}
