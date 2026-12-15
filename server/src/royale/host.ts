import type { Calendar } from '../core/calendar';
import { Signer, randomId } from '../core/tickets';
import { hashString } from '../../../src/game/daily';
import { idsMapas } from '../core/mapas';
import { lerPalpites, revelar, type PalpiteRede } from '../../../src/game/mapas';
import {
  ROYALE_LARGADA_MS,
  ROYALE_MAX_JOGADORES,
  ROYALE_MIN_JOGADORES,
  ROYALE_REVELA_MS,
  ROYALE_RODADA_MS,
  corteDaRodada,
  type FaseRoyale,
  type FechoRoyale,
  type JogadorRoyale,
  type MeuFecho,
  type PalpiteRoyale,
  type RoyaleView,
} from '../../../src/game/royale';
import type { HostSocket } from '../live/host';
import { isRoomCode } from '../live/host';
import { detDoItem, dueloItens, localDoItem, publicaDoItem, type DueloItem } from '../live/modes/duelo';
import { LATE_GRACE_MS } from '../live/modes/trivia';

/**
 * Sala do Battle royale de Mapas (ver src/game/royale.ts para as regras). Código puro, testado em
 * test/royale-host.test.ts; o Durable Object (./room.ts) só repassa HTTP, WebSocket e alarme.
 *
 * - Quem cria é o dono (uma conta): ele abre a "tela" (o que vai para a live) e comanda a partida.
 * - Quem tem conta entra pelo link: o Worker confere o token e pede aqui um ingresso assinado de 60 s,
 *   com o id do jogador, que vai na URL do WebSocket.
 * - Rodadas sincronizadas pelo relógio do servidor (alarme). A foto só sai quando a rodada abre; o
 *   lugar certo, só quando ela fecha. Os piores caem (corteDaRodada).
 * - Nada vai para o D1: a sala vive no storage do objeto e some depois de ROYALE_TTL_MS parada.
 */

export type RoyaleRole = 'host' | 'player';
export interface RoyaleAtt {
  role: RoyaleRole;
  pid: string;
  seen?: number;
}

interface Jogador {
  pid: string;
  nick: string;
  avatar: string | null;
  /** Está na partida? (quem entra com ela rolando só assiste até a próxima). */
  jogando: boolean;
  vivo: boolean;
  caiuNa: number | null;
  posicao: number | null;
  pontos: number;
}

interface Palpite {
  p: PalpiteRede;
  /** Confirmado (o rascunho é só o ponto marcado: vale se o tempo acabar). */
  done: boolean;
  ms: number | null;
}

export interface RoyaleState {
  code: string;
  dono: { pid: string; nick: string };
  secret: string;
  criadaEm: number;
  atualizadaEm: number;
  fase: FaseRoyale;
  /** Quantas partidas a sala já começou (entra na semente do sorteio). */
  partida: number;
  sal: string;
  itens: DueloItem[];
  round: number;
  roundStart: number;
  roundEnd: number;
  revealUntil: number | null;
  jogadores: Jogador[];
  /** Removidos pelo dono: não voltam. */
  banidos: string[];
  /** Palpites da rodada aberta, por jogador. */
  palpites: Record<string, Palpite>;
  fecho: FechoRoyale | null;
  /** O resultado de cada jogador na rodada que fechou. */
  meus: Record<string, MeuFecho>;
  /** Os palpites (no minimapa) de quem estava vivo na rodada que fechou, para a tela do streamer. */
  pontosTela: { x: number; y: number; caiu: boolean }[];
  /** A revelação em curso é a da última rodada: quando ela acaba, vem o pódio. */
  final?: boolean;
}

export interface RoyalePlatform {
  load(): Promise<RoyaleState | undefined>;
  save(s: RoyaleState): Promise<void>;
  clear(): Promise<void>;
  setAlarm(at: number): Promise<void>;
  sockets(role?: RoyaleRole): { ws: HostSocket; att: RoyaleAtt }[];
  calendar(): Promise<Calendar | null>;
  now(): number;
}

/** Sala parada (nem partida, nem gente entrando) por mais que isso some. */
export const ROYALE_TTL_MS = 6 * 3_600_000;
export const ROYALE_TICKET_MS = 60_000;
/** Teto de conexões abertas na sala (cada pessoa pode ter mais de uma aba). */
export const ROYALE_MAX_SOCKETS = 900;
/** Teto de cadastros (jogando + só assistindo). */
const MAX_CADASTROS = ROYALE_MAX_JOGADORES * 2;
/** Quantos dos melhores palpites aparecem na revelação. */
const TOP = 5;
/** Quantos dos últimos que entraram aparecem no lobby. */
const RECENTES = 12;
const PID_RE = /^[A-Za-z0-9_-]{1,64}$/;

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const safeSend = (ws: HostSocket, data: string) => {
  try {
    ws.send(data);
  } catch {
    /* socket fechando */
  }
};
const publico = (j: Jogador): JogadorRoyale => ({ nick: j.nick, avatar: j.avatar });

export class RoyaleHost {
  private state: RoyaleState | undefined;
  private signer = new Signer();
  constructor(private p: RoyalePlatform) {}

  private async room(): Promise<RoyaleState | undefined> {
    this.state ??= await this.p.load();
    return this.state;
  }

  private expirada(s: RoyaleState, now: number) {
    return now - s.atualizadaEm >= ROYALE_TTL_MS;
  }

  private naPartida = (s: RoyaleState) => s.jogadores.filter((j) => j.jogando);
  private vivos = (s: RoyaleState) => s.jogadores.filter((j) => j.jogando && j.vivo);

  // ---------------------------------------------------------------- HTTP (só o Worker chama)

  async handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const now = this.p.now();
    const body = req.method === 'POST' ? ((await req.json().catch(() => null)) as Record<string, unknown> | null) : null;
    const str = (k: string, max: number) => (typeof body?.[k] === 'string' ? (body[k] as string).slice(0, max) : '');
    if (req.method === 'POST' && url.pathname === '/init') {
      const code = str('code', 6);
      const pid = str('pid', 64);
      const nick = str('nick', 40);
      if (!isRoomCode(code) || !PID_RE.test(pid) || !nick) return json({ error: 'pedido inválido' }, 400);
      const existing = await this.room();
      if (existing && !this.expirada(existing, now)) return json({ error: 'código em uso' }, 409);
      const s: RoyaleState = {
        code,
        dono: { pid, nick },
        secret: randomId(32),
        criadaEm: now,
        atualizadaEm: now,
        fase: 'lobby',
        partida: 0,
        sal: '',
        itens: [],
        round: 0,
        roundStart: 0,
        roundEnd: 0,
        revealUntil: null,
        jogadores: [],
        banidos: [],
        palpites: {},
        fecho: null,
        meus: {},
        pontosTela: [],
      };
      this.state = s;
      await this.p.save(s);
      await this.agendar(s);
      return json({ code }, 201);
    }
    const s = await this.room();
    if (!s || this.expirada(s, now)) return json({ error: 'sala não encontrada ou expirada' }, 404);
    if (req.method === 'POST' && url.pathname === '/ticket') {
      const pid = str('pid', 64);
      const nick = str('nick', 40);
      if (!PID_RE.test(pid) || !nick) return json({ error: 'pedido inválido' }, 400);
      const avatar = str('avatar', 300) || null;
      const tela = body?.tela === true;
      if (tela && pid !== s.dono.pid) return json({ error: 'só quem criou a sala abre a tela da live' }, 403);
      if (!tela) {
        if (s.banidos.includes(pid)) return json({ error: 'o dono da sala tirou você desta sala' }, 403);
        const j = s.jogadores.find((x) => x.pid === pid);
        if (j) {
          j.nick = nick;
          j.avatar = avatar;
        } else {
          const lobby = s.fase === 'lobby';
          if (lobby && this.naPartida(s).length >= ROYALE_MAX_JOGADORES) return json({ error: `a sala está cheia (${ROYALE_MAX_JOGADORES} pessoas)` }, 409);
          if (s.jogadores.length >= MAX_CADASTROS) return json({ error: 'a sala está cheia' }, 409);
          const novo: Jogador = { pid, nick, avatar, jogando: lobby, vivo: lobby, caiuNa: null, posicao: null, pontos: 0 };
          s.jogadores.push(novo);
          s.atualizadaEm = now;
          await this.p.save(s);
          if (lobby) {
            const msg = JSON.stringify({ t: 'entrou', j: publico(novo), n: this.naPartida(s).length });
            for (const x of this.p.sockets()) safeSend(x.ws, msg);
          }
        }
      }
      const role: RoyaleRole = tela ? 'host' : 'player';
      const exp = now + ROYALE_TICKET_MS;
      const ticket = `${role}.${pid}.${exp}.${await this.signer.sign(s.secret, `${s.code}|${role}|${pid}|${exp}`)}`;
      return json({ code: s.code, role, ticket });
    }
    if (req.method === 'GET' && url.pathname === '/info') {
      return json({ code: s.code, fase: s.fase, dono: s.dono.nick, jogadores: this.naPartida(s).length, vivos: this.vivos(s).length });
    }
    return json({ error: 'rota não encontrada' }, 404);
  }

  // ---------------------------------------------------------------- WebSocket

  async authorize(ticket: string | null): Promise<RoyaleAtt | null> {
    if (!ticket || ticket.length > 300) return null;
    const s = await this.room();
    const now = this.p.now();
    if (!s || this.expirada(s, now)) return null;
    const [role, pid, expRaw, sig] = ticket.split('.');
    const exp = Number(expRaw);
    if ((role !== 'host' && role !== 'player') || !PID_RE.test(pid ?? '') || !Number.isFinite(exp) || exp < now || !sig) return null;
    if ((await this.signer.sign(s.secret, `${s.code}|${role}|${pid}|${exp}`)) !== sig) return null;
    if (role === 'player' && s.banidos.includes(pid)) return null;
    return { role, pid, seen: now };
  }

  async connected(ws: HostSocket, att: RoyaleAtt) {
    const s = await this.room();
    if (!s) return ws.close(4404, 'sala não encontrada');
    if (this.p.sockets().length > ROYALE_MAX_SOCKETS) return ws.close(4409, 'conexões demais nesta sala');
    await this.avancar(s);
    this.enviar(s, ws, att);
  }

  async message(ws: HostSocket, att: RoyaleAtt, raw: string | ArrayBuffer) {
    if (typeof raw !== 'string' || raw.length > 2000) return;
    let m: Record<string, unknown>;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    const s = await this.room();
    if (!s) return ws.close(4404, 'sala não encontrada');
    const now = this.p.now();
    const erro = (error: string) => safeSend(ws, JSON.stringify({ t: 'erro', error }));
    await this.avancar(s);
    if (m.t === 'sync') return this.enviar(s, ws, att);
    if (att.role === 'host') {
      if (att.pid !== s.dono.pid) return;
      if (m.t === 'comecar') {
        if (s.fase !== 'lobby' && s.fase !== 'fim') return erro('a partida já está rolando');
        if (s.fase === 'fim') this.voltarAoLobby(s);
        if (this.naPartida(s).length < ROYALE_MIN_JOGADORES) return erro(`precisa de pelo menos ${ROYALE_MIN_JOGADORES} pessoas na sala`);
        await this.comecar(s, now);
      } else if (m.t === 'lobby') {
        if (s.fase !== 'fim') return erro('a partida ainda não acabou');
        this.voltarAoLobby(s);
      } else if (m.t === 'encerrar') {
        if (s.fase === 'lobby' || s.fase === 'fim') return erro('não tem partida rolando');
        this.finalizar(s);
      } else if (m.t === 'remover') {
        const nick = typeof m.nick === 'string' ? m.nick : '';
        const j = s.jogadores.find((x) => x.nick === nick);
        if (!j) return erro('essa pessoa não está na sala');
        this.remover(s, j);
      } else return;
      s.atualizadaEm = now;
      await this.salvarETransmitir(s);
      return;
    }
    const j = s.jogadores.find((x) => x.pid === att.pid);
    if (!j) return erro('você não está nesta sala');
    if (m.t === 'sair') {
      if (s.fase !== 'lobby') return erro('a partida já começou');
      s.jogadores = s.jogadores.filter((x) => x !== j);
      s.atualizadaEm = now;
      await this.salvarETransmitir(s);
      return;
    }
    if (m.t !== 'pin') return;
    // O ponto marcado (rascunho) pode chegar depois de a rodada fechar: aí é só ignorado.
    if (s.fase !== 'rodada' || !j.jogando || !j.vivo) return m.rascunho === true ? undefined : erro('você não está palpitando nesta rodada');
    if (m.round !== s.round || now < s.roundStart || now > s.roundEnd + LATE_GRACE_MS) return m.rascunho === true ? undefined : erro('essa rodada já fechou');
    const atual = s.palpites[j.pid];
    if (atual?.done) return m.rascunho === true ? undefined : erro('você já palpitou nesta rodada');
    const item = s.itens[s.round];
    const lido = lerPalpites([m.p ?? null], 1, item.oculto && m.p != null ? idsMapas : undefined);
    if (typeof lido === 'string') return m.rascunho === true ? undefined : erro(lido);
    if (m.rascunho === true) {
      // Rascunho: o ponto marcado, sem confirmar. Vale se o tempo acabar; não avisa ninguém.
      s.palpites[j.pid] = { p: lido[0], done: false, ms: null };
      await this.p.save(s);
      return;
    }
    s.palpites[j.pid] = { p: lido[0], done: true, ms: Math.min(now, s.roundEnd) - s.roundStart };
    const vivos = this.vivos(s);
    if (vivos.every((v) => s.palpites[v.pid]?.done)) {
      this.fechar(s, now);
      await this.salvarETransmitir(s);
      return;
    }
    await this.p.save(s);
    // Só quem palpitou (todas as abas dele) e a tela do streamer ficam sabendo.
    for (const x of this.p.sockets()) {
      if (x.att.pid === j.pid && x.att.role === 'player') this.enviar(s, x.ws, x.att);
    }
    const n = JSON.stringify({ t: 'palpitaram', n: vivos.filter((v) => s.palpites[v.pid]?.done).length });
    for (const x of this.p.sockets('host')) safeSend(x.ws, n);
  }

  async closed(_ws: HostSocket, _att: RoyaleAtt) {}

  async alarm() {
    const s = await this.room();
    if (!s) return;
    const now = this.p.now();
    if (this.expirada(s, now) && (s.fase === 'lobby' || s.fase === 'fim')) {
      for (const x of this.p.sockets()) x.ws.close(4410, 'sala expirada');
      this.state = undefined;
      await this.p.clear();
      return;
    }
    if (await this.avancar(s)) return;
    await this.agendar(s);
  }

  // ---------------------------------------------------------------- partida

  private async comecar(s: RoyaleState, now: number) {
    const cal = await this.p.calendar();
    s.partida += 1;
    const seed = `royale|${s.code}|${s.criadaEm}|${s.partida}`;
    s.sal = hashString(`royale-sal|${seed}`).toString(36);
    s.itens = dueloItens(seed, now, cal, [], 1);
    s.round = 0;
    s.roundStart = now + ROYALE_LARGADA_MS;
    s.roundEnd = s.roundStart + ROYALE_RODADA_MS;
    s.revealUntil = null;
    s.palpites = {};
    s.fecho = null;
    s.meus = {};
    s.pontosTela = [];
    s.fase = 'largada';
    s.final = false;
    for (const j of s.jogadores) {
      j.vivo = j.jogando;
      j.caiuNa = null;
      j.posicao = null;
      j.pontos = 0;
    }
  }

  /** Depois do fim: todos com a sala aberta voltam para a próxima partida (os que saíram ficam de fora). */
  private voltarAoLobby(s: RoyaleState) {
    const abertos = new Set(this.p.sockets('player').map((x) => x.att.pid));
    s.jogadores = s.jogadores.filter((j) => abertos.has(j.pid)).slice(0, ROYALE_MAX_JOGADORES);
    for (const j of s.jogadores) {
      j.jogando = true;
      j.vivo = true;
      j.caiuNa = null;
      j.posicao = null;
      j.pontos = 0;
    }
    s.fase = 'lobby';
    s.fecho = null;
    s.meus = {};
    s.pontosTela = [];
    s.palpites = {};
    s.revealUntil = null;
  }

  private remover(s: RoyaleState, j: Jogador) {
    if (!s.banidos.includes(j.pid)) s.banidos.push(j.pid);
    if (s.fase === 'lobby' || !j.jogando) s.jogadores = s.jogadores.filter((x) => x !== j);
    else if (j.vivo) {
      j.posicao = this.vivos(s).length;
      j.vivo = false;
      j.caiuNa = s.round;
      delete s.palpites[j.pid];
      // Sobrou um: acabou. Se todos os que sobraram já palpitaram, a rodada fecha.
      const vivos = this.vivos(s);
      if (vivos.length <= 1) this.finalizar(s);
      else if (s.fase === 'rodada' && vivos.every((v) => s.palpites[v.pid]?.done)) this.fechar(s, this.p.now());
    }
    for (const x of this.p.sockets('player')) if (x.att.pid === j.pid) x.ws.close(4403, 'removido pelo dono da sala');
  }

  /** Fecha a rodada aberta: pontua, corta os piores e decide se acabou. */
  private fechar(s: RoyaleState, at: number) {
    const item = s.itens[s.round];
    const l = localDoItem(item);
    const vivos = this.vivos(s);
    const tempo = Math.max(0, s.roundEnd - s.roundStart);
    const revs = new Map(vivos.map((j) => [j.pid, revelar(l, s.palpites[j.pid]?.p ?? null)]));
    const lista: PalpiteRoyale[] = vivos.map((j) => {
      const r = revs.get(j.pid)!;
      const pal = s.palpites[j.pid];
      return { pid: j.pid, pontos: r.pontos, dist: r.dist, palpitou: !!pal?.p, ms: pal?.done && pal.ms !== null ? pal.ms : tempo };
    });
    const { ordem, caem } = corteDaRodada(lista);
    const cai = new Set(caem);
    const porPid = new Map(vivos.map((j) => [j.pid, j]));
    // Posições de quem caiu: o pior fica em último entre os que estavam vivos.
    const caidos = ordem.filter((p) => cai.has(p.pid));
    caidos.forEach((p, i) => {
      const j = porPid.get(p.pid)!;
      j.vivo = false;
      j.caiuNa = s.round;
      j.posicao = vivos.length - caidos.length + 1 + i;
    });
    s.meus = {};
    ordem.forEach((p, i) => {
      const j = porPid.get(p.pid)!;
      const r = revs.get(p.pid)!;
      j.pontos += r.pontos;
      s.meus[p.pid] = { pontos: r.pontos, dist: r.dist, palpite: r.palpite, ...(r.mapaErrado ? { mapaErrado: r.mapaErrado } : {}), pos: i + 1, caiu: cai.has(p.pid) };
    });
    const rev0 = revelar(l, null);
    s.fecho = {
      round: s.round,
      certo: { mapa: l.mapa, x: l.x, y: l.y, nome: rev0.nome, ...(rev0.nomePt ? { nomePt: rev0.nomePt } : {}), ...(rev0.foto ? { foto: rev0.foto } : {}), ...detDoItem(item) },
      top: ordem.slice(0, TOP).map((p) => {
        const r = revs.get(p.pid)!;
        return { ...publico(porPid.get(p.pid)!), pontos: r.pontos, dist: r.dist, ...(r.mapaErrado ? { mapaErrado: r.mapaErrado } : {}) };
      }),
      caiu: caidos.map((p) => porPid.get(p.pid)!.nick),
      anulada: !ordem.some((p) => p.palpitou),
    };
    s.pontosTela = ordem
      .map((p) => ({ r: revs.get(p.pid)!, caiu: cai.has(p.pid) }))
      .filter((x) => x.r.palpite && !x.r.mapaErrado)
      .map((x) => ({ x: x.r.palpite![0], y: x.r.palpite![1], caiu: x.caiu }));
    s.palpites = {};
    const restam = this.vivos(s).length;
    // Acabou: a revelação da última rodada aparece antes do pódio (a final na live).
    s.final = restam <= 1 || s.round >= s.itens.length - 1;
    s.fase = 'revela';
    s.revealUntil = at + ROYALE_REVELA_MS;
  }

  /** Acabou: quem sobrou fica nas primeiras posições, pelos pontos somados. */
  private finalizar(s: RoyaleState) {
    const vivos = this.vivos(s).sort((a, b) => b.pontos - a.pontos);
    vivos.forEach((j, i) => (j.posicao = i + 1));
    s.fase = 'fim';
    s.final = false;
    s.revealUntil = null;
    s.palpites = {};
  }

  /** Avança pelo relógio. Devolve true se mudou (aí já salvou, transmitiu e agendou). */
  private async avancar(s: RoyaleState): Promise<boolean> {
    const now = this.p.now();
    let mudou = false;
    for (let guarda = 0; guarda < 2 * (s.itens.length + 2); guarda++) {
      if (s.fase === 'largada' && now >= s.roundStart) s.fase = 'rodada';
      else if (s.fase === 'rodada' && now >= s.roundEnd + LATE_GRACE_MS) this.fechar(s, s.roundEnd + LATE_GRACE_MS);
      else if (s.fase === 'revela' && s.revealUntil !== null && now >= s.revealUntil && s.final) this.finalizar(s);
      else if (s.fase === 'revela' && s.revealUntil !== null && now >= s.revealUntil) {
        s.round += 1;
        s.roundStart = s.revealUntil;
        s.roundEnd = s.roundStart + ROYALE_RODADA_MS;
        s.revealUntil = null;
        s.palpites = {};
        s.fase = 'rodada';
      } else break;
      mudou = true;
    }
    if (mudou) {
      s.atualizadaEm = now;
      await this.salvarETransmitir(s);
    }
    return mudou;
  }

  private async agendar(s: RoyaleState) {
    const prox = s.fase === 'largada' ? s.roundStart : s.fase === 'rodada' ? s.roundEnd + LATE_GRACE_MS : s.fase === 'revela' ? (s.revealUntil ?? 0) : s.atualizadaEm + ROYALE_TTL_MS;
    await this.p.setAlarm(prox);
  }

  private async salvarETransmitir(s: RoyaleState) {
    await this.p.save(s);
    await this.agendar(s);
    for (const x of this.p.sockets()) this.enviar(s, x.ws, x.att);
  }

  // ---------------------------------------------------------------- o que cada um vê

  view(s: RoyaleState, att: RoyaleAtt): RoyaleView {
    const j = att.role === 'player' ? s.jogadores.find((x) => x.pid === att.pid) : undefined;
    const naPartida = this.naPartida(s);
    const vivos = naPartida.filter((x) => x.vivo);
    const item = s.itens[s.round];
    const fechada = s.fase === 'revela' || s.fase === 'fim';
    const v: RoyaleView = {
      code: s.code,
      fase: s.fase,
      dono: s.dono.nick,
      souDono: att.pid === s.dono.pid,
      jogadores: naPartida.length,
      vivos: vivos.length,
      round: s.round,
      roundStart: s.roundStart,
      roundEnd: s.roundEnd,
      revealUntil: s.revealUntil,
      final: s.fase === 'revela' && !!s.final,
      sal: s.sal,
      atual: s.fase === 'rodada' && item ? { ...publicaDoItem(item, s.sal), zoom: item.zoom, oculto: item.oculto } : null,
      fecho: fechada ? s.fecho : null,
      podio:
        s.fase === 'fim'
          ? naPartida
              .filter((x) => x.posicao !== null && x.posicao <= 3)
              .sort((a, b) => a.posicao! - b.posicao!)
              .map((x) => ({ ...publico(x), pos: x.posicao! }))
          : [],
      recentes: s.fase === 'lobby' ? naPartida.slice(-RECENTES).reverse().map(publico) : [],
      eu: j
        ? {
            jogando: j.jogando,
            vivo: j.jogando && j.vivo,
            palpitei: !!s.palpites[j.pid]?.done,
            caiuNa: j.caiuNa,
            posicao: j.posicao,
            pontos: j.pontos,
            ...(fechada && s.meus[j.pid] ? { fecho: s.meus[j.pid] } : {}),
          }
        : null,
    };
    if (att.role === 'host')
      v.tela = {
        todos: naPartida.map((x) => ({ ...publico(x), vivo: x.vivo })),
        palpitaram: vivos.filter((x) => s.palpites[x.pid]?.done).length,
        ...(fechada ? { pontos: s.pontosTela } : {}),
      };
    return v;
  }

  private enviar(s: RoyaleState, ws: HostSocket, att: RoyaleAtt) {
    safeSend(ws, JSON.stringify({ t: 'estado', serverNow: this.p.now(), v: this.view(s, att) }));
  }
}
