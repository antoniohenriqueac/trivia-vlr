/**
 * Avatar do site: quem não quer (ou não tem) a foto do Discord/Google monta um, escolhendo um
 * fundo e uma figura. Fica guardado como um código curto ("av:<fundo>:<figura>"), que viaja no
 * lugar do endereço da foto: não há upload nem imagem de terceiros, então não precisa de moderação.
 */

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
 * Avatar de pessoa ("av:p:<i>.<i>…"): um boneco do estilo Avataaars (Pablo Stanley, livre para uso pessoal e
 * comercial), montado peça por peça. Aqui ficam só os nomes das peças (o servidor valida sem carregar o
 * desenho); o desenho vem de `src/ui/avatar-pessoa.ts`, carregado só quando precisa.
 * A ordem das peças e das listas faz parte do código guardado: só acrescente no fim.
 */
export const PECAS_PESSOA = {
  fundo: FUNDOS_AVATAR.map((_, i) => String(i)),
  pele: ['ffdbb4', 'edb98a', 'd08b5b', 'ae5d29', '614335', 'fd9841', 'f8d25c'],
  cabelo: [
    'sem', 'shortFlat', 'shortRound', 'shortWaved', 'shortCurly', 'theCaesar', 'theCaesarAndSidePart', 'sides', 'shavedSides',
    'frizzle', 'shaggy', 'shaggyMullet', 'dreads01', 'dreads02', 'dreads', 'fro', 'froBand', 'curly', 'curvy', 'bob', 'bun',
    'bigHair', 'frida', 'longButNotTooLong', 'miaWallace', 'straight01', 'straight02', 'straightAndStrand', 'hat', 'winterHat1',
    'winterHat02', 'winterHat03', 'winterHat04', 'hijab', 'turban',
  ],
  corCabelo: ['2c1b18', '4a312c', '724133', 'a55728', 'b58143', 'd6b370', 'ecdcbf', 'e8e1e1', 'c93305', 'f59797'],
  olhos: ['default', 'happy', 'wink', 'winkWacky', 'squint', 'side', 'surprised', 'eyeRoll', 'closed', 'hearts', 'cry', 'xDizzy'],
  sobrancelhas: [
    'defaultNatural', 'default', 'flatNatural', 'raisedExcitedNatural', 'raisedExcited', 'angryNatural', 'angry', 'upDownNatural',
    'upDown', 'frownNatural', 'sadConcernedNatural', 'sadConcerned', 'unibrowNatural',
  ],
  boca: ['smile', 'default', 'twinkle', 'tongue', 'serious', 'eating', 'disbelief', 'concerned', 'grimace', 'sad', 'screamOpen'],
  barba: ['sem', 'beardLight', 'beardMedium', 'beardMajestic', 'moustacheFancy', 'moustacheMagnum'],
  oculos: ['sem', 'prescription01', 'prescription02', 'round', 'kurt', 'wayfarers', 'sunglasses', 'eyepatch'],
  roupa: ['hoodie', 'shirtCrewNeck', 'shirtVNeck', 'shirtScoopNeck', 'graphicShirt', 'collarAndSweater', 'blazerAndShirt', 'blazerAndSweater', 'overall'],
  corRoupa: ['262e33', '3c4f5c', '929598', 'e6e6e6', 'ffffff', '25557c', '5199e4', '65c9ff', 'b1e2ff', 'a7ffc4', 'ffffb1', 'ffafb9', 'ff488e', 'ff5c5c'],
  estampa: ['skull', 'skullOutline', 'bat', 'bear', 'deer', 'diamond', 'pizza', 'hola', 'resist', 'cumbia'],
} as const;
export type PecaPessoa = keyof typeof PECAS_PESSOA;
export const ORDEM_PESSOA = Object.keys(PECAS_PESSOA) as PecaPessoa[];
export type Pessoa = Record<PecaPessoa, number>;

export const codigoPessoa = (p: Pessoa) => `av:p:${ORDEM_PESSOA.map((k) => p[k]).join('.')}`;

/** Lê um código de avatar de pessoa; null se não for um (ou alguma peça estiver fora da lista). */
export function lerPessoa(s: unknown): Pessoa | null {
  const m = typeof s === 'string' && s.length <= 80 ? /^av:p:(\d{1,2}(?:\.\d{1,2})*)$/.exec(s) : null;
  if (!m) return null;
  const n = m[1].split('.').map(Number);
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
  // Barba e óculos ficam mais raros no sorteio (como quase todo mundo).
  if (rand() < 0.6) p.barba = 0;
  if (rand() < 0.6) p.oculos = 0;
  return p;
}

/**
 * O boneco de quem ainda não tem foto: sorteado a partir do apelido (sempre o mesmo para o mesmo apelido,
 * em qualquer aparelho). É o ponto de partida do editor.
 */
export function pessoaDoNick(nick: string): Pessoa {
  let h = 2166136261;
  for (const ch of nick.trim().toLowerCase()) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619);
  let t = h >>> 0;
  const rand = () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
  const p = pessoaAleatoria(rand);
  // Sem as expressões estranhas no boneco de saída (vômito não tem, mas choro, tontura e grito ficam para quem escolher).
  if (['cry', 'xDizzy', 'eyeRoll', 'closed'].includes(PECAS_PESSOA.olhos[p.olhos])) p.olhos = 0;
  if (['screamOpen', 'sad', 'grimace', 'disbelief', 'concerned'].includes(PECAS_PESSOA.boca[p.boca])) p.boca = 0;
  if (PECAS_PESSOA.oculos[p.oculos] === 'eyepatch') p.oculos = 0;
  return p;
}

/** Algum avatar do site (figura ou pessoa)? É o que o servidor aceita como avatar montado. */
export const avatarDoSite = (s: unknown) => !!lerAvatar(s) || !!lerPessoa(s);

/** O avatar como SVG (escala com qualquer tamanho). `cls` vai no elemento. */
export function avatarSvg(a: { fundo: number; figura: number }, cls: string): string {
  const [c1, c2] = FUNDOS_AVATAR[a.fundo];
  const id = `avg${a.fundo}`;
  return `<svg class="${cls}" viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="32" height="32" fill="url(#${id})"/><text x="16" y="22.5" font-size="18" text-anchor="middle">${FIGURAS_AVATAR[a.figura]}</text></svg>`;
}
