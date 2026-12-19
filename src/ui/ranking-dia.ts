import { fimDoDiaHtml, ligarContagem } from './fim-dia';
import { dailyNumber, formatDateBR } from '../game/daily';
import type { Cor } from '../game/jogador';
import { MAX_TENTATIVAS_RK, OPCOES_RK, TAMANHO_RK, codificarRk, gradeRk } from '../game/rankingdia';
import { shareRankingDiaText } from '../game/share';
import { computeJogadorStats, saveStore, type JogadorAndamento, type Store } from '../game/storage';
import { MIN_ROUNDS } from '../data/top5';
import { esc, loadingHtml, shareOrCopy, showFailure } from './html';
import { anotarAcerto, isSeed, newSeed, rankingDiaState, type GameRef, type RankingDiaState as View } from '../online/play';
import { mountRankingPanel } from './ranking';

export interface RankingDiaOptions {
  mode: 'diaria' | 'livre';
  /** Data de hoje em America/Sao_Paulo (AAAA-MM-DD). */
  today: string;
}

const LUGAR = ['1º', '2º', '3º', '4º', '5º'];
const COR_TEXTO: Record<Cor, string> = { certo: 'lugar certo', parcial: 'está no top 5, em outro lugar', errado: 'fora do top 5' };

/**
 * Monta o "Ranking do dia" (diário ou livre). O servidor manda a pergunta e as 12 opções; o site monta a tentativa
 * (índices das opções, do 1º ao 5º) e recebe as cores. O ranking de verdade só chega no fim.
 * As tentativas ficam em `store.rankingDia` (cada uma como "3,7,0,11,5").
 */
export function mountRankingDia(root: HTMLElement, store: Store, opts: RankingDiaOptions): () => void {
  const { mode, today } = opts;
  const rk = store.rankingDia;
  let disposed = false;
  let enviando = false;
  /** A tentativa em montagem: o índice da opção em cada posição (null = vazia). */
  let rascunho: (number | null)[] = Array(TAMANHO_RK).fill(null);
  /** Posições verdes da última tentativa: entram já preenchidas e não saem. */
  let travadas = new Set<number>();

  const persist = () => saveStore(store);
  const base = '#/ranking-do-dia';

  function partida(): JogadorAndamento | null {
    if (mode === 'diaria') {
      const feito = rk.dailies[today];
      if (feito) {
        anotarAcerto('rankingdia', today, feito.guesses); // jogada antes de entrar na conta: vale ao reabrir
        return feito;
      }
      if (!rk.daily || rk.daily.key !== today) {
        rk.daily = { key: today, secretId: '', guesses: [] };
        persist();
      }
      return rk.daily;
    }
    return rk.livre && isSeed(rk.livre.key, 'rk') ? rk.livre : null;
  }

  const refOf = (j: JogadorAndamento): GameRef => (mode === 'diaria' ? { date: today } : { seed: j.key });

  async function novaLivre() {
    root.innerHTML = loadingHtml('Sorteando uma estatística…');
    const r = await newSeed('rk');
    if (disposed) return;
    if (!r.ok) return showFailure(root, r, () => void novaLivre());
    rk.livre = { key: r.data, secretId: '', guesses: [] };
    persist();
    await carregar();
  }

  async function carregar() {
    const jogo = partida();
    if (!jogo) return novaLivre();
    if (!root.querySelector('.rkd')) root.innerHTML = loadingHtml();
    const st = await rankingDiaState(refOf(jogo), jogo.guesses);
    if (disposed) return;
    if (!st.ok) {
      if (mode === 'livre' && st.status === 400) return novaLivre();
      if (mode === 'diaria' && st.status === 422 && !rk.dailies[today] && jogo.guesses.length) {
        rk.daily = { key: today, secretId: '', guesses: [] };
        persist();
        return carregar();
      }
      return showFailure(root, st, () => void carregar());
    }
    registrarFim(jogo, st.data);
    prepararRascunho(st.data);
    render(jogo, st.data);
  }

  function registrarFim(jogo: JogadorAndamento, v: View) {
    if (!v.done) return;
    if (mode === 'diaria') {
      if (rk.dailies[today]) return;
      rk.dailies[today] = { key: today, secretId: '', guesses: [...jogo.guesses], won: v.won, finishedAt: Date.now() };
      anotarAcerto('rankingdia', today, jogo.guesses);
      rk.daily = null;
    } else {
      if (jogo.won !== undefined) return;
      jogo.won = v.won;
      rk.livrePlayed++;
      if (v.won) rk.livreWon++;
    }
    persist();
  }

  /** Nova tentativa: os verdes da última já no lugar, o resto vazio. */
  function prepararRascunho(v: View) {
    const ultima = v.tentativas[v.tentativas.length - 1];
    travadas = new Set();
    rascunho = Array(TAMANHO_RK).fill(null);
    ultima?.cores.forEach((c, pos) => {
      if (c === 'certo') {
        travadas.add(pos);
        rascunho[pos] = ultima.palpite[pos];
      }
    });
  }

  /** O que já se sabe de cada opção: dentro do top 5 (verde/amarelo em alguma tentativa) ou fora (cinza). */
  function saber(v: View): ('dentro' | 'fora' | '')[] {
    const s: ('dentro' | 'fora' | '')[] = Array(OPCOES_RK).fill('');
    for (const t of v.tentativas) t.palpite.forEach((op, pos) => (s[op] = t.cores[pos] === 'errado' ? 'fora' : 'dentro'));
    return s;
  }

  const nomeOp = (v: View, i: number) => `${esc(v.opcoes[i].nome)} <small>${esc(v.opcoes[i].time)}</small>`;

  function pergunta(v: View): string {
    return `<div class="rd-q">
        <p class="rd-q-titulo">${esc(v.titulo)}</p>
        <p class="rd-q-evento">${esc(v.evento)}</p>
        <p class="rd-q-explica">${esc(v.explica)}${v.media ? ` · só quem jogou ${MIN_ROUNDS} rounds ou mais` : ''}</p>
      </div>`;
  }

  function slotsHtml(v: View): string {
    return `<ol class="rd-slots" aria-label="Seu top 5">${rascunho
      .map((op, pos) => {
        const trav = travadas.has(pos);
        const conteudo = op === null ? '<span class="rd-vazio">toque num jogador</span>' : `<span class="rd-nome">${nomeOp(v, op)}</span>`;
        return `<li><button type="button" class="rd-slot${trav ? ' jd-certo rd-trav' : ''}${op === null ? '' : ' rd-cheio'}" data-slot="${pos}"
            ${trav || op === null ? 'disabled' : ''} aria-label="${LUGAR[pos]}: ${op === null ? 'vazio' : esc(v.opcoes[op].nome)}${
              trav ? ' (certo, travado)' : op === null ? '' : ' — toque para tirar'
            }"><span class="rd-pos">${LUGAR[pos]}</span>${conteudo}</button></li>`;
      })
      .join('')}</ol>`;
  }

  function opcoesHtml(v: View): string {
    const s = saber(v);
    return `<div class="rd-ops" role="group" aria-label="Jogadores">${v.opcoes
      .map((o, i) => {
        const usado = rascunho.includes(i);
        const marca = s[i] === 'fora' ? ' (fora do top 5)' : s[i] === 'dentro' ? ' (está no top 5)' : '';
        return `<button type="button" class="rd-op${s[i] ? ` rd-${s[i]}` : ''}" data-op="${i}" ${usado ? 'disabled' : ''}
          aria-label="${esc(o.nome)}, ${esc(o.time)}${marca}">${esc(o.nome)}<small>${esc(o.time)}</small></button>`;
      })
      .join('')}</div>`;
  }

  function boardHtml(v: View, nova: boolean): string {
    if (!v.tentativas.length) return '';
    return `<div class="rd-board" aria-label="Suas tentativas">${v.tentativas
      .map(
        (t, n) => `<div class="rd-row${nova && n === v.tentativas.length - 1 ? ' jd-nova' : ''}">
          <span class="rd-n">${n + 1}</span>${t.palpite
            .map(
              (op, pos) => `<span class="rd-cell jd-${t.cores[pos]}" style="--i:${pos}" title="${LUGAR[pos]}: ${esc(v.opcoes[op].nome)} — ${COR_TEXTO[t.cores[pos]]}"
                aria-label="${LUGAR[pos]}: ${esc(v.opcoes[op].nome)} — ${COR_TEXTO[t.cores[pos]]}">${esc(v.opcoes[op].nome)}</span>`,
            )
            .join('')}</div>`,
      )
      .reverse()
      .join('')}</div>`;
  }

  function render(jogo: JogadorAndamento, v: View, nova = false) {
    const eyebrow = mode === 'diaria' ? `Ranking do dia #${dailyNumber(today)} · ${formatDateBR(today)}` : 'Ranking do dia · modo livre';
    const cheio = rascunho.every((x) => x !== null);
    const jogar = v.done
      ? ''
      : `<p class="rd-dica">Toque nos jogadores para montar o top 5, do 1º ao 5º. Toque numa posição para tirar o jogador dela.</p>
        ${slotsHtml(v)}
        <div class="rd-acoes">
          <button class="btn primary" type="button" data-act="enviar" ${cheio ? '' : 'disabled'}>Enviar top 5</button>
          <button class="btn" type="button" data-act="limpar" ${rascunho.some((x, i) => x !== null && !travadas.has(i)) ? '' : 'disabled'}>Limpar</button>
        </div>
        <p class="feedback" role="status" aria-live="polite" data-fb></p>
        ${opcoesHtml(v)}
        <p class="jd-count">Tentativa <b>${v.tentativas.length + 1}</b> de ${v.max}</p>`;
    root.innerHTML = `
      <section class="card jd rkd">
        <div class="jd-top">
          <p class="eyebrow">${eyebrow}</p>
          <nav class="jd-tabs" aria-label="Modo">
            <a href="${base}"${mode === 'diaria' ? ' aria-current="page"' : ''}>Diário</a>
            <a href="${base}/livre"${mode === 'livre' ? ' aria-current="page"' : ''}>Modo livre</a></nav>
        </div>
        ${pergunta(v)}
        ${v.done && v.secret ? fimHtml(v) : ''}
        ${jogar}
        ${boardHtml(v, nova)}
        <ul class="jd-legend" aria-label="Legenda">
          <li><span class="jd-dot jd-certo"></span>Lugar certo</li>
          <li><span class="jd-dot jd-parcial"></span>No top 5, em outro lugar</li>
          <li><span class="jd-dot jd-errado"></span>Fora do top 5</li>
        </ul>
        <p class="fine">Estatísticas do evento inteiro, do VLR.gg. Dos ${OPCOES_RK} jogadores, 5 são o top 5 e 7 ficaram do 6º ao 12º.
          <a href="#/como-jogar/ranking-do-dia">Como funciona →</a></p>
      </section>`;
    if (v.done) wireFim(v);
    else wireJogo(jogo, v);
  }

  function wireJogo(jogo: JogadorAndamento, v: View) {
    const redesenhar = () => {
      // Só a parte de montar muda: troca os slots, as opções e os botões sem refazer a tela.
      root.querySelector('.rd-slots')!.outerHTML = slotsHtml(v);
      root.querySelector('.rd-ops')!.outerHTML = opcoesHtml(v);
      const cheio = rascunho.every((x) => x !== null);
      root.querySelector<HTMLButtonElement>('[data-act="enviar"]')!.disabled = !cheio;
      root.querySelector<HTMLButtonElement>('[data-act="limpar"]')!.disabled = !rascunho.some((x, i) => x !== null && !travadas.has(i));
      ligarPecas();
    };
    const ligarPecas = () => {
      root.querySelectorAll<HTMLButtonElement>('[data-op]').forEach((b) =>
        b.addEventListener('click', () => {
          const op = Number(b.dataset.op);
          const livre = rascunho.indexOf(null);
          if (livre === -1 || rascunho.includes(op)) return;
          rascunho[livre] = op;
          redesenhar();
          const prox = rascunho.indexOf(null);
          (prox === -1 ? root.querySelector<HTMLElement>('[data-act="enviar"]') : root.querySelector<HTMLElement>(`[data-op]:not(:disabled)`))?.focus({ preventScroll: true });
        }),
      );
      root.querySelectorAll<HTMLButtonElement>('[data-slot]').forEach((b) =>
        b.addEventListener('click', () => {
          const pos = Number(b.dataset.slot);
          if (travadas.has(pos)) return;
          rascunho[pos] = null;
          redesenhar();
        }),
      );
    };
    ligarPecas();
    root.querySelector('[data-act="limpar"]')!.addEventListener('click', () => {
      rascunho = rascunho.map((x, i) => (travadas.has(i) ? x : null));
      redesenhar();
    });
    root.querySelector('[data-act="enviar"]')!.addEventListener('click', () => void enviar(jogo));
  }

  async function enviar(jogo: JogadorAndamento) {
    if (enviando || rascunho.some((x) => x === null)) return;
    const fb = root.querySelector<HTMLElement>('[data-fb]');
    if (jogo.guesses.includes(codificarRk(rascunho as number[]))) {
      if (fb) fb.innerHTML = '<span class="bad">Você já enviou esse mesmo top 5. Mude alguma posição.</span>';
      return;
    }
    enviando = true;
    if (fb) fb.textContent = 'Conferindo…';
    const guesses = [...jogo.guesses, codificarRk(rascunho as number[])];
    const r = await rankingDiaState(refOf(jogo), guesses);
    enviando = false;
    if (disposed) return;
    if (!r.ok) {
      if (fb) fb.innerHTML = `<span class="bad">${esc(r.offline ? 'Sem conexão — a tentativa não foi enviada. Tente de novo.' : r.error)}</span>`;
      return;
    }
    jogo.guesses = guesses;
    persist();
    registrarFim(jogo, r.data);
    prepararRascunho(r.data);
    render(jogo, r.data, true);
    if (r.data.done) root.querySelector<HTMLElement>('[data-end]')?.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------ fim de jogo

  const textoShare = (v: View) =>
    shareRankingDiaText({ mode, key: today, won: v.won, tentativas: v.tentativas.length, max: v.max, grid: gradeRk(v.tentativas.map((t) => t.cores)) });

  function rankingHtml(v: View): string {
    return `<ol class="rd-final" aria-label="Ranking completo">${v
      .secret!.map(
        (x, lugar) => `<li class="${lugar < TAMANHO_RK ? 'rd-top' : 'rd-resto'}"><span class="rd-pos">${lugar + 1}º</span>
          <span class="rd-nome">${esc(x.nome)} <small>${esc(x.time)}</small></span><b class="rd-valor">${esc(x.valor)}</b></li>`,
      )
      .join('')}</ol>`;
  }

  function fimHtml(v: View): string {
    const n = v.tentativas.length;
    const s = computeJogadorStats(rk, today, MAX_TENTATIVAS_RK);
    const maxD = Math.max(1, ...s.distribution);
    const stats =
      mode === 'diaria'
        ? `<div class="jd-stats">
            <div class="stat"><b>${s.played}</b><span>Jogos</span></div>
            <div class="stat"><b>${s.played ? Math.round((s.won / s.played) * 100) : 0}%</b><span>Vitórias</span></div>
            <div class="stat"><b>🔥 ${s.currentStreak}</b><span>Sequência</span></div>
            <div class="stat"><b>${s.bestStreak}</b><span>Recorde</span></div>
          </div>
          <ul class="hist jd-hist" aria-label="Vitórias por número de tentativas">${s.distribution
            .map(
              (q, i) => `<li${v.won && i === n - 1 ? ' class="jd-meu"' : ''}><span class="h-label">${i + 1}</span>
                <span class="h-bar"><span style="width:${(q / maxD) * 100}%"></span></span><span class="h-n">${q}</span></li>`,
            )
            .join('')}</ul>`
        : `<p class="fine">Modo livre: ${rk.livreWon} vitória${rk.livreWon === 1 ? '' : 's'} em ${rk.livrePlayed} partida${
            rk.livrePlayed === 1 ? '' : 's'
          } (não conta para a sequência).</p>`;
    return `
      <div class="reveal jd-end ${v.won ? 'jd-win' : 'miss'}" role="status" tabindex="-1" data-end>
        <p class="reveal-label">${v.won ? (n === 1 ? 'De primeira!' : `Acertou em ${n} tentativas!`) : 'Não foi dessa vez — o ranking era'}</p>
        ${rankingHtml(v)}
        ${mode === 'diaria' ? fimDoDiaHtml({ feito: 'Ranking de hoje concluído', proximo: 'Próximo ranking' }) : ''}
        ${stats}
        <div class="share">
          <pre class="share-text" aria-label="Texto para compartilhar">${esc(textoShare(v))}</pre>
          <button class="btn primary" data-act="share">Compartilhar resultado</button>
          <p class="fine" role="status" data-share-status>O card não mostra os jogadores — sem spoiler.</p>
        </div>
        ${mode === 'diaria' ? '<div data-rk-panel></div>' : ''}
        <div class="hero-actions">
          <button class="btn" data-act="again">${mode === 'livre' ? 'Jogar de novo' : 'Jogar de novo (modo livre)'}</button>
          ${mode === 'diaria' ? '' : `<a class="btn" href="${base}">Ranking do dia</a>`}
        </div>
      </div>`;
  }

  function wireFim(v: View) {
    if (mode === 'diaria')
      mountRankingPanel(root.querySelector('[data-rk-panel]'), 'ranking_do_dia', today, undefined, () => {
        const feito = rk.dailies[today];
        if (feito) anotarAcerto('rankingdia', today, feito.guesses);
      });
    root.querySelector('[data-act="share"]')!.addEventListener('click', () => {
      void shareOrCopy(textoShare(v), root.querySelector<HTMLElement>('[data-share-status]')!);
    });
    root.querySelector('[data-act="again"]')!.addEventListener('click', () => {
      rk.livre = null;
      persist();
      if (mode === 'livre') void novaLivre();
      else location.hash = `${base}/livre`;
    });
    ligarContagem(root);
  }

  void carregar();
  return () => {
    disposed = true;
  };
}
