import {
  HINT_MULTIPLIER,
  MISS_EMOJI,
  SECONDS_PER_PROMPT,
  formatPoints,
  formatRarity,
  scoreAnswer,
  tierFor,
} from '../game/scoring';
import {
  recordGame,
  saveStore,
  type GameRecord,
  type InProgress,
  type Mode,
  type PromptResult,
  type Store,
} from '../game/storage';
import { answersTable, esc, loadingHtml, reportLink, showFailure, tierBadge, zonesLegend } from './html';
import { queueResult } from '../online/api';
import { triviaPayload } from '../online/payload';
import {
  cachedAnswers,
  triviaAnswer,
  triviaDailyRound,
  triviaPrompts,
  triviaReveal,
  type PublicAnswer,
  type PublicPrompt,
} from '../online/play';

/**
 * De onde vêm as perguntas: a diária de uma data (uma rodada por vez, pedida ao
 * servidor só quando vai ser jogada) ou uma lista de ids já sorteada (ilimitado,
 * categoria, desafio por link).
 */
export type GameSource = { kind: 'daily'; date: string; total: number } | { kind: 'ids'; ids: string[] };

export interface GameOptions {
  mode: Mode;
  key: string;
  title: string;
  subtitle?: string;
  source: GameSource;
  onFinish: (rec: GameRecord) => void;
}

const HINT_PCT = Math.round((1 - HINT_MULTIPLIER) * 100);

/**
 * Monta e controla uma partida. O estado é salvo em `store.inProgress`
 * a cada mudança, então dá para recarregar a página sem perder o progresso
 * (o cronômetro continua correndo pelo horário-limite salvo).
 *
 * O gabarito NÃO está no site: cada palpite vai para o servidor, que responde
 * "não vale", "você quis dizer…?" ou "aceito" (com a lista completa). Se a rodada
 * acaba sem acerto (desistiu ou tempo), o site pede a lista ao servidor.
 * Retorna uma função de limpeza (para timers).
 */
export function mountGame(root: HTMLElement, store: Store, opts: GameOptions): () => void {
  const gameId = `${opts.mode}:${opts.key}`;
  const src = opts.source;
  let ip: InProgress;
  if (store.inProgress && store.inProgress.gameId === gameId) {
    ip = store.inProgress;
  } else {
    ip = {
      gameId,
      mode: opts.mode,
      key: opts.key,
      promptIds: src.kind === 'ids' ? [...src.ids] : [],
      total: src.kind === 'ids' ? src.ids.length : src.total,
      results: [],
      deadline: null,
      usedHint: false,
      wrongGuesses: 0,
      guesses: [],
    };
    store.inProgress = ip;
    saveStore(store);
  }
  const total = ip.total ?? ip.promptIds.length;
  ip.prompts ??= {};
  let timer: number | undefined;
  let disposed = false;
  /** Palpite esperando a resposta do servidor (o tempo não estoura enquanto isso). */
  let pending: { sentAt: number } | null = null;
  /** Muda a cada tela desenhada: respostas do servidor que chegam atrasadas não redesenham a tela errada. */
  let screen = 0;

  const persist = () => saveStore(store);
  const stopTimer = () => {
    if (timer !== undefined) window.clearInterval(timer);
    timer = undefined;
  };

  const promptAt = (i: number): PublicPrompt | undefined => {
    const id = ip.promptIds[i];
    return id ? ip.prompts![id] : undefined;
  };
  const current = () => promptAt(ip.results.length)!;
  const scoreSoFar = () => ip.results.reduce((s, r) => s + r.points, 0);

  /** Garante a pergunta `i` carregada (do servidor, se preciso). Falhou: mostra a tela de erro e devolve false. */
  async function ensure(i: number, retry: () => void): Promise<boolean> {
    if (promptAt(i)) return true;
    root.innerHTML = loadingHtml('Carregando a pergunta…');
    if (src.kind === 'daily') {
      const r = await triviaDailyRound(src.date, i);
      if (disposed) return false;
      if (!r.ok) return void showFailure(root, r, retry), false;
      ip.promptIds[i] = r.data.prompt.id;
      ip.prompts![r.data.prompt.id] = r.data.prompt;
    } else {
      const r = await triviaPrompts(ip.promptIds);
      if (disposed) return false;
      if (!r.ok) return void showFailure(root, r, retry), false;
      for (const p of r.data.prompts) ip.prompts![p.id] = p;
    }
    persist();
    return true;
  }

  function dots(): string {
    return `<ol class="dots" aria-label="Progresso">${Array.from({ length: total }, (_, i) => {
      const r = ip.results[i];
      let cls = 'dot';
      let label = `Round ${i + 1}: ainda não jogado`;
      if (r) {
        if (r.answerId && r.rarity !== null) {
          const t = tierFor(r.rarity);
          cls += ` tier-dot-${t.id}`;
          label = `Round ${i + 1}: ${t.name}, ${r.points} pontos`;
        } else {
          cls += ' miss';
          label = `Round ${i + 1}: sem acerto`;
        }
      } else if (i === ip.results.length) cls += ' now';
      return `<li class="${cls}" title="${esc(label)}"><span class="sr-only">${esc(label)}</span></li>`;
    }).join('')}</ol>`;
  }

  function head(revealed = false): string {
    const idx = revealed ? ip.results.length : Math.min(ip.results.length + 1, total);
    const p = promptAt(idx - 1)!;
    return `<div class="game-head">
      <span class="game-step">Round <b>${idx}</b>/${total}</span>
      <span class="game-cat">${esc(p.categoryEmoji)} ${esc(p.categoryName)}</span>
      <span class="game-score" aria-label="Pontuação">${formatPoints(scoreSoFar())} pts</span>
    </div>${dots()}`;
  }

  function finishPrompt(
    answer: PublicAnswer | null,
    reason: 'tempo' | 'desistiu' | null = null,
    input: string | null = null,
    at: number = Date.now(),
  ) {
    stopTimer();
    pending = null;
    const p = current();
    const res: PromptResult = {
      promptId: p.id,
      answerId: answer?.id ?? null,
      answerName: answer?.name ?? null,
      rarity: answer?.rarity ?? null,
      points: answer ? scoreAnswer(answer.rarity, ip.usedHint) : 0,
      usedHint: ip.usedHint,
      wrongGuesses: ip.wrongGuesses,
      guesses: [...ip.guesses],
      // Para o ranking: o texto cru e os tempos (o servidor confere e pontua por conta própria).
      input: answer ? input : null,
      ...(ip.deadline !== null ? { startedAt: ip.deadline - SECONDS_PER_PROMPT * 1000, answeredAt: Math.min(at, ip.deadline) } : {}),
    };
    ip.results.push(res);
    ip.deadline = null;
    ip.usedHint = false;
    ip.wrongGuesses = 0;
    ip.guesses = [];
    persist();
    void renderRevealed(res, reason);
  }

  function startPrompt() {
    screen++;
    void ensure(ip.results.length, startPrompt).then((ok) => {
      if (!ok || disposed) return;
      ip.deadline = Date.now() + SECONDS_PER_PROMPT * 1000;
      persist();
      renderAnswering();
    });
  }

  function finishGame() {
    stopTimer();
    const rec: GameRecord = {
      mode: ip.mode,
      key: ip.key,
      promptIds: ip.promptIds,
      results: ip.results,
      score: scoreSoFar(),
      finishedAt: Date.now(),
    };
    recordGame(store, rec);
    if (ip.mode === 'ilimitado' || ip.mode === 'categoria') {
      store.recent = [...ip.promptIds, ...store.recent.filter((id) => !ip.promptIds.includes(id))].slice(0, 80);
    }
    store.inProgress = null;
    persist();
    // Diária de hoje (inclusive via desafio 1x1 da diária): vai para a fila do ranking global.
    if (rec.mode === 'diaria') {
      const payload = triviaPayload(rec);
      if (payload) queueResult(rec.key, payload);
    }
    opts.onFinish(rec);
  }

  function renderReady() {
    screen++;
    const first = ip.results.length === 0;
    const cur = promptAt(ip.results.length);
    const body = first
      ? `<div class="ready-facts">
          <div class="fact"><b>${total}</b><span>rounds</span></div>
          <div class="fact"><b>${SECONDS_PER_PROMPT}s</b><span>por round</span></div>
          <div class="fact"><b>${formatPoints(total * 1000)}</b><span>pontos máx.</span></div>
        </div>
        <p class="lead">Digite qualquer resposta válida — quanto <b>mais rara</b>, mais pontos. Errou? Tente de novo
          até o tempo acabar.</p>
        ${zonesLegend(true)}`
      : `<div class="resume-card">
          <p class="resume-big">Round <b>${ip.results.length + 1}</b> <span>de ${total}</span></p>
          <p class="resume-meta">${cur ? `<span class="chip-cat">${esc(cur.categoryEmoji)} ${esc(cur.categoryName)}</span>` : ''}
            <span class="resume-score">${formatPoints(scoreSoFar())} pts até agora</span></p>
          ${dots()}
        </div>
        <p class="lead">Sua partida ficou salva. O cronômetro do próximo round começa quando você continuar.</p>`;
    root.innerHTML = `<section class="card game ready">
      <p class="pill"><span class="pill-dot" aria-hidden="true"></span>${esc(opts.subtitle ?? '')}</p>
      <h1 class="ready-title">${esc(opts.title)}</h1>
      ${body}
      <button class="btn primary big" data-act="start" autofocus>${first ? 'Começar partida' : 'Continuar'} <span aria-hidden="true">→</span></button>
      <p class="fine">Os jogos precisam de internet: cada pergunta vem do servidor na hora, sem o gabarito.</p>
    </section>`;
    const btn = root.querySelector<HTMLButtonElement>('[data-act="start"]')!;
    btn.addEventListener('click', startPrompt);
    btn.focus();
  }

  function renderAnswering() {
    screen++;
    const p = current();
    const roundNo = ip.results.length;
    root.innerHTML = `<section class="card game">
      ${head()}
      <div class="timer-row">
        <div class="timer" aria-hidden="true"><div class="timer-bar"></div></div>
        <p class="timer-num"><span class="sr-only">Tempo restante: </span><span data-sec>${SECONDS_PER_PROMPT}</span>s</p>
      </div>
      <h1 class="question">${esc(p.question)}</h1>
      <p class="meta">${p.answerCount} respostas válidas · raridade pela galera</p>
      <form class="guess" autocomplete="off">
        <label class="sr-only" for="guess">Sua resposta</label>
        <input id="guess" name="guess" type="text" placeholder="Digite sua resposta…" autocomplete="off"
          autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="send" maxlength="60" />
        <button class="btn primary" type="submit">Enviar</button>
      </form>
      <div class="feedback" role="status" aria-live="polite"></div>
      <ul class="guesses" aria-label="Tentativas erradas"></ul>
      <div class="hint-box" ${ip.usedHint ? '' : 'hidden'}><b>💡 Dica:</b> ${esc(p.hint)}</div>
      <div class="actions">
        <button class="btn ghost" type="button" data-act="hint" ${ip.usedHint ? 'disabled' : ''}>💡 Dica (−${HINT_PCT}%)</button>
        <button class="btn ghost" type="button" data-act="giveup">Desistir</button>
      </div>
      <div class="giveup-confirm" role="alertdialog" aria-labelledby="giveup-title" aria-describedby="giveup-desc" hidden>
        <p class="giveup-title" id="giveup-title">Desistir deste round?</p>
        <p class="giveup-desc" id="giveup-desc">Você fica com <b>0 pontos</b> nele e vê as respostas. O tempo continua correndo.</p>
        <div class="giveup-actions">
          <button class="btn danger" type="button" data-act="giveup-yes">Sim, desistir</button>
          <button class="btn" type="button" data-act="giveup-no">Continuar jogando</button>
        </div>
      </div>
    </section>`;

    const input = root.querySelector<HTMLInputElement>('#guess')!;
    const form = root.querySelector<HTMLFormElement>('form.guess')!;
    const feedback = root.querySelector<HTMLElement>('.feedback')!;
    const guessesEl = root.querySelector<HTMLUListElement>('.guesses')!;
    const bar = root.querySelector<HTMLElement>('.timer-bar')!;
    const secEl = root.querySelector<HTMLElement>('[data-sec]')!;
    const timerWrap = root.querySelector<HTMLElement>('.timer-row')!;
    const submitBtn = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    /** A rodada ainda é esta (a resposta do servidor pode chegar depois do fim). */
    const stillHere = () => !disposed && ip.results.length === roundNo && ip.deadline !== null;

    const drawGuesses = () => {
      guessesEl.innerHTML = ip.guesses.map((g) => `<li>${esc(g)}</li>`).join('');
    };
    drawGuesses();

    const tick = () => {
      const left = Math.max(0, (ip.deadline ?? 0) - Date.now());
      const frac = left / (SECONDS_PER_PROMPT * 1000);
      bar.style.transform = `scaleX(${frac})`;
      const secs = Math.ceil(left / 1000);
      if (secEl.textContent !== String(secs)) secEl.textContent = String(secs);
      timerWrap.classList.toggle('low', secs <= 5);
      // Palpite enviado antes do fim: espera o servidor responder.
      if (left <= 0 && !pending) finishPrompt(null, 'tempo');
    };
    tick();
    timer = window.setInterval(tick, 100);

    const shake = () => {
      form.classList.remove('shake');
      void form.offsetWidth;
      form.classList.add('shake');
    };

    async function check(value: string, confirm: boolean) {
      if (pending) return;
      const sentAt = Date.now();
      pending = { sentAt };
      submitBtn.disabled = true;
      const r = await triviaAnswer(p.id, value, confirm);
      if (!stillHere()) return;
      pending = null;
      submitBtn.disabled = false;
      if (!r.ok) {
        feedback.innerHTML = `<span class="bad">${
          r.offline ? 'Sem conexão com o servidor — confira a internet e envie de novo.' : esc(r.error)
        }</span>`;
        input.value = value;
        if (Date.now() >= (ip.deadline ?? 0)) finishPrompt(null, 'tempo');
        return;
      }
      const res = r.data;
      if (res.kind === 'match') {
        if (res.answers) rememberLocal(p.id, res.answers);
        finishPrompt(res.answer, null, value, sentAt);
        return;
      }
      if (Date.now() >= (ip.deadline ?? 0)) return finishPrompt(null, 'tempo');
      ip.guesses.push(value);
      ip.wrongGuesses++;
      persist();
      drawGuesses();
      if (res.kind === 'suggest') {
        feedback.innerHTML = `<span class="maybe">Você quis dizer
          <button type="button" class="link-btn" data-suggest>${esc(res.name)}</button>?</span>`;
        feedback.querySelector<HTMLButtonElement>('[data-suggest]')!.addEventListener('click', () => void check(value, true));
      } else {
        feedback.innerHTML = `<span class="bad">“${esc(value)}” não vale aqui. Tente outra!</span>`;
      }
      shake();
      input.focus();
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const value = input.value.trim();
      if (!value || pending) return;
      if (ip.guesses.some((g) => g.toLowerCase() === value.toLowerCase())) {
        feedback.innerHTML = `<span class="bad">Você já tentou “${esc(value)}”.</span>`;
        input.value = '';
        shake();
        return;
      }
      input.value = '';
      void check(value, false);
    });

    root.querySelector('[data-act="hint"]')!.addEventListener('click', (e) => {
      ip.usedHint = true;
      persist();
      (e.currentTarget as HTMLButtonElement).disabled = true;
      root.querySelector<HTMLElement>('.hint-box')!.hidden = false;
      input.focus();
    });
    const actions = root.querySelector<HTMLElement>('.actions')!;
    const confirmBox = root.querySelector<HTMLElement>('.giveup-confirm')!;
    const closeConfirm = () => {
      confirmBox.hidden = true;
      actions.hidden = false;
      input.focus();
    };
    root.querySelector('[data-act="giveup"]')!.addEventListener('click', () => {
      actions.hidden = true;
      confirmBox.hidden = false;
      root.querySelector<HTMLButtonElement>('[data-act="giveup-no"]')!.focus();
    });
    root.querySelector('[data-act="giveup-yes"]')!.addEventListener('click', () => finishPrompt(null, 'desistiu'));
    root.querySelector('[data-act="giveup-no"]')!.addEventListener('click', closeConfirm);
    confirmBox.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeConfirm();
    });
    input.focus();
  }

  /** Gabaritos que chegaram junto com o acerto ficam à mão (o cache do navegador já guardou). */
  const local = new Map<string, PublicAnswer[]>();
  const rememberLocal = (id: string, a: PublicAnswer[]) => local.set(id, a);

  async function renderRevealed(res: PromptResult, reason: 'tempo' | 'desistiu' | null) {
    const p = promptAt(ip.results.length - 1)!;
    const last = ip.results.length === total;
    let box: string;
    if (res.answerId && res.rarity !== null) {
      const t = tierFor(res.rarity);
      box = `<div class="reveal tier-bg-${t.id}">
        <p class="reveal-label">Resposta aceita</p>
        <p class="reveal-answer">${esc(res.answerName ?? '')} ${tierBadge(res.rarity)}</p>
        <p class="reveal-why">Cerca de <b>${formatRarity(res.rarity)}</b> dos jogadores dariam essa resposta →
          zona <b>${t.name}</b>.${res.usedHint ? ` Dica usada (−${HINT_PCT}%).` : ''}</p>
        <p class="reveal-pts">+${formatPoints(res.points)} <small>pts</small></p>
      </div>`;
    } else {
      box = `<div class="reveal miss">
        <p class="reveal-label">${reason === 'desistiu' ? 'Você desistiu' : '⏱ Tempo esgotado'}</p>
        <p class="reveal-pts">0 <small>pts</small></p>
        <p class="reveal-why">Veja abaixo o que valia — e quanto.</p>
      </div>`;
    }
    const draw = (answers: PublicAnswer[] | null | undefined, loading = false) => {
      if (disposed) return;
      root.innerHTML = `<section class="card game">
        ${head(true)}
        <h1 class="question small">${esc(p.question)}</h1>
        ${box}
        ${loading ? '<p class="fine muted">Carregando as respostas…</p>' : answersTable(answers, res.answerId, true)}
        ${reportLink(p, res.guesses ?? [])}
        <button class="btn primary big" data-act="next">${last ? 'Ver resultado' : 'Próximo round'} ▶</button>
      </section>`;
      const next = root.querySelector<HTMLButtonElement>('[data-act="next"]')!;
      next.addEventListener('click', () => {
        if (last) finishGame();
        else startPrompt();
      });
      next.focus();
    };
    const mine = ++screen;
    const known = local.get(p.id) ?? cachedAnswers(p.id);
    if (known) return draw(known);
    draw(null, true);
    // A rodada já acabou (resultado salvo): agora o servidor pode mostrar o gabarito.
    const r = await triviaReveal([p.id], !res.answerId && reason !== null);
    if (disposed || screen !== mine) return;
    draw(r.ok ? r.data[p.id] : null);
  }

  // Estado inicial (pode ser uma retomada após recarregar a página).
  const boot = () => {
    if (ip.results.length >= total) return finishGame();
    void ensure(ip.results.length, boot).then((ok) => {
      if (!ok || disposed) return;
      if (ip.deadline !== null) {
        if (Date.now() >= ip.deadline) finishPrompt(null, 'tempo');
        else renderAnswering();
      } else renderReady();
    });
  };
  boot();

  return () => {
    disposed = true;
    stopTimer();
  };
}

/** Quadradinhos de resultado (sem spoiler). */
export function squares(rec: Pick<GameRecord, 'results'>): string {
  return rec.results
    .map((r) => (r.answerId && r.rarity !== null ? tierFor(r.rarity).emoji : MISS_EMOJI))
    .join('');
}
