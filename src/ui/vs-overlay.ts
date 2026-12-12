import { formatPoints } from '../game/scoring';
import { collectorFor, type VoteCollector } from '../game/subathon-chat';
import type { ConnStatus, RoomSocket } from '../online/live';
import { RELOAD_AFTER_MS } from '../online/subathon';
import type { ChatSource, ChatStatus } from '../online/twitch-irc';
import { abrirChat, canalInfo } from '../online/chat-fonte';
import {
  VS_BATCH_DELAY_MS,
  connectVs,
  isRoomCode,
  normalizeCode,
  parseVsOverlayParams,
  vsEnabled,
  vsFeederTicket,
  winnerLabel,
  type VsFeederView,
  type VsMessage,
  type VsOverlayParams,
  type VsResult,
} from '../online/vs';
import { esc, tierBadge } from './html';
import { tickTimer, timerRowHtml } from './stream-viewer';

/**
 * Overlay do x1 streamer vs chat (#/streamer-vs-chat/overlay/<CÓDIGO>?k=<chave>&pos=&tema=).
 *
 * É a fonte de navegador do OBS E quem lê o chat (IRC anônimo, as mesmas peças do
 * subathon): junta os votos da pergunta aberta (1 por pessoa, só com o comando) e manda
 * UM lote quando o tempo acaba. Diferente do subathon, NÃO mostra a parcial do chat:
 * o overlay aparece na live e o streamer veria os palpites. Só "N responderam".
 * Gabarito e resposta do streamer só chegam com a pergunta fechada.
 */

const PHASE: Record<string, string> = { idle: 'começa já já', open: 'valendo', reveal: 'resultado', finished: 'fim de jogo', paused: 'pausado' };

export interface VsOverlayLocal {
  /** Quantas pessoas do chat já responderam (contado aqui, sem o texto). */
  count: number;
  chat: ChatStatus;
  now: number;
}

/** Placar "Streamer 2 x 1 Chat" (puro). */
export const scoreboardHtml = (v: Pick<VsFeederView, 'streamer' | 'score'>) =>
  `<div class="vs-score" aria-label="Placar"><span class="vs-side vs-s"><b>${esc(v.streamer)}</b><span class="vs-n">${v.score.streamer}</span></span><span class="vs-x">x</span><span class="vs-side vs-c"><span class="vs-n">${v.score.chat}</span><b>Chat</b></span></div>`;

/** Resultado de uma pergunta (puro): resposta do streamer, a que valeu do chat e quem levou. */
export function resultHtml(res: VsResult, streamer: string): string {
  const s = res.streamer;
  const c = res.chat;
  const sLine = s.text
    ? `${esc(s.text)} ${s.answer ? `→ <b>${esc(s.answer.name)}</b> ${tierBadge(s.answer.rarity)}` : '<span class="bad">✗ não vale</span>'}`
    : '<span class="muted">não respondeu</span>';
  const cLine = c.answer
    ? `<b>${esc(c.name ?? '')}</b>: ${esc(c.answer.name)} ${tierBadge(c.answer.rarity)}`
    : res.voters
      ? '<span class="bad">ninguém acertou</span>'
      : '<span class="muted">ninguém respondeu</span>';
  const pts = (n: number, echo: boolean) => `<span class="vs-pts">+${formatPoints(n)}${echo ? ' <small>(copiou: ½)</small>' : ''}</span>`;
  const who = res.winner === 'streamer' ? `Round de ${esc(streamer)}` : res.winner === 'chat' ? 'Round do chat' : 'Round empatado';
  return `<div class="vs-result">
    <p class="vs-round-win vs-w-${res.winner ?? 'none'}">${who}</p>
    <div class="vs-row${res.winner === 'streamer' ? ' win' : ''}"><span class="vs-who">${esc(streamer)}</span><span class="vs-ans">${sLine}</span>${pts(s.points, s.echo)}</div>
    <div class="vs-row${res.winner === 'chat' ? ' win' : ''}"><span class="vs-who">Chat</span><span class="vs-ans">${cLine}</span>${pts(c.points, c.echo)}</div>
    <p class="fine">${res.voters ? `${res.correctVoters} de ${res.voters} do chat acertaram` : 'O chat não mandou nada'}${res.chatRarest && res.chatRarest.id !== c.answer?.id ? ` · a mais rara do chat: ${esc(res.chatRarest.name)}` : ''}</p>
  </div>`;
}

/** Overlay inteiro (puro). Respostas só aparecem com a pergunta fechada. */
export function vsOverlayHtml(v: VsFeederView | null, l: VsOverlayLocal): string {
  if (!v) return `<div class="ov-panel"><p class="ov-status">conectando…</p></div>`;
  const r = v.round;
  const cmd = v.prefix ? `${v.prefix} <resposta>` : '<resposta>';
  const chatOff = l.chat !== 'online' ? `<span class="ov-off">chat ${l.chat === 'parado' ? 'parado' : 'reconectando…'}</span>` : '';
  const step = r && (v.phase === 'open' || v.phase === 'reveal' || v.phase === 'finished') ? `<span class="ov-step">Rodada <b>${r.n + 1}</b>/${v.rounds}</span>` : '';
  const head = `<div class="ov-head">
    <span class="ov-status ov-${v.phase === 'reveal' || v.phase === 'finished' ? 'reveal' : v.phase === 'open' ? 'open' : 'lobby'}">${esc(PHASE[v.phase] ?? v.phase)}</span>
    ${step}${scoreboardHtml(v)}${chatOff}
  </div>`;
  let body = '';
  if (v.phase === 'idle') {
    body = `<p class="ov-question">x1: ${esc(v.streamer)} contra o chat</p><p class="ov-sub">Melhor de ${v.rounds}. Responda no chat: <b>${esc(cmd)}</b></p>`;
  } else if (v.phase === 'paused') {
    body = `<p class="ov-question small">${v.paused === 'feeder' ? 'Reconectando o overlay…' : 'Pausado — já voltamos'}</p>`;
  } else if (v.phase === 'open' && r && !r.closed) {
    body =
      l.now < r.start
        ? `<p class="ov-question">Prepare-se… <span data-cd>3</span></p>`
        : `<p class="ov-cat">${esc(r.prompt.categoryEmoji)} ${esc(r.prompt.categoryName)}</p>
      <p class="ov-question">${esc(r.prompt.question)}</p>
      ${timerRowHtml()}
      <p class="ov-sub">Chat: <b>${esc(cmd)}</b> · <span data-count>${l.count}</span> responderam · ${esc(v.streamer)}: ${r.streamerAnswered ? '<b>respondeu ✅</b>' : 'pensando…'}</p>`;
  } else if ((v.phase === 'reveal' || v.phase === 'finished') && r?.closed && r.result) {
    const rare = r.rarest?.length
      ? `<div class="stream-rare"><p class="reveal-label">Mais raras</p>${r.rarest.map((x) => `<span class="stream-rare-item">${esc(x.name)} ${tierBadge(x.rarity)}</span>`).join('')}</div>`
      : '';
    const end =
      v.phase === 'finished'
        ? `<p class="vs-final">${esc(winnerLabel(v.winner, v.streamer))} <small>${v.score.streamer} x ${v.score.chat} · ${formatPoints(v.score.streamerPts)} x ${formatPoints(v.score.chatPts)} pts</small></p>`
        : '';
    body = `${end}<p class="ov-question small">${esc(r.prompt.question)}</p>${resultHtml(r.result, v.streamer)}${rare}`;
  } else if (v.phase === 'finished') {
    body = `<p class="vs-final">${esc(winnerLabel(v.winner, v.streamer))} <small>${v.score.streamer} x ${v.score.chat}</small></p>`;
  }
  const rule = v.chatRule === 'best' ? 'vale a melhor resposta certa do chat' : 'vale a primeira resposta certa do chat';
  return `<div class="ov-panel vs-ov">${head}<div class="ov-body">${body}</div><p class="ov-link">1 palpite por pessoa · ${rule} · copiar o outro lado vale metade</p></div>`;
}

export function mountVsOverlay(main: HTMLElement, rawCode: string, query = ''): () => void {
  const code = normalizeCode(rawCode);
  const params: VsOverlayParams = parseVsOverlayParams(query);
  const bootedAt = Date.now();
  let alive = true;
  let conn: RoomSocket<VsMessage> | null = null;
  let chat: ChatSource | null = null;
  let chatStatus: ChatStatus = 'conectando';
  let v: VsFeederView | null = null;
  let collector: VoteCollector | null = null;
  /** Último lote já aceito/recusado de vez pela sala (`round.id`, único e crescente). */
  let acked = -1;
  let batchTimer: number | undefined;
  let timer: number | undefined;
  let lastHb = 0;
  main.innerHTML = `<section class="ov ov-${params.pos} ov-${params.tema}" aria-hidden="true"></section>`;
  const root = main.querySelector<HTMLElement>('.ov')!;
  const now = () => (conn ? conn.serverNow() : Date.now());
  const draw = () => {
    root.innerHTML = vsOverlayHtml(v, { count: collector?.size ?? 0, chat: chatStatus, now: now() });
    tick();
  };
  const fail = (msg: string) => {
    root.innerHTML = `<div class="ov-panel"><p class="ov-question small">${esc(msg)}</p></div>`;
  };
  if (!vsEnabled()) {
    fail('x1 streamer vs chat indisponível nesta versão do site.');
    return () => {};
  }
  if (!isRoomCode(code) || !params.key) {
    fail('Link do overlay incompleto — copie de novo no painel do x1.');
    return () => {};
  }

  /** Manda o lote da pergunta (tenta de novo até a sala responder ou a pergunta fechar). */
  const sendBatch = () => {
    window.clearTimeout(batchTimer);
    if (!alive || !collector || !v?.round || v.phase !== 'open' || v.round.closed || acked === collector.o.round) return;
    if (v.round.id !== collector.o.round || v.round.end !== collector.o.end) return;
    if (now() < collector.o.end + VS_BATCH_DELAY_MS) {
      batchTimer = window.setTimeout(sendBatch, collector.o.end + VS_BATCH_DELAY_MS - now());
      return;
    }
    conn?.send({ t: 'batch', round: collector.o.round, votes: collector.batch() });
    batchTimer = window.setTimeout(sendBatch, 2_000);
  };

  const startChat = (channel: string, prefix: string) => {
    if (chat) return;
    const nome = canalInfo(channel).nome;
    chat = abrirChat(channel, {
      onStatus: (s) => {
        chatStatus = s;
        if (alive) draw();
      },
      onEvent: (e) => {
        if (!collector) return;
        if (e.kind === 'message') {
          if (e.channel && e.channel !== nome) return;
          collector.offer(e, now());
        } else if (e.kind === 'clearchat' && e.userId) collector.removeUser(e.userId);
        else if (e.kind === 'clearmsg') collector.removeMessage(e.msgId);
      },
    }, prefix);
  };

  const onState = (m: VsFeederView) => {
    v = m;
    startChat(m.channel, m.prefix);
    const r = m.round;
    if (m.phase === 'open' && r && !r.closed) {
      const next = collectorFor(collector, r, { prefix: m.prefix, ignored: m.ignored, max: m.maxVoters });
      if (next !== collector) window.clearTimeout(batchTimer);
      collector = next;
    } else if (m.phase === 'paused') {
      window.clearTimeout(batchTimer);
      collector = null;
    }
    if (m.phase === 'open') sendBatch();
    if (m.phase === 'paused' && m.paused === 'feeder' && Date.now() - lastHb > 5_000) {
      lastHb = Date.now();
      conn?.send({ t: 'hb' });
    }
    if ((m.phase === 'reveal' || m.phase === 'paused' || m.phase === 'finished' || m.phase === 'idle') && Date.now() - bootedAt > RELOAD_AFTER_MS) {
      window.setTimeout(() => location.reload(), 1_500);
    }
    draw();
  };

  const connect = (ticket: string) => {
    conn = connectVs(
      code,
      ticket,
      'feeder',
      (m) => {
        if (m.t === 'state' && m.role === 'feeder') onState(m);
        else if (m.t === 'ack') {
          window.clearTimeout(batchTimer);
          // Cedo demais (relógio do overlay adiantado): tenta de novo daqui a pouco.
          if (!m.ok && m.retry) batchTimer = window.setTimeout(sendBatch, 1_000);
          else acked = Math.max(acked, m.round);
        }
      },
      (s: ConnStatus, detail?: string) => {
        if (s === 'encerrada') {
          chat?.close();
          fail(detail ?? 'Sala encerrada.');
        }
      },
      async () => {
        const r = await vsFeederTicket(code, params.key);
        return r.ok ? r.data.ticket : r.status === 404 || r.status === 403 ? null : ticket;
      },
    );
    timer = window.setInterval(tick, 250);
  };

  function tick() {
    const r = v?.round;
    if (!v || !r || v.phase !== 'open' || r.closed) return;
    const t = now();
    if (t >= r.start && root.querySelector('[data-cd]')) return draw();
    tickTimer(root, { phase: t < r.start ? 'countdown' : 'open', roundStart: r.start, roundEnd: r.end, countdownUntil: r.start }, t);
    const c = root.querySelector<HTMLElement>('[data-count]');
    if (c && collector && c.textContent !== String(collector.size)) c.textContent = String(collector.size);
  }

  draw();
  void vsFeederTicket(code, params.key).then((r) => {
    if (!alive) return;
    if (r.ok) connect(r.data.ticket);
    else
      fail(
        r.status === 404
          ? 'Sala não encontrada — confira o link do overlay.'
          : r.status === 403
            ? 'Chave do overlay inválida — copie o link de novo no painel do x1.'
            : 'Sem conexão com o servidor. Atualize a fonte no OBS.',
      );
  });
  return () => {
    alive = false;
    window.clearInterval(timer);
    window.clearTimeout(batchTimer);
    chat?.close();
    conn?.close();
  };
}
