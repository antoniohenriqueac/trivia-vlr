import { formatPoints } from '../game/scoring';
import { forgetAccount, getAccount } from '../online/api';
import type { ConnStatus, RoomSocket } from '../online/live';
import {
  DEFAULT_PREFIX,
  ROUND_CHOICES,
  connectSubathon,
  createSubathon,
  fmtAgo,
  fmtMinutes,
  getFeederKey,
  getSubathonPool,
  getSubathonTicket,
  isRoomCode,
  mySubathons,
  normalizeCode,
  saveFeederKey,
  subathonEnabled,
  subathonHostTicket,
  subathonInfo,
  subathonOverlayUrl,
  type BoardRow,
  type HostView,
  type PoolInfo,
  type SubathonMessage,
  type SubathonOverlayParams,
} from '../online/subathon';
import { copyLinkRow, esc, tierBadge, wireCopyLink } from './html';
import { withAccount } from './live';
import { streamModesHtml } from './stream-modes';
import { confirmar } from './confirmar';
import { canalInfo, conferirKick } from '../online/chat-fonte';
import { AVISO_CHAVE, PASSO_CANAL, PASSO_OBS, campoCanalHtml, canalHtml, guiaHtml, ligarCampoCanal } from './plataforma';

/**
 * Modo subathon — telas do STREAMER:
 *   #/subathon           configurar e criar (canal, tempo, comando, categorias) + "Meus subathons"
 *   #/subathon/<CÓDIGO>  painel: começar/pausar/retomar, status do overlay e do chat, placar,
 *                        link do overlay (com a chave no fragmento) e chave nova.
 * O overlay (#/subathon/overlay/<CÓDIGO>) está em ./subathon-overlay.ts.
 *
 * Só diversão: não conta para nenhum ranking e não tem nada pago (nem vantagem para sub/bits).
 */

const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

const offline = () => `<section class="card prose"><p class="eyebrow">Modo subathon</p><h1>⏱️ Modo subathon</h1>
  <p class="lead">O modo subathon precisa do servidor do Trivia VLR, que não está ativo nesta versão do site.</p>
  <a class="btn" href="#/">Voltar ao início</a></section>`;

/** Passo a passo do OBS (o mesmo na criação e no painel). */
/** Passo a passo (na criação, completo; no painel, só do OBS em diante). */
export const obsStepsHtml = (noPainel = false) =>
  guiaHtml(
    [
      PASSO_CANAL,
      { tit: 'Crie o subathon', txt: 'Escolha o tempo por pergunta, o comando do chat (ex.: <code>!r</code>) e as categorias. Ao criar, você cai no <b>painel</b>, que tem o <b>link do overlay</b>.' },
      PASSO_OBS,
      { tit: 'Clique em Começar', txt: 'No painel. As perguntas passam sozinhas; você não precisa clicar em mais nada. O painel pode ficar fora da live.' },
      { tit: 'O chat responde com o comando', txt: 'Exemplo: <code>!r jett</code>. Vale o primeiro palpite de cada pessoa por pergunta. Faça um teste: mande <code>!r teste</code> no seu chat e veja o contador de votos do painel subir.' },
      { tit: 'Se algo cair, ele se cuida', txt: 'Se o OBS fechar ou o overlay travar, o subathon <b>pausa sozinho</b> em até 1 minuto e volta quando o overlay voltar.' },
    ].slice(noPainel ? 2 : 0),
    AVISO_CHAVE,
  );

/** "Seu banco: 87 perguntas ≈ 1 h 2 min sem repetir" */
export function poolSummary(pool: Pick<PoolInfo, 'categories' | 'cycleMs' | 'roundMs'>, selected: string[], roundMs: number): { prompts: number; minutes: number } {
  const prompts = pool.categories.filter((c) => selected.includes(c.id)).reduce((n, c) => n + c.available, 0);
  const cycle = roundMs + (pool.cycleMs - pool.roundMs);
  return { prompts, minutes: Math.floor((prompts * cycle) / 60_000) };
}

// ------------------------------------------------------------------ criar

export function mountSubathonSetup(main: HTMLElement): () => void {
  if (!subathonEnabled()) {
    main.innerHTML = offline();
    return () => {};
  }
  let alive = true;
  let pool: PoolInfo | null = null;
  main.innerHTML = `<section class="card live-lobby sub-setup">
    <p class="eyebrow">Modo streamer · subathon · beta</p>
    ${streamModesHtml('subathon')}
    <h1>⏱️ Subathon: Trivia em loop com o chat</h1>
    <p class="lead">Perguntas uma atrás da outra, horas a fio, sem você precisar clicar em nada. O chat da <b>Twitch</b> ou da <b>Kick</b> responde
      com um comando (<code>!r resposta</code>) e o overlay do OBS mostra a pergunta, a parcial, as respostas mais raras e o placar da sessão.</p>
    <ul class="live-kinds">
      <li><b>Resposta rara vale mais</b> (100 a 1000 pontos). Copiar a resposta de alguém do chat vale só metade.</li>
      <li><b>1 palpite por pessoa por pergunta</b> — o primeiro que vier com o comando.</li>
      <li><b>Sem spoiler das diárias:</b> as perguntas das diárias das próximas semanas ficam de fora.</li>
      <li>Placar só da sessão. Não conta para nenhum ranking e é de graça (nada de vantagem paga).</li>
    </ul>
    <form class="sub-form" data-form autocomplete="off">
      ${campoCanalHtml('sub-channel')}
      <div class="sub-row">
        <div><label for="sub-time">Tempo por pergunta</label>
          <select id="sub-time">${ROUND_CHOICES.map((ms) => `<option value="${ms}"${ms === 30_000 ? ' selected' : ''}>${ms / 1000} s</option>`).join('')}</select></div>
        <div><label for="sub-prefix">Comando do chat</label>
          <input id="sub-prefix" type="text" maxlength="10" value="${DEFAULT_PREFIX}" spellcheck="false" autocapitalize="off" /></div>
      </div>
      <p class="fine" data-prefix-warn></p>
      <fieldset class="sub-cats"><legend>Categorias</legend><div data-cats><p class="muted">Carregando as categorias…</p></div></fieldset>
      <p class="sub-pool" data-pool aria-live="polite"></p>
    </form>
    <div data-create></div>
    <p class="fine">${getAccount() ? `Você cria como <b>${esc(getAccount()!.nickname)}</b>.` : 'Precisa só de um apelido (sem cadastro nem e-mail).'} Por enquanto só com a Trivia.</p>
    <p class="feedback" role="status" data-fb></p>
    <details class="stream-panel" open><summary>Passo a passo: como colocar na sua live</summary>${obsStepsHtml()}</details>
    <div data-mine></div>
    <p class="fine"><a href="#/stream">← Modo streamer (você joga e o chat ajuda)</a></p>
  </section>`;
  const form = main.querySelector<HTMLFormElement>('[data-form]')!;
  const fb = main.querySelector<HTMLElement>('[data-fb]')!;
  const poolEl = main.querySelector<HTMLElement>('[data-pool]')!;
  const catsEl = main.querySelector<HTMLElement>('[data-cats]')!;
  const timeEl = form.querySelector<HTMLSelectElement>('#sub-time')!;
  const prefixEl = form.querySelector<HTMLInputElement>('#sub-prefix')!;
  const campo = ligarCampoCanal(main, 'sub-channel');
  const selected = () => [...catsEl.querySelectorAll<HTMLInputElement>('input:checked')].map((x) => x.value);
  const drawPool = () => {
    if (!pool) return;
    const s = poolSummary(pool, selected(), Number(timeEl.value));
    poolEl.innerHTML = s.prompts
      ? `Seu banco: <b>${s.prompts}</b> perguntas ≈ <b>${fmtMinutes(s.minutes)}</b> sem repetir. Depois disso, elas voltam embaralhadas (as últimas ~30 ficam para o fim).`
      : '<span class="bad">Escolha pelo menos uma categoria.</span>';
  };
  const drawPrefixWarn = () => {
    const p = prefixEl.value.trim();
    main.querySelector<HTMLElement>('[data-prefix-warn]')!.textContent = p
      ? `O chat responde assim: ${p} jett`
      : '⚠️ Sem comando, QUALQUER mensagem do chat vira palpite (a primeira de cada pessoa por pergunta).';
  };
  timeEl.addEventListener('change', drawPool);
  prefixEl.addEventListener('input', drawPrefixWarn);
  drawPrefixWarn();
  void getSubathonPool().then((r) => {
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
    catsEl.addEventListener('change', drawPool);
    drawPool();
  });

  // O botão fica FORA do <form> dos campos: o formulário de apelido (withAccount) entra no lugar dele e não pode ficar aninhado.
  const box = main.querySelector<HTMLElement>('[data-create]')!;
  const drawButton = () => {
    box.innerHTML = '<button class="btn primary" type="button" data-act="create">⏱️ Criar subathon</button>';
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
    const settings = { channel, roundMs: Number(timeEl.value), prefix: prefixEl.value.trim().toLowerCase(), categories: pool ? categories : [] };
    if (!pool) delete (settings as Partial<typeof settings>).categories;
    const create = async () => {
      box.innerHTML = '<p class="muted">Criando o subathon…</p>';
      // Kick: confere antes se o canal existe e se dá para ler o chat dele.
      const erro = channel.startsWith('kick:') ? await conferirKick(channel) : null;
      if (!alive) return;
      if (erro) {
        drawButton();
        fb.innerHTML = `<span class="bad">${esc(erro)}</span>`;
        return;
      }
      const r = await createSubathon(settings as typeof settings);
      if (!alive) return;
      if (r.ok) return location.replace(`#/subathon/${r.data.code}`);
      if (r.status === 401) {
        forgetAccount();
        return withAccount(box, '', 'Criar subathon', () => void create());
      }
      drawButton();
      fb.innerHTML = `<span class="bad">${esc(r.status === 0 ? 'Sem conexão com o servidor agora.' : cap(r.error) + '.')}</span>`;
    };
    withAccount(box, '', 'Criar subathon', () => void create());
  }

  void (async () => {
    const mine = mySubathons().slice(0, 5);
    if (!mine.length) return;
    const infos = await Promise.all(mine.map((m) => subathonInfo(m.code)));
    if (!alive) return;
    const rows = infos.flatMap((r) =>
      r.ok
        ? [`<li><a class="live-mine" href="#/subathon/${esc(r.data.code)}"><span class="live-mine-emoji" aria-hidden="true">⏱️</span>
            <span class="live-mine-body"><b>${esc(canalInfo(r.data.channel).rotulo)}</b><span class="live-mine-kind">${esc(r.data.code)} · ${r.data.questions} perguntas</span></span>
            <span class="live-mine-st">${r.data.phase === 'paused' ? 'pausado' : r.data.phase === 'idle' ? 'não começou' : 'rodando'}</span></a></li>`]
        : [],
    );
    if (rows.length) main.querySelector<HTMLElement>('[data-mine]')!.innerHTML = `<h2 class="live-mine-h">Meus subathons</h2><ul class="live-mine-list">${rows.join('')}</ul>`;
  })();
  return () => {
    alive = false;
  };
}

// ------------------------------------------------------------------ painel (pedaços puros)

const boardRows = (rows: BoardRow[] | null) =>
  rows?.length
    ? `<ol class="sub-board">${rows.map((r) => `<li><span class="sub-board-name">${esc(r.name)}</span><span class="sub-board-pts">${formatPoints(r.points)} <small>pts · ${r.hits} ${r.hits === 1 ? 'acerto' : 'acertos'}</small></span></li>`).join('')}</ol>`
    : '<p class="muted">Ninguém pontuou ainda.</p>';

/** Status do painel (puro). `now` = relógio do servidor. */
export function panelStatusHtml(v: HostView, now: number): string {
  const r = v.round;
  let status: string;
  if (v.phase === 'idle') status = 'Ainda não começou.';
  else if (v.phase === 'paused') status = v.paused === 'feeder' ? '⏸️ Pausado: esperando o overlay do OBS (volta sozinho quando ele conectar).' : '⏸️ Pausado por você.';
  else if (v.phase === 'open' && r) status = `▶️ Pergunta ${r.n + 1} valendo: <b>${esc(r.prompt.question)}</b>`;
  else if (v.phase === 'reveal' && r) status = `✅ Pergunta ${r.n + 1}: ${r.stats ? `${r.stats.correctVoters} de ${r.stats.voters} acertaram` : 'corrigida'}${r.board ? ' · mostrando o placar' : ''}`;
  else status = '';
  const feeder = v.feederOnline
    ? `<span class="good">● conectado</span>${v.feederSeen ? ` <small class="muted">(sinal ${fmtAgo(now - v.feederSeen)})</small>` : ''}`
    : '<span class="bad">● desconectado</span>';
  const rare =
    v.phase === 'reveal' && r?.rarest?.length
      ? `<p class="fine">Mais raras: ${r.rarest.map((a) => `${esc(a.name)} ${tierBadge(a.rarity)}`).join(' · ')}</p>`
      : '';
  return `<p class="sub-status">${status}</p>${rare}
    <ul class="sub-facts">
      <li>Overlay (lê o chat de ${canalHtml(canalInfo(v.channel).rotulo, canalInfo(v.channel).plataforma)}): ${feeder}</li>
      <li>Último voto do chat: <b>${v.lastVoteAt ? fmtAgo(now - v.lastVoteAt) : 'nenhum ainda'}</b></li>
      <li><b>${v.questions}</b> perguntas · <b>${v.votes}</b> votos · <b>${v.participants ?? 0}</b> pessoas no placar</li>
      <li>Banco: ${v.pool} perguntas ≈ ${fmtMinutes(v.poolMinutes)} sem repetir · comando <code>${esc(v.prefix || '(qualquer mensagem)')}</code> · ${v.settings.roundMs / 1000} s por pergunta</li>
    </ul>`;
}

// ------------------------------------------------------------------ painel

export function mountSubathonPanel(main: HTMLElement, rawCode: string): () => void {
  const code = normalizeCode(rawCode);
  if (!subathonEnabled()) {
    main.innerHTML = offline();
    return () => {};
  }
  let alive = true;
  let conn: RoomSocket<SubathonMessage> | null = null;
  let v: HostView | null = null;
  let timer: number | undefined;
  let ov: Omit<SubathonOverlayParams, 'key'> = { pos: 'bottom', tema: 'escuro' };
  main.innerHTML = `<section class="card live stream-host sub-panel">
    <div class="live-top">
      <p class="eyebrow">Modo subathon</p>
      <span class="live-code">Subathon <b>${esc(code)}</b></span>
      <span class="live-conn" data-conn></span>
    </div>
    <div data-main><p class="muted">Abrindo o painel…</p></div>
    <div class="hero-actions" data-actions></div>
    <p class="feedback" role="status" data-fb></p>
    <h2 class="live-mine-h">Placar da sessão (top 10)</h2>
    <div data-board></div>
    <h2 class="live-mine-h">Overlay do OBS</h2>
    <div data-overlay></div>
    <details class="stream-panel"><summary>Passo a passo: como colocar no OBS</summary>${obsStepsHtml(true)}</details>
  </section>`;
  const root = main.querySelector<HTMLElement>('.sub-panel')!;
  const mainEl = root.querySelector<HTMLElement>('[data-main]')!;
  const actEl = root.querySelector<HTMLElement>('[data-actions]')!;
  const fbEl = root.querySelector<HTMLElement>('[data-fb]')!;
  const boardEl = root.querySelector<HTMLElement>('[data-board]')!;
  const ovEl = root.querySelector<HTMLElement>('[data-overlay]')!;
  const connEl = root.querySelector<HTMLElement>('[data-conn]')!;
  const fail = (html: string) => {
    mainEl.innerHTML = `${html}<div class="hero-actions"><a class="btn primary" href="#/subathon">Criar outro subathon</a></div>`;
    actEl.innerHTML = '';
    ovEl.innerHTML = '';
  };
  if (!isRoomCode(code)) {
    fail('<h1>Código inválido</h1><p class="lead">O código tem 6 letras e números.</p>');
    return () => {};
  }

  const drawOverlay = () => {
    const key = getFeederKey(code);
    // O link (com a chave) fica recolhido: o painel pode aparecer na live.
    const wasOpen = ovEl.querySelector<HTMLDetailsElement>('[data-ovlink]')?.open ?? false;
    ovEl.innerHTML = key
      ? `<details class="stream-panel" data-ovlink${wasOpen ? ' open' : ''}><summary>Mostrar o link do overlay <span class="muted">(não mostre na live)</span></summary>
        ${copyLinkRow(subathonOverlayUrl(code, key, ov), 'Link do overlay (com a chave)')}
        <div class="sub-row">
          <label>Posição <select data-ov="pos"><option value="bottom"${ov.pos === 'bottom' ? ' selected' : ''}>embaixo</option><option value="top"${ov.pos === 'top' ? ' selected' : ''}>em cima</option></select></label>
          <label>Tema <select data-ov="tema"><option value="escuro"${ov.tema === 'escuro' ? ' selected' : ''}>escuro</option><option value="claro"${ov.tema === 'claro' ? ' selected' : ''}>claro</option></select></label>
        </div>
        <p class="fine">Não mostre este link na live: ele tem a chave do subathon.</p></details>
        <button class="btn ghost small" type="button" data-act="rotate">Gerar chave nova (derruba o overlay atual)</button>`
      : `<p class="muted">A chave do overlay fica só no navegador em que você criou o subathon. Em outro aparelho, gere uma chave nova (o overlay atual para e precisa do link novo).</p>
        <button class="btn small" type="button" data-act="rotate">Gerar chave nova</button>`;
    wireCopyLink(ovEl, fbEl);
    ovEl.querySelectorAll<HTMLSelectElement>('[data-ov]').forEach((sel) =>
      sel.addEventListener('change', () => {
        ov = { ...ov, [sel.dataset.ov!]: sel.value } as typeof ov;
        drawOverlay();
      }),
    );
    ovEl.querySelector('[data-act="rotate"]')?.addEventListener('click', async () => {
      if (getFeederKey(code) && !(await confirmar('Gerar uma chave nova? O overlay que está no OBS para de funcionar até você colar o link novo.', { ok: 'Gerar chave nova' }))) return;
      conn?.send({ t: 'rotate' });
    });
  };

  const draw = () => {
    if (!v) return;
    const now = conn?.serverNow() ?? Date.now();
    mainEl.innerHTML = panelStatusHtml(v, now);
    boardEl.innerHTML = boardRows(v.boardTop);
    const running = v.phase === 'open' || v.phase === 'reveal';
    const waiting = v.phase === 'paused' && v.paused === 'feeder';
    actEl.innerHTML = running || waiting
      ? '<button class="btn" type="button" data-cmd="pause">⏸️ Pausar</button>'
      : `<button class="btn primary" type="button" data-cmd="start">▶️ ${v.phase === 'idle' ? 'Começar' : 'Retomar'}</button>`;
    actEl.querySelector<HTMLButtonElement>('[data-cmd]')!.addEventListener('click', (e) => {
      fbEl.textContent = '';
      conn?.send({ t: (e.currentTarget as HTMLElement).dataset.cmd! });
    });
  };

  function onMessage(m: SubathonMessage) {
    if (m.t === 'state' && m.role === 'host') {
      v = m;
      draw();
    } else if (m.t === 'feederKey') {
      saveFeederKey(code, m.key);
      fbEl.textContent = 'Chave nova gerada. Atualize o link da fonte no OBS.';
      drawOverlay();
    } else if (m.t === 'error') fbEl.innerHTML = `<span class="bad">${esc(cap(m.error))}.</span>`;
  }

  function onStatus(s: ConnStatus, detail?: string) {
    connEl.className = `live-conn live-conn-${s}`;
    connEl.textContent = s === 'online' ? 'conectado' : s === 'conectando' ? 'conectando…' : s === 'reconectando' ? 'reconectando…' : detail ?? 'encerrada';
    if (s === 'encerrada') fail(`<h1>Subathon encerrado</h1><p class="lead">${esc(detail ?? 'A sala não está mais disponível.')}</p>`);
  }

  const start = async () => {
    if (!alive) return;
    let ticket = getSubathonTicket(code);
    if (!ticket) {
      const r = await subathonHostTicket(code);
      if (!alive) return;
      if (!r.ok) {
        if (r.status === 401) {
          forgetAccount();
          mainEl.innerHTML = '';
          return withAccount(mainEl, '<p class="rk-title">Entre com o apelido que criou este subathon.</p>', 'Continuar', () => void start());
        }
        if (r.status === 403) return fail('<h1>Esse subathon é de outra pessoa</h1><p class="lead">Só quem criou pode controlar.</p>');
        if (r.status === 404) return fail('<h1>Subathon não encontrado</h1><p class="lead">Ele não existe ou expirou (subathons parados somem depois de 24 h).</p>');
        mainEl.innerHTML = `<p class="muted">${esc(r.status === 0 ? 'Sem conexão com o servidor agora.' : cap(r.error) + '.')}</p><button class="btn primary" data-act="retry">Tentar de novo</button>`;
        mainEl.querySelector('[data-act="retry"]')!.addEventListener('click', () => void start());
        return;
      }
      ticket = r.data.hostTicket;
    }
    conn = connectSubathon(code, ticket, 'host', onMessage, onStatus, async () => {
      const r = await subathonHostTicket(code);
      if (r.ok) return r.data.hostTicket;
      return r.status === 404 || r.status === 403 || r.status === 401 ? null : ticket;
    });
    drawOverlay();
    // "último voto há X s" anda sozinho. Rodando, a sala já manda o estado a cada pergunta;
    // parada, um sync por minuto atualiza o status do overlay (cada mensagem acorda a sala).
    let n = 0;
    timer = window.setInterval(() => {
      if (++n % 60 === 0 && v && v.phase !== 'open' && v.phase !== 'reveal') conn?.send({ t: 'sync' });
      draw();
    }, 1_000);
  };
  if (getAccount()) void start();
  else withAccount(mainEl, '<p class="rk-title">Entre com o apelido que criou este subathon.</p>', 'Continuar', () => void start());

  return () => {
    alive = false;
    window.clearInterval(timer);
    conn?.close();
  };
}
