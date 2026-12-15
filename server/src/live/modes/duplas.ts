import { hashString } from '../../../../src/game/daily';
import { APRESSA_MS, MAX_RODADAS, REVELA_DUELO_MS, RODADA_DUELO_MS, VIDA_INICIAL, baseDuelo, danoDuelo, distDuelo, multDuelo, vencedorDuelo } from '../../../../src/game/duelo';
import { duplaDe, parceiroDe, type DuplasRodada, type DuplasView } from '../../../../src/game/duplas';
import { lerPalpites, revelar } from '../../../../src/game/mapas';
import { idsMapas } from '../../core/mapas';
import type { LiveRules } from '../engine';
import { detDoItem, dueloItens, localDoItem, publicaDoItem, type DueloEntry, type DueloItem } from './duelo';
import { LATE_GRACE_MS } from './trivia';

/**
 * Duplas (2v2): o Duelo de Mapas com duas duplas. Os mesmos itens, relógio e multiplicadores do
 * duelo; a vida e a sequência são da DUPLA, e de cada dupla vale o melhor palpite da rodada.
 * Assentos 0 e 1 contra 2 e 3. Quem sai (`drop`) conta como "já palpitou" dali em diante.
 */

export interface DuplasFecho {
  /** Pontos de cada assento. */
  pontos: number[];
  /** Assento do melhor palpite de cada dupla. */
  melhor: [number, number];
  /** Dupla que levou o dano (null = empate). */
  alvo: number | null;
  dano: number;
  mult: number;
}

export interface DuplasGame {
  sal: string;
  itens: DueloItem[];
  startsAt: number;
  round: number;
  roundStart: number;
  roundEnd: number;
  revealUntil: number | null;
  /** entries[rodada][assento] */
  entries: DueloEntry[][];
  fechos: DuplasFecho[];
  /** Por dupla. */
  vida: number[];
  sequencia: number[];
  /** Assentos que saíram da partida. */
  fora: number[];
  over: boolean;
}

const SEATS = [0, 1, 2, 3];
const emptyEntry = (): DueloEntry => ({ p: null, done: false, elapsedMs: null });
const lastRound = (g: DuplasGame) => g.round === g.itens.length - 1;
/** O assento não vai (mais) palpitar nesta rodada: já palpitou ou saiu. */
const pronto = (g: DuplasGame, seat: number) => !!g.entries[g.round]?.[seat]?.done || g.fora.includes(seat);
const duplaPronta = (g: DuplasGame, t: number) => SEATS.filter((s) => duplaDe(s) === t).every((s) => pronto(g, s));

function closeRound(g: DuplasGame, at: number) {
  const l = localDoItem(g.itens[g.round]);
  const es = g.entries[g.round];
  for (const e of es) {
    if (!e.done) {
      e.done = true;
      e.elapsedMs = Math.max(0, g.roundEnd - g.roundStart);
    }
  }
  const rev = es.map((e) => revelar(l, e.p));
  const pontos = rev.map((r) => r.pontos);
  // De cada dupla vale o melhor palpite (no empate de pontos, o mais perto; depois, o mais rápido).
  const melhorDe = (t: number) =>
    SEATS.filter((s) => duplaDe(s) === t).sort((a, b) => pontos[b] - pontos[a] || distDuelo(rev[a].dist) - distDuelo(rev[b].dist) || (es[a].elapsedMs ?? 0) - (es[b].elapsedMs ?? 0))[0];
  const melhor: [number, number] = [melhorDe(0), melhorDe(1)];
  const fecho: DuplasFecho = { pontos, melhor, alvo: null, dano: 0, mult: 1 };
  // Vence a dupla com mais pontos; com as duas zeradas, a que ficou mais perto.
  const v = vencedorDuelo(rev[melhor[0]], rev[melhor[1]]);
  if (v !== null) {
    fecho.mult = multDuelo(g.round, g.sequencia[v]);
    fecho.dano = danoDuelo(baseDuelo(rev[melhor[v]], rev[melhor[1 - v]]), 0, fecho.mult);
    fecho.alvo = 1 - v;
    g.vida[1 - v] = Math.max(0, g.vida[1 - v] - fecho.dano);
    g.sequencia[v] += 1;
    g.sequencia[1 - v] = 0;
  }
  g.fechos[g.round] = fecho;
  g.revealUntil = at + REVELA_DUELO_MS;
  if (g.vida.some((v) => v <= 0) || lastRound(g)) g.over = true;
}

/** Depois de um palpite (ou de alguém sair): fecha a rodada se ninguém mais vai palpitar; se uma dupla inteira já foi, aperta o relógio. */
function avancar(g: DuplasGame, now: number) {
  if (g.revealUntil !== null || g.over) return;
  if (SEATS.every((s) => pronto(g, s))) closeRound(g, now);
  else if (duplaPronta(g, 0) || duplaPronta(g, 1)) g.roundEnd = Math.min(g.roundEnd, Math.max(now, g.roundStart) + APRESSA_MS);
}

export const duplasRules: LiveRules<DuplasGame> = {
  mode: 'duplas',
  maxMs: MAX_RODADAS * (RODADA_DUELO_MS + LATE_GRACE_MS + REVELA_DUELO_MS) + 10_000,

  create({ seed, startsAt, cal, pickAt, horizonDays, evitar, rotacao }) {
    return {
      sal: hashString(`duplas-sal|${seed}`).toString(36),
      itens: dueloItens(seed, pickAt ?? startsAt, cal, evitar, horizonDays, undefined, rotacao),
      startsAt,
      round: 0,
      roundStart: startsAt,
      roundEnd: startsAt + RODADA_DUELO_MS,
      revealUntil: null,
      entries: [SEATS.map(emptyEntry)],
      fechos: [],
      vida: [VIDA_INICIAL, VIDA_INICIAL],
      sequencia: [0, 0],
      fora: [],
      over: false,
    };
  },

  move(g, seat, msg, now) {
    if (msg.t !== 'pin') return { ok: false, error: 'jogada desconhecida' };
    const e = g.entries[g.round]?.[seat];
    // Rascunho: o ponto que o jogador marcou no mapa, sem confirmar. Não trava o palpite nem aperta o relógio
    // de ninguém; se a rodada fechar sem ele confirmar, vale o último ponto marcado. Fora de hora, é só ignorado.
    if (msg.rascunho === true) {
      if (!e || g.over || e.done || g.fora.includes(seat) || msg.round !== g.round || g.revealUntil !== null || now < g.roundStart || now > g.roundEnd + LATE_GRACE_MS) return { ok: true, changed: false };
      const r = lerPalpites([msg.p ?? null], 1, g.itens[g.round].oculto && msg.p != null ? idsMapas : undefined);
      if (typeof r === 'string') return { ok: true, changed: false };
      e.p = r[0];
      return { ok: true, changed: true };
    }
    if (!e || g.over) return { ok: false, error: 'a partida já acabou' };
    if (g.fora.includes(seat)) return { ok: false, error: 'você saiu desta partida' };
    if (msg.round !== g.round || g.revealUntil !== null || now < g.roundStart || now > g.roundEnd + LATE_GRACE_MS) return { ok: false, error: 'essa rodada já fechou' };
    if (e.done) return { ok: false, error: 'você já palpitou nesta rodada' };
    const item = g.itens[g.round];
    const lido = lerPalpites([msg.p ?? null], 1, item.oculto && msg.p != null ? idsMapas : undefined);
    if (typeof lido === 'string') return { ok: false, error: lido };
    const at = Math.min(now, g.roundEnd);
    e.p = lido[0];
    e.done = true;
    e.elapsedMs = at - g.roundStart;
    avancar(g, at);
    return { ok: true, changed: true, reply: { kind: 'ok' } };
  },

  drop(g, seat, now) {
    if (g.fora.includes(seat)) return;
    g.fora.push(seat);
    avancar(g, now);
  },

  tick(g, now) {
    let changed = false;
    for (let guard = 0; guard < 2 * g.itens.length + 2; guard++) {
      if (g.revealUntil === null && now >= g.roundEnd + LATE_GRACE_MS) {
        closeRound(g, g.roundEnd + LATE_GRACE_MS);
        changed = true;
      } else if (g.revealUntil !== null && !g.over && now >= g.revealUntil) {
        g.roundStart = g.revealUntil;
        g.roundEnd = g.roundStart + RODADA_DUELO_MS;
        g.revealUntil = null;
        g.round += 1;
        g.entries.push(SEATS.map(emptyEntry));
        changed = true;
      } else break;
    }
    return changed;
  },

  wake(g) {
    if (g.revealUntil === null) return g.roundEnd + LATE_GRACE_MS;
    return g.over ? null : g.revealUntil;
  },

  isOver: (g) => g.over,

  // Duplas não existe por link: nunca é chamado.
  combine: (games, base) => games[base]!,

  outcome(g, seat) {
    const t = duplaDe(seat);
    const timeMs = g.entries.reduce((s, r) => s + (r[seat]?.elapsedMs ?? 0), 0);
    const vida = g.vida[t] ?? 0;
    // Vida, pontos e tempo da DUPLA: a chave é a mesma para os dois parceiros.
    const pontos = g.fechos.reduce((s, f) => s + (f.pontos[f.melhor[t]] ?? 0), 0);
    const tempoDupla = g.entries.reduce((s, r, i) => s + (g.fechos[i] ? (r[g.fechos[i].melhor[t]]?.elapsedMs ?? 0) : 0), 0);
    return { finished: g.over, solved: vida > 0, attempts: g.fechos.length, timeMs, score: vida, key: [vida, pontos, -tempoDupla] };
  },

  reason: (index) => (index === 0 ? 'vida' : index === 1 ? 'pontos' : 'tempo'),

  view(g, seat, finished): DuplasView {
    const closed = g.revealUntil !== null || finished;
    const item = g.itens[g.round];
    const es = g.entries[g.round] ?? [];
    const rodadas: DuplasRodada[] = g.fechos.map((f, i) => {
      const l = localDoItem(g.itens[i]);
      const rs = SEATS.map((s) => revelar(l, g.entries[i][s]?.p ?? null));
      const { palpite: _p, dist: _d, pontos: _pt, mapaErrado: _m, ...lugar } = rs[0];
      return {
        ...lugar,
        ...detDoItem(g.itens[i]),
        zoom: g.itens[i].zoom,
        oculto: g.itens[i].oculto,
        palpites: rs.map((r) => ({ palpite: r.palpite, dist: r.dist, pontos: r.pontos, ...(r.mapaErrado ? { mapaErrado: r.mapaErrado } : {}) })),
        melhor: f.melhor,
        pontos: [f.pontos[f.melhor[0]], f.pontos[f.melhor[1]]],
        alvo: f.alvo,
        dano: f.dano,
        mult: f.mult,
      };
    });
    const prox = g.round + (closed ? 1 : 0);
    const par = es[parceiroDe(seat)];
    return {
      total: g.itens.length,
      round: g.round,
      roundStart: g.roundStart,
      roundEnd: g.roundEnd,
      revealUntil: g.revealUntil,
      vidaMax: VIDA_INICIAL,
      vida: [g.vida[0], g.vida[1]],
      sequencia: [g.sequencia[0], g.sequencia[1]],
      mult: [multDuelo(prox, g.sequencia[0]), multDuelo(prox, g.sequencia[1])],
      sal: g.sal,
      rascunhos: true,
      fora: g.fora,
      // Rodada aberta: dos adversários, só se já palpitaram; do parceiro, também ONDE (a dupla joga junta).
      atual: closed
        ? null
        : {
            ...publicaDoItem(item, g.sal),
            zoom: item.zoom,
            oculto: item.oculto,
            palpitou: SEATS.map((s) => !!es[s]?.done),
            parceiro: par?.done ? par.p : null,
          },
      rodadas,
    };
  },

  summary: (g) => ({
    itens: g.itens,
    rodadas: g.entries.slice(0, g.fechos.length).map((r, i) => ({ palpites: r.map((e) => e.p), tempos: r.map((e) => e.elapsedMs), ...g.fechos[i] })),
    vida: g.vida,
    fora: g.fora,
  }),
};
