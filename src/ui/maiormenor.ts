import { fimDoDiaHtml } from './fim-dia';
import { MIN_ROUNDS_MM } from '../data/maiormenor';
import { dailyNumber, formatDateBR, msUntilNextDaily } from '../game/daily';
import { RODADAS_DIARIA, computeMMStats, gradeMM, type MMAndamento, type Palpite } from '../game/maiormenor';
import { shareMMText } from '../game/share';
import { saveStore, type Store } from '../game/storage';
import { esc, loadingHtml, shareOrCopy, showFailure, avisoTemporadaHtml } from './html';
import { anotarAcerto, isSeed, mmState, newSeed, type GameRef, type MMState as View } from '../online/play';
import { mountRankingPanel } from './ranking';

type Cartao = { nome: string; time: string; texto?: string };

export interface MaiorMenorOptions {
  mode: 'diaria' | 'livre';
  /** Data de hoje em America/Sao_Paulo (AAAA-MM-DD). */
  today: string;
}

/** Tempo mostrando o valor revelado antes de passar para a próxima comparação. */
const PAUSA_MS = 1100;

/**
 * Monta o modo "Maior ou menor" (diário ou livre). A sequência fica no servidor: o site
 * recebe só o que já foi revelado e o próximo nome (sem o valor), manda cada palpite e
 * recebe o valor de volta. Os palpites ficam em `store.maiorMenor`, então recarregar a
 * página não perde a partida. Retorna uma função de limpeza (timers e atalhos de teclado).
 */
export function mountMaiorMenor(root: HTMLElement, store: Store, opts: MaiorMenorOptions): () => void {
  const { mode, today } = opts;
  const mm = store.maiorMenor;
  let timer: number | undefined;
  let pausa: number | undefined;
  let disposed = false;
  /** Palpite enviado / valor sendo revelado (trava novos cliques). */
  let revelando = false;
  let jogo: MMAndamento | null = null;
  let view: View | null = null;

  const limparTimers = () => {
    if (timer !== undefined) window.clearInterval(timer);
    if (pausa !== undefined) window.clearTimeout(pausa);
    timer = pausa = undefined;
  };
  const persist = () => saveStore(store);

  function partida(): MMAndamento | null {
    if (mode === 'diaria') {
      const feito = mm.dailies[today];
      if (feito) {
        anotarAcerto('maiormenor', today, feito.palpites); // jogada antes de entrar na conta: vale ao reabrir
        return feito;
      }
      if (!mm.daily || mm.daily.key !== today) {
        mm.daily = { key: today, temaId: '', palpites: [] };
        persist();
      }
      return mm.daily;
    }
    return mm.livre && isSeed(mm.livre.key, 'mm') ? mm.livre : null;
  }

  const refOf = (j: MMAndamento): GameRef => (mode === 'diaria' ? { date: today } : { seed: j.key });

  async function novaLivre() {
    root.innerHTML = loadingHtml('Sorteando uma sequência…');
    const r = await newSeed('mm');
    if (disposed) return;
    if (!r.ok) return showFailure(root, r, () => void novaLivre());
    mm.livre = { key: r.data, temaId: '', palpites: [] };
    persist();
    await carregar();
  }

  async function carregar() {
    jogo = partida();
    if (!jogo) return novaLivre();
    root.innerHTML = loadingHtml();
    const r = await mmState(refOf(jogo), jogo.palpites);
    if (disposed) return;
    if (!r.ok) {
      if (r.status === 400 && mode === 'livre') return novaLivre();
      // Diária de hoje salva num formato que o servidor não aceita mais: recomeça a de hoje.
      if (r.status === 400 && mode === 'diaria' && !mm.dailies[today]) {
        mm.daily = { key: today, temaId: '', palpites: [] };
        persist();
        return carregar();
      }
      return showFailure(root, r, () => void carregar());
    }
    view = r.data;
    registrarFim(jogo, view);
    render();
  }

  function registrarFim(j: MMAndamento, v: View) {
    j.temaId = v.temaId;
    if (!v.done) return persist();
    if (mode === 'diaria') {
      if (!mm.dailies[today]) {
        mm.dailies[today] = { key: today, temaId: v.temaId, palpites: [...j.palpites], score: v.certos, finishedAt: Date.now() };
        anotarAcerto('maiormenor', today, j.palpites);
        mm.daily = null;
      }
    } else if (!(j as MMAndamento & { fim?: boolean }).fim) {
      (j as MMAndamento & { fim?: boolean }).fim = true;
      mm.livrePlayed++;
      mm.livreBest = Math.max(mm.livreBest, v.certos);
    }
    persist();
  }

  function cartao(item: Cartao, v: View, opts2: { estado?: 'certo' | 'errado'; rotulo: string }): string {
    const mostra = item.texto !== undefined;
    return `<div class="mm-card${opts2.estado ? ` mm-${opts2.estado}` : ''}">
      <span class="mm-rotulo">${esc(opts2.rotulo)}</span>
      <span class="mm-nome">${esc(item.nome)}</span>
      <span class="mm-time">${esc(item.time)}</span>
      <span class="mm-valor${mostra ? '' : ' mm-oculto'}"${mostra ? '' : ' aria-label="valor escondido"'}>${
        mostra ? esc(item.texto!) : '?'
      }</span>
      <span class="mm-metrica">${esc(v.rotulo)}</span>
    </div>`;
  }

  function render(focar?: string) {
    limparTimers();
    revelando = false;
    const v = view!;
    const total = v.total;
    const certos = v.certos;
    const fim = v.done;
    const eyebrow =
      mode === 'diaria' ? `Maior ou menor #${dailyNumber(today)} · ${formatDateBR(today)}` : 'Maior ou menor · modo livre';
    const progresso =
      mode === 'diaria'
        ? `<ol class="dots mm-dots" aria-label="Progresso: ${certos} de ${total}">${Array.from({ length: total }, (_, i) => {
            const cls = i < certos ? 'mm-dot-ok' : fim && i === certos && certos < total ? 'mm-dot-bad' : i === certos && !fim ? 'now' : '';
            return `<li class="dot ${cls}"></li>`;
          }).join('')}</ol>`
        : `<p class="mm-placar">Sequência: <b>${certos}</b> · Recorde: <b>${Math.max(mm.livreBest, certos)}</b></p>`;

    root.innerHTML = `
      <section class="card jd mm">
        <div class="jd-top">
          <p class="eyebrow">${eyebrow}</p>
          <nav class="jd-tabs" aria-label="Modo">
            <a href="#/maior-ou-menor"${mode === 'diaria' ? ' aria-current="page"' : ''}>Diário</a>
            <a href="#/maior-ou-menor/livre"${mode === 'livre' ? ' aria-current="page"' : ''}>Modo livre</a></nav>
        </div>
        <p class="mm-evento" title="Os números são só deste campeonato"><span aria-hidden="true">📍</span><span class="sr-only">Campeonato: </span>${esc(v.evento)}</p>
        <h1 class="jd-title">${esc(v.rotulo)}: maior ou menor?</h1>
        <p class="lead">${
          mode === 'diaria'
            ? `<b>${total} comparações</b> de ${esc(v.explica)}. Errou, acabou — a sequência é a mesma para todo mundo hoje.`
            : `Compare ${esc(v.explica)} até errar. Quantos você acerta em sequência?`
        }</p>
        ${avisoTemporadaHtml()}
        ${progresso}
        ${fim ? fimHtml(v) : jogoHtml(v)}
        <p class="fine">Fonte: estatísticas do evento no VLR.gg (jogadores com ${MIN_ROUNDS_MM} rounds ou mais). A sigla é o
          time do jogador naquele evento. <a href="#/como-jogar/maior-ou-menor">Como funciona →</a></p>
      </section>`;

    if (fim) wireFim(v);
    else wireJogo();
    if (focar) root.querySelector<HTMLElement>(focar)?.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------ jogo

  function jogoHtml(v: View): string {
    const ref = v.shown[v.shown.length - 1];
    const alvo = v.next!;
    return `
      <div class="mm-duelo" data-duelo>
        ${cartao(ref, v, { rotulo: 'Referência' })}
        <span class="mm-vs" aria-hidden="true">vs</span>
        <div data-alvo>${cartao(alvo, v, { rotulo: 'E este?' })}</div>
      </div>
      <p class="mm-pergunta">${esc(alvo.nome)} teve ${esc(v.rotulo)} <b>maior</b> ou <b>menor</b> que
        ${esc(ref.nome)} (${esc(ref.texto)}) no <b class="mm-onde">${esc(v.evento)}</b>?</p>
      <div class="mm-botoes">
        <button class="btn big mm-btn mm-maior" data-palpite="maior"><span aria-hidden="true">▲</span> Maior</button>
        <button class="btn big mm-btn mm-menor" data-palpite="menor"><span aria-hidden="true">▼</span> Menor</button>
      </div>
      <p class="feedback" role="status" aria-live="polite" data-fb></p>
      <p class="fine mm-dica">No teclado: <b>↑</b> para maior, <b>↓</b> para menor.</p>`;
  }

  async function responder(palpite: Palpite) {
    if (revelando || !jogo || !view) return;
    revelando = true;
    const i = jogo.palpites.length;
    const botoes = root.querySelectorAll<HTMLButtonElement>('[data-palpite]');
    botoes.forEach((b) => (b.disabled = true));
    const fb = root.querySelector<HTMLElement>('[data-fb]')!;
    const palpites = [...jogo.palpites, palpite];
    const r = await mmState(refOf(jogo), palpites);
    if (disposed) return;
    if (!r.ok) {
      revelando = false;
      botoes.forEach((b) => (b.disabled = false));
      fb.innerHTML = `<span class="bad">${esc(r.offline ? 'Sem conexão — o palpite não foi enviado. Tente de novo.' : r.error)}</span>`;
      return;
    }
    jogo.palpites = palpites;
    const nova = r.data;
    view = nova;
    registrarFim(jogo, nova);
    const certo = nova.certos > i;
    const revelado = nova.shown[i + 1];

    // Revela o valor no lugar, espera um instante e segue (ou mostra o resultado).
    const alvo = root.querySelector<HTMLElement>('[data-alvo]')!;
    alvo.innerHTML = cartao(revelado, nova, { estado: certo ? 'certo' : 'errado', rotulo: certo ? 'Acertou!' : 'Errou' });
    fb.innerHTML = `<span class="${certo ? 'mm-ok' : 'bad'}">${certo ? 'Certo' : 'Errado'}: ${esc(revelado.nome)} teve ${esc(revelado.texto)}.</span>`;
    const reduz = matchMedia('(prefers-reduced-motion: reduce)').matches;
    pausa = window.setTimeout(
      () => render(nova.done ? '[data-end]' : `[data-palpite="${palpite}"]`),
      certo ? (reduz ? 700 : PAUSA_MS) : PAUSA_MS + 400,
    );
  }

  function wireJogo() {
    root.querySelectorAll<HTMLButtonElement>('[data-palpite]').forEach((b) =>
      b.addEventListener('click', () => void responder(b.dataset.palpite as Palpite)),
    );
  }

  // Atalhos ↑/↓ (só quando o foco não está em um campo de texto).
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    if (e.altKey || e.ctrlKey || e.metaKey || (e.target as HTMLElement)?.closest?.('input, textarea, select')) return;
    const btn = root.querySelector<HTMLButtonElement>(`[data-palpite="${e.key === 'ArrowUp' ? 'maior' : 'menor'}"]:not(:disabled)`);
    if (!btn) return;
    e.preventDefault();
    btn.click();
  };
  window.addEventListener('keydown', onKey);

  // ------------------------------------------------------------ fim de jogo

  function textoShare(certos: number, errou: boolean): string {
    return shareMMText({ mode, key: today, score: certos, max: RODADAS_DIARIA, grid: gradeMM(certos, errou) });
  }

  function fimHtml(v: View): string {
    const { certos, errou, total } = v;
    const titulo = !errou
      ? mode === 'diaria'
        ? `Perfeito: ${certos}/${total}!`
        : `Zerou a lista: ${certos} seguidos!`
      : mode === 'diaria'
        ? `Você acertou ${certos} de ${total}`
        : `Sequência de ${certos}`;
    const lista = v.shown
      .map((item, i) => {
        const estado = i === 0 ? '' : i <= certos ? 'mm-li-ok' : 'mm-li-bad';
        const marca = i === 0 ? '' : i <= certos ? '🟩' : '🟥';
        return `<li class="${estado}"><span class="mm-li-marca" aria-hidden="true">${marca}</span>
          <span class="mm-li-nome">${esc(item.nome)} <small>${esc(item.time)}</small></span>
          <b>${esc(item.texto)}</b></li>`;
      })
      .join('');
    const s = computeMMStats(mm, today);
    const maxD = Math.max(1, ...s.distribution);
    const stats =
      mode === 'diaria'
        ? `<div class="jd-stats">
            <div class="stat"><b>${s.played}</b><span>Jogos</span></div>
            <div class="stat"><b>${String(s.avg).replace('.', ',')}</b><span>Média</span></div>
            <div class="stat"><b>${s.perfect}</b><span>Perfeitos</span></div>
            <div class="stat"><b>🔥 ${s.currentStreak}</b><span>Dias seguidos</span></div>
          </div>
          <ul class="hist jd-hist" aria-label="Dias por número de acertos">${s.distribution
            .map(
              (q, i) => `<li${i === certos ? ' class="jd-meu"' : ''}><span class="h-label">${i}</span>
                <span class="h-bar"><span style="width:${(q / maxD) * 100}%"></span></span><span class="h-n">${q}</span></li>`,
            )
            .join('')}</ul>`
        : `<p class="fine">Modo livre: recorde de ${mm.livreBest} seguido${mm.livreBest === 1 ? '' : 's'} em ${mm.livrePlayed} partida${
            mm.livrePlayed === 1 ? '' : 's'
          }.</p>`;
    return `
      <div class="reveal jd-end ${errou ? 'miss' : 'jd-win'}" role="status" tabindex="-1" data-end>
        <p class="reveal-label">${mode === 'diaria' ? 'Resultado de hoje' : 'Fim da partida'}</p>
        <p class="reveal-answer">${esc(titulo)}</p>
        <ol class="mm-lista" aria-label="Sequência com os valores">${lista}</ol>
        ${mode === 'diaria' ? fimDoDiaHtml({ feito: 'Sequência de hoje concluída', proximo: 'Próxima sequência' }) : ''}
        ${stats}
        <div class="share">
          <pre class="share-text" aria-label="Texto para compartilhar">${esc(textoShare(certos, errou))}</pre>
          <button class="btn primary" data-act="share">Compartilhar resultado</button>
          <p class="fine" role="status" data-share-status>O card não mostra os nomes nem a estatística — sem spoiler.</p>
        </div>
        ${mode === 'diaria' ? '<div data-rk-panel></div>' : ''}
        <div class="hero-actions">
          <button class="btn" data-act="again">${mode === 'livre' ? 'Jogar de novo' : 'Jogar de novo (modo livre)'}</button>
          ${mode === 'diaria' ? '' : '<a class="btn" href="#/maior-ou-menor">Sequência do dia</a>'}
        </div>
      </div>`;
  }

  function wireFim(v: View) {
    if (mode === 'diaria')
      mountRankingPanel(root.querySelector('[data-rk-panel]'), 'maior_ou_menor', today, undefined, () => {
        const feito = mm.dailies[today];
        if (feito) anotarAcerto('maiormenor', today, feito.palpites);
      });
    root.querySelector('[data-act="share"]')!.addEventListener('click', () => {
      void shareOrCopy(textoShare(v.certos, v.errou), root.querySelector<HTMLElement>('[data-share-status]')!);
    });
    root.querySelector('[data-act="again"]')!.addEventListener('click', () => {
      mm.livre = null;
      persist();
      if (mode === 'livre') void novaLivre();
      else location.hash = '#/maior-ou-menor/livre';
    });
    const cd = root.querySelector<HTMLElement>('[data-countdown]');
    if (cd) {
      const tick = () => {
        const ms = msUntilNextDaily();
        const parts = [Math.floor(ms / 3600000), Math.floor((ms % 3600000) / 60000), Math.floor((ms % 60000) / 1000)];
        cd.textContent = parts.map((x) => String(x).padStart(2, '0')).join(':');
      };
      tick();
      timer = window.setInterval(tick, 1000);
    }
  }

  void carregar();
  return () => {
    disposed = true;
    limparTimers();
    window.removeEventListener('keydown', onKey);
  };
}
