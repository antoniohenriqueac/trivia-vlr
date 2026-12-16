/**
 * Motor genérico da sala 1x1 ao vivo (código puro, sem Worker/Durable Object).
 *
 * A sala é uma máquina de estados:
 *
 *   created  → quem criou está sentado, esperando o oponente entrar pelo link
 *   waiting  → os dois estão na sala; falta cada um confirmar "Estou pronto"
 *   ready    → os dois confirmaram: contagem regressiva para a largada sincronizada
 *   playing  → partida rolando; o servidor valida cada jogada pela regra do modo
 *   finished → resultado calculado (e gravado no D1); dá para pedir revanche
 *
 * Cada modo de jogo pluga as próprias regras implementando `LiveRules` (ver
 * ./modes). O motor cuida do que é comum: assentos, prontos, largada, relógio,
 * abandono (desconectado por mais de ABANDON_MS), desistência, tempo esgotado,
 * desempate genérico e revanche. Tudo muta o `RoomState` (JSON puro, salvo no
 * storage do Durable Object) e recebe `now` de fora — fácil de testar.
 *
 * Sala POR LINK (`kind: 'link'`): o mesmo desafio para os dois, mas cada um joga
 * quando puder, com o PRÓPRIO relógio (o servidor continua validando cada jogada).
 * Cada assento tem um jogo "solo" (`solo[seat]`); quando os dois terminam, o motor
 * compara os desempenhos com as mesmas chaves do ao vivo. A sala vale LINK_TTL_MS.
 * Não existe "pronto" nem abandono por conexão: quem fecha a aba no meio continua
 * com o relógio correndo e termina quando o tempo acabar.
 */

import { caosNoCompetitivo } from '../../../src/game/duelo';
import type { Calendar } from '../core/calendar';
import { TORNEIO_ENTRADA_MS } from '../../../src/game/torneio';

export const LIVE_MODES = ['trivia', 'jogador', 'top5', 'mapas', 'duelo', 'duplas'] as const;
export type LiveMode = (typeof LIVE_MODES)[number];
export const isLiveMode = (s: unknown): s is LiveMode => typeof s === 'string' && (LIVE_MODES as readonly string[]).includes(s);

/** Nome do modo na tabela de resultados do 1x1 (ranking). */
export const LIVE_RESULT_MODE: Record<LiveMode, string> = {
  trivia: '1x1_trivia',
  jogador: '1x1_jogador_do_dia',
  top5: '1x1_top5',
  mapas: '1x1_mapas',
  duelo: '1x1_duelo',
  // 2v2: fora do ranking do 1x1.
  duplas: 'duplas_duelo',
};
export const LIVE_MODE_NAMES: Record<LiveMode, string> = {
  trivia: 'Trivia',
  jogador: 'Jogador do dia',
  top5: 'Top 5',
  mapas: 'Mapas',
  duelo: 'Mapas sem classificação',
  duplas: 'Duo (2v2)',
};
/** Modos que só existem ao vivo (rodadas sincronizadas): não dá para jogar por link. */
export const LIVE_ONLY_MODES: readonly LiveMode[] = ['duelo', 'duplas'];

/** Quantos jogadores a sala do modo comporta: 4 no 2v2 (duas duplas), 2 nos outros. */
export const seatsOf = (mode: LiveMode) => (mode === 'duplas' ? 4 : 2);
/** Sala de duplas? Os assentos 0 e 1 são a dupla A; 2 e 3, a dupla B. */
export const isTeams = (s: Pick<RoomState, 'mode'>) => seatsOf(s.mode) === 4;
export const teamOf = (seat: number) => (seat < 2 ? 0 : 1);

/** Contagem regressiva entre "os dois prontos" e a largada. */
export const COUNTDOWN_MS = 3_000;
/** Desconectado por mais que isso durante a partida = abandono (derrota). */
export const ABANDON_MS = 45_000;
/**
 * Nos duelos de mapas (1x1, ranked e duplas) a tolerância é maior: as rodadas seguem sem o jogador
 * e cada uma sem palpite tira vida, então a partida costuma acabar na vida antes do abandono.
 */
export const ABANDON_DUELO_MS = 120_000;
export const abandonMs = (mode: LiveMode) => (mode === 'duelo' || mode === 'duplas' ? ABANDON_DUELO_MS : ABANDON_MS);
/** Sala parada (sem partida rolando) por mais que isso expira e é apagada. */
export const ROOM_IDLE_MS = 2 * 3_600_000;
/** Se gravar o resultado no D1 falhar, tenta de novo depois disso. */
export const SAVE_RETRY_MS = 30_000;
/** Ranked: tempo para os dois conectarem na sala depois que a fila os juntou. */
export const RANKED_JOIN_MS = 30_000;
/** Nome do modo das partidas ranked na tabela de resultados (fora do ranking do 1x1). */
export const RANKED_RESULT_MODE = 'ranked_duelo';
/** O mesmo para as partidas da fila de duplas (2v2), que têm rating e ranking próprios. */
export const RANKED_DUPLAS_RESULT_MODE = 'ranked_duplas';
/** Partidas de campeonato: fora do ranking do 1x1 e das ligas. */
export const TORNEIO_RESULT_MODE = 'torneio_duelo';
/** Desafio por link: prazo para os dois jogarem (e quanto tempo o resultado fica guardado). */
export const LINK_TTL_MS = 7 * 86_400_000;
/** Desafio por link: evita as diárias de ontem até LINK_HORIZON_DAYS dias depois da criação. */
export const LINK_HORIZON_DAYS = 8;

export type RoomKind = 'live' | 'link';
export const isRoomKind = (s: unknown): s is RoomKind => s === 'live' || s === 'link';

/** Situação de um jogador no desafio por link. */
export type SoloStatus = 'pending' | 'countdown' | 'playing' | 'done';
export interface Solo {
  status: SoloStatus;
  /** Largada do jogo deste assento (relógio do servidor). */
  startsAt: number | null;
  doneAt: number | null;
  /** Jogo de um assento só (`rules.create({ seats: 1 })`). */
  game: unknown;
  forfeited: boolean;
}
const pendingSolo = (): Solo => ({ status: 'pending', startsAt: null, doneAt: null, game: null, forfeited: false });

export type Phase = 'created' | 'waiting' | 'ready' | 'playing' | 'finished';

export interface Seat {
  playerId: string;
  nickname: string;
  /** SHA-256 do "ingresso" da sala (o ingresso em si fica só no navegador do jogador). */
  ticketHash: string;
  /** Foto do jogador quando sentou (a mesma do perfil); null/ausente = sem foto. */
  avatar?: string | null;
  /** O último avatar pixel montado pelo jogador (o boneco do placar e da vitória, mesmo com foto). */
  pixel?: string | null;
  ready: boolean;
  connected: boolean;
  /** Desde quando está sem conexão (ms) — null = conectado ou nunca conectou. */
  awaySince: number | null;
}

/** Foto vinda de fora da sala: só o código do avatar do site ("av:…") ou um endereço https, com tamanho razoável. */
export const lerAvatarSala = (a: unknown): string | null => (typeof a === 'string' && a.length <= 600 && /^(av:|https:\/\/)/.test(a) ? a : null);
/** Avatar pixel vindo de fora da sala: só um código "av:x:…" curto. */
export const lerPixelSala = (a: unknown): string | null => (typeof a === 'string' && a.length <= 120 && /^av:x:[0-9.~]+$/.test(a) ? a : null);

/** Como cada um terminou: 'ok' = normal; 'tempo' = estourou o tempo; 'abandono'/'desistiu' = derrota direta. */
export type EndStatus = 'ok' | 'tempo' | 'abandono' | 'desistiu';

export interface Outcome {
  /** Terminou a partida pelas regras (acertou, gastou as tentativas, jogou todos os rounds). */
  finished: boolean;
  solved: boolean;
  attempts: number;
  /** Tempo usado (ms), para desempate. */
  timeMs: number;
  /** Pontos (Trivia) ou métrica do modo (Top 5: posições certas na melhor tentativa). */
  score: number;
  status: EndStatus;
  /** Chave de comparação definida pelo modo (lexicográfica, maior = melhor). */
  key: number[];
  result: 'win' | 'loss' | 'draw';
}

export interface MatchResult {
  /** Identificador único da partida (sala + criação + nº da partida na sala). */
  matchId: string;
  startedAt: number;
  endedAt: number;
  /** Assento vencedor, ou null (empate / os dois abandonaram). */
  winner: number | null;
  /** Por que acabou desse jeito: 'abandono', 'desistencia', 'empate', ou o critério do modo que decidiu. */
  reason: string;
  outcomes: Outcome[];
  /** Resumo da partida (gravado como JSON no D1). */
  summary: unknown;
  saved: boolean;
}

export interface RoomState {
  v: 1;
  code: string;
  mode: LiveMode;
  createdAt: number;
  updatedAt: number;
  phase: Phase;
  seats: Seat[];
  /** 1 = primeira partida; cada revanche soma 1. */
  matchNo: number;
  /** Largada sincronizada (ms, relógio do servidor). */
  startsAt: number | null;
  game: unknown;
  result: MatchResult | null;
  /** Assentos que pediram revanche. */
  rematch: number[];
  /** 'live' (padrão, salas antigas não têm o campo) ou 'link'. */
  kind?: RoomKind;
  /** Desafio por link: jogo e situação de cada assento. */
  solo?: Solo[];
  /** Desafio por link: quando a partida atual foi criada (sorteio do desafio e prazo). */
  matchAt?: number;
  /**
   * Sala do ranked (criada pela fila, com os dois já sentados): larga sozinha quando os dois
   * conectam, não tem revanche e o resultado mexe no rating e nos pontos da semana.
   */
  ranked?: boolean;
  /** Ranked: itens que os dois viram há pouco (o sorteio evita). */
  evitar?: string[];
  /** Ranked: até quando os dois precisam conectar; quem faltar perde. */
  rankedDeadline?: number;
  /** Ranked: liga de cada assento quando a sala foi criada (null = na colocação). */
  leagues?: (number | null)[];
  /** Modo live (fila do competitivo): assentos cujo nome, foto e liga o adversário só vê quando a partida começa. */
  ocultos?: boolean[];
  /** Salas antigas do ranked guardavam a foto aqui; hoje ela fica em cada assento (`Seat.avatar`). */
  avatars?: (string | null)[];
  /**
   * Sala de um confronto de campeonato (código dele): larga sozinha como a do ranked (`ranked` também
   * vem ligado), mas não mexe em liga, não usa a rotação e avisa o campeonato quando acaba.
   */
  torneio?: string;
  /** Opções do modo, escolhidas por quem criou a sala (hoje só o Mapas tem: fotos/callouts e nível). Valem também na revanche. */
  opts?: unknown;
  /** Duplas: assentos que saíram da partida em curso (desistiram ou caíram). */
  out?: { seat: number; status: 'abandono' | 'desistiu' }[];
}

export const isLink = (s: RoomState) => s.kind === 'link';

export type MoveResult =
  | { ok: true; changed: boolean; reply?: Record<string, unknown> }
  | { ok: false; error: string };

/** O que cada modo de jogo pluga no motor. `G` é o estado do jogo (JSON puro). */
export interface LiveRules<G = any> {
  mode: LiveMode;
  /** Duração máxima da partida, a partir da largada. Estourou = quem não terminou perde por tempo. */
  maxMs: number;
  /**
   * Cria o jogo. `seed` é único por partida: o servidor sorteia o desafio a partir dele.
   * `cal` = calendário secreto das diárias (o 1x1 nunca sorteia a diária de ninguém).
   * `pickAt`/`horizonDays`: a data de referência do sorteio e até quantos dias depois dela
   * as diárias ficam de fora (padrão: a largada e 1 dia — ao vivo). `evitar`: itens que os
   * jogadores viram há pouco (só o duelo ranked usa). `rotacao`: partida da fila do competitivo,
   * sorteada só nos mapas da semana.
   */
  create(ctx: { seed: string; startsAt: number; seats: number; cal?: Calendar | null; pickAt?: number; horizonDays?: number; evitar?: string[]; opts?: unknown; rotacao?: boolean; caos?: boolean }): G;
  /**
   * Desafio por link: junta os jogos solo dos dois assentos num jogo de 2 assentos, com o
   * relógio do assento `base` (para reaproveitar `view`). `null` = ainda não começou.
   */
  combine(games: (G | null)[], base: number): G;
  /** Aplica uma jogada (já sabendo que a partida está rolando). Muta `g`. */
  move(g: G, seat: number, msg: Record<string, unknown>, now: number): MoveResult;
  /** Avança relógios internos (ex.: rounds da Trivia). Devolve true se mudou algo. */
  tick(g: G, now: number): boolean;
  /** Próximo instante em que `tick` tem algo a fazer (ou null). */
  wake(g: G): number | null;
  /** Os dois já terminaram pelas regras? */
  isOver(g: G): boolean;
  /** Desempenho de um assento. `key` define quem ganha (comparação lexicográfica, maior = melhor). */
  outcome(g: G, seat: number, now: number): Omit<Outcome, 'status' | 'result'>;
  /** Nome do critério que decidiu quando as chaves diferem na posição `index`. */
  reason(index: number, solved: boolean): string;
  /** O que o assento `seat` pode ver agora (nada de spoiler antes do fim). */
  view(g: G, seat: number, finished: boolean, now: number): unknown;
  /** Resumo para gravar no D1. */
  summary(g: G): unknown;
  /** Duplas: o assento saiu da partida (desistiu ou caiu); a dupla segue com quem ficou. */
  drop?(g: G, seat: number, now: number): void;
}

export type Registry = Record<LiveMode, LiveRules>;

// ------------------------------------------------------------------ criação e assentos

export function newRoom(
  code: string,
  mode: LiveMode,
  host: { playerId: string; nickname: string; ticketHash: string; avatar?: string | null; pixel?: string | null },
  now: number,
  kind: RoomKind = 'live',
  opts?: unknown,
): RoomState {
  const s: RoomState = {
    v: 1,
    code,
    mode,
    createdAt: now,
    updatedAt: now,
    phase: 'created',
    seats: [{ ...host, ready: false, connected: false, awaySince: null }],
    matchNo: 1,
    startsAt: null,
    game: null,
    result: null,
    rematch: [],
  };
  if (opts !== undefined && opts !== null) s.opts = opts;
  if (kind === 'link') {
    s.kind = 'link';
    s.solo = [pendingSolo()];
    s.matchAt = now;
  }
  return s;
}

/** Sala do ranked: a fila já traz os dois jogadores; fica esperando os dois conectarem. */
export function newRankedRoom(code: string, mode: LiveMode, players: { playerId: string; nickname: string; ticketHash: string }[], evitar: string[], now: number, leagues?: unknown[], avatars?: unknown[], pixels?: unknown[], torneio?: string): RoomState {
  const s = newRoom(code, mode, players[0], now);
  for (const p of players.slice(1)) join(s, p, now);
  s.ranked = true;
  s.evitar = evitar;
  if (torneio) s.torneio = torneio;
  s.rankedDeadline = now + (torneio ? TORNEIO_ENTRADA_MS : RANKED_JOIN_MS);
  s.leagues = players.map((_, i) => {
    const l = leagues?.[i];
    return typeof l === 'number' && Number.isInteger(l) && l >= 0 && l <= 8 ? l : null;
  });
  s.seats.forEach((seat, i) => (seat.avatar = lerAvatarSala(avatars?.[i])));
  s.seats.forEach((seat, i) => {
    const px = lerPixelSala(pixels?.[i]);
    if (px) seat.pixel = px;
  });
  return s;
}

/**
 * Ranked: os dois conectaram → larga (sem "pronto"). Passou do prazo e alguém não veio → derrota
 * de quem faltou. Devolve true se mudou algo.
 */
export function tickRanked(s: RoomState, now: number, rules: Registry, cal?: Calendar | null): boolean {
  if (!s.ranked || s.phase !== 'waiting') return false;
  if (s.seats.every((p) => p.connected)) {
    s.seats.forEach((p) => (p.ready = false));
    s.seats.forEach((_, seat) => setReady(s, seat, true, now, rules, cal));
    return true;
  }
  if (s.rankedDeadline !== undefined && now >= s.rankedDeadline) {
    const faltou = s.seats.flatMap((p, seat) => (p.connected ? [] : [{ seat, status: 'abandono' as const }]));
    if (isTeams(s)) {
      // Duplas: a partida larga com quem veio. Quem faltou fica fora; a dupla que faltou inteira perde.
      s.seats.forEach((p) => (p.ready = false));
      s.seats.forEach((_, seat) => setReady(s, seat, true, now, rules, cal));
      sair(s, faltou, now, rules);
      return true;
    }
    finish(s, now, rules, faltou);
    return true;
  }
  return false;
}

export const seatOf = (s: RoomState, playerId: string) => s.seats.findIndex((x) => x.playerId === playerId);

export type JoinResult = { ok: true; seat: number; rejoined: boolean } | { ok: false; status: 409; error: string };

/** Entra na sala (ou volta para o próprio assento, com ingresso novo). */
export function join(s: RoomState, p: { playerId: string; nickname: string; ticketHash: string; avatar?: string | null; pixel?: string | null }, now: number): JoinResult {
  const mine = seatOf(s, p.playerId);
  if (mine !== -1) {
    s.seats[mine].ticketHash = p.ticketHash;
    s.seats[mine].nickname = p.nickname;
    if (p.avatar !== undefined) s.seats[mine].avatar = p.avatar;
    if (p.pixel !== undefined) s.seats[mine].pixel = p.pixel;
    s.updatedAt = now;
    return { ok: true, seat: mine, rejoined: true };
  }
  const size = seatsOf(s.mode);
  if (s.seats.length >= size) return { ok: false, status: 409, error: size === 4 ? 'essa sala já tem os quatro jogadores' : 'essa sala já tem dois jogadores' };
  s.seats.push({ ...p, ready: false, connected: false, awaySince: null });
  s.solo?.push(pendingSolo());
  // A sala de duplas só sai de "created" com os quatro sentados.
  if (s.seats.length >= size) s.phase = 'waiting';
  s.updatedAt = now;
  return { ok: true, seat: s.seats.length - 1, rejoined: false };
}

/** Marca conexão/desconexão de um assento. Devolve true se mudou. */
export function setConnected(s: RoomState, seat: number, connected: boolean, now: number): boolean {
  const p = s.seats[seat];
  if (!p || p.connected === connected) return false;
  p.connected = connected;
  p.awaySince = connected ? null : now;
  // Antes da largada, "pronto" exige estar na sala: quem cai precisa confirmar de novo.
  if (!connected && s.phase === 'waiting') p.ready = false;
  return true;
}

export type OpResult = { ok: true; changed: boolean; reply?: Record<string, unknown> } | { ok: false; error: string };

/** `cal` = calendário secreto das diárias (para o 1x1 nunca sortear a diária de ninguém). */
export function setReady(s: RoomState, seat: number, ready: boolean, now: number, rules: Registry, cal?: Calendar | null): OpResult {
  if (isLink(s)) return { ok: false, error: 'no desafio offline cada um joga quando quiser' };
  if (s.phase === 'created') return { ok: false, error: isTeams(s) ? 'espere os quatro jogadores entrarem na sala' : 'espere o oponente entrar na sala' };
  if (s.phase !== 'waiting') return { ok: false, error: 'a partida já começou' };
  const p = s.seats[seat];
  if (p.ready === ready) return { ok: true, changed: false };
  p.ready = ready;
  s.updatedAt = now;
  if (s.seats.length === seatsOf(s.mode) && s.seats.every((x) => x.ready)) {
    // Largada sincronizada: o jogo é sorteado agora e começa para os dois no mesmo instante.
    s.phase = 'ready';
    s.startsAt = now + COUNTDOWN_MS;
    s.game = rules[s.mode].create({ seed: matchId(s), startsAt: s.startsAt, seats: seatsOf(s.mode), cal, evitar: s.evitar, opts: s.opts, rotacao: !!s.ranked && !s.torneio, caos: !!s.ranked && s.mode === 'duelo' && caosNoCompetitivo(s.leagues) });
    s.result = null;
    s.out = undefined;
  }
  return { ok: true, changed: true };
}

export const matchId = (s: RoomState) => `${s.code}-${s.createdAt.toString(36)}-${s.matchNo}`;

// ------------------------------------------------------------------ partida

export function move(s: RoomState, seat: number, msg: Record<string, unknown>, now: number, rules: Registry): OpResult {
  if (isLink(s)) return moveLink(s, seat, msg, now, rules);
  tick(s, now, rules);
  if (s.phase !== 'playing') return { ok: false, error: s.phase === 'finished' ? 'a partida já acabou' : 'a partida ainda não começou' };
  const r = rules[s.mode].move(s.game, seat, msg, now);
  if (!r.ok) return r;
  if (r.changed) {
    s.updatedAt = now;
    tick(s, now, rules); // a jogada pode ter encerrado a partida
  }
  return r;
}

/** Desistência explícita: derrota na hora. */
export function forfeit(s: RoomState, seat: number, now: number, rules: Registry): OpResult {
  if (isLink(s)) return forfeitLink(s, seat, now, rules);
  tick(s, now, rules);
  if (s.phase !== 'playing' && s.phase !== 'ready') return { ok: false, error: 'não há partida rolando' };
  if (isTeams(s)) {
    // Duplas: quem desiste sai; a partida só acaba quando a dupla inteira saiu.
    sair(s, [{ seat, status: 'desistiu' }], now, rules);
    s.updatedAt = now;
    return { ok: true, changed: true };
  }
  finish(s, now, rules, [{ seat, status: 'desistiu' }]);
  return { ok: true, changed: true };
}

/**
 * Avança o relógio da sala: largada, relógios do modo, abandono e tempo esgotado.
 * Idempotente; devolve true se mudou algo.
 */
export function tick(s: RoomState, now: number, rules: Registry): boolean {
  if (isLink(s)) return tickLink(s, now, rules);
  let changed = false;
  if (s.phase === 'ready' || s.phase === 'playing') {
    const gone = s.seats
      .map((p, seat) => ({ seat, away: p.awaySince }))
      .filter((x) => x.away !== null && now - x.away >= abandonMs(s.mode));
    if (gone.length && isTeams(s)) {
      const novos = gone.filter((g) => !s.out?.some((o) => o.seat === g.seat));
      if (novos.length) {
        changed = true;
        if (sair(s, novos.map((g) => ({ seat: g.seat, status: 'abandono' as const })), now, rules)) return true;
      }
    } else if (gone.length) {
      finish(s, now, rules, gone.map((g) => ({ seat: g.seat, status: 'abandono' as const })));
      return true;
    }
  }
  if (s.phase === 'ready' && s.startsAt !== null && now >= s.startsAt) {
    s.phase = 'playing';
    changed = true;
  }
  if (s.phase === 'playing') {
    const r = rules[s.mode];
    if (r.tick(s.game, now)) changed = true;
    if (r.isOver(s.game) || now >= s.startsAt! + r.maxMs) {
      finish(s, now, rules, []);
      changed = true;
    }
  }
  if (changed) s.updatedAt = now;
  return changed;
}

/**
 * Duplas: tira assentos da partida (desistência ou abandono). A dupla segue com quem ficou;
 * se uma dupla inteira saiu, a partida acaba com a derrota dela. Devolve true se acabou.
 */
function sair(s: RoomState, quem: { seat: number; status: 'abandono' | 'desistiu' }[], now: number, rules: Registry): boolean {
  s.out ??= [];
  for (const q of quem) {
    if (s.out.some((o) => o.seat === q.seat)) continue;
    s.out.push(q);
    if (s.game) rules[s.mode].drop?.(s.game, q.seat, now);
  }
  const fora = [0, 1].filter((t) => s.seats.every((_, seat) => teamOf(seat) !== t || s.out!.some((o) => o.seat === seat)));
  if (!fora.length) return false;
  finish(s, now, rules, s.out.filter((o) => fora.includes(teamOf(o.seat))));
  return true;
}

/** Compara chaves lexicograficamente: >0 se `a` é melhor, <0 se `b` é melhor, 0 = empate. Devolve também a posição que decidiu. */
export function compareKeys(a: number[], b: number[]): { cmp: number; index: number } {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return { cmp: Math.sign(d), index: i };
  }
  return { cmp: 0, index: -1 };
}

/** Decide vencedor e motivo (e preenche `result` de cada um). `forfeits` = derrota direta. */
function decide(outcomes: Outcome[], forfeits: { seat: number; status: 'abandono' | 'desistiu' }[], r: LiveRules) {
  let winner: number | null = null;
  let reason: string;
  if (forfeits.length >= 2) {
    reason = forfeits.every((f) => f.status === 'desistiu') ? 'desistencia_dupla' : 'abandono_duplo';
    outcomes.forEach((o) => (o.result = 'loss'));
  } else if (forfeits.length === 1) {
    winner = 1 - forfeits[0].seat;
    reason = forfeits[0].status === 'desistiu' ? 'desistencia' : 'abandono';
  } else {
    const { cmp, index } = compareKeys(outcomes[0].key, outcomes[1].key);
    winner = cmp > 0 ? 0 : cmp < 0 ? 1 : null;
    reason = winner === null ? 'empate' : r.reason(index, outcomes[winner].solved);
  }
  if (winner !== null) outcomes.forEach((o, i) => (o.result = i === winner ? 'win' : 'loss'));
  return { winner, reason };
}

/** Duplas: `forfeits` traz os assentos das duplas que saíram INTEIRAS. O vencedor é a DUPLA (0 ou 1). */
function decideTeams(outcomes: Outcome[], forfeits: { seat: number; status: 'abandono' | 'desistiu' }[], r: LiveRules) {
  const fora = [0, 1].filter((t) => forfeits.some((f) => teamOf(f.seat) === t));
  let winner: number | null = null;
  let reason: string;
  if (fora.length === 2) reason = forfeits.every((f) => f.status === 'desistiu') ? 'desistencia_dupla' : 'abandono_duplo';
  else if (fora.length === 1) {
    winner = 1 - fora[0];
    reason = forfeits.every((f) => f.status === 'desistiu') ? 'desistencia' : 'abandono';
  } else {
    // A chave é da dupla: os dois assentos dela têm a mesma.
    const { cmp, index } = compareKeys(outcomes[0]?.key ?? [], outcomes[2]?.key ?? []);
    winner = cmp > 0 ? 0 : cmp < 0 ? 1 : null;
    reason = winner === null ? 'empate' : r.reason(index, true);
  }
  outcomes.forEach((o, i) => (o.result = fora.length === 2 ? 'loss' : winner === null ? 'draw' : teamOf(i) === winner ? 'win' : 'loss'));
  return { winner, reason };
}

/** Encerra a partida e decide o vencedor. `forfeits` = quem abandonou/desistiu (derrota direta). */
export function finish(s: RoomState, now: number, rules: Registry, forfeits: { seat: number; status: 'abandono' | 'desistiu' }[]) {
  const r = rules[s.mode];
  const startedAt = s.startsAt ?? now;
  const game = s.game;
  const outcomes: Outcome[] = s.seats.map((_, seat) => {
    const o = game ? r.outcome(game, seat, now) : { finished: false, solved: false, attempts: 0, timeMs: 0, score: 0, key: [] };
    const f = forfeits.find((x) => x.seat === seat);
    // Partida encerrada por abandono/desistência: quem ficou não "estourou o tempo".
    const status: EndStatus = f ? f.status : o.finished || forfeits.length ? 'ok' : 'tempo';
    return { ...o, status, result: 'draw' };
  });

  const { winner, reason } = isTeams(s) ? decideTeams(outcomes, forfeits, r) : decide(outcomes, forfeits, r);
  s.phase = 'finished';
  s.rematch = [];
  s.seats.forEach((p) => (p.ready = false));
  s.result = {
    matchId: matchId(s),
    startedAt,
    endedAt: now,
    winner,
    reason,
    outcomes,
    summary: game ? r.summary(game) : null,
    saved: false,
  };
  s.updatedAt = now;
}

// ------------------------------------------------------------------ revanche

/**
 * Pede revanche. Quando os dois pedem, a MESMA sala volta para "waiting"
 * com um jogo novo a sortear e os dois precisam confirmar "pronto" de novo.
 */
export function requestRematch(s: RoomState, seat: number, now: number): OpResult {
  if (s.ranked) return { ok: false, error: 'no competitivo não há revanche: volte para a fila' };
  if (s.phase !== 'finished') return { ok: false, error: 'a revanche só vale depois do fim da partida' };
  if (s.seats.length < 2) return { ok: false, error: 'falta o oponente' };
  if (isLink(s)) {
    // Por link, um clique basta: vira um desafio novo para os dois, cada um joga quando puder.
    s.phase = 'waiting';
    s.matchNo += 1;
    s.matchAt = now;
    s.solo = s.seats.map(pendingSolo);
    s.startsAt = null;
    s.game = null;
    s.result = null;
    s.rematch = [];
    s.updatedAt = now;
    return { ok: true, changed: true };
  }
  if (!s.rematch.includes(seat)) s.rematch.push(seat);
  s.updatedAt = now;
  if (s.rematch.length === s.seats.length) {
    s.phase = 'waiting';
    s.matchNo += 1;
    s.startsAt = null;
    s.game = null;
    s.result = null;
    s.rematch = [];
    s.out = undefined;
    s.seats.forEach((p) => (p.ready = false));
  }
  return { ok: true, changed: true };
}

// ------------------------------------------------------------------ relógio da sala

/** Sala parada há tempo demais (sem partida rolando)? */
export function isExpired(s: RoomState, now: number): boolean {
  if (isLink(s)) {
    if (s.phase === 'finished') return now - s.updatedAt >= LINK_TTL_MS;
    const busy = s.solo!.some((p) => p.status === 'countdown' || p.status === 'playing');
    return !busy && now >= linkDeadline(s);
  }
  return s.phase !== 'playing' && s.phase !== 'ready' && now - s.updatedAt >= ROOM_IDLE_MS;
}

/** Desafio por link: até quando os dois podem jogar a partida atual. */
export const linkDeadline = (s: RoomState) => (s.matchAt ?? s.createdAt) + LINK_TTL_MS;

/** Próximo instante em que a sala precisa acordar (alarme do Durable Object). */
export function nextWake(s: RoomState, rules: Registry): number {
  if (isLink(s)) return nextWakeLink(s, rules);
  const times: number[] = [s.updatedAt + ROOM_IDLE_MS];
  if (s.ranked && s.phase === 'waiting' && s.rankedDeadline !== undefined) times.push(s.rankedDeadline);
  if (s.phase === 'ready' && s.startsAt !== null) times.push(s.startsAt);
  if (s.phase === 'ready' || s.phase === 'playing') {
    s.seats.forEach((p, seat) => {
      if (p.awaySince !== null && !s.out?.some((o) => o.seat === seat)) times.push(p.awaySince + abandonMs(s.mode));
    });
  }
  if (s.phase === 'playing') {
    const r = rules[s.mode];
    times.push(s.startsAt! + r.maxMs);
    const w = r.wake(s.game);
    if (w !== null) times.push(w);
  }
  if (s.phase === 'finished' && s.result && !s.result.saved) times.push(s.result.endedAt + SAVE_RETRY_MS);
  return Math.min(...times);
}

// ------------------------------------------------------------------ o que cada um vê

export interface RoomView {
  t: 'state';
  serverNow: number;
  code: string;
  mode: LiveMode;
  phase: Phase;
  matchNo: number;
  /** Seu assento (0 = quem criou a sala). */
  you: number;
  players: { nickname: string; ready: boolean; connected: boolean }[];
  startsAt: number | null;
  endsAt: number | null;
  game: unknown;
  result: Omit<MatchResult, 'saved' | 'summary' | 'matchId'> | null;
  rematch: number[];
  kind: RoomKind;
  /** Partida do ranked (sem "pronto" nem revanche). */
  ranked?: boolean;
  /** Ranked: liga de cada assento (null = na colocação). */
  leagues?: (number | null)[];
  /** Partida de campeonato: o código dele e até quando os dois precisam entrar. */
  torneio?: string;
  prazo?: number;
  /** Foto de cada assento (null = sem foto). */
  avatars?: (string | null)[];
  /** O último avatar pixel de cada assento (null = nunca montou). */
  pixels?: (string | null)[];
  /** Opções do modo escolhidas por quem criou a sala (Mapas: fotos/callouts e nível). */
  opts?: unknown;
  /** Duplas (2v2): assentos 0 e 1 contra 2 e 3; `result.winner` é a dupla. */
  teams?: true;
  /** Duplas: assentos que saíram da partida. */
  out?: number[];
  /** Só no desafio por link: prazo e situação de cada um (sem spoiler). */
  link?: { expiresAt: number; me: SoloView; opp: SoloView | null };
}

/** O que dá para saber do jogo solo de alguém sem spoiler: a situação e, se terminou, o desempenho. */
export interface SoloView {
  status: SoloStatus;
  score?: number;
  attempts?: number;
  solved?: boolean;
  timeMs?: number;
  forfeited?: boolean;
}

export function view(s: RoomState, seat: number, now: number, rules: Registry): RoomView {
  if (isLink(s)) return viewLink(s, seat, now, rules);
  const r = rules[s.mode];
  const finished = s.phase === 'finished';
  // Modo live: antes de a partida começar, quem pediu aparece para o adversário sem nome, foto nem liga.
  const oculto = (i: number) => i !== seat && !!s.ocultos?.[i] && s.phase !== 'playing' && !finished;
  return {
    t: 'state',
    serverNow: now,
    code: s.code,
    mode: s.mode,
    phase: s.phase,
    matchNo: s.matchNo,
    you: seat,
    players: s.seats.map((p, i) => ({ nickname: oculto(i) ? 'Adversário' : p.nickname, ready: p.ready, connected: p.connected })),
    startsAt: s.startsAt,
    endsAt: s.startsAt !== null ? s.startsAt + r.maxMs : null,
    // Durante a contagem regressiva o desafio ainda fica escondido.
    game: s.game && (s.phase === 'playing' || finished) ? r.view(s.game, seat, finished, now) : null,
    result: s.result
      ? { startedAt: s.result.startedAt, endedAt: s.result.endedAt, winner: s.result.winner, reason: s.result.reason, outcomes: s.result.outcomes }
      : null,
    rematch: s.rematch,
    kind: 'live',
    ...(s.opts ? { opts: s.opts } : {}),
    avatars: s.seats.map((seat, i) => (oculto(i) ? null : (seat.avatar ?? s.avatars?.[i] ?? null))),
    pixels: s.seats.map((seat, i) => (oculto(i) ? null : (seat.pixel ?? null))),
    // Campeonato: larga sozinha como o ranked, mas o site mostra como partida de campeonato (sem liga).
    ...(s.torneio ? { torneio: s.torneio, prazo: s.rankedDeadline } : s.ranked ? { ranked: true, leagues: (s.leagues ?? [null, null]).map((l, i) => (oculto(i) ? null : l)) } : {}),
    // Duplas: assentos 0 e 1 contra 2 e 3; `result.winner` é a dupla (0 ou 1).
    ...(isTeams(s) ? { teams: true as const, out: (s.out ?? []).map((o) => o.seat) } : {}),
  };
}

// ------------------------------------------------------------------ desafio por link

/** Começa o jogo de um assento (contagem de COUNTDOWN_MS, depois o relógio dele corre). */
/** `cal` = calendário secreto das diárias (o desafio nunca é a diária de ninguém). */
export function startSolo(s: RoomState, seat: number, now: number, rules: Registry, cal?: Calendar | null): OpResult {
  if (!isLink(s)) return { ok: false, error: 'essa sala é ao vivo' };
  tickLink(s, now, rules);
  if (s.phase === 'finished') return { ok: false, error: 'esse desafio já acabou' };
  const p = s.solo![seat];
  if (!p) return { ok: false, error: 'assento inválido' };
  if (p.status !== 'pending') return { ok: false, error: 'você já jogou este desafio' };
  p.status = 'countdown';
  p.startsAt = now + COUNTDOWN_MS;
  // Mesma semente e mesma data de sorteio para os dois: o mesmo desafio, em qualquer dia do prazo.
  p.game = rules[s.mode].create({ seed: matchId(s), startsAt: p.startsAt, seats: 1, cal, pickAt: s.matchAt, horizonDays: LINK_HORIZON_DAYS, opts: s.opts });
  s.updatedAt = now;
  return { ok: true, changed: true };
}

function moveLink(s: RoomState, seat: number, msg: Record<string, unknown>, now: number, rules: Registry): OpResult {
  tickLink(s, now, rules);
  const p = s.solo![seat];
  if (s.phase === 'finished' || p?.status === 'done') return { ok: false, error: 'você já terminou' };
  if (p?.status !== 'playing') return { ok: false, error: 'seu jogo ainda não começou' };
  const r = rules[s.mode].move(p.game, 0, msg, now);
  if (!r.ok) return r;
  if (r.changed) {
    s.updatedAt = now;
    tickLink(s, now, rules);
  }
  return r;
}

function forfeitLink(s: RoomState, seat: number, now: number, rules: Registry): OpResult {
  tickLink(s, now, rules);
  const p = s.solo![seat];
  if (!p || (p.status !== 'countdown' && p.status !== 'playing')) return { ok: false, error: 'você não está jogando agora' };
  p.status = 'done';
  p.doneAt = now;
  p.forfeited = true;
  s.updatedAt = now;
  tickLink(s, now, rules);
  return { ok: true, changed: true };
}

function tickLink(s: RoomState, now: number, rules: Registry): boolean {
  if (s.phase === 'finished') return false;
  const r = rules[s.mode];
  let changed = false;
  for (const p of s.solo!) {
    if (p.status === 'countdown' && now >= p.startsAt!) {
      p.status = 'playing';
      changed = true;
    }
    if (p.status === 'playing') {
      if (r.tick(p.game, now)) changed = true;
      if (r.isOver(p.game) || now >= p.startsAt! + r.maxMs) {
        p.status = 'done';
        p.doneAt = now;
        changed = true;
      }
    }
  }
  if (s.seats.length === 2 && s.solo!.every((p) => p.status === 'done')) {
    finishLink(s, now, rules);
    changed = true;
  }
  if (changed) s.updatedAt = now;
  return changed;
}

function soloOutcome(r: LiveRules, p: Solo, now: number) {
  return p.game ? r.outcome(p.game, 0, p.doneAt ?? now) : { finished: false, solved: false, attempts: 0, timeMs: 0, score: 0, key: [] };
}

function finishLink(s: RoomState, now: number, rules: Registry) {
  const r = rules[s.mode];
  const solo = s.solo!;
  const outcomes: Outcome[] = solo.map((p) => {
    const o = soloOutcome(r, p, now);
    const status: EndStatus = p.forfeited ? 'desistiu' : o.finished ? 'ok' : 'tempo';
    return { ...o, status, result: 'draw' };
  });
  const forfeits = solo.flatMap((p, seat) => (p.forfeited ? [{ seat, status: 'desistiu' as const }] : []));
  const { winner, reason } = decide(outcomes, forfeits, r);
  s.phase = 'finished';
  s.rematch = [];
  s.result = {
    matchId: matchId(s),
    startedAt: Math.min(...solo.map((p) => p.startsAt ?? now)),
    endedAt: now,
    winner,
    reason,
    outcomes,
    summary: { kind: 'link', seats: solo.map((p) => (p.game ? r.summary(p.game) : null)) },
    saved: false,
  };
  s.updatedAt = now;
}

function nextWakeLink(s: RoomState, rules: Registry): number {
  const r = rules[s.mode];
  const times: number[] = [s.phase === 'finished' ? s.updatedAt + LINK_TTL_MS : linkDeadline(s)];
  for (const p of s.solo!) {
    if (p.status === 'countdown') times.push(p.startsAt!);
    if (p.status === 'playing') {
      times.push(p.startsAt! + r.maxMs);
      const w = r.wake(p.game);
      if (w !== null) times.push(w);
    }
  }
  if (s.phase === 'finished' && s.result && !s.result.saved) times.push(s.result.endedAt + SAVE_RETRY_MS);
  return Math.min(...times);
}

function soloView(r: LiveRules, p: Solo, now: number): SoloView {
  if (p.status !== 'done') return { status: p.status };
  const o = soloOutcome(r, p, now);
  return { status: 'done', score: o.score, attempts: o.attempts, solved: o.solved, timeMs: o.timeMs, forfeited: p.forfeited };
}

function viewLink(s: RoomState, seat: number, now: number, rules: Registry): RoomView {
  const r = rules[s.mode];
  const solo = s.solo!;
  const mine = solo[seat];
  const finished = s.phase === 'finished';
  const games = solo.map((p) => (p.game ?? null) as unknown);
  let phase: Phase = s.seats.length < 2 ? 'created' : 'waiting';
  let startsAt: number | null = null;
  let endsAt: number | null = null;
  let game: unknown = null;
  if (finished) {
    phase = 'finished';
    const base = mine.game ? seat : 1 - seat;
    game = games[base] ? r.view(r.combine(games, base), seat, true, now) : null;
  } else if (mine.status === 'countdown') {
    phase = 'ready';
    startsAt = mine.startsAt;
  } else if (mine.status === 'playing') {
    phase = 'playing';
    startsAt = mine.startsAt;
    endsAt = mine.startsAt! + r.maxMs;
    game = r.view(r.combine(games, seat), seat, false, now);
  }
  return {
    t: 'state',
    serverNow: now,
    code: s.code,
    mode: s.mode,
    phase,
    matchNo: s.matchNo,
    you: seat,
    players: s.seats.map((p) => ({ nickname: p.nickname, ready: false, connected: p.connected })),
    startsAt,
    endsAt,
    game,
    result: s.result
      ? { startedAt: s.result.startedAt, endedAt: s.result.endedAt, winner: s.result.winner, reason: s.result.reason, outcomes: s.result.outcomes }
      : null,
    rematch: [],
    kind: 'link',
    ...(s.opts ? { opts: s.opts } : {}),
    link: {
      expiresAt: finished ? s.updatedAt + LINK_TTL_MS : linkDeadline(s),
      me: soloView(r, mine, now),
      opp: solo[1 - seat] ? soloView(r, solo[1 - seat], now) : null,
    },
  };
}
