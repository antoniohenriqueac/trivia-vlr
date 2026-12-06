import { hashString } from '../../../../src/game/daily';
import {
  lerPalpites,
  prng,
  revelar,
  rodadaPublica,
  rodadasAleatorias,
  type PalpiteRede,
} from '../../../../src/game/mapas';
import { dadosMapas, fotosDasDiarias, localById } from '../../core/mapas';
import { todayBRT } from '../../core/dates';
import type { LiveRules } from '../engine';

/**
 * Mapas 1x1: as mesmas 5 fotos (mapas diferentes) para os dois, sorteadas pelo
 * servidor fora das diárias de mapas de ontem até o horizonte. Cada um responde no
 * próprio ritmo: manda o palpite ([x, y] no minimapa, ou nada se o tempo da rodada
 * acabou) e recebe a posição certa daquela rodada. Mais pontos vence; empate, o mais
 * rápido. O oponente vê só quantas rodadas você já fez e os pontos (sem os palpites)
 * até a partida acabar.
 */

export const RODADAS_1X1 = 5;
/** Tempo de uma rodada no 1x1 (o mesmo do Normal). Passou: a rodada vale 0. */
export const RODADA_MS = 60_000;
/** Tempo para olhar cada resposta antes de abrir a próxima rodada (só entra no teto da partida). */
export const PAUSA_MAX_MS = 30_000;
export const MAX_MS = RODADAS_1X1 * (RODADA_MS + PAUSA_MAX_MS);

export interface MapasGame {
  ids: string[];
  startsAt: number;
  palpites: PalpiteRede[][];
  /**
   * Quando cada assento abriu a rodada atual (o relógio da rodada é por jogador).
   * null = olhando a resposta da anterior: a próxima foto só sai quando ele pede ('next').
   */
  roundAt: (number | null)[];
  doneAt: (number | null)[];
}

export function liveMapasIds(seed: string, now: number, cal: Parameters<typeof fotosDasDiarias>[1], horizonDays = 1): string[] {
  const evitar = fotosDasDiarias(todayBRT(new Date(now)), cal, horizonDays);
  return rodadasAleatorias(dadosMapas.fotos, RODADAS_1X1, evitar, prng(hashString(`1x1-mapas|${seed}`))).map((l) => l.id);
}

const pontos = (g: MapasGame, seat: number) =>
  (g.palpites[seat] ?? []).reduce((s, p, i) => s + revelar(localById(g.ids[i])!, p).pontos, 0);

/** Rodadas cujo tempo acabou sem palpite viram `null` (0 pontos). */
function vencer(g: MapasGame, seat: number, now: number): boolean {
  const at = g.roundAt[seat];
  if (g.doneAt[seat] !== null || at === null || now < at + RODADA_MS) return false;
  g.palpites[seat].push(null);
  if (g.palpites[seat].length >= g.ids.length) g.doneAt[seat] = at + RODADA_MS;
  g.roundAt[seat] = null;
  return true;
}

export const mapasRules: LiveRules<MapasGame> = {
  mode: 'mapas',
  maxMs: MAX_MS,

  create({ seed, startsAt, seats, cal, pickAt, horizonDays }) {
    return {
      ids: liveMapasIds(seed, pickAt ?? startsAt, cal, horizonDays),
      startsAt,
      palpites: Array.from({ length: seats }, () => []),
      roundAt: Array.from({ length: seats }, () => startsAt),
      doneAt: Array.from({ length: seats }, () => null),
    };
  },

  move(g, seat, msg, now) {
    vencer(g, seat, now);
    if (g.doneAt[seat] !== null) return { ok: false, error: 'você já terminou' };
    if (msg.t === 'next') {
      if (g.roundAt[seat] !== null) return { ok: true, changed: false, reply: { kind: 'ok' } };
      g.roundAt[seat] = now;
      return { ok: true, changed: true, reply: { kind: 'ok' } };
    }
    if (msg.t !== 'pin') return { ok: false, error: 'jogada desconhecida' };
    if (g.roundAt[seat] === null) return { ok: false, error: 'abra a próxima rodada primeiro' };
    if (msg.round !== g.palpites[seat].length) return { ok: false, error: 'essa rodada já passou' };
    const lido = lerPalpites([msg.p ?? null], 1);
    if (typeof lido === 'string') return { ok: false, error: lido };
    g.palpites[seat].push(lido[0]);
    g.roundAt[seat] = null;
    if (g.palpites[seat].length >= g.ids.length) g.doneAt[seat] = now;
    return { ok: true, changed: true, reply: { kind: 'ok' } };
  },

  tick(g, now) {
    let mudou = false;
    for (let s = 0; s < g.palpites.length; s++) mudou = vencer(g, s, now) || mudou;
    return mudou;
  },
  wake(g) {
    const t = g.roundAt.filter((x, s): x is number => x !== null && g.doneAt[s] === null).map((x) => x + RODADA_MS);
    return t.length ? Math.min(...t) : null;
  },
  isOver: (g) => g.doneAt.every((d) => d !== null),

  combine: (games, base) => ({
    ...games[base]!,
    palpites: [0, 1].map((i) => games[i]?.palpites[0] ?? []),
    roundAt: [0, 1].map((i) => (games[i] ? games[i]!.roundAt[0] : null)),
    doneAt: [0, 1].map((i) => games[i]?.doneAt[0] ?? null),
  }),

  outcome(g, seat, now) {
    const finished = g.doneAt[seat] !== null;
    const timeMs = Math.max(0, (g.doneAt[seat] ?? now) - g.startsAt);
    const score = pontos(g, seat);
    return { finished, solved: finished, attempts: g.palpites[seat].length, timeMs, score, key: [score, -timeMs] };
  },

  reason: (index) => ['pontos', 'tempo'][index] ?? 'empate',

  view(g, seat, finished) {
    const other = 1 - seat;
    const rev = (s: number) => (g.palpites[s] ?? []).map((p, i) => revelar(localById(g.ids[i])!, p));
    const mine = rev(seat);
    const n = mine.length;
    return {
      total: g.ids.length,
      rodadaMs: RODADA_MS,
      me: {
        rodadas: mine,
        score: pontos(g, seat),
        done: g.doneAt[seat] !== null,
        roundAt: g.roundAt[seat],
        // A foto da próxima rodada só sai com o relógio dela correndo.
        atual: g.doneAt[seat] === null && n < g.ids.length && g.roundAt[seat] !== null ? rodadaPublica(localById(g.ids[n])!) : null,
      },
      opp: {
        count: g.palpites[other]?.length ?? 0,
        score: g.palpites[other] ? pontos(g, other) : 0,
        done: g.doneAt[other] !== null,
        ...(finished ? { rodadas: rev(other) } : {}),
      },
    };
  },

  summary: (g) => ({ ids: g.ids, palpites: g.palpites }),
};
