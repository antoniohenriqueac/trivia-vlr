import { fimDoDiaHtml, ligarContagem } from './fim-dia';
import { GRUPOS, MAX_ERROS, POR_GRUPO, gradeCX } from '../game/conexoes';
import { dailyNumber, formatDateBR } from '../game/daily';
import { shareCXText } from '../game/share';
import { computeJogadorStats, saveStore, type JogadorAndamento, type Store } from '../game/storage';
import { esc, loadingHtml, shareOrCopy, showFailure } from './html';
import { anotarAcerto, conexoesState, isSeed, newSeed, type CXGrupoView, type CXState as View, type GameRef } from '../online/play';
import { mountRankingPanel } from './ranking';

export interface ConexoesOptions {
  mode: 'diaria' | 'livre';
  /** Data de hoje em America/Sao_Paulo (AAAA-MM-DD). */
  today: string;
}

/** Mais palpites do que isso não existem numa partida (4 acertos + 3 erros, ou 3 acertos + 4 erros). */
const MAX_JOGADAS = GRUPOS + MAX_ERROS - 1;
const palpiteValido = (p: string) => /^[a-p]{4}$/.test(p) && new Set(p).size === POR_GRUPO;

const grupoHtml = (g: CXGrupoView, perdido = false) =>
  `<li class="cx-grupo cx-cor-${g.cor}${perdido ? ' cx-perdido' : ''}"><b>${esc(g.titulo)}</b><span>${g.itens.map(esc).join(' · ')}</span></li>`;

/**
 * Monta o modo "Conexões" (diário ou livre). Os grupos ficam no servidor: o site recebe só as 16
 * peças embaralhadas (cada uma com uma letra), manda as 4 marcadas e recebe "certo" (com o título
 * do grupo), "errado" ou "quase". Os palpites ficam em `store.conexoes`.
 */
export function mountConexoes(root: HTMLElement, store: Store, opts: ConexoesOptions): () => void {
  const { mode, today } = opts;
  const cx = store.conexoes;
  let disposed = false;
  let enviando = false;
  let jogo: JogadorAndamento | null = null;
  let view: View | null = null;
  /** Letras marcadas, na ordem em que foram marcadas. */
  let marcadas: string[] = [];
  /** Ordem das peças na tela (o botão "Embaralhar" só muda isto). */
  let ordem: string[] = [];
  let aviso = '';
  let avisoBom = false;

  const persist = () => saveStore(store);

  function partida(): JogadorAndamento | null {
    if (mode === 'diaria') {
      const feito = cx.dailies[today];
      if (feito) {
        anotarAcerto('conexoes', today, feito.guesses); // jogada antes de entrar na conta: vale ao reabrir
        return feito;
      }
      if (!cx.daily || cx.daily.key !== today || !cx.daily.guesses.every(palpiteValido) || cx.daily.guesses.length > MAX_JOGADAS) {
        cx.daily = { key: today, secretId: '', guesses: [] };
        persist();
      }
      return cx.daily;
    }
    return cx.livre && isSeed(cx.livre.key, 'cx') && cx.livre.guesses.every(palpiteValido) ? cx.livre : null;
  }

  const refOf = (j: JogadorAndamento): GameRef => (mode === 'diaria' ? { date: today } : { seed: j.key });

  async function novaLivre() {
    root.innerHTML = loadingHtml('Montando um quadro…');
    const r = await newSeed('cx');
    if (disposed) return;
    if (!r.ok) return showFailure(root, r, () => void novaLivre());
    cx.livre = { key: r.data, secretId: '', guesses: [] };
    persist();
    await carregar();
  }

  async function carregar() {
    jogo = partida();
    if (!jogo) return novaLivre();
    root.innerHTML = loadingHtml();
    const r = await conexoesState(refOf(jogo), jogo.guesses);
    if (disposed) return;
    if (!r.ok) {
      if (mode === 'livre' && r.status === 400) return novaLivre();
      // O quadro de hoje mudou no servidor (catálogo atualizado) e os palpites salvos não servem mais: recomeça.
      if (mode === 'diaria' && r.status === 422 && !cx.dailies[today] && jogo.guesses.length) {
        cx.daily = { key: today, secretId: '', guesses: [] };
        persist();
        return carregar();
      }
      return showFailure(root, r, () => void carregar());
    }
    view = r.data;
    registrarFim(jogo, view);
    render();
  }

  function registrarFim(j: JogadorAndamento, v: View) {
    if (!v.done) return;
    if (mode === 'diaria') {
      if (cx.dailies[today]) return;
      cx.dailies[today] = { key: today, secretId: '', guesses: [...j.guesses], won: v.won, finishedAt: Date.now() };
      anotarAcerto('conexoes', today, j.guesses);
      cx.daily = null;
    } else {
      if (j.won !== undefined) return;
      j.won = v.won;
      cx.livrePlayed++;
      if (v.won) cx.livreWon++;
    }
    persist();
  }

  function render(focar?: string) {
    const v = view!;
    // Mantém a ordem da tela entre os desenhos; peça que saiu do quadro some, peça nova entra no fim.
    const noQuadro = v.pecas.map((p) => p.k);
    ordem = [...ordem.filter((k) => noQuadro.includes(k)), ...noQuadro.filter((k) => !ordem.includes(k))];
    marcadas = marcadas.filter((k) => noQuadro.includes(k));
    const eyebrow = mode === 'diaria' ? `Conexões #${dailyNumber(today)} · ${formatDateBR(today)}` : 'Conexões · modo livre';
    root.innerHTML = `
      <section class="card jd cx">
        <div class="jd-top">
          <p class="eyebrow">${eyebrow}</p>
          <nav class="jd-tabs" aria-label="Modo">
            <a href="#/conexoes"${mode === 'diaria' ? ' aria-current="page"' : ''}>Diário</a>
            <a href="#/conexoes/livre"${mode === 'livre' ? ' aria-current="page"' : ''}>Modo livre</a></nav>
        </div>
        <h1 class="jd-title">Ache os 4 grupos</h1>
        <p class="lead">São <b>16 nomes</b> que formam <b>4 grupos de 4</b>. Marque quatro que têm algo em comum e confira.
          Você pode errar <b>${MAX_ERROS} vezes</b>.</p>
        ${v.resolvidos.length ? `<ol class="cx-grupos" aria-label="Grupos que você achou">${v.resolvidos.map((g) => grupoHtml(g)).join('')}</ol>` : ''}
        ${v.done ? fimHtml(v) : jogoHtml(v)}
        <p class="fine">Os grupos saem das perguntas da Trivia (fonte anotada em cada uma). Cada nome do quadro pertence a
          um único grupo. <a href="#/como-jogar/conexoes">Como funciona →</a></p>
      </section>`;
    if (v.done) wireFim(v);
    else wireJogo();
    if (focar) root.querySelector<HTMLElement>(focar)?.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------ jogo

  function jogoHtml(v: View): string {
    const nome = new Map(v.pecas.map((p) => [p.k, p.nome]));
    const restam = MAX_ERROS - v.erros;
    return `
      <div class="cx-quadro" role="group" aria-label="Nomes do quadro">${ordem
        .map((k) => {
          const on = marcadas.includes(k);
          const n = nome.get(k)!;
          return `<button type="button" class="cx-peca${on ? ' cx-on' : ''}${n.length > 14 ? ' cx-longa' : ''}" data-k="${k}" aria-pressed="${on}">${esc(n)}</button>`;
        })
        .join('')}</div>
      <p class="cx-erros" aria-label="Erros restantes: ${restam} de ${MAX_ERROS}">Erros restantes
        <span aria-hidden="true">${'●'.repeat(restam)}${'○'.repeat(v.erros)}</span></p>
      <p class="feedback" role="status" aria-live="polite" data-fb>${aviso ? `<span class="${avisoBom ? 'mm-ok' : 'bad'}">${esc(aviso)}</span>` : ''}</p>
      <div class="actions cx-acoes">
        <button class="btn" type="button" data-act="embaralhar">Embaralhar</button>
        <button class="btn" type="button" data-act="limpar" ${marcadas.length ? '' : 'disabled'}>Desmarcar</button>
        <button class="btn primary big" type="button" data-act="conferir" ${marcadas.length === POR_GRUPO ? '' : 'disabled'}>Conferir
          <span class="t5-tent">${marcadas.length}/${POR_GRUPO}</span></button>
      </div>`;
  }

  async function conferir() {
    if (enviando || !jogo || marcadas.length !== POR_GRUPO) return;
    const palpite = [...marcadas].sort().join('');
    if (jogo.guesses.includes(palpite)) {
      aviso = 'Você já tentou esses quatro.';
      avisoBom = false;
      return render('[data-act="conferir"]');
    }
    enviando = true;
    root.querySelectorAll<HTMLButtonElement>('.cx button').forEach((b) => (b.disabled = true));
    const palpites = [...jogo.guesses, palpite];
    const r = await conexoesState(refOf(jogo), palpites);
    enviando = false;
    if (disposed) return;
    if (!r.ok) {
      aviso = r.offline ? 'Sem conexão — o palpite não foi enviado. Tente de novo.' : r.error;
      avisoBom = false;
      return render('[data-act="conferir"]');
    }
    jogo.guesses = palpites;
    persist();
    view = r.data;
    const ultima = view.jogadas[view.jogadas.length - 1];
    avisoBom = ultima.ok;
    aviso = ultima.ok ? 'Grupo certo!' : ultima.quase ? 'Quase: três desses são do mesmo grupo.' : 'Esses quatro não formam um grupo.';
    if (ultima.ok) marcadas = [];
    registrarFim(jogo, view);
    render(view.done ? '[data-end]' : ultima.ok ? '.cx-peca' : '[data-act="conferir"]');
  }

  function wireJogo() {
    root.querySelector('.cx-quadro')!.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-k]');
      if (!b || enviando) return;
      const k = b.dataset.k!;
      if (marcadas.includes(k)) marcadas = marcadas.filter((x) => x !== k);
      else if (marcadas.length < POR_GRUPO) marcadas = [...marcadas, k];
      else return;
      aviso = '';
      render(`[data-k="${k}"]`);
    });
    root.querySelector('[data-act="embaralhar"]')!.addEventListener('click', () => {
      for (let i = ordem.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [ordem[i], ordem[j]] = [ordem[j], ordem[i]];
      }
      render('[data-act="embaralhar"]');
    });
    root.querySelector('[data-act="limpar"]')!.addEventListener('click', () => {
      marcadas = [];
      aviso = '';
      render('[data-act="embaralhar"]');
    });
    root.querySelector('[data-act="conferir"]')!.addEventListener('click', () => void conferir());
  }

  // ------------------------------------------------------------ fim de jogo

  const textoShare = (v: View) => shareCXText({ mode, key: today, won: v.won, erros: v.erros, max: MAX_ERROS, grid: gradeCX(v.cores ?? []) });

  function fimHtml(v: View): string {
    const s = computeJogadorStats(cx, today, MAX_JOGADAS);
    // distribution[i] = vitórias com i+1 palpites; vitória com n palpites = n − 4 erros.
    const porErros = s.distribution.slice(GRUPOS - 1);
    const maxD = Math.max(1, ...porErros);
    const stats =
      mode === 'diaria'
        ? `<div class="jd-stats">
            <div class="stat"><b>${s.played}</b><span>Jogos</span></div>
            <div class="stat"><b>${s.played ? Math.round((s.won / s.played) * 100) : 0}%</b><span>Vitórias</span></div>
            <div class="stat"><b>🔥 ${s.currentStreak}</b><span>Sequência</span></div>
            <div class="stat"><b>${s.bestStreak}</b><span>Recorde</span></div>
          </div>
          <ul class="hist jd-hist" aria-label="Vitórias por número de erros">${porErros
            .map(
              (q, i) => `<li${v.won && i === v.erros ? ' class="jd-meu"' : ''}><span class="h-label">${i}</span>
                <span class="h-bar"><span style="width:${(q / maxD) * 100}%"></span></span><span class="h-n">${q}</span></li>`,
            )
            .join('')}</ul>
          <p class="fine">Vitórias por número de erros.</p>`
        : `<p class="fine">Modo livre: ${cx.livreWon} vitória${cx.livreWon === 1 ? '' : 's'} em ${cx.livrePlayed} partida${
            cx.livrePlayed === 1 ? '' : 's'
          } (não conta para a sequência).</p>`;
    return `
      <div class="reveal jd-end ${v.won ? 'jd-win' : 'miss'}" role="status" tabindex="-1" data-end>
        <p class="reveal-label">${
          v.won ? (v.erros === 0 ? 'Perfeito: sem errar nenhuma!' : `Fechou o quadro com ${v.erros} erro${v.erros === 1 ? '' : 's'}`) : 'Não foi dessa vez — faltaram estes grupos'
        }</p>
        ${v.resto?.length ? `<ol class="cx-grupos" aria-label="Grupos que faltaram">${v.resto.map((g) => grupoHtml(g, true)).join('')}</ol>` : ''}
        ${mode === 'diaria' ? fimDoDiaHtml({ feito: 'Conexões de hoje concluído', proximo: 'Próximo quadro' }) : ''}
        ${stats}
        <div class="share">
          <pre class="share-text" aria-label="Texto para compartilhar">${esc(textoShare(v))}</pre>
          <button class="btn primary" data-act="share">Compartilhar resultado</button>
          <p class="fine" role="status" data-share-status>O card mostra só as cores dos palpites — sem spoiler.</p>
        </div>
        ${mode === 'diaria' ? '<div data-rk-panel></div>' : ''}
        <div class="hero-actions">
          <button class="btn" data-act="again">${mode === 'livre' ? 'Jogar de novo' : 'Jogar de novo (modo livre)'}</button>
          ${mode === 'diaria' ? '' : '<a class="btn" href="#/conexoes">Quadro do dia</a>'}
        </div>
      </div>`;
  }

  function wireFim(v: View) {
    if (mode === 'diaria')
      mountRankingPanel(root.querySelector('[data-rk-panel]'), 'conexoes', today, undefined, () => {
        const feito = cx.dailies[today];
        if (feito) anotarAcerto('conexoes', today, feito.guesses);
      });
    root.querySelector('[data-act="share"]')!.addEventListener('click', () => {
      void shareOrCopy(textoShare(v), root.querySelector<HTMLElement>('[data-share-status]')!);
    });
    root.querySelector('[data-act="again"]')!.addEventListener('click', () => {
      cx.livre = null;
      persist();
      if (mode === 'livre') void novaLivre();
      else location.hash = '#/conexoes/livre';
    });
    ligarContagem(root);
  }

  void carregar();
  return () => {
    disposed = true;
  };
}
