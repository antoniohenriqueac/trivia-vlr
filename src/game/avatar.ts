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

/** O avatar como SVG (escala com qualquer tamanho). `cls` vai no elemento. */
export function avatarSvg(a: { fundo: number; figura: number }, cls: string): string {
  const [c1, c2] = FUNDOS_AVATAR[a.fundo];
  const id = `avg${a.fundo}`;
  return `<svg class="${cls}" viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="32" height="32" fill="url(#${id})"/><text x="16" y="22.5" font-size="18" text-anchor="middle">${FIGURAS_AVATAR[a.figura]}</text></svg>`;
}
