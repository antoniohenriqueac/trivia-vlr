import { hashString } from '../../../../src/game/daily';
import {
  lerOpcoesMapas1x1,
  lerPalpites,
  prng,
  regras1x1,
  revelar,
  rodadaPublica,
  rodadasAleatorias,
  type Local,
  type OpcoesMapas1x1,
  type PalpiteRede,
} from '../../../../src/game/mapas';
import { calloutById, dadosMapas, fotoById, fotosDasDiarias, idsMapas } from '../../core/mapas';
import { todayBRT } from '../../core/dates';
import { ZOOM_COM_DETALHE, comDetalhe, soComDetalhe } from '../../core/detalhes';
import type { LiveRules } from '../engine';

/**
 * Mapas 1x1: as mesmas 5 fotos (mapas diferentes) para os dois, sorteadas pelo
 * servidor fora das diárias de mapas de ontem até o horizonte. Cada um responde no
 * próprio ritmo: manda o palpite ([x, y] no minimapa, ou nada se o tempo da rodada
 * acabou) e recebe a posição certa daquela rodada. Mais pontos vence; empate, o mais
 * rápido. O oponente vê só quantas rodadas você já fez e os pontos (sem os palpites)
 * até a partida acabar.
 *
 * Quem cria a sala pode escolher (`opts`): fotos ou callouts (só o nome do lugar) e o nível, com
 * as regras do solo — zoom/desfoque (aplicados na tela), tempo por rodada e, na Extrema, o mapa
 * escondido (o palpite traz o mapa escolhido; mapa errado vale 0). Sem opções: fotos inteiras, 60 s.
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
  /** Opções da sala (ausente = fotos inteiras, 60 s). */
  opts?: OpcoesMapas1x1;
  /** Sal do recorte com zoom (o mesmo pedaço da foto para os dois). */
  sal?: string;
  /** Por assento: o ponto marcado (sem confirmar) na rodada `r`. Se o tempo dela acabar, é ele que vale. */
  rasc?: ({ r: number; p: PalpiteRede } | null)[];
}

const opcoes = (g: MapasGame) => g.opts ?? null;
const rodadaMs = (g: MapasGame) => regras1x1(opcoes(g)).tempo * 1000;
const oculto = (g: MapasGame) => !!regras1x1(opcoes(g)).mapaOculto;
/** O lugar da rodada: fotos e callouts têm ids próprios. */
const local = (g: MapasGame, id: string): Local => {
  if (g.opts?.variante === 'nome') return calloutById(id)!;
  const f = fotoById(id)!;
  // Zoom 3,5× (Difícil e Extrema): a foto com detalhe publicado vale pelo detalhe. Vale o que estava
  // no ar quando a partida começou, então nada muda no meio dela.
  return regras1x1(opcoes(g)).zoom >= ZOOM_COM_DETALHE ? comDetalhe(f, g.sal ?? '', g.startsAt) : f;
};

/** Os callouts de uma sala de callouts (não passam pelas diárias, que são de fotos). */
export function liveCalloutIds(seed: string): string[] {
  return rodadasAleatorias(dadosMapas.callouts, RODADAS_1X1, [], prng(hashString(`1x1-callouts|${seed}`))).map((l) => l.id);
}

/** `detalhe`: sala de zoom 3,5× (Difícil e Extrema), só fotos com detalhe publicado. */
export function liveMapasIds(seed: string, now: number, cal: Parameters<typeof fotosDasDiarias>[1], horizonDays = 1, detalhe = false): string[] {
  const hoje = todayBRT(new Date(now));
  const evitar = fotosDasDiarias(hoje, cal, horizonDays);
  return rodadasAleatorias(detalhe ? soComDetalhe(dadosMapas.fotos, hoje, RODADAS_1X1 * 3) : dadosMapas.fotos, RODADAS_1X1, evitar, prng(hashString(`1x1-mapas|${seed}`))).map((l) => l.id);
}

const pontos = (g: MapasGame, seat: number) =>
  (g.palpites[seat] ?? []).reduce((s, p, i) => s + revelar(local(g, g.ids[i]), p).pontos, 0);

/** Rodadas cujo tempo acabou: vale o ponto marcado sem confirmar; sem nenhum, viram `null` (0 pontos). */
function vencer(g: MapasGame, seat: number, now: number): boolean {
  const at = g.roundAt[seat];
  const ms = rodadaMs(g);
  if (g.doneAt[seat] !== null || at === null || now < at + ms) return false;
  // Vale o ponto que ficou marcado no mapa (sem confirmar), se houver.
  const rasc = g.rasc?.[seat];
  g.palpites[seat].push(rasc && rasc.r === g.palpites[seat].length ? rasc.p : null);
  if (g.rasc) g.rasc[seat] = null;
  if (g.palpites[seat].length >= g.ids.length) g.doneAt[seat] = at + ms;
  g.roundAt[seat] = null;
  return true;
}

export const mapasRules: LiveRules<MapasGame> = {
  mode: 'mapas',
  maxMs: MAX_MS,

  create({ seed, startsAt, seats, cal, pickAt, horizonDays, opts }) {
    const o = lerOpcoesMapas1x1(opts);
    const escolha = o && o !== 'erro' ? o : null;
    return {
      ...(escolha ? { opts: escolha, sal: hashString(`1x1-mapas-sal|${seed}`).toString(36) } : {}),
      ids: escolha?.variante === 'nome' ? liveCalloutIds(seed) : liveMapasIds(seed, pickAt ?? startsAt, cal, horizonDays, regras1x1(escolha).zoom >= ZOOM_COM_DETALHE),
      startsAt,
      palpites: Array.from({ length: seats }, () => []),
      roundAt: Array.from({ length: seats }, () => startsAt),
      doneAt: Array.from({ length: seats }, () => null),
    };
  },

  move(g, seat, msg, now) {
    vencer(g, seat, now);
    if (g.doneAt[seat] !== null) return msg.rascunho === true ? { ok: true, changed: false } : { ok: false, error: 'você já terminou' };
    if (msg.t === 'next') {
      if (g.roundAt[seat] !== null) return { ok: true, changed: false, reply: { kind: 'ok' } };
      g.roundAt[seat] = now;
      return { ok: true, changed: true, reply: { kind: 'ok' } };
    }
    if (msg.t !== 'pin') return { ok: false, error: 'jogada desconhecida' };
    if (msg.rascunho === true && (g.roundAt[seat] === null || msg.round !== g.palpites[seat].length)) return { ok: true, changed: false };
    if (g.roundAt[seat] === null) return { ok: false, error: 'abra a próxima rodada primeiro' };
    if (msg.round !== g.palpites[seat].length) return { ok: false, error: 'essa rodada já passou' };
    const lido = lerPalpites([msg.p ?? null], 1, oculto(g) && msg.p != null ? idsMapas : undefined);
    // Rascunho: o ponto marcado sem confirmar. Não fecha a rodada; fora de hora ou inválido, é só ignorado.
    if (msg.rascunho === true) {
      if (typeof lido === 'string') return { ok: true, changed: false };
      (g.rasc ??= g.palpites.map(() => null))[seat] = { r: g.palpites[seat].length, p: lido[0] };
      return { ok: true, changed: true };
    }
    if (typeof lido === 'string') return { ok: false, error: lido };
    if (g.rasc) g.rasc[seat] = null;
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
    const t = g.roundAt.filter((x, s): x is number => x !== null && g.doneAt[s] === null).map((x) => x + rodadaMs(g));
    return t.length ? Math.min(...t) : null;
  },
  isOver: (g) => g.doneAt.every((d) => d !== null),

  combine: (games, base) => ({
    ...games[base]!,
    rasc: undefined,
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
    const rev = (s: number) => (g.palpites[s] ?? []).map((p, i) => revelar(local(g, g.ids[i]), p));
    const mine = rev(seat);
    const n = mine.length;
    return {
      total: g.ids.length,
      rodadaMs: rodadaMs(g),
      rascunhos: true,
      ...(g.opts ? { opts: g.opts, sal: g.sal ?? '' } : {}),
      me: {
        rodadas: mine,
        score: pontos(g, seat),
        done: g.doneAt[seat] !== null,
        roundAt: g.roundAt[seat],
        // A foto da próxima rodada só sai com o relógio dela correndo.
        atual: g.doneAt[seat] === null && n < g.ids.length && g.roundAt[seat] !== null ? rodadaPublica(local(g, g.ids[n]), oculto(g)) : null,
      },
      opp: {
        count: g.palpites[other]?.length ?? 0,
        score: g.palpites[other] ? pontos(g, other) : 0,
        done: g.doneAt[other] !== null,
        ...(finished ? { rodadas: rev(other) } : {}),
      },
    };
  },

  summary: (g) => ({ ids: g.ids, palpites: g.palpites, ...(g.opts ? { opts: g.opts } : {}) }),
};
