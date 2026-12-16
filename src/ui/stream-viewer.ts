import { formatPoints, tierFor } from '../game/scoring';
import type { ConnStatus } from '../online/live';
import {
  MAX_VOTE,
  cleanVoteText,
  connectStream,
  forgetViewerTicket,
  getViewerTicket,
  isRoomCode,
  normalizeCode,
  pct,
  savedNick,
  streamEnabled,
  streamInfo,
  viewerTicket,
  voteKey,
  type MatchSummary,
  type PublicRound,
  type PublicView,
  type StreamMessage,
  type TallyMsg,
} from '../online/stream';
import type { RoomSocket } from '../online/live';
import { answersTable, esc, tierBadge } from './html';

/**
 * Página do VIEWER do modo streamer (#/palpite/<CÓDIGO>): leve, mobile-first, sem conta.
 *
 * Mostra o enunciado e o relógio, um campo de palpite em texto livre (SEM autocomplete
 * de resposta — seria um oráculo do gabarito), "seu voto: X — trocar", a parcial depois
 * de votar e a revelação quando o round fecha. A resposta, os pontos e o gabarito só são
 * desenhados com `round.closed` (o servidor nem manda antes; a tela confere de novo).
 *
 * Os renderizadores puros daqui (parcial, revelação, resumo) também servem o overlay e o host.
 */

// ------------------------------------------------------------------ pedaços compartilhados (puros)

/** Barras da parcial. `top: null` = a parcial ainda não é sua (vote para ver). */
export function tallyBarsHtml(t: TallyMsg | null, o: { limit?: number; mine?: string | null; clickable?: boolean } = {}): string {
  if (!t) return '';
  if (t.top === null) {
    return `<p class="stream-tally-note muted">${t.total} ${t.total === 1 ? 'palpite' : 'palpites'} até agora. Vote para ver a parcial.</p>`;
  }
  const items = t.top.filter((x) => !x.hidden).slice(0, o.limit ?? 5);
  if (!items.length) return `<p class="stream-tally-note muted">${t.total ? `${t.total} ${t.total === 1 ? 'palpite' : 'palpites'} — nenhum texto repetido ainda.` : 'Ninguém votou ainda.'}</p>`;
  const mineKey = o.mine ? voteKey(o.mine) : null;
  const max = Math.max(...items.map((x) => x.n));
  return `<ol class="stream-tally">${items
    .map((x) => {
      const tag = o.clickable ? 'button type="button"' : 'div';
      const close = o.clickable ? 'button' : 'div';
      return `<li><${tag} class="stream-bar${x.key === mineKey ? ' mine' : ''}"${o.clickable ? ` data-pick="${esc(x.text)}"` : ''} style="--w:${Math.round((100 * x.n) / max)}%">
        <span class="stream-bar-text">${esc(x.text)}${x.key === mineKey ? ' <span class="you">seu voto</span>' : ''}</span>
        <span class="stream-bar-n">${pct(x.n, t.total)} <small>${x.n} ${x.n === 1 ? 'voto' : 'votos'}</small></span>
      </${close}></li>`;
    })
    .join('')}</ol>
    <p class="stream-tally-note fine">${t.total} ${t.total === 1 ? 'palpite' : 'palpites'} no total · aparece quem tem votos repetidos</p>`;
}

/**
 * Revelação de um round FECHADO. Com o round aberto devolve '' — defesa extra: mesmo que um
 * estado viesse com gabarito antes da hora, a tela não desenharia.
 */
export function revealHtml(r: PublicRound | null, role: 'viewer' | 'overlay'): string {
  if (!r || !r.closed) return '';
  const a = r.team.answer ?? null;
  const st = r.stats;
  const box = a
    ? `<div class="reveal tier-bg-${tierFor(a.rarity).id}"><p class="reveal-label">O time travou</p>
        <p class="reveal-answer">${esc(a.name)} ${tierBadge(a.rarity)}</p>
        <p class="reveal-pts">+${formatPoints(r.team.points ?? 0)} <small>pts</small></p></div>`
    : `<div class="reveal miss"><p class="reveal-label">O time não acertou</p><p class="reveal-pts">0 <small>pts</small></p></div>`;
  const facts: string[] = [];
  if (st) {
    if (st.voters) {
      facts.push(`<b>${pct(st.correctVoters, st.voters)}</b> do chat votou numa resposta válida (${st.correctVoters} de ${st.voters})`);
      if (st.topText) facts.push(`Mais votado: <b>“${esc(st.topText)}”</b> (${st.topVotes}) ${st.topValid ? '✓ valia' : '✗ não valia'}`);
      if (a) facts.push(`${st.teamVoters} ${st.teamVoters === 1 ? 'pessoa votou' : 'pessoas votaram'} na resposta do time`);
    } else facts.push('Ninguém do chat votou nesta pergunta.');
    if (st.firstRight.length) facts.push(`Acertaram primeiro: ${st.firstRight.map(esc).join(', ')}`);
  }
  const list =
    role === 'overlay'
      ? r.answers?.length
        ? `<div class="stream-rare"><p class="reveal-label">Mais raras</p>${r.answers.map((x) => `<span class="stream-rare-item">${esc(x.name)} ${tierBadge(x.rarity)}</span>`).join('')}</div>`
        : ''
      : answersTable(r.answers, null);
  return `${box}${facts.length ? `<ul class="stream-facts">${facts.map((f) => `<li>${f}</li>`).join('')}</ul>` : ''}${list}`;
}

export function summaryHtml(s: MatchSummary | null, total: number): string {
  if (!s) return '';
  return `<div class="stream-summary">
    <p class="reveal-label">Resumo da live</p>
    <p class="stream-summary-big"><b>${formatPoints(s.score)}</b> pts · o time acertou <b>${s.hits}</b> de ${s.rounds || total}</p>
    <ul class="stream-facts">
      <li>O palpite mais votado do chat valia em <b>${s.chatHits}</b> de ${s.rounds} perguntas</li>
      ${s.popular ? `<li>Palpite mais popular: <b>“${esc(s.popular.text)}”</b> (${s.popular.votes} votos)</li>` : ''}
      <li>${s.voters} ${s.voters === 1 ? 'pessoa votou' : 'pessoas votaram'} · ${s.votes} votos · pico de ${s.viewersPeak} ${s.viewersPeak === 1 ? 'viewer' : 'viewers'}</li>
    </ul>
    <p class="fine">O modo streamer não conta para nenhum ranking.</p>
  </div>`;
}

export const timerRowHtml = () => `<div class="timer-row"><div class="timer" aria-hidden="true"><div class="timer-bar"></div></div>
  <p class="timer-num"><span class="sr-only">Tempo restante: </span><span data-sec>30</span>s</p></div>`;

/** Atualiza a barra do relógio e o contador dentro de `root`. */
export function tickTimer(root: HTMLElement, v: { phase: string; roundStart: number | null; roundEnd: number | null; countdownUntil: number | null }, now: number) {
  if (v.phase === 'countdown' && v.countdownUntil) {
    const cd = root.querySelector<HTMLElement>('[data-cd]');
    if (cd) cd.textContent = String(Math.max(1, Math.ceil((v.countdownUntil - now) / 1000)));
  }
  if (v.phase !== 'open' || !v.roundEnd || !v.roundStart) return;
  const left = Math.max(0, v.roundEnd - now);
  const bar = root.querySelector<HTMLElement>('.timer-bar');
  if (bar) bar.style.transform = `scaleX(${left / (v.roundEnd - v.roundStart)})`;
  const sec = root.querySelector<HTMLElement>('[data-sec]');
  const secs = Math.ceil(left / 1000);
  if (sec && sec.textContent !== String(secs)) sec.textContent = String(secs);
  root.querySelector('.timer-row')?.classList.toggle('low', secs <= 5);
}

export const roundHead = (v: { total: number; score: number }, r: PublicRound | { n: number; prompt: { categoryEmoji: string; categoryName: string } | null }) =>
  `<div class="game-head">
    <span class="game-step">Pergunta <b>${r.n + 1}</b>/${v.total}</span>
    ${r.prompt ? `<span class="game-cat">${esc(r.prompt.categoryEmoji)} ${esc(r.prompt.categoryName)}</span>` : ''}
    <span class="game-score">${formatPoints(v.score)} pts</span>
  </div>`;

// ------------------------------------------------------------------ tela do viewer (pura)

export interface ViewerLocal {
  /** Meu voto ativo nesta pergunta. */
  vote: string | null;
  /** Depois do fechamento: meu palpite valia? */
  verdict: { round: number; vote: string; valid: boolean } | null;
  tally: TallyMsg | null;
}

/** Área principal da página de palpite, por fase. */
export function viewerMainHtml(v: PublicView, l: ViewerLocal): string {
  const r = v.round;
  switch (v.phase) {
    case 'lobby':
      return `<div class="live-wait"><h1>A live vai começar</h1>
        <p class="live-pulse"><span class="resume-dot" aria-hidden="true"></span> Aguardando ${esc(v.host)} abrir a primeira pergunta…</p>
        <p class="fine">Deixe esta página aberta: a pergunta aparece aqui sozinha, sem o delay da transmissão.</p></div>`;
    case 'countdown':
      return `<div class="live-countdown"><p class="reveal-label">Prepare-se! Próxima pergunta em</p><p class="live-cd" data-cd>3</p></div>`;
    case 'open': {
      if (!r || r.closed) return '<p class="muted">Carregando a pergunta…</p>';
      const misses = r.team.misses ? `<p class="stream-team-miss">O time já errou ${r.team.misses} ${r.team.misses === 1 ? 'tentativa' : 'tentativas'} — continue votando!</p>` : '';
      const mine = l.vote
        ? `<p class="stream-myvote">Seu voto: <b>“${esc(l.vote)}”</b> <button type="button" class="link-btn" data-act="unvote">tirar voto</button></p>`
        : '';
      return `${roundHead(v, r)}${timerRowHtml()}
        <h1 class="question">${esc(r.prompt.question)}</h1>
        <p class="meta">${r.prompt.answerCount} respostas válidas · o streamer trava a resposta do time</p>
        ${r.prompt.hint ? `<div class="hint-box"><b>💡 Dica:</b> ${esc(r.prompt.hint)}</div>` : ''}
        ${misses}
        <form class="guess" autocomplete="off" data-vote>
          <label class="sr-only" for="stream-vote">Seu palpite</label>
          <input id="stream-vote" data-keep="v${r.n}" type="text" placeholder="${l.vote ? 'Trocar o palpite…' : 'Seu palpite…'}" autocomplete="off"
            autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="send" maxlength="${MAX_VOTE}" />
          <button class="btn primary" type="submit">${l.vote ? 'Trocar' : 'Votar'}</button>
        </form>
        <div class="feedback" role="status" aria-live="polite" data-fb></div>
        ${mine}
        <p class="fine">Um voto por pergunta (dá para trocar). Você só descobre se valia quando a pergunta fechar.</p>
        <div data-tally>${tallyBarsHtml(l.tally, { mine: l.vote })}</div>`;
    }
    case 'reveal':
    case 'finished': {
      const verdict =
        r && r.closed && l.verdict && l.verdict.round === r.n
          ? `<p class="stream-verdict ${l.verdict.valid ? 'good' : 'bad'}">Seu palpite “${esc(l.verdict.vote)}” ${l.verdict.valid ? 'valia ✓' : 'não valia ✗'}</p>`
          : '';
      const body = r && r.closed ? `${roundHead(v, r)}<h1 class="question small">${esc(r.prompt.question)}</h1>${verdict}${revealHtml(r, 'viewer')}` : '';
      if (v.phase === 'finished') {
        return `<div class="live-result"><h1>Fim da live! 🎉</h1>${summaryHtml(v.summary, v.total)}</div>${body}`;
      }
      return `${body}<p class="live-pulse"><span class="resume-dot" aria-hidden="true"></span> Esperando ${esc(v.host)} abrir a próxima pergunta…</p>`;
    }
  }
}

// ------------------------------------------------------------------ montagem

export function mountStreamViewer(main: HTMLElement, rawCode: string): () => void {
  const code = normalizeCode(rawCode);
  let alive = true;
  let conn: RoomSocket<StreamMessage> | null = null;
  let v: PublicView | null = null;
  let timer: number | undefined;
  let lastKey = '';
  let lastVoteAt = 0;
  let lastSync = 0;
  const local: ViewerLocal = { vote: null, verdict: null, tally: null };

  main.innerHTML = `<section class="card live stream-viewer" aria-live="polite">
    <div class="live-top">
      <p class="eyebrow" data-eyebrow>Palpite da live</p>
      <span class="live-code">Sala <b>${esc(code)}</b></span>
      <span class="live-code" data-viewers hidden></span>
      <span class="live-conn" data-conn></span>
    </div>
    <div data-main><p class="muted">Abrindo a sala…</p></div>
  </section>`;
  const root = main.querySelector<HTMLElement>('.stream-viewer')!;
  const mainEl = root.querySelector<HTMLElement>('[data-main]')!;
  const connEl = root.querySelector<HTMLElement>('[data-conn]')!;
  const fail = (html: string) => {
    mainEl.innerHTML = `${html}<div class="hero-actions"><a class="btn" href="#/">Conhecer o Trivia VLR</a></div>`;
  };
  const NOT_FOUND = '<h1>Sala não encontrada</h1><p class="lead">Confira o link com o streamer — salas de live somem algumas horas depois de paradas.</p>';

  if (!streamEnabled()) {
    fail('<h1>Modo streamer indisponível</h1><p class="lead">Esta versão do site está sem o servidor do Trivia VLR.</p>');
    return () => {};
  }
  if (!isRoomCode(code)) {
    fail('<h1>Código inválido</h1><p class="lead">O código da sala tem 6 letras e números. Confira o link.</p>');
    return () => {};
  }

  const connect = (ticket: string) => {
    conn = connectStream(code, ticket, 'viewer', onMessage, onStatus, async () => {
      forgetViewerTicket(code);
      const r = await viewerTicket(code, savedNick(code));
      if (r.ok) return r.data.ticket;
      return r.status === 404 ? null : ticket;
    });
    timer = window.setInterval(tick, 250);
  };

  /** Sem ingresso ainda: mostra de quem é a live e pede (opcionalmente) um apelido. */
  const join = async () => {
    const info = await streamInfo(code);
    if (!alive) return;
    if (!info.ok) return fail(info.status === 404 ? NOT_FOUND : '<h1>Sem conexão</h1><p class="lead">Não deu para falar com o servidor agora. Tente de novo em instantes.</p>');
    mainEl.innerHTML = `<div class="live-wait">
      <p class="eyebrow">Live de ${esc(info.data.host)}</p>
      <h1>${esc(info.data.title || 'Trivia VLR com o chat')}</h1>
      <p class="lead">O streamer joga a Trivia e o chat ajuda: vote na resposta de cada pergunta. Sem cadastro.</p>
      <form class="guess stream-join" autocomplete="off">
        <label class="sr-only" for="stream-nick">Apelido (opcional)</label>
        <input id="stream-nick" type="text" placeholder="Apelido (opcional)" maxlength="20" autocomplete="off" spellcheck="false" value="${esc(savedNick(code))}" />
        <button class="btn primary" type="submit">Entrar e palpitar</button>
      </form>
      <p class="feedback" role="status" data-fb></p>
      <p class="fine">O apelido só aparece se o streamer ligar "mostrar nomes". Nada daqui entra no ranking.</p>
    </div>`;
    const form = mainEl.querySelector<HTMLFormElement>('form')!;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = form.querySelector('button')!;
      btn.disabled = true;
      const r = await viewerTicket(code, form.querySelector('input')!.value.trim());
      btn.disabled = false;
      if (!alive) return;
      if (r.ok) return connect(r.data.ticket);
      const msg = r.status === 0 ? 'Sem conexão com o servidor agora.' : r.status === 404 ? 'Essa sala não existe mais.' : r.error;
      mainEl.querySelector<HTMLElement>('[data-fb]')!.innerHTML = `<span class="bad">${esc(msg.charAt(0).toUpperCase() + msg.slice(1))}</span>`;
    });
  };

  const saved = getViewerTicket(code);
  if (saved) connect(saved);
  else void join();

  function onStatus(s: ConnStatus, detail?: string) {
    connEl.className = `live-conn live-conn-${s}`;
    connEl.textContent = s === 'online' ? 'ao vivo' : s === 'conectando' ? 'conectando…' : s === 'reconectando' ? 'reconectando…' : detail ?? 'encerrada';
    if (s === 'encerrada') {
      window.clearInterval(timer);
      fail(`<h1>Fim da conexão</h1><p class="lead">${esc(detail ?? 'A sala não está mais disponível.')}</p>`);
    }
  }

  function onMessage(m: StreamMessage) {
    if (m.t === 'state' && m.role !== 'host') {
      const prev = v;
      v = m;
      if (!prev || prev.round?.n !== m.round?.n || prev.matchNo !== m.matchNo) {
        local.vote = null;
        local.tally = null;
      }
      showViewers(m.viewers);
      draw(false);
    } else if (m.t === 'tally') {
      if (!v || v.round?.n !== m.round) return;
      local.tally = m;
      showViewers(m.viewers);
      const box = mainEl.querySelector<HTMLElement>('[data-tally]');
      if (box) box.innerHTML = tallyBarsHtml(local.tally, { mine: local.vote });
    } else if (m.t === 'you') {
      if (m.valid !== undefined && m.vote) local.verdict = { round: m.round, vote: m.vote, valid: m.valid };
      else local.vote = m.vote;
      draw(false);
      if (m.id !== undefined) say(m.vote ? `<span class="good">Voto registrado: “${esc(m.vote)}”.</span>` : 'Voto retirado.');
    } else if (m.t === 'error') say(`<span class="bad">${esc(m.error.charAt(0).toUpperCase() + m.error.slice(1))}.</span>`);
  }

  function showViewers(n: number) {
    const el = root.querySelector<HTMLElement>('[data-viewers]')!;
    el.hidden = false;
    el.textContent = `👀 ${n}`;
  }

  function say(html: string) {
    const fb = mainEl.querySelector<HTMLElement>('[data-fb]');
    if (fb) fb.innerHTML = html;
  }

  function draw(force: boolean) {
    if (!v) return;
    root.querySelector('[data-eyebrow]')!.textContent = `Live de ${v.host}${v.title ? ` · ${v.title}` : ''}${v.hostOnline ? '' : ' · streamer reconectando…'}`;
    const key = `${v.phase}|${v.matchNo}|${v.round?.n}|${v.round?.closed}|${v.round?.team.misses}|${v.round?.prompt.hint}|${local.vote}|${local.verdict?.round}`;
    if (!force && key === lastKey) return;
    lastKey = key;
    const keep = mainEl.querySelector<HTMLInputElement>('input[data-keep]');
    const kept = keep ? { id: keep.dataset.keep, value: keep.value, focused: document.activeElement === keep } : null;
    const fb = mainEl.querySelector<HTMLElement>('[data-fb]')?.innerHTML ?? '';
    mainEl.innerHTML = viewerMainHtml(v, local);
    const again = kept && mainEl.querySelector<HTMLInputElement>(`input[data-keep="${kept.id}"]`);
    if (again && kept) {
      again.value = kept.value === local.vote ? '' : kept.value;
      if (kept.focused) again.focus({ preventScroll: true });
    }
    if (fb) say(fb);
    wire();
    tick();
  }

  function wire() {
    const form = mainEl.querySelector<HTMLFormElement>('form[data-vote]');
    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = form.querySelector('input')!;
      const text = cleanVoteText(input.value);
      if (!text) return say('<span class="bad">Digite um palpite.</span>');
      // Mesmo cooldown do servidor (1 s): evita voto descartado em silêncio.
      if (Date.now() - lastVoteAt < 1100) return say('<span class="bad">Calma! Espere um segundo para trocar.</span>');
      lastVoteAt = Date.now();
      if (!conn || conn.send({ t: 'vote', text }) === null) return say('<span class="bad">Sem conexão — reconectando…</span>');
      input.value = '';
    });
    mainEl.querySelector('[data-act="unvote"]')?.addEventListener('click', () => {
      if (Date.now() - lastVoteAt < 1100) return say('<span class="bad">Espere um segundo.</span>');
      lastVoteAt = Date.now();
      conn?.send({ t: 'unvote' });
    });
  }

  function tick() {
    if (!v || !conn) return;
    const now = conn.serverNow();
    tickTimer(mainEl, v, now);
    // Alarme atrasado (relógio passou do fim): pede o estado, no máximo 1x a cada 2 s.
    const late = (v.phase === 'countdown' && v.countdownUntil && now > v.countdownUntil + 1500) || (v.phase === 'open' && v.roundEnd && now > v.roundEnd + 3000);
    if (late && Date.now() - lastSync > 2000) {
      lastSync = Date.now();
      conn.send({ t: 'sync' });
    }
  }

  return () => {
    alive = false;
    window.clearInterval(timer);
    conn?.close();
  };
}

