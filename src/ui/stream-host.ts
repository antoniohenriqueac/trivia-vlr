import { streamModesHtml } from './stream-modes';
import { HINT_MULTIPLIER, formatPoints, tierFor } from '../game/scoring';
import { forgetAccount, getAccount } from '../online/api';
import type { ConnStatus, RoomSocket } from '../online/live';
import {
  MAX_TITLE,
  MAX_VOTE,
  connectStream,
  createStreamRoom,
  getHostTicket,
  hostTicket,
  isRoomCode,
  myStreams,
  normalizeCode,
  overlayUrl,
  palpiteInviteText,
  palpiteUrl,
  streamEnabled,
  streamInfo,
  type HostRound,
  type HostView,
  type OverlayParams,
  type StreamMessage,
  type TallyMsg,
} from '../online/stream';
import { answersTable, copyLinkRow, esc, shareOrCopy, tierBadge, wireCopyLink } from './html';
import { withAccount } from './live';
import { summaryHtml, tallyBarsHtml, tickTimer, timerRowHtml } from './stream-viewer';
import { confirmar } from './confirmar';
import { PASSO_OBS, guiaHtml } from './plataforma';

/**
 * Modo streamer — telas do STREAMER:
 *   #/stream           lobby: o que é, "Criar sala de live" (Trivia) e "Minhas lives"
 *   #/stream/<CÓDIGO>  painel do host: abrir pergunta, travar a resposta do time, dica,
 *                      passar, encerrar; parcial dos viewers com moderação; links de
 *                      palpite e do overlay.
 *
 * MODO SEGURO (ligado por padrão): a tela do host aparece na live, então o que só o host
 * pode ver fica fora da área principal — a parcial completa (inclusive textos com 1 voto,
 * que podem ser ofensivos) num painel recolhido, e o "Você quis dizer…?" (que revela uma
 * resposta válida antes da hora) escondido atrás de um botão.
 *
 * Nada de pagamento, moeda ou vantagem paga: o modo streamer é só diversão e não entra em ranking.
 */

const SAFE_KEY = 'triviavlr:modo-seguro';
const HINT_PCT = Math.round((1 - HINT_MULTIPLIER) * 100);
const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

function readSafe(): boolean {
  try {
    return localStorage.getItem(SAFE_KEY) !== '0';
  } catch {
    return true;
  }
}
function writeSafe(on: boolean) {
  try {
    localStorage.setItem(SAFE_KEY, on ? '1' : '0');
  } catch {
    /* modo privado */
  }
}

const offline = () => `<section class="card prose"><p class="eyebrow">Modo streamer</p><h1>🎥 Modo streamer</h1>
  <p class="lead">O modo streamer precisa do servidor do Trivia VLR, que não está ativo nesta versão do site.</p>
  <a class="btn" href="#/">Voltar ao início</a></section>`;

// ------------------------------------------------------------------ lobby

export function mountStreamLobby(main: HTMLElement): () => void {
  if (!streamEnabled()) {
    main.innerHTML = offline();
    return () => {};
  }
  let alive = true;
  main.innerHTML = `<section class="card live-lobby stream-lobby">
    <p class="eyebrow">Modo streamer · beta</p>
    ${streamModesHtml('coop')}
    <h1>🎥 Jogue a Trivia com o seu chat</h1>
    <p class="lead">Você joga as 7 perguntas da Trivia ao vivo e o chat ajuda: cada viewer vota numa resposta pelo
      link da live (sem cadastro), e você vê os palpites mais votados antes de travar a resposta do time.</p>
    <ul class="live-kinds">
      <li><b>Você controla o ritmo:</b> cada pergunta só abre quando você clicar — dá tempo de conversar com o chat.</li>
      <li><b>Sem spoiler:</b> o chat só descobre se o palpite valia quando a pergunta fecha.</li>
      <li><b>Overlay para o OBS:</b> pergunta, tempo e a barra de votos na tela da live.</li>
      <li><b>Moderação:</b> filtro de palavrão, mínimo de votos para aparecer, ocultar texto e banir.</li>
      <li>Não conta para nenhum ranking e é de graça.</li>
    </ul>
    <div data-create></div>
    <details class="stream-panel"><summary>Passo a passo: como colocar na sua live</summary>${guiaHtml([
      { tit: 'Crie a sala de live', txt: 'Dê um título (opcional) e clique em <b>Criar sala de live</b>. Você cai no painel, com o <b>link de palpite</b> e o <b>link do overlay</b>.' },
      { tit: 'Mande o link de palpite para o chat', txt: 'Cole no chat da live e, se quiser, fixe ou ponha no painel do canal. O viewer abre, escolhe um apelido e vota — sem cadastro. Neste modo o chat vota <b>pelo link</b>, então funciona em qualquer plataforma.' },
      PASSO_OBS,
      { tit: 'Abra a pergunta quando quiser', txt: 'Cada pergunta só abre quando você clicar. Veja os palpites mais votados, converse com o chat e trave a resposta do time.' },
    ])}</details>
    <div data-mine></div>
    <div class="live-join">
      <p class="live-join-tit"><b>É viewer?</b> Entre na live de alguém para votar</p>
      <p class="fine">O streamer mostra na tela um código de 6 letras e números. Digite aqui (ou use o link que ele passar no chat).</p>
      <form class="guess live-code-form" autocomplete="off" data-join>
        <label class="sr-only" for="stream-code">Código da live</label>
        <input id="stream-code" type="text" placeholder="Ex.: K7Q2MX" maxlength="8" autocapitalize="characters" autocomplete="off" spellcheck="false" />
        <button class="btn" type="submit">Entrar</button>
      </form>
    </div>
    <p class="feedback" role="status" data-fb></p>
  </section>`;
  const box = main.querySelector<HTMLElement>('[data-create]')!;
  const drawCreate = () => {
    const acc = getAccount();
    box.innerHTML = `<form class="stream-create" data-create-form autocomplete="off">
      <label for="stream-title">Título da live (opcional)</label>
      <div class="guess">
        <input id="stream-title" type="text" maxlength="${MAX_TITLE}" placeholder="Ex.: Trivia com o chat 🔥" spellcheck="false" />
        <button class="btn primary" type="submit">🎥 Criar sala de live</button>
      </div>
      <p class="fine">${acc ? `Você apresenta como <b>${esc(acc.nickname)}</b>.` : 'Precisa só de um apelido (sem cadastro nem e-mail).'} Por enquanto só com a Trivia.</p>
    </form>`;
    const form = box.querySelector<HTMLFormElement>('form')!;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = form.querySelector('input')!.value;
      const create = async () => {
        box.innerHTML = '<p class="muted">Criando a sala…</p>';
        const r = await createStreamRoom(title);
        if (!alive) return;
        if (r.ok) return location.replace(`#/stream/${r.data.code}`);
        if (r.status === 401) {
          forgetAccount();
          return withAccount(box, '', 'Criar sala de live', () => void create());
        }
        drawCreate();
        main.querySelector<HTMLElement>('[data-fb]')!.innerHTML = `<span class="bad">${esc(r.status === 0 ? 'Sem conexão com o servidor agora.' : cap(r.error) + '.')}</span>`;
      };
      withAccount(box, '', 'Criar sala de live', () => void create());
    });
  };
  drawCreate();
  const join = main.querySelector<HTMLFormElement>('[data-join]')!;
  join.addEventListener('submit', (e) => {
    e.preventDefault();
    const code = normalizeCode(join.querySelector('input')!.value);
    if (isRoomCode(code)) location.hash = `#/palpite/${code}`;
    else main.querySelector<HTMLElement>('[data-fb]')!.innerHTML = '<span class="bad">Código inválido: são 6 letras e números.</span>';
  });
  void (async () => {
    const mine = myStreams().slice(0, 5);
    if (!mine.length) return;
    const infos = await Promise.all(mine.map((m) => streamInfo(m.code)));
    if (!alive) return;
    const rows = infos.flatMap((r) =>
      r.ok
        ? [`<li><a class="live-mine" href="#/stream/${esc(r.data.code)}"><span class="live-mine-emoji" aria-hidden="true">🎥</span>
            <span class="live-mine-body"><b>${esc(r.data.title || 'Live de Trivia')}</b><span class="live-mine-kind">${esc(r.data.code)} · pergunta ${r.data.round}/${r.data.total}</span></span>
            <span class="live-mine-st">${r.data.phase === 'finished' ? 'encerrada' : `${r.data.viewers} viewers`}</span></a></li>`]
        : [],
    );
    if (rows.length) main.querySelector<HTMLElement>('[data-mine]')!.innerHTML = `<h2 class="live-mine-h">Minhas lives</h2><ul class="live-mine-list">${rows.join('')}</ul>`;
  })();
  return () => {
    alive = false;
  };
}

// ------------------------------------------------------------------ painel do host (pedaços puros)

/** Parcial completa para moderar (todos os textos, inclusive 1 voto e ocultados). */
export function moderationHtml(t: TallyMsg | null, showNames: boolean): string {
  if (!t || !t.top) return '<p class="muted">A parcial aparece aqui quando a pergunta abrir.</p>';
  if (!t.top.length) return '<p class="muted">Nenhum palpite ainda.</p>';
  return `<ul class="stream-mod">${t.top
    .map(
      (x) => `<li class="${x.hidden ? 'is-hidden' : ''}">
        <span class="stream-mod-text">${esc(x.text)} <small>${x.n}</small></span>
        <span class="stream-mod-actions">
          <button type="button" class="btn ghost small" data-${x.hidden ? 'unhide' : 'hide'}="${esc(x.text)}">${x.hidden ? 'Mostrar' : 'Ocultar'}</button>
          ${(x.who ?? [])
            .map((w) => `<button type="button" class="btn ghost small" data-ban="${esc(w.vid)}" title="Remover este viewer da sala">Banir ${esc(showNames && w.nick ? w.nick : `#${w.vid.slice(0, 4)}`)}</button>`)
            .join('')}
        </span>
      </li>`,
    )
    .join('')}</ul>`;
}

export function hostRevealHtml(r: HostRound): string {
  if (!r.closed || !r.team) return '';
  const a = r.team.answer;
  const st = r.stats;
  return `${
    a
      ? `<div class="reveal tier-bg-${tierFor(a.rarity).id}"><p class="reveal-label">Resposta do time</p><p class="reveal-answer">${esc(a.name)} ${tierBadge(a.rarity)}</p>
          <p class="reveal-pts">+${formatPoints(r.team.points)} <small>pts</small></p></div>`
      : '<div class="reveal miss"><p class="reveal-label">Sem acerto</p><p class="reveal-pts">0 <small>pts</small></p></div>'
  }${
    st
      ? `<ul class="stream-facts"><li>${st.correctVoters} de ${st.voters} votos do chat eram respostas válidas</li>${
          st.topText ? `<li>Mais votado: “${esc(st.topText)}” (${st.topVotes}) ${st.topValid ? '✓' : '✗'}</li>` : ''
        }</ul>`
      : ''
  }${answersTable(r.answers, r.team.answerId)}`;
}

// ------------------------------------------------------------------ painel do host

export function mountStreamHost(main: HTMLElement, rawCode: string): () => void {
  const code = normalizeCode(rawCode);
  if (!streamEnabled()) {
    main.innerHTML = offline();
    return () => {};
  }
  let alive = true;
  let conn: RoomSocket<StreamMessage> | null = null;
  let v: HostView | null = null;
  let tally: TallyMsg | null = null;
  let timer: number | undefined;
  let lastKey = '';
  let lastSync = 0;
  let safe = readSafe();
  let wrong: string[] = [];
  let wrongRound = -1;
  let suggest: { text: string; name: string } | null = null;
  let showSuggest = false;
  let fb = '';
  let pending = '';
  let ov: OverlayParams = { pos: 'bottom', tema: 'escuro', qr: true };

  main.innerHTML = `<section class="card live stream-host" aria-live="polite">
    <div class="live-top">
      <p class="eyebrow" data-eyebrow>Modo streamer</p>
      <span class="live-code">Live <b>${esc(code)}</b></span>
      <span class="live-code" data-viewers>👀 0</span>
      <span class="live-conn" data-conn></span>
      <label class="stream-safe"><input type="checkbox" data-safe ${safe ? 'checked' : ''}/> Modo seguro</label>
    </div>
    <div data-main><p class="muted">Abrindo a sala…</p></div>
    <details class="stream-panel" data-modpanel ${safe ? '' : 'open'}>
      <summary>Parcial completa e moderação <span class="muted">(só você vê)</span></summary>
      <div data-mod></div>
    </details>
    <div data-share></div>
  </section>`;
  const root = main.querySelector<HTMLElement>('.stream-host')!;
  const mainEl = root.querySelector<HTMLElement>('[data-main]')!;
  const connEl = root.querySelector<HTMLElement>('[data-conn]')!;
  const modEl = root.querySelector<HTMLElement>('[data-mod]')!;
  const shareEl = root.querySelector<HTMLElement>('[data-share]')!;
  const fail = (html: string) => {
    mainEl.innerHTML = `${html}<div class="hero-actions"><a class="btn primary" href="#/stream">Criar outra sala</a></div>`;
    shareEl.innerHTML = '';
  };

  if (!isRoomCode(code)) {
    fail('<h1>Código inválido</h1><p class="lead">O código da sala tem 6 letras e números.</p>');
    return () => {};
  }

  root.querySelector<HTMLInputElement>('[data-safe]')!.addEventListener('change', (e) => {
    safe = (e.target as HTMLInputElement).checked;
    writeSafe(safe);
    root.querySelector<HTMLDetailsElement>('[data-modpanel]')!.open = !safe;
    showSuggest = false;
    draw(true);
  });

  const start = async () => {
    if (!alive) return;
    let ticket = getHostTicket(code);
    if (!ticket) {
      const r = await hostTicket(code);
      if (!alive) return;
      if (!r.ok) {
        if (r.status === 401) {
          forgetAccount();
          mainEl.innerHTML = '';
          return withAccount(mainEl, '<p class="rk-title">Entre com o apelido que criou esta sala.</p>', 'Continuar', () => void start());
        }
        if (r.status === 403) return fail('<h1>Essa sala é de outra pessoa</h1><p class="lead">Só quem criou a sala pode apresentar. Quer palpitar? Abra o link de palpite.</p>');
        if (r.status === 404) return fail('<h1>Sala não encontrada</h1><p class="lead">Ela não existe ou expirou (salas paradas somem depois de algumas horas).</p>');
        mainEl.innerHTML = `<p class="muted">${esc(r.status === 0 ? 'Sem conexão com o servidor agora.' : cap(r.error) + '.')}</p><button class="btn primary" data-act="retry">Tentar de novo</button>`;
        mainEl.querySelector('[data-act="retry"]')!.addEventListener('click', () => void start());
        return;
      }
      ticket = r.data.hostTicket;
    }
    conn = connectStream(code, ticket, 'host', onMessage, onStatus, async () => {
      const r = await hostTicket(code);
      if (r.ok) return r.data.hostTicket;
      return r.status === 404 || r.status === 403 || r.status === 401 ? null : ticket;
    });
    timer = window.setInterval(tick, 200);
    drawShare();
  };
  if (getAccount()) void start();
  else withAccount(mainEl, '<p class="rk-title">Entre com o apelido que criou esta sala.</p>', 'Continuar', () => void start());

  function onStatus(s: ConnStatus, detail?: string) {
    connEl.className = `live-conn live-conn-${s}`;
    connEl.textContent = s === 'online' ? 'ao vivo' : s === 'conectando' ? 'conectando…' : s === 'reconectando' ? 'reconectando…' : detail ?? 'encerrada';
    if (s === 'encerrada') fail(`<h1>Sala encerrada</h1><p class="lead">${esc(detail ?? 'A sala não está mais disponível.')}</p>`);
  }

  function onMessage(m: StreamMessage) {
    if (m.t === 'state' && m.role === 'host') {
      const prev = v;
      v = m;
      if (prev?.rounds.length !== m.rounds.length || prev?.matchNo !== m.matchNo) tally = null;
      showViewers(m.viewers);
      draw(false);
      drawMod();
    } else if (m.t === 'tally') {
      tally = m;
      showViewers(m.viewers);
      drawMod();
      const box = mainEl.querySelector<HTMLElement>('[data-tally]');
      if (box) box.innerHTML = tallyBarsHtml(publicPart(m), { clickable: true });
    } else if (m.t === 'count') showViewers(m.viewers);
    else if (m.t === 'reply') {
      if (m.kind === 'miss') {
        wrong = [...wrong, m.text ?? pending];
        fb = `<span class="bad">“${esc(m.text ?? pending)}” não vale. Tente outra!</span>`;
        suggest = null;
      } else if (m.kind === 'suggest') {
        wrong = [...wrong, m.text ?? pending];
        suggest = { text: m.text ?? pending, name: m.name ?? '' };
        showSuggest = !safe;
        fb = '';
      } else {
        fb = '';
        suggest = null;
      }
      drawFeedback();
    } else if (m.t === 'error') {
      fb = `<span class="bad">${esc(cap(m.error))}.</span>`;
      drawFeedback();
    }
  }

  /** O que entra nas barras principais (o mesmo critério do público: sem ocultos e com o mínimo de votos). */
  function publicPart(t: TallyMsg): TallyMsg {
    const min = v?.options.minVotes ?? 2;
    return { ...t, top: (t.top ?? []).filter((x) => !x.hidden && x.n >= min).slice(0, 5) };
  }

  function showViewers(n: number) {
    root.querySelector<HTMLElement>('[data-viewers]')!.textContent = `👀 ${n}`;
  }

  const send = (msg: Record<string, unknown>) => {
    if (!conn || conn.send(msg) === null) {
      fb = '<span class="bad">Sem conexão — reconectando…</span>';
      drawFeedback();
      return false;
    }
    return true;
  };

  function draw(force: boolean) {
    if (!v) return;
    root.querySelector('[data-eyebrow]')!.textContent = `Modo streamer${v.title ? ` · ${v.title}` : ''}${v.matchNo > 1 ? ` · partida ${v.matchNo}` : ''}`;
    const cur = v.rounds[v.rounds.length - 1];
    if (cur && wrongRound !== cur.n) {
      wrongRound = cur.n;
      wrong = [];
      suggest = null;
      fb = '';
    }
    const key = `${v.phase}|${v.matchNo}|${v.rounds.length}|${cur?.closed}|${cur?.team?.usedHint}|${cur?.team?.done}|${JSON.stringify(v.options)}|${safe}`;
    if (!force && key === lastKey) return;
    lastKey = key;
    const keep = mainEl.querySelector<HTMLInputElement>('input[data-keep]');
    const kept = keep ? { id: keep.dataset.keep, value: keep.value, focused: document.activeElement === keep } : null;
    mainEl.innerHTML = mainHtml();
    const again = kept && mainEl.querySelector<HTMLInputElement>(`input[data-keep="${kept.id}"]`);
    if (again && kept) {
      again.value = kept.value;
      if (kept.focused) again.focus({ preventScroll: true });
    }
    wireMain();
    drawFeedback();
    tick();
  }

  function optionsHtml(): string {
    const o = v!.options;
    return `<fieldset class="stream-options"><legend>Opções</legend>
      <label><input type="checkbox" data-opt="publicTally" ${o.publicTally ? 'checked' : ''}/> Parcial para todos (senão, só para quem já votou)</label>
      <label><input type="checkbox" data-opt="showNames" ${o.showNames ? 'checked' : ''}/> Mostrar apelidos dos viewers</label>
      <label>Mínimo de votos para um texto aparecer <select data-opt="minVotes">${[2, 3, 5, 10]
        .map((n) => `<option value="${n}" ${o.minVotes === n ? 'selected' : ''}>${n}</option>`)
        .join('')}</select></label>
    </fieldset>`;
  }

  function mainHtml(): string {
    const s = v!;
    const cur = s.rounds[s.rounds.length - 1];
    const head = cur?.prompt
      ? `<div class="game-head"><span class="game-step">Pergunta <b>${cur.n + 1}</b>/${s.total}</span>
          <span class="game-cat">${esc(cur.prompt.categoryEmoji)} ${esc(cur.prompt.categoryName)}</span>
          <span class="game-score">${formatPoints(s.score)} pts</span></div>`
      : '';
    switch (s.phase) {
      case 'lobby':
        return `<div class="live-wait"><h1>${s.matchNo > 1 ? 'Nova partida' : 'Tudo pronto?'}</h1>
          <p class="lead">Mande o link de palpite no chat e adicione o overlay no OBS (abaixo). Cada pergunta só abre quando você clicar.</p>
          <button class="btn primary big" data-act="open">Abrir a primeira pergunta</button>
          ${optionsHtml()}</div>`;
      case 'countdown':
        return `<div class="live-countdown"><p class="reveal-label">Pergunta ${s.rounds.length}/${s.total} em</p><p class="live-cd" data-cd>3</p></div>`;
      case 'open': {
        if (!cur?.prompt || !cur.team) return '<p class="muted">Carregando…</p>';
        const done = cur.team.done;
        return `${head}${timerRowHtml()}
          <h1 class="question">${esc(cur.prompt.question)}</h1>
          <p class="meta">${cur.prompt.answerCount} respostas válidas</p>
          <div class="hint-box" ${cur.team.usedHint ? '' : 'hidden'}><b>💡 Dica:</b> ${esc(cur.prompt.hint)}</div>
          <h2 class="stream-h">Palpites do chat</h2>
          <div data-tally>${tallyBarsHtml(tally ? publicPart(tally) : null, { clickable: true })}</div>
          <p class="fine">Clique num palpite para trazer para a resposta. Só você trava — a maioria não trava sozinha.</p>
          ${
            done
              ? '<p class="muted">Resposta travada.</p>'
              : `<form class="guess" autocomplete="off" data-answer>
              <label class="sr-only" for="stream-answer">Resposta do time</label>
              <input id="stream-answer" data-keep="a${cur.n}" type="text" placeholder="Resposta do time…" autocomplete="off"
                autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="send" maxlength="${MAX_VOTE}" />
              <button class="btn primary" type="submit">Travar</button>
            </form>
            <div class="feedback" role="status" aria-live="polite" data-fb></div>
            <ul class="guesses" aria-label="Tentativas erradas" data-wrong></ul>
            <div class="actions">
              <button class="btn ghost" type="button" data-act="hint" ${cur.team.usedHint ? 'disabled' : ''}>💡 Dica (−${HINT_PCT}%)</button>
              <button class="btn ghost" type="button" data-act="pass">Passar</button>
            </div>`
          }`;
      }
      case 'reveal':
        return `${head}<h1 class="question small">${esc(cur?.prompt?.question ?? '')}</h1>${cur ? hostRevealHtml(cur) : ''}
          <div class="hero-actions">
            <button class="btn primary big" data-act="open">Abrir a pergunta ${s.rounds.length + 1}/${s.total}</button>
            <button class="btn ghost" data-act="end">Encerrar partida</button>
          </div>${optionsHtml()}`;
      case 'finished':
        return `<div class="live-result"><h1>Fim da partida! 🎉</h1>${summaryHtml(s.summary, s.total)}
          <div class="hero-actions"><button class="btn primary" data-act="rematch">Jogar de novo (mesmos links)</button><a class="btn" href="#/stream">Sair</a></div></div>
          ${cur?.closed ? `<h2 class="stream-h">Última pergunta</h2><p class="question small">${esc(cur.prompt?.question ?? '')}</p>${hostRevealHtml(cur)}` : ''}`;
    }
  }

  function drawFeedback() {
    const el = mainEl.querySelector<HTMLElement>('[data-fb]');
    if (el) {
      let html = fb;
      if (suggest) {
        html = showSuggest
          ? `<span class="maybe">Você quis dizer <button type="button" class="link-btn" data-suggest="${esc(suggest.text)}">${esc(suggest.name)}</button>?</span>`
          : `<span class="maybe">Tem uma resposta parecida com “${esc(suggest.text)}”. <button type="button" class="link-btn" data-show-suggest>Ver sugestão (fora da live)</button></span>`;
      }
      el.innerHTML = html;
      el.querySelector('[data-show-suggest]')?.addEventListener('click', () => {
        showSuggest = true;
        drawFeedback();
      });
      el.querySelector<HTMLElement>('[data-suggest]')?.addEventListener('click', (e) => {
        send({ t: 'answer', text: (e.currentTarget as HTMLElement).dataset.suggest ?? '', confirm: true });
      });
    }
    const w = mainEl.querySelector<HTMLElement>('[data-wrong]');
    if (w) w.innerHTML = wrong.map((x) => `<li>${esc(x)}</li>`).join('');
  }

  function drawMod() {
    if (!v) return;
    modEl.innerHTML = `${moderationHtml(v.phase === 'open' ? tally : null, v.options.showNames)}
      <p class="fine">${v.banned ? `${v.banned} ${v.banned === 1 ? 'viewer banido' : 'viewers banidos'} · ` : ''}Pico de ${v.viewersPeak} viewers nesta partida.</p>`;
  }
  modEl.addEventListener('click', async (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!b) return;
    if (b.dataset.hide !== undefined) send({ t: 'hide', text: b.dataset.hide });
    else if (b.dataset.unhide !== undefined) send({ t: 'unhide', text: b.dataset.unhide });
    else if (b.dataset.ban) {
      const vid = b.dataset.ban;
      if (await confirmar('Remover este viewer da sala? Ele perde o voto e não volta com o mesmo ingresso.', { ok: 'Remover', perigo: true })) send({ t: 'ban', vid });
    }
  });

  function wireMain() {
    mainEl.querySelectorAll<HTMLElement>('[data-act]').forEach((b) =>
      b.addEventListener('click', async () => {
        const act = b.dataset.act!;
        if (act === 'end' && !(await confirmar('Encerrar a partida agora? O resumo da live aparece para todos.', { ok: 'Encerrar', perigo: true }))) return;
        if (act === 'pass' && !(await confirmar('Passar esta pergunta? O time fica com 0 pontos nela.', { ok: 'Passar' }))) return;
        send({ t: act });
      }),
    );
    mainEl.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-opt]').forEach((el) =>
      el.addEventListener('change', () => {
        const k = el.dataset.opt!;
        send({ t: 'options', [k]: el instanceof HTMLInputElement && el.type === 'checkbox' ? el.checked : Number(el.value) });
      }),
    );
    const form = mainEl.querySelector<HTMLFormElement>('form[data-answer]');
    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = form.querySelector('input')!;
      const text = input.value.trim();
      if (!text) return;
      if (wrong.some((w) => w.toLowerCase() === text.toLowerCase())) {
        fb = `<span class="bad">O time já tentou “${esc(text)}”.</span>`;
        return drawFeedback();
      }
      pending = text;
      if (send({ t: 'answer', text })) input.value = '';
    });
    mainEl.querySelector('[data-tally]')?.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-pick]');
      const input = mainEl.querySelector<HTMLInputElement>('#stream-answer');
      if (b && input) {
        input.value = b.dataset.pick ?? '';
        input.focus();
      }
    });
  }

  function drawShare() {
    const link = palpiteUrl(code);
    const ovLink = overlayUrl(code, ov);
    shareEl.innerHTML = `<details class="stream-panel" open>
      <summary>Links da live</summary>
      <h3 class="stream-h">Link de palpite (para o chat e o painel da Twitch)</h3>
      <pre class="share-text" aria-label="Convite para o chat">${esc(palpiteInviteText(getAccount()?.nickname ?? '', link))}</pre>
      <button class="btn small" type="button" data-act-share>Copiar mensagem</button>
      ${copyLinkRow(link, 'Link de palpite')}
      <h3 class="stream-h">Overlay do OBS</h3>
      <p class="fine">No OBS: <b>Fontes → + → Navegador</b>, cole o link abaixo, largura <b>1920</b> e altura <b>1080</b>. O fundo é transparente.</p>
      <div class="stream-ov-opts">
        <label>Posição <select data-ov="pos"><option value="bottom" ${ov.pos === 'bottom' ? 'selected' : ''}>embaixo</option><option value="top" ${ov.pos === 'top' ? 'selected' : ''}>em cima</option></select></label>
        <label>Tema <select data-ov="tema"><option value="escuro" ${ov.tema === 'escuro' ? 'selected' : ''}>escuro</option><option value="claro" ${ov.tema === 'claro' ? 'selected' : ''}>claro</option></select></label>
        <label><input type="checkbox" data-ov="qr" ${ov.qr ? 'checked' : ''}/> QR code</label>
      </div>
      ${copyLinkRow(ovLink, 'Link do overlay')}
      <p class="fine" role="status" data-share-status>Os links levam só o código da sala — nenhum ingresso ou senha.</p>
    </details>`;
    const status = shareEl.querySelector<HTMLElement>('[data-share-status]');
    wireCopyLink(shareEl, status);
    shareEl.querySelector('[data-act-share]')!.addEventListener('click', () => void shareOrCopy(palpiteInviteText(getAccount()?.nickname ?? '', link), status!));
    shareEl.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-ov]').forEach((el) =>
      el.addEventListener('change', () => {
        const k = el.dataset.ov as keyof OverlayParams;
        ov = { ...ov, [k]: el instanceof HTMLInputElement ? el.checked : el.value } as OverlayParams;
        drawShare();
      }),
    );
  }

  function tick() {
    if (!v || !conn) return;
    const now = conn.serverNow();
    tickTimer(mainEl, v, now);
    const late = (v.phase === 'countdown' && v.countdownUntil && now > v.countdownUntil + 1500) || (v.phase === 'open' && v.roundEnd && now > v.roundEnd + 3000);
    if (late && Date.now() - lastSync > 1000) {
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
