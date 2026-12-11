import { formatPoints } from '../game/scoring';
import { forgetAccount, getAccount } from '../online/api';
import type { ConnStatus, RoomSocket } from '../online/live';
import { DEFAULT_PREFIX, fmtAgo } from '../online/subathon';
import {
  VS_ROUNDS_CHOICES,
  VS_ROUND_CHOICES,
  VS_ROUTE,
  connectVs,
  createVsRoom,
  getVsFeederKey,
  getVsPool,
  getVsTicket,
  isRoomCode,
  myVsRooms,
  normalizeCode,
  saveVsFeederKey,
  vsEnabled,
  vsHostTicket,
  vsInfo,
  vsOverlayUrl,
  winnerLabel,
  type ChatRule,
  type VsHostView,
  type VsMessage,
  type VsOverlayParams,
  type VsPoolInfo,
} from '../online/vs';
import { copyLinkRow, esc, wireCopyLink } from './html';
import { streamModesHtml } from './stream-modes';
import { withAccount } from './live';
import { tickTimer, timerRowHtml } from './stream-viewer';
import { resultHtml, scoreboardHtml } from './vs-overlay';
import { confirmar } from './confirmar';
import { canalInfo, conferirKick } from '../online/chat-fonte';
import { AVISO_CHAVE, PASSO_CANAL, PASSO_OBS, campoCanalHtml, canalHtml, guiaHtml, ligarCampoCanal } from './plataforma';

/**
 * x1 STREAMER vs CHAT — telas do streamer:
 *   #/streamer-vs-chat           configurar e criar (canal, tempo, comando, rodadas, categorias)
 *   #/streamer-vs-chat/<CÓDIGO>  painel: o streamer RESPONDE aqui; começar/pausar/encerrar/revanche,
 *                                status do overlay, link do overlay (chave no fragmento) e chave nova.
 * O overlay (#/streamer-vs-chat/overlay/<CÓDIGO>) está em ./vs-overlay.ts.
 *
 * Só diversão: não conta para nenhum ranking e não tem nada pago.
 */

const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const sec = (ms: number) => `${ms / 1000} s`;

const offline = () => `<section class="card prose"><p class="eyebrow">x1 streamer vs chat</p><h1>⚔️ x1 contra o chat</h1>
  <p class="lead">Este modo precisa do servidor do Trivia VLR, que não está ativo nesta versão do site.</p>
  <a class="btn" href="#/">Voltar ao início</a></section>`;

/** Regras curtas (criação e painel). */
export const vsRulesHtml = () => `<ul class="live-kinds">
  <li><b>A mesma pergunta para os dois lados.</b> Você responde aqui no site (<b>1 tentativa</b>); o chat responde na live (Twitch ou Kick) com <code>!r resposta</code>.</li>
  <li><b>Resposta rara vale mais</b> (100 a 1000 pontos). Quem fizer mais pontos na pergunta leva o round; empate, ninguém leva.</li>
  <li><b>Do chat, vale um voto só:</b> o primeiro certo (padrão) — mil pessoas mandando a mesma comum não ganham por volume.</li>
  <li><b>Copiou, vale metade:</b> se você mandar uma resposta que alguém do chat já mandou (ou o chat repetir a sua), quem veio depois leva 50%.</li>
  <li>Melhor de N rodadas, com revanche na mesma sala. Não conta para nenhum ranking e é de graça.</li>
</ul>`;

/** Passo a passo (na criação, completo; no painel, só do OBS em diante). */
export const vsObsStepsHtml = (noPainel = false) =>
  guiaHtml(
    [
      PASSO_CANAL,
      { tit: 'Crie a sala', txt: 'Escolha o tempo, as rodadas e o comando do chat (ex.: <code>!r</code>). Ao criar, você cai no <b>painel</b>, que tem o <b>link do overlay</b>.' },
      PASSO_OBS,
      { tit: 'Deixe o painel fora da live', txt: 'É no painel que <b>você responde</b>, então ele fica em outra tela ou aba, sem aparecer na transmissão. A live mostra só o overlay.' },
      { tit: 'Clique em Começar', txt: 'O chat responde com o comando (ex.: <code>!r jett</code>); vale o primeiro palpite de cada pessoa. Teste antes: mande <code>!r teste</code> no seu chat e veja a contagem subir no overlay.' },
      { tit: 'Se algo cair, ele se cuida', txt: 'Se o OBS fechar ou o overlay travar, a partida <b>pausa sozinha</b> em até 1 minuto (a pergunta aberta é cancelada) e volta quando o overlay voltar.' },
    ].slice(noPainel ? 2 : 0),
    AVISO_CHAVE,
  );

// ------------------------------------------------------------------ criar

export function mountVsSetup(main: HTMLElement): () => void {
  if (!vsEnabled()) {
    main.innerHTML = offline();
    return () => {};
  }
  let alive = true;
  let pool: VsPoolInfo | null = null;
  main.innerHTML = `<section class="card live-lobby sub-setup vs-setup">
    <p class="eyebrow">Modo streamer · x1 contra o chat · beta</p>
    ${streamModesHtml('vs')}
    <h1>⚔️ x1: você contra o seu chat</h1>
    <p class="lead">Uma pergunta da Trivia por vez, para os dois lados. Você responde pelo site; o chat responde na <b>Twitch</b> ou na <b>Kick</b>.
      O overlay do OBS mostra a pergunta, o tempo e o placar <b>Streamer x Chat</b>.</p>
    ${vsRulesHtml()}
    <form class="sub-form" data-form autocomplete="off">
      ${campoCanalHtml('vs-channel')}
      <div class="sub-row">
        <div><label for="vs-time">Tempo por pergunta</label>
          <select id="vs-time">${VS_ROUND_CHOICES.map((ms) => `<option value="${ms}"${ms === 30_000 ? ' selected' : ''}>${sec(ms)}</option>`).join('')}</select></div>
        <div><label for="vs-rounds">Rodadas</label>
          <select id="vs-rounds">${VS_ROUNDS_CHOICES.map((n) => `<option value="${n}"${n === 5 ? ' selected' : ''}>melhor de ${n}</option>`).join('')}</select></div>
        <div><label for="vs-prefix">Comando do chat</label>
          <input id="vs-prefix" type="text" maxlength="10" value="${DEFAULT_PREFIX}" spellcheck="false" autocapitalize="off" /></div>
      </div>
      <label for="vs-rule">Do chat, vale</label>
      <select id="vs-rule">
        <option value="first" selected>a primeira resposta certa (recomendado: volume não ganha)</option>
        <option value="best">a resposta certa mais rara (chat grande fica forte)</option>
      </select>
      <p class="fine" data-prefix-warn></p>
      <fieldset class="sub-cats"><legend>Categorias</legend><div data-cats><p class="muted">Carregando as categorias…</p></div></fieldset>
    </form>
    <div data-create></div>
    <p class="fine">${getAccount() ? `Você cria como <b>${esc(getAccount()!.nickname)}</b>.` : 'Precisa só de um apelido (sem cadastro nem e-mail).'} Por enquanto só com a Trivia.</p>
    <p class="feedback" role="status" data-fb></p>
    <details class="stream-panel" open><summary>Passo a passo: como colocar na sua live</summary>${vsObsStepsHtml()}</details>
    <div data-mine></div>
    <p class="fine"><a href="#/stream">← Outros jeitos de jogar com o chat (coop e subathon)</a></p>
  </section>`;
  const form = main.querySelector<HTMLFormElement>('[data-form]')!;
  const fb = main.querySelector<HTMLElement>('[data-fb]')!;
  const catsEl = main.querySelector<HTMLElement>('[data-cats]')!;
  const prefixEl = form.querySelector<HTMLInputElement>('#vs-prefix')!;
  const campo = ligarCampoCanal(main, 'vs-channel');
  const selected = () => [...catsEl.querySelectorAll<HTMLInputElement>('input:checked')].map((x) => x.value);
  const drawPrefixWarn = () => {
    const p = prefixEl.value.trim();
    main.querySelector<HTMLElement>('[data-prefix-warn]')!.textContent = p
      ? `O chat responde assim: ${p} jett`
      : '⚠️ Sem comando, QUALQUER mensagem do chat vira palpite (a primeira de cada pessoa por pergunta).';
  };
  prefixEl.addEventListener('input', drawPrefixWarn);
  drawPrefixWarn();
  void getVsPool().then((r) => {
    if (!alive) return;
    if (!r.ok) {
      catsEl.innerHTML = `<p class="bad">${esc(r.status === 0 ? 'Sem conexão com o servidor agora.' : cap(r.error) + '.')}</p>`;
      return;
    }
    pool = r.data;
    catsEl.innerHTML = r.data.categories
      .map(
        (c) => `<label class="sub-cat"><input type="checkbox" value="${esc(c.id)}" checked ${c.available ? '' : 'disabled'} />
          ${esc(c.emoji)} ${esc(c.name)} <small class="muted">${c.available}</small></label>`,
      )
      .join('');
  });

  const box = main.querySelector<HTMLElement>('[data-create]')!;
  const drawButton = () => {
    box.innerHTML = '<button class="btn primary" type="button" data-act="create">⚔️ Criar x1 contra o chat</button>';
    box.querySelector('[data-act="create"]')!.addEventListener('click', submit);
  };
  drawButton();
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    submit();
  });
  function submit() {
    const c = campo.canal();
    if (!c.ok) {
      fb.innerHTML = `<span class="bad">${esc(c.erro)}</span>`;
      return;
    }
    const channel = c.canal;
    const categories = selected();
    if (pool && !categories.length) {
      fb.innerHTML = '<span class="bad">Escolha pelo menos uma categoria.</span>';
      return;
    }
    const settings = {
      channel,
      roundMs: Number(form.querySelector<HTMLSelectElement>('#vs-time')!.value),
      rounds: Number(form.querySelector<HTMLSelectElement>('#vs-rounds')!.value),
      chatRule: form.querySelector<HTMLSelectElement>('#vs-rule')!.value as ChatRule,
      prefix: prefixEl.value.trim().toLowerCase(),
      ...(pool ? { categories } : {}),
    };
    const create = async () => {
      box.innerHTML = '<p class="muted">Criando a sala…</p>';
      // Kick: confere antes se o canal existe e se dá para ler o chat dele.
      const erro = channel.startsWith('kick:') ? await conferirKick(channel) : null;
      if (!alive) return;
      if (erro) {
        drawButton();
        fb.innerHTML = `<span class="bad">${esc(erro)}</span>`;
        return;
      }
      const r = await createVsRoom(settings);
      if (!alive) return;
      if (r.ok) return location.replace(`#/${VS_ROUTE}/${r.data.code}`);
      if (r.status === 401) {
        forgetAccount();
        return withAccount(box, '', 'Criar x1', () => void create());
      }
      drawButton();
      fb.innerHTML = `<span class="bad">${esc(r.status === 0 ? 'Sem conexão com o servidor agora.' : cap(r.error) + '.')}</span>`;
    };
    withAccount(box, '', 'Criar x1', () => void create());
  }

  void (async () => {
    const mine = myVsRooms().slice(0, 5);
    if (!mine.length) return;
    const infos = await Promise.all(mine.map((m) => vsInfo(m.code)));
    if (!alive) return;
    const rows = infos.flatMap((r) =>
      r.ok
        ? [`<li><a class="live-mine" href="#/${VS_ROUTE}/${esc(r.data.code)}"><span class="live-mine-emoji" aria-hidden="true">⚔️</span>
            <span class="live-mine-body"><b>${esc(canalInfo(r.data.channel).rotulo)}</b><span class="live-mine-kind">${esc(r.data.code)} · ${r.data.score.streamer} x ${r.data.score.chat} · rodada ${r.data.played}/${r.data.rounds}</span></span>
            <span class="live-mine-st">${r.data.phase === 'finished' ? 'terminou' : r.data.phase === 'idle' ? 'não começou' : r.data.phase === 'paused' ? 'pausado' : 'rolando'}</span></a></li>`]
        : [],
    );
    if (rows.length) main.querySelector<HTMLElement>('[data-mine]')!.innerHTML = `<h2 class="live-mine-h">Meus x1</h2><ul class="live-mine-list">${rows.join('')}</ul>`;
  })();
  return () => {
    alive = false;
  };
}

// ------------------------------------------------------------------ painel (pedaços puros)

/**
 * Corpo do painel (puro). `now` = relógio do servidor. A resposta do streamer só aparece
 * se ele pedir (`showMine`): o painel pode acabar aparecendo na live.
 */
export function vsPanelHtml(v: VsHostView, now: number, o: { showMine?: boolean; pending?: boolean } = {}): string {
  const r = v.round;
  let main = '';
  if (v.phase === 'idle') main = `<p class="sub-status">${v.matchNo > 1 ? 'Revanche pronta.' : 'Ainda não começou.'} Melhor de ${v.rounds}: clique em <b>Começar</b>.</p>`;
  else if (v.phase === 'paused')
    main = `<p class="sub-status">${v.paused === 'feeder' ? '⏸️ Pausado: esperando o overlay do OBS (volta sozinho quando ele conectar).' : '⏸️ Pausado por você.'}</p>`;
  else if (v.phase === 'open' && r && !r.closed) {
    if (now < r.start) main = `<p class="sub-status">Prepare-se… a pergunta ${r.n + 1} aparece em <span data-cd>3</span> s</p>`;
    else {
      const answer =
        v.myAnswer !== null
          ? `<p class="vs-sent">✅ Resposta enviada${o.showMine ? `: <b>${esc(v.myAnswer)}</b>` : ' <span class="muted">(escondida)</span>'}
              <button class="btn ghost small" type="button" data-act="peek">${o.showMine ? 'esconder' : 'ver'}</button></p>
             <p class="fine">Ela aparece para todos quando a pergunta fechar. O chat ainda tem até o fim do tempo.</p>`
          : `<form class="guess vs-answer" data-answer autocomplete="off">
              <label class="sr-only" for="vs-ans">Sua resposta</label>
              <input id="vs-ans" type="text" maxlength="60" placeholder="Sua resposta (1 tentativa)" autocomplete="off" spellcheck="false" autocapitalize="off" ${o.pending ? 'disabled' : ''} />
              <button class="btn primary" type="submit" ${o.pending ? 'disabled' : ''}>Enviar</button>
            </form>
            <p class="fine">Só vale resposta que bate certinho com o gabarito (como a do chat). Errou, zero.</p>`;
      main = `<p class="ov-cat">${esc(r.prompt.categoryEmoji)} ${esc(r.prompt.categoryName)} · Rodada ${r.n + 1}/${v.rounds}</p>
        <h2 class="vs-q">${esc(r.prompt.question)}</h2>
        ${timerRowHtml()}
        ${answer}`;
    }
  } else if ((v.phase === 'reveal' || v.phase === 'finished') && r?.closed && r.result) {
    const end = v.phase === 'finished' ? `<p class="vs-final">🏁 ${esc(winnerLabel(v.winner, v.streamer))}</p>` : '';
    main = `${end}<p class="ov-cat">Rodada ${r.n + 1}/${v.rounds}</p><h2 class="vs-q small">${esc(r.prompt.question)}</h2>${resultHtml(r.result, v.streamer)}
      ${r.rarest?.length ? `<p class="fine">Mais raras: ${r.rarest.map((a) => esc(a.name)).join(' · ')}</p>` : ''}`;
  } else if (v.phase === 'finished') main = `<p class="vs-final">🏁 ${esc(winnerLabel(v.winner, v.streamer))}</p>`;
  const feeder = v.feederOnline
    ? `<span class="good">● conectado</span>${v.feederSeen ? ` <small class="muted">(sinal ${fmtAgo(now - v.feederSeen)})</small>` : ''}`
    : '<span class="bad">● desconectado</span>';
  return `${scoreboardHtml(v)}
    <p class="fine vs-pts-total">Pontos: ${esc(v.streamer)} ${formatPoints(v.score.streamerPts)} · Chat ${formatPoints(v.score.chatPts)}${v.matchNo > 1 ? ` · partida ${v.matchNo}` : ''}</p>
    <div class="vs-main">${main}</div>
    <ul class="sub-facts">
      <li>Overlay (lê o chat de ${canalHtml(canalInfo(v.channel).rotulo, canalInfo(v.channel).plataforma)}): ${feeder}</li>
      <li>Comando <code>${esc(v.prefix || '(qualquer mensagem)')}</code> · ${v.settings.roundMs / 1000} s por pergunta · do chat vale ${v.chatRule === 'best' ? 'a mais rara' : 'a primeira certa'}</li>
      <li>O que o chat respondeu só aparece aqui quando a pergunta fecha.</li>
    </ul>`;
}

/** Histórico da partida (puro). */
export const vsHistoryHtml = (v: VsHostView) =>
  v.history.length
    ? `<ol class="vs-history">${v.history
        .map(
          (h) =>
            `<li><span class="vs-h-q">${esc(h.question)}</span><span class="vs-h-s${h.winner === 'streamer' ? ' win' : ''}">${formatPoints(h.streamerPts)}</span><span class="vs-h-x">x</span><span class="vs-h-c${h.winner === 'chat' ? ' win' : ''}">${formatPoints(h.chatPts)}</span></li>`,
        )
        .join('')}</ol>`
    : '<p class="muted">Nenhuma rodada ainda.</p>';

/** Botões do painel (puro): o que dá para fazer em cada fase. */
export function vsActionsHtml(v: VsHostView): string {
  if (v.phase === 'finished') return '<button class="btn primary" type="button" data-cmd="rematch">🔁 Revanche</button>';
  const running = v.phase === 'open' || v.phase === 'reveal' || (v.phase === 'paused' && v.paused === 'feeder');
  const main = running
    ? '<button class="btn" type="button" data-cmd="pause">⏸️ Pausar</button>'
    : `<button class="btn primary" type="button" data-cmd="start">▶️ ${v.phase === 'idle' ? 'Começar' : 'Retomar'}</button>`;
  return v.phase === 'idle' ? main : `${main}<button class="btn ghost" type="button" data-cmd="end">Encerrar partida</button>`;
}

// ------------------------------------------------------------------ painel

export function mountVsPanel(main: HTMLElement, rawCode: string): () => void {
  const code = normalizeCode(rawCode);
  if (!vsEnabled()) {
    main.innerHTML = offline();
    return () => {};
  }
  let alive = true;
  let conn: RoomSocket<VsMessage> | null = null;
  let v: VsHostView | null = null;
  let timer: number | undefined;
  let showMine = false;
  let pending = false;
  /** O que o streamer está digitando (sobrevive aos redesenhos). */
  let draft = '';
  let ov: Omit<VsOverlayParams, 'key'> = { pos: 'bottom', tema: 'escuro' };
  main.innerHTML = `<section class="card live stream-host sub-panel vs-panel">
    <div class="live-top">
      <p class="eyebrow">x1 streamer vs chat</p>
      <span class="live-code">Sala <b>${esc(code)}</b></span>
      <span class="live-conn" data-conn></span>
    </div>
    <div data-main><p class="muted">Abrindo o painel…</p></div>
    <div class="hero-actions" data-actions></div>
    <p class="feedback" role="status" data-fb></p>
    <h2 class="live-mine-h">Rodadas</h2>
    <div data-history></div>
    <h2 class="live-mine-h">Overlay do OBS</h2>
    <div data-overlay></div>
    <details class="stream-panel"><summary>Passo a passo: como colocar no OBS</summary>${vsObsStepsHtml(true)}</details>
    <details class="stream-panel"><summary>Regras</summary>${vsRulesHtml()}</details>
  </section>`;
  const root = main.querySelector<HTMLElement>('.vs-panel')!;
  const mainEl = root.querySelector<HTMLElement>('[data-main]')!;
  const actEl = root.querySelector<HTMLElement>('[data-actions]')!;
  const fbEl = root.querySelector<HTMLElement>('[data-fb]')!;
  const histEl = root.querySelector<HTMLElement>('[data-history]')!;
  const ovEl = root.querySelector<HTMLElement>('[data-overlay]')!;
  const connEl = root.querySelector<HTMLElement>('[data-conn]')!;
  const fail = (html: string) => {
    mainEl.innerHTML = `${html}<div class="hero-actions"><a class="btn primary" href="#/${VS_ROUTE}">Criar outra sala</a></div>`;
    actEl.innerHTML = '';
    ovEl.innerHTML = '';
  };
  if (!isRoomCode(code)) {
    fail('<h1>Código inválido</h1><p class="lead">O código tem 6 letras e números.</p>');
    return () => {};
  }

  const drawOverlay = () => {
    const key = getVsFeederKey(code);
    const wasOpen = ovEl.querySelector<HTMLDetailsElement>('[data-ovlink]')?.open ?? false;
    ovEl.innerHTML = key
      ? `<details class="stream-panel" data-ovlink${wasOpen ? ' open' : ''}><summary>Mostrar o link do overlay <span class="muted">(não mostre na live)</span></summary>
        ${copyLinkRow(vsOverlayUrl(code, key, ov), 'Link do overlay (com a chave)')}
        <div class="sub-row">
          <label>Posição <select data-ov="pos"><option value="bottom"${ov.pos === 'bottom' ? ' selected' : ''}>embaixo</option><option value="top"${ov.pos === 'top' ? ' selected' : ''}>em cima</option></select></label>
          <label>Tema <select data-ov="tema"><option value="escuro"${ov.tema === 'escuro' ? ' selected' : ''}>escuro</option><option value="claro"${ov.tema === 'claro' ? ' selected' : ''}>claro</option></select></label>
        </div></details>
        <button class="btn ghost small" type="button" data-act="rotate">Gerar chave nova (derruba o overlay atual)</button>`
      : `<p class="muted">A chave do overlay fica só no navegador em que você criou a sala. Em outro aparelho, gere uma chave nova (o overlay atual para e precisa do link novo).</p>
        <button class="btn small" type="button" data-act="rotate">Gerar chave nova</button>`;
    wireCopyLink(ovEl, fbEl);
    ovEl.querySelectorAll<HTMLSelectElement>('[data-ov]').forEach((sel) =>
      sel.addEventListener('change', () => {
        ov = { ...ov, [sel.dataset.ov!]: sel.value } as typeof ov;
        drawOverlay();
      }),
    );
    ovEl.querySelector('[data-act="rotate"]')?.addEventListener('click', async () => {
      if (getVsFeederKey(code) && !(await confirmar('Gerar uma chave nova? O overlay que está no OBS para de funcionar até você colar o link novo.', { ok: 'Gerar chave nova' }))) return;
      conn?.send({ t: 'rotate' });
    });
  };

  const draw = () => {
    if (!v) return;
    const now = conn?.serverNow() ?? Date.now();
    const focused = document.activeElement?.id === 'vs-ans';
    mainEl.innerHTML = vsPanelHtml(v, now, { showMine, pending });
    const input = mainEl.querySelector<HTMLInputElement>('#vs-ans');
    if (input) {
      input.value = draft;
      input.addEventListener('input', () => (draft = input.value));
      if (focused || !draft) input.focus({ preventScroll: true });
    }
    mainEl.querySelector<HTMLFormElement>('[data-answer]')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = (input?.value ?? '').trim();
      if (!text || !v?.round || pending) return;
      pending = true;
      fbEl.textContent = '';
      conn?.send({ t: 'answer', round: v.round.id, text });
      draw();
    });
    mainEl.querySelector('[data-act="peek"]')?.addEventListener('click', () => {
      showMine = !showMine;
      draw();
    });
    histEl.innerHTML = vsHistoryHtml(v);
    actEl.innerHTML = vsActionsHtml(v);
    actEl.querySelectorAll<HTMLButtonElement>('[data-cmd]').forEach((b) =>
      b.addEventListener('click', async () => {
        const cmd = b.dataset.cmd!;
        if (cmd === 'end' && !(await confirmar('Encerrar a partida agora? A pergunta aberta é cancelada e vale o placar atual.', { ok: 'Encerrar', perigo: true }))) return;
        fbEl.textContent = '';
        conn?.send({ t: cmd });
      }),
    );
    tick();
  };

  /** Só o relógio anda (sem redesenhar o campo de resposta). */
  const tick = () => {
    const r = v?.round;
    if (!v || !r || v.phase !== 'open' || r.closed) return;
    const t = conn?.serverNow() ?? Date.now();
    if (t >= r.start && mainEl.querySelector('[data-cd]')) return draw();
    tickTimer(mainEl, { phase: t < r.start ? 'countdown' : 'open', roundStart: r.start, roundEnd: r.end, countdownUntil: r.start }, t);
  };

  function onMessage(m: VsMessage) {
    if (m.t === 'state' && m.role === 'host') {
      const roundChanged = v?.round?.id !== m.round?.id;
      v = m;
      if (roundChanged) {
        draft = '';
        showMine = false;
      }
      if (m.myAnswer !== null || roundChanged) pending = false;
      draw();
    } else if (m.t === 'answered') {
      pending = false;
      draft = '';
    } else if (m.t === 'feederKey') {
      saveVsFeederKey(code, m.key);
      fbEl.textContent = 'Chave nova gerada. Atualize o link da fonte no OBS.';
      drawOverlay();
    } else if (m.t === 'error') {
      if (pending) {
        pending = false;
        draw();
      }
      fbEl.innerHTML = `<span class="bad">${esc(cap(m.error))}.</span>`;
    }
  }

  function onStatus(s: ConnStatus, detail?: string) {
    connEl.className = `live-conn live-conn-${s}`;
    connEl.textContent = s === 'online' ? 'conectado' : s === 'conectando' ? 'conectando…' : s === 'reconectando' ? 'reconectando…' : detail ?? 'encerrada';
    if (s !== 'online' && pending) {
      pending = false;
      draw();
    }
    if (s === 'encerrada') fail(`<h1>Sala encerrada</h1><p class="lead">${esc(detail ?? 'A sala não está mais disponível.')}</p>`);
  }

  const start = async () => {
    if (!alive) return;
    let ticket = getVsTicket(code);
    if (!ticket) {
      const r = await vsHostTicket(code);
      if (!alive) return;
      if (!r.ok) {
        if (r.status === 401) {
          forgetAccount();
          mainEl.innerHTML = '';
          return withAccount(mainEl, '<p class="rk-title">Entre com o apelido que criou esta sala.</p>', 'Continuar', () => void start());
        }
        if (r.status === 403) return fail('<h1>Essa sala é de outra pessoa</h1><p class="lead">Só quem criou joga como streamer.</p>');
        if (r.status === 404) return fail('<h1>Sala não encontrada</h1><p class="lead">Ela não existe ou expirou (salas paradas somem depois de 6 h).</p>');
        mainEl.innerHTML = `<p class="muted">${esc(r.status === 0 ? 'Sem conexão com o servidor agora.' : cap(r.error) + '.')}</p><button class="btn primary" data-act="retry">Tentar de novo</button>`;
        mainEl.querySelector('[data-act="retry"]')!.addEventListener('click', () => void start());
        return;
      }
      ticket = r.data.hostTicket;
    }
    conn = connectVs(code, ticket, 'host', onMessage, onStatus, async () => {
      const r = await vsHostTicket(code);
      if (r.ok) return r.data.hostTicket;
      return r.status === 404 || r.status === 403 || r.status === 401 ? null : ticket;
    });
    drawOverlay();
    let n = 0;
    timer = window.setInterval(() => {
      // Parada, um sync por minuto atualiza o status do overlay (cada mensagem acorda a sala).
      if (++n % 240 === 0 && v && v.phase !== 'open' && v.phase !== 'reveal') conn?.send({ t: 'sync' });
      tick();
    }, 250);
  };
  if (getAccount()) void start();
  else withAccount(mainEl, '<p class="rk-title">Entre com o apelido que criou esta sala.</p>', 'Continuar', () => void start());

  return () => {
    alive = false;
    window.clearInterval(timer);
    conn?.close();
  };
}
