import { hashString } from '../../../../src/game/daily';
import {
  APRESSA_MS,
  CAOS_NO_COMPETITIVO,
  COMPRA_VAZIA,
  CRED_INICIAL,
  CRED_MAX,
  FASE_COMPRA_MS,
  MAX_RODADAS,
  PRONTO_MS,
  CONTAGEM_LOJA_MS,
  RAIO_RADAR,
  REVELA_COMPRA_MS,
  REVELA_DUELO_MS,
  RODADA_DUELO_MS,
  VIDA_INICIAL,
  baseDuelo,
  creditosDaRodada,
  danoDuelo,
  distDuelo,
  fatorCaos,
  lerCompra,
  multDuelo,
  precoCompra,
  vencedorDuelo,
  type CompraLoja,
} from '../../../../src/game/duelo';
import { duplaDe, parceiroDe, rivalDe, type DuplasRodada, type DuplasView } from '../../../../src/game/duplas';
import { lerPalpites, prng, revelar } from '../../../../src/game/mapas';
import { idsMapas } from '../../core/mapas';
import type { LiveRules } from '../engine';
import { caosVisto, deslocRadar, detDoItem, dueloItens, localDoItem, publicaDoItem, type CaosSorteio, type DueloEntry, type DueloItem } from './duelo';
import { LATE_GRACE_MS } from './trivia';

/**
 * Duplas (2v2): o Duelo de Mapas com duas duplas. Os mesmos itens, relógio e multiplicadores do
 * duelo; a vida e a sequência são da DUPLA, e de cada dupla vale o melhor palpite da rodada.
 * Assentos 0 e 1 contra 2 e 3. Quem sai (`drop`) conta como "já palpitou" dali em diante.
 *
 * Com loja (como no competitivo): a carteira é de cada JOGADOR. A vantagem é de quem comprou — o Crítico vale se a
 * dupla dele vencer a rodada e o Escudo se ela perder (dois iguais na mesma dupla não somam); o Radar e a Limpeza
 * são só dele. A sacanagem vai para o adversário da frente (`rivalDe`: 0↔2, 1↔3), então cada um sofre no máximo uma.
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
  /** Com loja: caos[rodada][assento] (cresce rodada a rodada) e a carteira de cada assento. */
  caos?: CaosSorteio[][];
  loja?: { creditos: number[]; ganho: number[] | null; pend: CompraLoja[]; pronto: boolean[] };
}

const SEATS = [0, 1, 2, 3];
const emptyEntry = (): DueloEntry => ({ p: null, done: false, elapsedMs: null });
const lastRound = (g: DuplasGame) => g.round === g.itens.length - 1;
/** O assento não vai (mais) palpitar nesta rodada: já palpitou ou saiu. */
const pronto = (g: DuplasGame, seat: number) => !!g.entries[g.round]?.[seat]?.done || g.fora.includes(seat);
const duplaPronta = (g: DuplasGame, t: number) => SEATS.filter((s) => duplaDe(s) === t).every((s) => pronto(g, s));

const daDupla = (t: number) => SEATS.filter((s) => duplaDe(s) === t);
/** Multiplicador das cartas se a dupla `t` vencer a rodada: o Crítico de um dela, o Escudo de um da outra. */
const fatorDoCaos = (g: DuplasGame, rodada: number, t: number) => {
  const r = g.caos?.[rodada];
  if (!r) return 1;
  const tem = (dupla: number, b: 'critico' | 'escudo') => (daDupla(dupla).some((s) => r[s]?.buff === b) ? b : null);
  return fatorCaos(tem(t, 'critico'), tem(1 - t, 'escudo'));
};
/** Loja: a rodada que abre recebe as compras (a sacanagem de cada um vai para o adversário da frente) e cobra os créditos. */
function abrirRodadaDaLoja(g: DuplasGame) {
  const loja = g.loja!;
  (g.caos ??= [])[g.round] = SEATS.map((seat) => ({
    buff: loja.pend[seat]?.buff ?? null,
    debuff: loja.pend[rivalDe(seat)]?.debuff ?? null,
    ...deslocRadar(prng(hashString(`radar|${g.sal}|${g.round}|${seat}`))),
  }));
  loja.creditos = loja.creditos.map((v, seat) => Math.max(0, v - precoCompra(loja.pend[seat] ?? COMPRA_VAZIA)));
  loja.pend = SEATS.map(() => ({ ...COMPRA_VAZIA }));
  loja.pronto = SEATS.map(() => false);
}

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
    fecho.mult = multDuelo(g.round, g.sequencia[v]) * fatorDoCaos(g, g.round, v);
    fecho.dano = danoDuelo(baseDuelo(rev[melhor[v]], rev[melhor[1 - v]]), 0, fecho.mult);
    fecho.alvo = 1 - v;
    g.vida[1 - v] = Math.max(0, g.vida[1 - v] - fecho.dano);
    g.sequencia[v] += 1;
    g.sequencia[1 - v] = 0;
  }
  g.fechos[g.round] = fecho;
  // Loja: cada um ganha pelos próprios pontos; o bônus de derrota vai para os dois da dupla que perdeu a rodada.
  if (g.loja) {
    g.loja.ganho = pontos.map((p, seat) => creditosDaRodada(p, fecho.alvo === duplaDe(seat)));
    g.loja.creditos = g.loja.creditos.map((c, seat) => Math.min(CRED_MAX, c + (g.loja!.ganho![seat] ?? 0)));
  }
  g.revealUntil = at + (g.loja ? REVELA_COMPRA_MS : REVELA_DUELO_MS);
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
  maxMs: MAX_RODADAS * (RODADA_DUELO_MS + LATE_GRACE_MS + Math.max(REVELA_DUELO_MS, REVELA_COMPRA_MS)) + 10_000,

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
      // Com loja, como o competitivo (a 1ª rodada, sem cartas).
      ...(CAOS_NO_COMPETITIVO
        ? {
            caos: [SEATS.map(() => ({ buff: null, debuff: null, dx: 0, dy: 0 }))],
            loja: { creditos: SEATS.map(() => CRED_INICIAL), ganho: null, pend: SEATS.map(() => ({ ...COMPRA_VAZIA })), pronto: SEATS.map(() => false) },
          }
        : {}),
    };
  },

  move(g, seat, msg, now) {
    // Loja: só entre as rodadas, para a próxima (as mesmas regras do duelo).
    if (msg.t === 'compra' || msg.t === 'pronto') {
      if (!g.loja || g.over || g.revealUntil === null || now >= g.revealUntil - CONTAGEM_LOJA_MS) return { ok: false, error: 'a loja só abre entre as rodadas' };
      if (g.fora.includes(seat)) return { ok: false, error: 'você saiu desta partida' };
      if (msg.round !== g.round + 1) return { ok: false, error: 'essa loja já fechou' };
      if (msg.t === 'compra') {
        const c = lerCompra(msg.compra);
        if (!c) return { ok: false, error: 'compra inválida' };
        if (c.buff === 'radar' && g.itens[g.round + 1]?.oculto) return { ok: false, error: 'o Radar não vale com o mapa escondido' };
        if (precoCompra(c) > (g.loja.creditos[seat] ?? 0)) return { ok: false, error: 'créditos insuficientes' };
        g.loja.pend[seat] = c;
        g.loja.pronto[seat] = false;
        return { ok: true, changed: true };
      }
      if (g.loja.pronto[seat]) return { ok: true, changed: false };
      g.loja.pronto[seat] = true;
      // Todos os que ainda estão na partida prontos: a rodada abre logo (nunca antes de o resultado ter sido mostrado).
      if (SEATS.every((s) => g.loja!.pronto[s] || g.fora.includes(s))) g.revealUntil = Math.min(g.revealUntil, Math.max(now + PRONTO_MS, g.revealUntil - FASE_COMPRA_MS));
      return { ok: true, changed: true };
    }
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
        if (g.loja) abrirRodadaDaLoja(g);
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
        ...(g.caos?.[i] ? { caos: g.caos[i].map(caosVisto) } : {}),
      };
    });
    const prox = g.round + (closed ? 1 : 0);
    const par = es[parceiroDe(seat)];
    const meu = closed ? undefined : g.caos?.[g.round]?.[seat];
    const certo = meu?.buff === 'radar' ? localDoItem(item) : null;
    const arred = (n: number) => Math.round(n * 1e4) / 1e4;
    const multDe = (t: number) => multDuelo(prox, g.sequencia[t]) * (closed ? 1 : fatorDoCaos(g, g.round, t));
    return {
      total: g.itens.length,
      round: g.round,
      roundStart: g.roundStart,
      roundEnd: g.roundEnd,
      revealUntil: g.revealUntil,
      vidaMax: VIDA_INICIAL,
      vida: [g.vida[0], g.vida[1]],
      sequencia: [g.sequencia[0], g.sequencia[1]],
      mult: [multDe(0), multDe(1)],
      sal: g.sal,
      rascunhos: true,
      fora: g.fora,
      ...(g.caos ? { caos: closed ? null : (g.caos[g.round]?.map(caosVisto) ?? null) } : {}),
      ...(g.loja
        ? {
            loja: {
              creditos: { me: (g.loja.creditos[seat] ?? 0) - precoCompra(g.loja.pend[seat] ?? COMPRA_VAZIA), opp: g.loja.creditos[rivalDe(seat)] ?? 0 },
              ganho: g.loja.ganho ? { me: g.loja.ganho[seat] ?? 0, opp: g.loja.ganho[rivalDe(seat)] ?? 0 } : null,
              compra: closed && !g.over && !g.fora.includes(seat) ? (g.loja.pend[seat] ?? COMPRA_VAZIA) : null,
              ...(closed && !g.over ? { pronto: { me: !!g.loja.pronto[seat], opp: SEATS.every((s) => s === seat || g.loja!.pronto[s] || g.fora.includes(s)) } } : {}),
              ...(closed && g.itens[g.round + 1]?.oculto ? { semRadar: true } : {}),
            },
          }
        : {}),
      // Rodada aberta: dos adversários, só se já palpitaram; do parceiro, também ONDE (a dupla joga junta).
      atual: closed
        ? null
        : {
            ...publicaDoItem(item),
            zoom: item.zoom,
            oculto: item.oculto,
            palpitou: SEATS.map((s) => !!es[s]?.done),
            parceiro: par?.done ? par.p : null,
            ...(certo && meu ? { regiao: [arred(certo.x + meu.dx), arred(certo.y + meu.dy), arred(RAIO_RADAR / 1024)] as [number, number, number] } : {}),
          },
      rodadas,
    };
  },

  summary: (g) => ({
    itens: g.itens,
    rodadas: g.entries.slice(0, g.fechos.length).map((r, i) => ({ palpites: r.map((e) => e.p), tempos: r.map((e) => e.elapsedMs), ...g.fechos[i] })),
    vida: g.vida,
    fora: g.fora,
    ...(g.caos ? { caos: g.caos.slice(0, g.fechos.length).map((r) => r.map(caosVisto)) } : {}),
  }),
};
