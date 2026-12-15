import { nomeOpcoesMapas1x1, type OpcoesMapas1x1, type RodadaPublica, type RodadaRevelada } from '../game/mapas';
import { nomeOpcoesDuelo, opcoesDuelo, opcoesMapas, type OpcoesSala } from '../game/duelo';
import type { PublicAnswer, PublicPrompt } from './play';
import type { PlayerCard } from '../data/players';
import { API_URL, api, getAccount, onlineEnabled, type Period } from './api';

/**
 * Cliente do 1x1 ao vivo (salas em Durable Objects no Worker da API).
 *
 * - Criar/entrar na sala usa a conta anônima de sempre (token do /api/players).
 * - A sala devolve um INGRESSO daquele assento, guardado no localStorage por código:
 *   recarregar a página, fechar a aba ou trocar de rede volta para a mesma sala.
 * - O WebSocket reconecta sozinho (com espera crescente) e manda "ping" a cada 10 s;
 *   o servidor responde "pong" sem acordar a sala (Hibernation API).
 * - Sala "por link" (`kind: 'link'`): mesma sala e mesmo WebSocket, mas cada um joga
 *   quando puder (prazo de 7 dias) e o resultado sai quando o segundo termina.
 */

export type LiveMode = 'trivia' | 'jogador' | 'top5' | 'mapas' | 'duelo';
export const LIVE_MODES: LiveMode[] = ['trivia', 'jogador', 'top5', 'mapas', 'duelo'];
/** Modos de rodadas sincronizadas: só existem ao vivo (não dá para jogar por link). */
export const LIVE_ONLY_MODES: LiveMode[] = ['duelo'];
export const LIVE_MODE_LABEL: Record<LiveMode, string> = { trivia: 'Trivia', jogador: 'Jogador do dia', top5: 'Top 5', mapas: 'Mapas', duelo: 'Mapas sem classificação' };
export const LIVE_MODE_EMOJI: Record<LiveMode, string> = { trivia: '🎯', jogador: '🕵️', top5: '🏆', mapas: '🗺️', duelo: '💥' };
/** Nome do jogo da sala: "Mapas · Callouts · Difícil", "Mapas sem classificação · Só fotos" quando a sala tem opções. */
export const rotuloModo = (mode: LiveMode, opts?: OpcoesSala | null) => {
  const m = mode === 'mapas' ? opcoesMapas(opts) : null;
  const d = mode === 'duelo' ? opcoesDuelo(opts) : null;
  return m ? `${LIVE_MODE_LABEL.mapas} · ${nomeOpcoesMapas1x1(m)}` : d ? `${LIVE_MODE_LABEL.duelo} · ${nomeOpcoesDuelo(d)}` : LIVE_MODE_LABEL[mode];
};
/** Quanto tempo fora da partida vira abandono: 2 min no Duelo de Mapas (as rodadas seguem e tiram vida), 45 s nos outros. */
export const tempoAbandono = (mode: LiveMode) => (mode === 'duelo' ? '2 min' : '45 s');
export const isLiveMode = (s: unknown): s is LiveMode => typeof s === 'string' && (LIVE_MODES as string[]).includes(s);

/** Código da sala: 6 caracteres, sem 0/O/1/I/L. */
export const ROOM_CODE = /^[A-HJKMNP-Z2-9]{6}$/;
export const normalizeCode = (s: string) => s.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
export const isRoomCode = (s: string) => ROOM_CODE.test(s);

export const liveEnabled = onlineEnabled;

/** 'live' = ao vivo (largada juntos); 'link' = cada um joga quando puder. */
export type RoomKind = 'live' | 'link';
/** Prazo do desafio por link (igual ao do servidor). */
export const LINK_DAYS = 7;

// ------------------------------------------------------------------ ingressos

const TICKETS_KEY = 'triviavlr:salas';
type Tickets = Record<string, { ticket: string; playerId: string; at: number }>;

function readTickets(): Tickets {
  try {
    return JSON.parse(localStorage.getItem(TICKETS_KEY) ?? '{}') as Tickets;
  } catch {
    return {};
  }
}

/** Salas desta conta neste navegador, da mais recente para a mais antiga (para "Meus desafios"). */
export function myRoomCodes(): string[] {
  const acc = getAccount();
  if (!acc) return [];
  const all = readTickets();
  return Object.keys(all)
    .filter((k) => all[k].playerId === acc.playerId && ROOM_CODE.test(k))
    .sort((a, b) => all[b].at - all[a].at);
}

/** Ingresso salvo para a sala — só vale para a mesma conta. */
export function getTicket(code: string): string | null {
  const t = readTickets()[code];
  const acc = getAccount();
  return t && acc && t.playerId === acc.playerId ? t.ticket : null;
}

export function saveTicket(code: string, ticket: string, now = Date.now()) {
  const acc = getAccount();
  if (!acc) return;
  const all = readTickets();
  all[code] = { ticket, playerId: acc.playerId, at: now };
  // Guarda só as 30 salas mais recentes (ao vivo expira em 2 h; por link, em 7 dias).
  for (const k of Object.keys(all).sort((a, b) => all[b].at - all[a].at).slice(30)) delete all[k];
  try {
    localStorage.setItem(TICKETS_KEY, JSON.stringify(all));
  } catch {
    /* modo privado */
  }
}

// ------------------------------------------------------------------ HTTP

export interface RoomTicket {
  code: string;
  mode: LiveMode;
  kind: RoomKind;
  seat: number;
  ticket: string;
}
export interface RoomInfo {
  code: string;
  mode: LiveMode;
  kind: RoomKind;
  /** O que quem criou escolheu: Mapas (fotos ou callouts, e o nível) ou Duelo (só fotos / só callouts). */
  opts?: OpcoesSala;
  phase: Phase;
  players: string[];
  /** Foto de cada assento (null = o boneco sorteado pelo apelido). */
  avatars?: (string | null)[];
  /** O último avatar pixel salvo de cada assento (o boneco do placar e da vitória). */
  pixels?: (string | null)[];
  /** Partida do ranked (criada pela fila). */
  ranked?: boolean;
  /** Partida de campeonato: o código dele. */
  torneio?: string;
  /** Só por link: quem já jogou, quem ganhou e o prazo (null depois do resultado). */
  played?: boolean[];
  winner?: number | null;
  expiresAt?: number | null;
}

/** `opts`: o Mapas (fotos ou callouts, e o nível) e o Duelo (só fotos / só callouts) têm; sem elas, o 1x1 de sempre. */
export async function createRoom(mode: LiveMode, kind: RoomKind = 'live', opts?: OpcoesSala | null) {
  const r = await api<RoomTicket>('/api/live/rooms', { method: 'POST', body: { mode, kind, ...((mode === 'mapas' || mode === 'duelo') && opts ? { opts } : {}) } });
  if (r.ok) saveTicket(r.data.code, r.data.ticket);
  return r;
}

/** Estado da partida para quem assiste (só Duelo de Mapas; só amigos dos jogadores). */
export const watchRoom = (code: string) => api<RoomView & { spectator: true }>(`/api/live/rooms/${encodeURIComponent(code)}/watch`);

export async function joinRoom(code: string) {
  const r = await api<RoomTicket>(`/api/live/rooms/${code}/join`, { method: 'POST', body: {} });
  if (r.ok) saveTicket(r.data.code, r.data.ticket);
  return r;
}

export const roomInfo = (code: string) => api<RoomInfo>(`/api/live/rooms/${code}`, { auth: false });

export interface DuelEntry {
  rank: number;
  nickname: string;
  wins: number;
  losses: number;
  draws: number;
  played: number;
  winRate: number;
  me: boolean;
  avatar?: string | null;
}
export interface DuelBoard {
  mode: LiveMode | 'all';
  modeName: string;
  period: Period;
  from: string;
  to: string;
  totalPlayers: number;
  entries: DuelEntry[];
  me: DuelEntry | null;
}
export const getDuelLeaderboard = (mode: LiveMode | 'all', period: Period) =>
  api<DuelBoard>(`/api/leaderboard/1x1?mode=${mode}&period=${period}`);

// ------------------------------------------------------------------ estado que chega do servidor

export type Phase = 'created' | 'waiting' | 'ready' | 'playing' | 'finished';
export type Cor = 'certo' | 'parcial' | 'errado';

export interface LiveOutcome {
  finished: boolean;
  solved: boolean;
  attempts: number;
  timeMs: number;
  score: number;
  status: 'ok' | 'tempo' | 'abandono' | 'desistiu';
  result: 'win' | 'loss' | 'draw';
}

export interface RoomView<G = unknown> {
  t: 'state';
  serverNow: number;
  code: string;
  mode: LiveMode;
  phase: Phase;
  matchNo: number;
  you: number;
  /** O que quem criou escolheu: Mapas (fotos ou callouts, e o nível) ou Duelo (só fotos / só callouts). */
  opts?: OpcoesSala;
  players: { nickname: string; ready: boolean; connected: boolean }[];
  startsAt: number | null;
  endsAt: number | null;
  game: G | null;
  result: { startedAt: number; endedAt: number; winner: number | null; reason: string; outcomes: LiveOutcome[] } | null;
  rematch: number[];
  kind: RoomKind;
  /** Partida do ranked: larga sozinha quando os dois conectam, sem revanche. */
  ranked?: boolean;
  /** Ranked: liga de cada assento (null = na colocação). */
  leagues?: (number | null)[];
  /** Partida de campeonato (larga sozinha como a do ranked, sem liga): o código dele e o prazo para entrar. */
  torneio?: string;
  prazo?: number;
  /** Ranked: foto de cada assento (null = sem foto). */
  avatars?: (string | null)[];
  /** O último avatar pixel salvo de cada assento (o boneco do placar e da vitória). */
  pixels?: (string | null)[];
  /** Só por link: prazo e a situação de cada um (o oponente sem spoiler). */
  link?: { expiresAt: number; me: SoloView; opp: SoloView | null };
}

export type SoloStatus = 'pending' | 'countdown' | 'playing' | 'done';
export interface SoloView {
  status: SoloStatus;
  score?: number;
  attempts?: number;
  solved?: boolean;
  timeMs?: number;
  forfeited?: boolean;
}

export interface TriviaSide {
  answerId: string | null;
  /** Nome e raridade da resposta aceita (o oponente só aparece quando o round fecha). */
  answer: PublicAnswer | null;
  points: number;
  usedHint: boolean;
  done: boolean;
  misses: number;
  elapsedMs?: number | null;
}
export interface TriviaView {
  total: number;
  round: number;
  roundStart: number;
  roundEnd: number;
  revealUntil: number | null;
  scores: number[];
  rounds: {
    promptId: string;
    closed: boolean;
    /** Enunciado (a dica só vem depois de usada ou com o round fechado). */
    prompt: PublicPrompt;
    me: TriviaSide;
    opp: TriviaSide;
    /** Todas as respostas válidas: só depois que o round fecha. */
    answers?: PublicAnswer[];
  }[];
}

export interface JogadorRow {
  id: string;
  /** Atributos do jogador chutado (vêm do servidor; a lista do autocomplete só tem nicks). */
  player: PlayerCard;
  cells: { attr: 'time' | 'regiao' | 'pais' | 'funcao' | 'agente' | 'idade' | 'estreia'; cor: Cor; seta: 'cima' | 'baixo' | null }[];
}
export interface JogadorView {
  today: string;
  max: number;
  me: { guesses: JogadorRow[]; done: boolean; solved: boolean };
  opp: { count: number; done: boolean; solved: boolean; guesses?: JogadorRow[] };
  secretId?: string;
  /** O jogador secreto: só quando a partida termina. */
  secret?: PlayerCard;
}

export interface Top5View {
  evento: string;
  metrica: string;
  titulo: string;
  explica: string;
  max: number;
  items: { k: string; nome: string; time: string }[];
  me: { attempts: { order: string; colors: Cor[] }[]; done: boolean; solved: boolean };
  opp: { count: number; done: boolean; solved: boolean; colors: Cor[][]; attempts?: { order: string; colors: Cor[] }[] };
  answer?: { k: string; nome: string; time: string; valor: string }[];
}

/** Mapas 1x1: as rodadas que você já respondeu (com a posição certa) e a atual (sem posição). */
export interface MapasLiveView {
  /** O servidor aceita o ponto marcado sem confirmar (rascunho), que vale se o tempo acabar. Ausente em servidor antigo. */
  rascunhos?: boolean;
  total: number;
  rodadaMs: number;
  /** Opções da sala (ausente = fotos inteiras, 60 s) e o sal do recorte com zoom. */
  opts?: OpcoesMapas1x1;
  sal?: string;
  me: { rodadas: RodadaRevelada[]; score: number; done: boolean; roundAt: number | null; atual: RodadaPublica | null };
  opp: { count: number; score: number; done: boolean; rodadas?: RodadaRevelada[] };
}

export type ServerMessage =
  | RoomView
  | { t: 'reply'; id?: number; kind: 'ok' | 'miss' | 'suggest'; text?: string; answerId?: string; name?: string }
  | { t: 'error'; id?: number; error: string };

// ------------------------------------------------------------------ WebSocket

/** https://api… → wss://api…/api/live/rooms/CODE/ws?ticket=… */
export function wsUrl(apiUrl: string, code: string, ticket: string): string {
  const base = apiUrl.replace(/^http/, 'ws');
  return `${base}/api/live/rooms/${encodeURIComponent(code)}/ws?ticket=${encodeURIComponent(ticket)}`;
}

/** Espera antes da n-ésima tentativa de reconexão (ms): 0,5 s, 1 s, 2 s, 4 s… até 8 s. */
export const backoff = (attempt: number) => Math.min(8_000, 500 * 2 ** Math.max(0, attempt));

export type ConnStatus = 'conectando' | 'online' | 'reconectando' | 'encerrada';

export interface LiveHandlers {
  onState(v: RoomView): void;
  onReply?(m: Extract<ServerMessage, { t: 'reply' }>): void;
  onError?(m: Extract<ServerMessage, { t: 'error' }>): void;
  onStatus?(s: ConnStatus, detail?: string): void;
}

const PING_MS = 10_000;

/** Fechamentos do servidor que encerram a conexão de vez (sem reconectar), com o motivo. */
const END_CODES: Record<number, string> = { 4410: 'A sala expirou.', 4404: 'A sala expirou.' };

export interface RoomSocketOptions<M> {
  /** URL do WebSocket para um ingresso. */
  url: (ticket: string) => string;
  /** Intervalo do "ping" (o servidor responde "pong" sem acordar a sala). */
  pingMs: number;
  onMessage(m: M): void;
  onStatus?(s: ConnStatus, detail?: string): void;
  /** Pede um ingresso novo (ex.: o antigo foi trocado em outro aparelho). Devolve null se a sala acabou. */
  refresh: () => Promise<string | null>;
  /** Códigos de fechamento que encerram a conexão (além dos de sala expirada). */
  endCodes?: Record<number, string>;
}

/**
 * Base genérica dos WebSockets das salas (1x1 e modo streamer): reconecta sozinho com
 * espera crescente, manda "ping" no intervalo pedido, mede o relógio do servidor
 * (`serverNow` dos estados) e reconecta quando a aba volta a ficar visível.
 */
export class RoomSocket<M extends { t: string }> {
  private ws: WebSocket | null = null;
  private attempt = 0;
  private closed = false;
  private retryTimer: number | undefined;
  private pingTimer: number | undefined;
  private seq = 0;
  /** serverNow − Date.now() (ms), medido a cada estado recebido. */
  offset = 0;

  constructor(
    private ticket: string,
    private o: RoomSocketOptions<M>,
  ) {
    this.onWake = this.onWake.bind(this);
    window.addEventListener('online', this.onWake);
    document.addEventListener('visibilitychange', this.onWake);
    this.open();
  }

  /** Relógio do servidor, estimado. */
  serverNow = () => Date.now() + this.offset;

  private onWake() {
    if (this.closed || document.visibilityState === 'hidden') return;
    if (!this.ws || this.ws.readyState > WebSocket.OPEN) {
      window.clearTimeout(this.retryTimer);
      this.attempt = 0;
      this.open();
    } else if (this.ws.readyState === WebSocket.OPEN) this.send({ t: 'sync' });
  }

  private open() {
    if (this.closed) return;
    this.o.onStatus?.(this.attempt === 0 ? 'conectando' : 'reconectando');
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.o.url(this.ticket));
    } catch {
      return this.retry();
    }
    this.ws = ws;
    let opened = false;
    ws.onopen = () => {
      opened = true;
      this.attempt = 0;
      this.o.onStatus?.('online');
      window.clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => ws.readyState === WebSocket.OPEN && ws.send('ping'), this.o.pingMs);
    };
    ws.onmessage = (e) => {
      if (typeof e.data !== 'string' || e.data === 'pong') return;
      let m: M;
      try {
        m = JSON.parse(e.data) as M;
      } catch {
        return;
      }
      const now = (m as { serverNow?: unknown }).serverNow;
      if (m.t === 'state' && typeof now === 'number') this.offset = now - Date.now();
      this.o.onMessage(m);
    };
    ws.onclose = (e) => {
      window.clearInterval(this.pingTimer);
      if (this.ws !== ws || this.closed) return;
      const end = this.o.endCodes?.[e.code] ?? END_CODES[e.code];
      if (end) return this.end(end);
      // Falhou antes de abrir algumas vezes: talvez o ingresso tenha sido trocado.
      if (!opened && this.attempt >= 2) return void this.recover();
      this.retry();
    };
  }

  private async recover() {
    const t = await this.o.refresh();
    if (this.closed) return;
    if (t === null) return this.end('A sala não existe mais.');
    this.ticket = t;
    this.retry();
  }

  private retry() {
    if (this.closed) return;
    this.o.onStatus?.('reconectando');
    window.clearTimeout(this.retryTimer);
    this.retryTimer = window.setTimeout(() => this.open(), backoff(this.attempt++));
  }

  private end(detail: string) {
    this.close();
    this.o.onStatus?.('encerrada', detail);
  }

  /** Manda uma mensagem; devolve o id (as respostas "reply"/"error" trazem o mesmo id). */
  send(msg: Record<string, unknown>): number | null {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return null;
    const id = ++this.seq;
    this.ws.send(JSON.stringify({ ...msg, id }));
    return id;
  }

  close() {
    this.closed = true;
    window.clearTimeout(this.retryTimer);
    window.clearInterval(this.pingTimer);
    window.removeEventListener('online', this.onWake);
    document.removeEventListener('visibilitychange', this.onWake);
    try {
      this.ws?.close(1000, 'saiu');
    } catch {
      /* ignore */
    }
    this.ws = null;
  }
}

/** Conexão da sala 1x1 (ping a cada 10 s: o abandono é medido pela conexão). */
export class LiveConnection extends RoomSocket<ServerMessage> {
  constructor(code: string, ticket: string, h: LiveHandlers, refresh: () => Promise<string | null>) {
    super(ticket, {
      url: (t) => wsUrl(API_URL, code, t),
      pingMs: PING_MS,
      refresh,
      onStatus: (s, d) => h.onStatus?.(s, d),
      onMessage: (m) => {
        if (m.t === 'state') h.onState(m);
        else if (m.t === 'reply') h.onReply?.(m);
        else if (m.t === 'error') h.onError?.(m);
      },
    });
  }
}

// ------------------------------------------------------------------ textos

/** Link da sala para mandar ao oponente. */
export const roomUrl = (code: string, href = location.href) => `${href.split('#')[0]}#/1x1/${code}`;

export function liveInviteText(nick: string, mode: LiveMode, url: string): string {
  return [`⚔️ ${nick || 'Alguém'} te chamou para um 1x1 AO VIVO de ${LIVE_MODE_LABEL[mode]} no Trivia VLR!`, 'Entra na sala:', url].join('\n');
}

/** Convite do desafio por link. `score` = como quem convida foi (se já jogou), para provocar. */
export function linkInviteText(nick: string, mode: LiveMode, url: string, score?: string): string {
  return [
    `⏳ ${nick || 'Alguém'} te desafiou no 1x1 de ${LIVE_MODE_LABEL[mode]} do Trivia VLR!`,
    score ? `Meu resultado: ${score}. Consegue me passar?` : 'Mesmo desafio para os dois — jogue quando puder.',
    `Vale por ${LINK_DAYS} dias:`,
    url,
  ].join('\n');
}

/** Como alguém foi num jogo solo do desafio por link (texto curto, sem spoiler). */
export function soloScoreText(mode: LiveMode, s: SoloView): string {
  if (s.status !== 'done') return '';
  if (s.forfeited) return 'desistiu';
  if (mode === 'trivia' || mode === 'mapas') return `${(s.score ?? 0).toLocaleString('pt-BR')} pts`;
  if (mode === 'duelo') return `${(s.score ?? 0).toLocaleString('pt-BR')} de vida`;
  const unit = mode === 'jogador' ? 'palpite' : 'tentativa';
  if (!s.solved) return mode === 'top5' ? `não acertou (${s.score ?? 0}/5 no lugar)` : 'não acertou';
  return `acertou em ${s.attempts} ${unit}${s.attempts === 1 ? '' : 's'}`;
}

/** "6 dias", "5 h", "40 min" até o prazo. */
export function fmtLeft(ms: number): string {
  if (ms <= 0) return 'expirou';
  const h = Math.floor(ms / 3_600_000);
  if (h >= 48) return `${Math.floor(h / 24)} dias`;
  if (h >= 1) return `${h} h`;
  return `${Math.max(1, Math.ceil(ms / 60_000))} min`;
}

/** "1:05" */
export function fmtClock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** "12,3 s" / "1 min 05 s" */
export function fmtDuration(ms: number): string {
  if (ms < 60_000) return `${(Math.round(ms / 100) / 10).toLocaleString('pt-BR')} s`;
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
}

/** Explicação do resultado, do ponto de vista de quem lê. */
export function reasonText(reason: string, mode: LiveMode, winnerName: string | null, loserName: string | null): string {
  const unidade = mode === 'jogador' ? 'palpites' : 'tentativas';
  switch (reason) {
    case 'abandono':
      return `${loserName ?? 'O oponente'} saiu da partida (ficou mais de ${tempoAbandono(mode)} fora) — abandono conta como derrota.`;
    case 'abandono_duplo':
      return 'Os dois saíram da partida — derrota para ambos.';
    case 'desistencia_dupla':
      return 'Os dois desistiram — derrota para ambos.';
    case 'desistencia':
      return `${loserName ?? 'O oponente'} desistiu.`;
    case 'pontos':
      return `${winnerName} fez mais pontos.`;
    case 'vida':
      return `${winnerName} terminou com mais vida.`;
    case 'acerto':
      return `Só ${winnerName} acertou.`;
    case 'tentativas':
      return `Os dois acertaram — ${winnerName} usou menos ${unidade}.`;
    case 'posicoes':
      return `Ninguém acertou a ordem — ${winnerName} chegou mais perto (mais posições certas).`;
    case 'tempo_esgotado':
      return 'O relógio acabou para quem ainda não tinha terminado.';
    case 'tempo':
      if (mode === 'duelo') return `Empate na vida — ${winnerName} palpitou mais rápido.`;
      return mode === 'trivia'
        ? `Empate nos pontos — ${winnerName} respondeu mais rápido.`
        : `Empate em ${unidade} — ${winnerName} foi mais rápido.`;
    default:
      return mode === 'trivia' ? 'Mesma pontuação e mesmo tempo.' : mode === 'duelo' ? 'Mesma vida e mesmo tempo.' : 'Ninguém acertou — empate.';
  }
}
