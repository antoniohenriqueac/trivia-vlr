/**
 * Dustline Rally · 1x1 por link (o jogo fica em public/rally/). O servidor não roda a física do jogo: ele só
 * guarda o desafio e confere se o tempo e a gravação fazem sentido (especial e carro que existem, tempo dentro
 * do possível, gravação do tamanho do tempo). É um desafio entre amigos, não vale ranking nem elo.
 */

/** Tempo de referência (s) de cada especial: o do bot do jogo (PARS no jogo). O ouro é 1,07 × isso. */
export const RALLY_PARS: Record<string, number> = {
  fi1: 44.3, fi2: 60.3, fi3: 76.31,
  it1: 47.56, it2: 57.88, it3: 64.37,
  ke1: 53.65, ke2: 68.18, ke3: 84.19,
  se1: 61.82, se2: 76.2, se3: 89.59,
  wa1: 57.59, wa2: 67.7, wa3: 86.54,
  ma1: 54.71, ma2: 72.73, ma3: 86.94,
  jp1: 47.43, jp2: 65.07, jp3: 79.03,
};
export const RALLY_CARROS = ['pikku', 'volpe', 'tundra', 'kestrel', 'sabre', 'hopper'] as const;
export const RALLY_PINTURAS = 5;

/** Mais rápido que isso (fração do tempo do bot) não é humano: recusa. */
export const RALLY_PISO = 0.8;
/** Mais devagar que isso não vale a pena guardar (15 min). */
export const RALLY_TETO_MS = 15 * 60 * 1000;
/** Prazo do desafio. */
export const RALLY_PRAZO_MS = 30 * 24 * 3600 * 1000;
/** Tamanho máximo da gravação (texto). Uma volta de 3 min fica perto de 15 KB. */
export const RALLY_FANTASMA_MAX = 48 * 1024;
/** O jogo grava a posição 10 vezes por segundo. */
const AMOSTRAS_POR_S = 10;
/** Cada reset custa até 3 s de punição, que não entram na gravação. */
const FOLGA_PUNICAO_S = 60;

export const isEtapa = (s: unknown): s is string => typeof s === 'string' && Object.hasOwn(RALLY_PARS, s);
export const isCarro = (s: unknown): s is (typeof RALLY_CARROS)[number] => typeof s === 'string' && (RALLY_CARROS as readonly string[]).includes(s);

/** O tempo (ms) é possível neste especial? */
export function tempoValido(etapa: string, ms: unknown): ms is number {
  if (typeof ms !== 'number' || !Number.isInteger(ms)) return false;
  return ms >= RALLY_PARS[etapa] * RALLY_PISO * 1000 && ms <= RALLY_TETO_MS;
}

/** Quantas amostras (x, y, ângulo) tem a gravação, ou null se o formato não for o do jogo. */
export function amostrasDoFantasma(f: unknown): number | null {
  if (typeof f !== 'string' || f.length > RALLY_FANTASMA_MAX) return null;
  const m = /^(-?\d{1,7}),(-?\d{1,7}),(-?\d{1,7})\|([A-Za-z0-9+/]*={0,2})$/.exec(f);
  if (!m) return null;
  const b64 = m[4];
  if (b64.length % 4 !== 0) return null;
  const bytes = (b64.length / 4) * 3 - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);
  // Int16 por valor, 3 valores por amostra.
  if (bytes % 6 !== 0 || bytes === 0) return null;
  return bytes / 6;
}

/** A gravação cobre o tempo informado (a volta inteira, sem cortar nem esticar)? */
export function fantasmaCombina(amostras: number, ms: number): boolean {
  const s = amostras / AMOSTRAS_POR_S;
  return s <= ms / 1000 + 1 && s >= ms / 1000 - FOLGA_PUNICAO_S;
}

/** Tempos de passagem (ms), em ordem e antes da chegada. Inválido vira lista vazia (é só um enfeite do HUD). */
export function lerParciais(raw: unknown, ms: number): number[] {
  if (!Array.isArray(raw) || raw.length > 12) return [];
  const out: number[] = [];
  for (const v of raw) {
    if (typeof v !== 'number' || !Number.isInteger(v) || v <= (out.at(-1) ?? 0) || v >= ms) return [];
    out.push(v);
  }
  return out;
}
