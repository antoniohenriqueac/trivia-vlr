/**
 * Avatar do site: quem não quer (ou não tem) a foto do Discord/Google monta um, escolhendo um
 * fundo e uma figura. Fica guardado como um código curto ("av:<fundo>:<figura>"), que viaja no
 * lugar do endereço da foto: não há upload nem imagem de terceiros, então não precisa de moderação.
 */

import { ORDEM_SKIN, SKINS, type Skin } from './skins';
import { lerPixel, pixelAleatorio, type BonecoPixel } from './avatar-pixel';

/** Cores de fundo (duas por avatar: um degradê). */
export const FUNDOS_AVATAR: readonly [string, string][] = [
  ['#ff4d5e', '#b3122a'],
  ['#ff8a3d', '#c2410c'],
  ['#ffd166', '#c58a00'],
  ['#46d38a', '#0f7a47'],
  ['#2dd4bf', '#0f766e'],
  ['#4da3ff', '#1d4ed8'],
  ['#7a5cff', '#3b1fb8'],
  ['#c56bff', '#7e22ce'],
  ['#ff6fb5', '#be185d'],
  ['#94a3b8', '#475569'],
  ['#3a4254', '#141821'],
  ['#f5f5f4', '#a8a29e'],
];

export const FIGURAS_AVATAR: readonly string[] = ['🎯', '🔥', '⚡', '💀', '👑', '🦊', '🐺', '🦉', '🐉', '🤖', '👻', '🎮', '🧠', '💎', '🌙', '⭐', '🍀', '🗡️', '🛡️', '🚀', '🐱', '🐶', '🦈', '🎧'];

export const codigoAvatar = (fundo: number, figura: number) => `av:${fundo}:${figura}`;

/** Lê um código de avatar; null se não for um (ou estiver fora das listas). */
export function lerAvatar(s: unknown): { fundo: number; figura: number } | null {
  const m = typeof s === 'string' ? /^av:(\d{1,2}):(\d{1,2})$/.exec(s) : null;
  if (!m) return null;
  const fundo = Number(m[1]);
  const figura = Number(m[2]);
  return fundo < FUNDOS_AVATAR.length && figura < FIGURAS_AVATAR.length ? { fundo, figura } : null;
}

/**
 * Avatar de pessoa ("av:a:<i>.<i>…"): um boneco do estilo Adventurer (Lisa Wischofsky, CC BY 4.0), montado
 * peça por peça. Aqui ficam só os nomes das peças (o servidor valida sem carregar o desenho); o desenho vem
 * de `src/ui/avatar-pessoa.ts`, carregado só quando precisa.
 * A ordem das peças e das listas faz parte do código guardado: só acrescente no fim.
 */
const serie = (prefixo: string, n: number) => Array.from({ length: n }, (_, i) => `${prefixo}${String(i + 1).padStart(2, '0')}`);
export const PECAS_PESSOA = {
  fundo: FUNDOS_AVATAR.map((_, i) => String(i)),
  pele: ['f2d3b1', 'ecad80', 'd08b5b', '9e5622', '763900', '4a2a12'],
  cabelo: ['sem', ...serie('short', 19), ...serie('long', 26)],
  corCabelo: ['0e0e0e', '562306', '6a4e35', '796a45', 'ac6511', 'cb6820', 'ab2a18', 'b9a05f', 'e5d7a3', 'afafaf', 'f0f0f0', '3eac2c', '85c2c6', '4da3ff', 'dba3be', 'ff4d8d', '592454', '8b5cf6'],
  olhos: serie('variant', 26),
  sobrancelhas: serie('variant', 15),
  boca: serie('variant', 30),
  oculos: ['sem', ...serie('variant', 5)],
  brincos: ['sem', ...serie('variant', 6)],
  marca: ['sem', 'blush', 'freckles', 'birthmark', 'mustache'],
} as const;
export type PecaPessoa = keyof typeof PECAS_PESSOA;
export const ORDEM_PESSOA = Object.keys(PECAS_PESSOA) as PecaPessoa[];
export type Pessoa = Record<PecaPessoa, number>;

/** O código do boneco; com skin, ganha um final "~fundo.acessorio.moldura.mascote.borda". */
export const codigoPessoa = (p: Pessoa, skin?: Skin | null) =>
  `av:a:${ORDEM_PESSOA.map((k) => p[k]).join('.')}${skin && ORDEM_SKIN.some((k) => skin[k] > 0) ? `~${ORDEM_SKIN.map((k) => skin[k]).join('.')}` : ''}`;

const RE_PESSOA = /^av:([ap]):(\d{1,2}(?:\.\d{1,2})*)(?:~(\d{1,2}(?:\.\d{1,2}){3,4}))?$/;

/** As skins de um código de avatar de pessoa; null se não tem (ou o código não vale). */
export function lerSkin(s: unknown): Skin | null {
  const m = typeof s === 'string' && s.length <= 80 ? RE_PESSOA.exec(s) : null;
  if (!m || m[1] !== 'a' || !m[3]) return null;
  const n = m[3].split('.').map(Number);
  const skin = {} as Skin;
  for (let i = 0; i < ORDEM_SKIN.length; i++) {
    const k = ORDEM_SKIN[i];
    // Os códigos antigos têm uma peça a menos (a borda veio depois): o que falta é "sem".
    const v = n[i] ?? 0;
    if (v >= SKINS[k].length) return null;
    skin[k] = v;
  }
  return ORDEM_SKIN.some((k) => skin[k] > 0) ? skin : null;
}

/** O sorteio que sai sempre igual para o mesmo texto (apelido ou código antigo). */
function sorteioDe(texto: string): () => number {
  let h = 2166136261;
  for (const ch of texto) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619);
  let t = h >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Lê um código de avatar de pessoa; null se não for um (ou alguma peça estiver fora da lista).
 * Os códigos do boneco antigo ("av:p:" + 12 peças) continuam valendo: viram um boneco novo, sempre o mesmo
 * para o mesmo código.
 */
export function lerPessoa(s: unknown): Pessoa | null {
  const m = typeof s === 'string' && s.length <= 80 ? RE_PESSOA.exec(s) : null;
  if (!m) return null;
  // O final de skin só vale no boneco novo e com peças que existem.
  if (m[3] && (m[1] !== 'a' || m[3].split('.').some((v, i) => Number(v) >= SKINS[ORDEM_SKIN[i]].length))) return null;
  const n = m[2].split('.').map(Number);
  if (m[1] === 'p') return n.length === 12 ? pessoaSorteada(sorteioDe(s as string)) : null;
  if (n.length !== ORDEM_PESSOA.length) return null;
  const p = {} as Pessoa;
  for (let i = 0; i < n.length; i++) {
    const k = ORDEM_PESSOA[i];
    if (n[i] >= PECAS_PESSOA[k].length) return null;
    p[k] = n[i];
  }
  return p;
}

/** Uma pessoa sorteada (para começar o editor e o botão "Aleatório"). */
export function pessoaAleatoria(rand: () => number = Math.random): Pessoa {
  const p = {} as Pessoa;
  for (const k of ORDEM_PESSOA) p[k] = Math.floor(rand() * PECAS_PESSOA[k].length);
  // Careca, óculos, brincos e marcas ficam mais raros no sorteio (como quase todo mundo).
  if (p.cabelo === 0) p.cabelo = 1 + Math.floor(rand() * (PECAS_PESSOA.cabelo.length - 1));
  if (rand() < 0.75) p.oculos = 0;
  if (rand() < 0.75) p.brincos = 0;
  if (rand() < 0.7) p.marca = 0;
  return p;
}

/** O sorteio dos bonecos "de saída": sem cores de cabelo de fantasia. */
function pessoaSorteada(rand: () => number): Pessoa {
  const p = pessoaAleatoria(rand);
  p.corCabelo = p.corCabelo % 11;
  return p;
}

/**
 * O boneco de quem ainda não tem foto: sorteado a partir do apelido (sempre o mesmo para o mesmo apelido,
 * em qualquer aparelho). É o ponto de partida do editor.
 */
export const pessoaDoNick = (nick: string): Pessoa => pessoaSorteada(sorteioDe(nick.trim().toLowerCase()));

/** O avatar pixel sorteado pelo apelido (sempre o mesmo para o mesmo apelido): o de quem não montou um. */
export const pixelDoNick = (nick: string): BonecoPixel => pixelAleatorio(sorteioDe(`px:${nick.trim().toLowerCase()}`));

/**
 * O avatar pixel que aparece no lugar de um avatar salvo: o pixel dele; um boneco antigo ("av:p:…", "av:N:…") ou
 * nenhum avatar vira o pixel sorteado pelo apelido, com a borda que o antigo tinha. null = foto (fica a foto).
 */
export function pixelParaMostrar(url: string | null | undefined, nick: string): BonecoPixel | null {
  const px = lerPixel(url);
  if (px) return px;
  const antigo = !!lerPessoa(url) || !!lerAvatar(url);
  if (!antigo && (url || !nick.trim() || nick.trim() === '?')) return null;
  const borda = lerSkin(url)?.borda;
  return { ...pixelDoNick(nick), ...(borda ? { borda } : {}) };
}

/** O boneco inteiro de alguém (perfil, partidas, hub): o pixel dele ou, sem um (até quem usa foto), o sorteado pelo apelido. */
/** `pixel`: o último avatar pixel salvo do jogador; vale quando a foto de agora não é um avatar pixel. */
export const bonecoDe = (url: string | null | undefined, nick: string, pixel?: string | null): BonecoPixel =>
  lerPixel(url ?? undefined) ?? lerPixel(pixel ?? undefined) ?? pixelParaMostrar(url, nick) ?? pixelDoNick(nick);

/** Algum avatar do site (figura, pessoa ou pixel)? É o que o servidor aceita como avatar montado. */
export const avatarDoSite = (s: unknown) => !!lerAvatar(s) || !!lerPessoa(s) || !!lerPixel(s);

/** O avatar como SVG (escala com qualquer tamanho). `cls` vai no elemento. */
export function avatarSvg(a: { fundo: number; figura: number }, cls: string): string {
  const [c1, c2] = FUNDOS_AVATAR[a.fundo];
  const id = `avg${a.fundo}`;
  return `<svg class="${cls}" viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="32" height="32" fill="url(#${id})"/><text x="16" y="22.5" font-size="18" text-anchor="middle">${FIGURAS_AVATAR[a.figura]}</text></svg>`;
}

/**
 * As skins que um avatar do site usa (para conferir se a conta já ganhou cada uma): as da pessoa, ou a borda do
 * avatar em pixel art; null sem nenhuma.
 */
export function skinDoAvatar(s: unknown): Skin | null {
  const skin = lerSkin(s);
  if (skin) return skin;
  const borda = lerPixel(s)?.borda ?? 0;
  if (!borda) return null;
  const r = {} as Skin;
  for (const k of ORDEM_SKIN) r[k] = 0;
  r.borda = borda;
  return r;
}
