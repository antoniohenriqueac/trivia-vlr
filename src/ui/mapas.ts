import dadosJson from '../data/mapas.json';
import { dailyNumber, formatDateBR, msUntilNextDaily } from '../game/daily';
import {
  DIFICULDADES,
  PONTOS_MAX_PARTIDA,
  RODADAS_MAPAS,
  centroRecorte,
  gradeMapas,
  isDificuldade,
  type Dificuldade,
  type MapaInfo,
  type PalpiteRede,
  type Ponto,
  type RodadaPublica,
  type RodadaRevelada,
  type Variante,
} from '../game/mapas';
import { formatPoints } from '../game/scoring';
import { shareMapasText } from '../game/share';
import { saveStore, type Store } from '../game/storage';
import { onlineEnabled, queueResult } from '../online/api';
import { mapasState, newSeed, type MapasPlay, type MapasRef } from '../online/play';
import { esc, loadingHtml, shareOrCopy, showFailure } from './html';
import { minimapaHtml, montarMinimapa, type Minimapa } from './minimapa';
import { mountRankingPanel } from './ranking';

/** Só a lista de mapas e minimapas fica no site; posições e fotos de cada rodada vêm do servidor. */
export const MAPAS: MapaInfo[] = (dadosJson as { mapas: MapaInfo[] }).mapas;
export const mapaDe = (id: string): MapaInfo => MAPAS.find((m) => m.id === id) ?? { id, nome: id, minimapa: '' };

/** Fotos e minimapas são servidos pelo próprio site (public/mapas), respeitando o BASE_PATH do build. */
export const urlAsset = (caminho: string) => `${import.meta.env.BASE_URL}${caminho.replace(/^\/+/, '')}`;

export interface MapasOptions {
  modo: 'solo' | 'diario';
  /** Data de hoje em America/Sao_Paulo (AAAA-MM-DD). */
  today: string;
}

const PREF_KEY = 'trivia-vlr:mapas-pref';
interface Pref {
  variante: Variante;
  dificuldade: Dificuldade;
}
function lerPref(): Pref {
  try {
    const p = JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') as Partial<Pref>;
    return { variante: p.variante === 'nome' ? 'nome' : 'foto', dificuldade: isDificuldade(p.dificuldade) ? p.dificuldade : 'normal' };
  } catch {
    return { variante: 'foto', dificuldade: 'normal' };
  }
}
function gravarPref(p: Pref) {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(p));
  } catch {
    /* sem storage: só não lembra */
  }
}

const fmtDist = (d: number | null) => (d === null ? 'sem palpite' : `${d} px`);
const toPonto = (p: PalpiteRede): Ponto | null => (p ? { x: p[0], y: p[1] } : null);

/** Créditos e aviso da Riot (aparece no fim das telas do modo). */
export function creditosMapas(): string {
  return `<section class="card mp-creditos fine">
    <p><b>Créditos.</b> Fotos dos locais e posições dos marcadores: <a href="https://wiki.playvalorant.com" target="_blank" rel="noopener">VALORANT Wiki</a>
      (conteúdo do wiki sob <a href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noopener">CC BY-SA 3.0</a>;
      as screenshots são da Riot Games). Minimapas e nomes oficiais dos callouts: <a href="https://valorant-api.com" target="_blank" rel="noopener">valorant-api.com</a>.
      As imagens são cópias servidas pelo próprio Trivia VLR.</p>
    <p lang="en">Trivia VLR was created under Riot Games' "Legal Jibber Jabber" policy using assets owned by Riot Games. Riot Games does not endorse or sponsor this project.</p>
    <p>O Trivia VLR foi criado sob a política “Legal Jibber Jabber” da Riot Games, usando recursos de propriedade da Riot Games. A Riot Games não endossa nem patrocina este projeto.</p>
  </section>`;
}

/**
 * Pista da rodada: a foto (com recorte/desfoque da dificuldade) ou o card com o nome do callout.
 * `esconderMapa`: no Difícil o nome do mapa não aparece no card.
 */
export function pistaHtml(r: RodadaPublica, dif: Dificuldade = 'normal'): string {
  const mapa = mapaDe(r.mapa);
  if (!r.foto) {
    return `<div class="mp-nome-card"><span class="mp-nome-rot">Callout</span><b class="mp-nome">${esc(r.nome ?? '')}</b><span class="mp-nome-mapa">${esc(mapa.nome)}</span></div>`;
  }
  const d = DIFICULDADES[dif];
  const c = centroRecorte(r.foto);
  const estilo = [
    d.zoom > 1 ? `transform:scale(${d.zoom});transform-origin:${(c.x * 100).toFixed(1)}% ${(c.y * 100).toFixed(1)}%` : '',
    d.blur ? `--blur:${d.blur}px;--nitidez:${d.nitidezMs}ms` : '',
  ]
    .filter(Boolean)
    .join(';');
  return `<figure class="mp-foto${d.blur ? ' mp-desfoque' : ''}${d.zoom > 1 ? ' mp-recorte' : ''}"><img src="${esc(urlAsset(r.foto))}" width="1280" height="720"
      alt="Foto de um lugar do mapa ${esc(mapa.nome)} — onde ela foi tirada?" decoding="async"${estilo ? ` style="${estilo}"` : ''} data-foto /></figure>`;
}

/** Depois de montar a pista: dispara o "desfoque que some" e, ao revelar, mostra a foto inteira. */
export function animarPista(root: HTMLElement) {
  const fig = root.querySelector<HTMLElement>('.mp-desfoque');
  if (fig) requestAnimationFrame(() => requestAnimationFrame(() => fig.classList.add('mp-nitido')));
}
export function pistaInteira(root: HTMLElement) {
  const img = root.querySelector<HTMLElement>('[data-foto]');
  if (!img) return;
  img.closest('figure')?.classList.add('mp-nitido', 'mp-inteira');
}

/** Relógio da rodada (barra + segundos). `aoAcabar` roda uma vez. Retorna o "parar". */
export function relogioRodada(el: HTMLElement | null, segundos: number, aoAcabar: () => void): () => void {
  if (!el || !segundos) return () => {};
  const fim = Date.now() + segundos * 1000;
  let parado = false;
  const tick = () => {
    if (parado) return;
    const resta = Math.max(0, fim - Date.now());
    el.innerHTML = `<span class="mp-tempo-barra"><span style="width:${(resta / (segundos * 1000)) * 100}%"></span></span><b>${Math.ceil(resta / 1000)}s</b>`;
    el.classList.toggle('mp-tempo-fim', resta < 10_000);
    if (resta <= 0) {
      parado = true;
      window.clearInterval(id);
      aoAcabar();
    }
  };
  const id = window.setInterval(tick, 250);
  tick();
  return () => {
    parado = true;
    window.clearInterval(id);
  };
}

/** Bloco "você errou por X" depois de confirmar. */
export function revelaHtml(r: RodadaRevelada): string {
  return `<div class="mp-revela" role="status">
      <p class="mp-revela-nome">${esc(r.nome)} <span class="muted">· ${esc(mapaDe(r.mapa).nome)}</span></p>
      <p class="mp-revela-num"><span>${r.dist === null ? 'Tempo esgotado' : `a <b>${fmtDist(r.dist)}</b>`}</span><span class="mp-revela-pts">+${formatPoints(r.pontos)} pts</span></p>
    </div>`;
}

const dotCls = (p: number) => (p >= 900 ? 'top' : p >= 500 ? 'bom' : p > 0 ? 'meh' : 'zero');
export function pontinhos(total: number, rodadas: { pontos: number }[], atual: number): string {
  return `<ol class="mp-dots" aria-label="Rodadas">${Array.from({ length: total }, (_, i) => {
    const r = rodadas[i];
    return `<li class="mp-dot ${r ? dotCls(r.pontos) : i === atual ? 'atual' : ''}" title="Rodada ${i + 1}${r ? `: ${r.pontos} pts` : ''}"></li>`;
  }).join('')}</ol>`;
}

const offlineHtml = () => `<section class="card prose"><p class="eyebrow">Mapas · Beta</p><h1>🗺️ Mapas</h1>
  <p class="lead">O modo Mapas precisa do servidor do Trivia VLR (as posições ficam lá, como as respostas dos outros jogos), que não está ativo nesta versão do site.</p>
  <a class="btn" href="#/">Voltar ao início</a></section>`;

/**
 * Monta o modo Mapas. Solo: partida sorteada pelo servidor (semente assinada), com
 * "Com foto" / "Só o nome" e as dificuldades. Diário: as mesmas 5 fotos para todo mundo,
 * dificuldade Normal, uma tentativa; os palpites ficam gravados em `store.mapas` a cada
 * rodada e o resultado vai para o ranking (o servidor recalcula tudo).
 */
export function mountMapas(root: HTMLElement, store: Store, opts: MapasOptions): () => void {
  const { modo, today } = opts;
  if (!onlineEnabled()) {
    root.innerHTML = offlineHtml();
    return () => {};
  }
  const st = store.mapas;
  const pref = lerPref();
  let disposed = false;
  let seed: string | null = null;
  let palpites: PalpiteRede[] = [];
  let view: MapasPlay | null = null;
  /** Mostrando a resposta da última rodada (antes de "Próxima"). */
  let revelada = false;
  let enviando = false;
  let palpite: Ponto | null = null;
  let mm: Minimapa | null = null;
  let pararRelogio: () => void = () => {};
  let relogio: number | undefined;
  const persist = () => saveStore(store);
  const dif: () => Dificuldade = () => (modo === 'diario' ? 'normal' : pref.dificuldade);
  const ref = (): MapasRef => (modo === 'diario' ? { date: today } : { seed: seed!, variante: pref.variante });

  async function iniciar() {
    pararRelogio();
    revelada = false;
    palpite = null;
    if (modo === 'diario') {
      const feito = st.dailies[today];
      if (feito && feito.rodadas.length) return renderFim(feito.rodadas, feito.score);
      if (!st.daily || st.daily.key !== today) {
        st.daily = { key: today, palpites: feito ? feito.palpites : [] };
        persist();
      }
      palpites = [...st.daily.palpites];
    } else {
      palpites = [];
      root.innerHTML = loadingHtml('Sorteando os lugares…');
      const r = await newSeed('mapas');
      if (disposed) return;
      if (!r.ok) return showFailure(root, r, () => void iniciar());
      seed = r.data;
    }
    await carregar();
  }

  async function carregar() {
    root.innerHTML = loadingHtml();
    const r = await mapasState(ref(), palpites);
    if (disposed) return;
    if (!r.ok) {
      if (r.status === 400 && modo === 'solo') return iniciar();
      return showFailure(root, r, () => void carregar());
    }
    view = r.data;
    if (view.done) return terminar();
    render();
  }

  function cabecalho(): string {
    return `<div class="mp-head">
        <div><p class="eyebrow">Mapas · Beta</p><h1>🗺️ Mapas</h1></div>
        <nav class="mp-tabs" aria-label="Modo">
          <a href="#/mapas"${modo === 'solo' ? ' aria-current="page"' : ''}>Solo</a>
          <a href="#/mapas/diario"${modo === 'diario' ? ' aria-current="page"' : ''}>Diário #${dailyNumber(today)}</a>
          <a href="#/1x1/novo/mapas">⚔️ 1x1</a>
          <a href="#/mapas/chat">🎥 Chat</a>
        </nav>
      </div>`;
  }

  function seletores(): string {
    if (modo !== 'solo') {
      return `<p class="muted mp-sub">${formatDateBR(today)} · as mesmas ${RODADAS_MAPAS} fotos para todo mundo hoje · dificuldade Normal (${DIFICULDADES.normal.tempo} s por rodada) · uma tentativa · vale para o ranking</p>`;
    }
    const seg = (grupo: string, itens: [string, string, string?][], atual: string) =>
      `<div class="mp-seg" role="radiogroup" aria-label="${grupo}">${itens
        .map(
          ([v, rot, t]) =>
            `<button type="button" class="mp-seg-btn" role="radio" aria-checked="${atual === v}" data-${grupo === 'Variante' ? 'variante' : 'dif'}="${v}"${t ? ` title="${esc(t)}"` : ''}>${rot}</button>`,
        )
        .join('')}</div>`;
    return `<div class="mp-opcoes">
        ${seg('Variante', [['foto', '📷 Com foto'], ['nome', '🔤 Só o nome']], pref.variante)}
        ${seg(
          'Dificuldade',
          (Object.keys(DIFICULDADES) as Dificuldade[]).map((k) => [k, DIFICULDADES[k].nome, DIFICULDADES[k].desc]),
          pref.dificuldade,
        )}
      </div>
      <p class="fine mp-dif-desc">${esc(DIFICULDADES[pref.dificuldade].desc)}${pref.variante === 'nome' && pref.dificuldade === 'dificil' ? ' (sem foto, vale só o tempo)' : ''}.</p>`;
  }

  function render() {
    // Na última rodada revelada o servidor já manda `atual: null` (não há próxima foto).
    if (disposed || !view || (!revelada && !view.atual)) return;
    pararRelogio();
    const i = palpites.length - (revelada ? 1 : 0);
    const rodadaAtual = revelada ? view.rodadas[i] : null;
    const publica: RodadaPublica = revelada ? { mapa: rodadaAtual!.mapa, foto: rodadaAtual!.foto, nome: rodadaAtual!.foto ? undefined : rodadaAtual!.nome } : view.atual!;
    const mapa = mapaDe(publica.mapa);
    root.innerHTML = `<section class="card mapas">
        ${cabecalho()}
        ${seletores()}
        <div class="mp-status">
          <span>Rodada <b>${i + 1}</b> de ${view.total}</span>
          ${pontinhos(view.total, view.rodadas, i)}
          <span><b>${formatPoints(view.score)}</b> pts</span>
        </div>
        <div class="mp-jogo">
          <div class="mp-pista">${pistaHtml(publica, dif())}<div class="mp-tempo" data-tempo></div></div>
          <div class="mp-lado">
            <p class="mp-mapa">Mapa: <b>${esc(mapa.nome)}</b></p>
            ${minimapaHtml(mapa, urlAsset(mapa.minimapa))}
            <div class="mp-acoes" data-acoes></div>
          </div>
        </div>
      </section>
      ${creditosMapas()}`;

    root.querySelectorAll<HTMLButtonElement>('[data-variante]').forEach((b) =>
      b.addEventListener('click', () => {
        if (b.dataset.variante === pref.variante) return;
        pref.variante = b.dataset.variante as Variante;
        gravarPref(pref);
        void iniciar();
      }),
    );
    root.querySelectorAll<HTMLButtonElement>('[data-dif]').forEach((b) =>
      b.addEventListener('click', () => {
        if (b.dataset.dif === pref.dificuldade) return;
        pref.dificuldade = b.dataset.dif as Dificuldade;
        gravarPref(pref);
        void iniciar();
      }),
    );

    mm?.destroy();
    mm = montarMinimapa(root.querySelector<HTMLElement>('[data-minimapa]')!, {
      onPalpite: (p) => {
        palpite = p;
        acoes();
      },
      onConfirmar: () => void confirmar(),
    });
    if (revelada && rodadaAtual) {
      pistaInteira(root);
      const p = toPonto(rodadaAtual.palpite);
      mm.revelar(rodadaAtual, p ? [{ p, tipo: 'palpite' }] : []);
    } else {
      animarPista(root);
      const t = DIFICULDADES[dif()].tempo;
      pararRelogio = relogioRodada(root.querySelector('[data-tempo]'), t, () => void confirmar(true));
    }
    acoes();
  }

  function acoes() {
    const el = root.querySelector<HTMLElement>('[data-acoes]');
    if (!el || !view) return;
    if (!revelada) {
      el.innerHTML = `<button type="button" class="btn primary big mp-confirmar" data-confirmar${palpite && !enviando ? '' : ' disabled'}>
          ${enviando ? 'Conferindo…' : palpite ? 'Confirmar palpite' : 'Clique no minimapa'}</button>`;
      el.querySelector('[data-confirmar]')!.addEventListener('click', () => void confirmar());
      return;
    }
    const r = view.rodadas[view.rodadas.length - 1];
    el.innerHTML = `${revelaHtml(r)}
      <button type="button" class="btn primary big mp-confirmar" data-proxima>${view.done ? 'Ver resultado' : 'Próxima rodada →'}</button>`;
    const prox = el.querySelector<HTMLButtonElement>('[data-proxima]')!;
    prox.addEventListener('click', () => {
      if (view!.done) return terminar();
      revelada = false;
      palpite = null;
      render();
      root.querySelector<HTMLElement>('[data-minimapa]')?.focus({ preventScroll: true });
    });
    prox.focus({ preventScroll: true });
  }

  /** `tempo` = o relógio acabou: vale o marcador que estiver no mapa (ou nenhum). */
  async function confirmar(tempo = false) {
    if (revelada || enviando || !view || (!palpite && !tempo)) return;
    pararRelogio();
    enviando = true;
    mm?.travar(true);
    acoes();
    const tentativa = [...palpites, palpite ? ([palpite.x, palpite.y] as [number, number]) : null];
    // Diário: grava ANTES de mandar (recarregar a página não devolve a rodada).
    if (modo === 'diario' && st.daily) {
      st.daily.palpites = tentativa;
      persist();
    }
    const r = await mapasState(ref(), tentativa);
    if (disposed) return;
    enviando = false;
    if (!r.ok) {
      if (modo === 'solo') mm?.travar(false);
      acoes();
      const el = root.querySelector<HTMLElement>('[data-acoes]');
      el?.insertAdjacentHTML('afterbegin', `<p class="mp-erro" role="alert">${r.offline ? 'Sem conexão com o servidor.' : esc(r.error)} Tente de novo.</p>`);
      if (modo === 'diario') {
        // O palpite já foi gravado: tentar de novo só reenvia.
        const btn = el?.querySelector<HTMLButtonElement>('[data-confirmar]');
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Reenviar palpite';
          btn.onclick = () => {
            palpites = tentativa.slice(0, -1);
            void carregar();
          };
        }
      }
      return;
    }
    palpites = tentativa;
    view = r.data;
    revelada = true;
    // Próxima foto já vai baixando enquanto o jogador olha a resposta.
    if (view.atual?.foto) new Image().src = urlAsset(view.atual.foto);
    render();
  }

  function terminar() {
    if (!view) return;
    pararRelogio();
    if (modo === 'diario') {
      if (!st.dailies[today] || !st.dailies[today].rodadas.length) {
        st.dailies[today] = { key: today, palpites: [...palpites], rodadas: view.rodadas, score: view.score, finishedAt: Date.now() };
      }
      st.daily = null;
      persist();
      queueResult(today, { mode: 'mapas_daily', palpites: [...st.dailies[today].palpites] });
    } else {
      st.soloJogadas++;
      st.soloRecorde = Math.max(st.soloRecorde, view.score);
      persist();
    }
    renderFim(view.rodadas, view.score);
  }

  function renderFim(rs: RodadaRevelada[], score: number) {
    if (disposed) return;
    mm?.destroy();
    mm = null;
    const diario = modo === 'diario';
    const texto = diario ? shareMapasText({ key: today, score, max: PONTOS_MAX_PARTIDA, grid: gradeMapas(rs) }) : '';
    const linhas = rs
      .map(
        (r, i) => `<li class="res-row"><div class="res-top">
            <span class="res-n">${i + 1}</span>
            <span class="res-q">${esc(r.nome)} <span class="muted">· ${esc(mapaDe(r.mapa).nome)}</span></span>
            <span class="res-pts">${formatPoints(r.pontos)}</span></div>
            <div class="res-a muted">Distância: ${fmtDist(r.dist)}</div></li>`,
      )
      .join('');
    root.innerHTML = `<section class="card result mapas">
        ${cabecalho()}
        <p class="big-score"><b>${formatPoints(score)}</b> <span>/ ${formatPoints(PONTOS_MAX_PARTIDA)}</span></p>
        <p class="squares" aria-hidden="true">${gradeMapas(rs)}</p>
        <p class="lead">${veredito(score)}${diario ? '' : ` Recorde no solo: <b>${formatPoints(st.soloRecorde)}</b>.`}</p>
        ${
          diario
            ? `<div class="share">
                <pre class="share-text" aria-label="Texto para compartilhar">${esc(texto)}</pre>
                <button class="btn primary" data-act="share">Compartilhar resultado</button>
                <p class="fine" role="status" data-share-status>O card não mostra os lugares — sem spoiler.</p>
              </div>
              <div data-rk-panel></div>
              <p class="muted">Próximo diário em <b data-countdown>--:--:--</b> (meia-noite de Brasília).</p>`
            : ''
        }
        <div class="hero-actions">
          ${diario ? '<a class="btn primary" href="#/mapas">Jogar o solo</a>' : '<button class="btn primary" data-act="nova">Jogar de novo</button>'}
          ${diario ? '' : `<a class="btn" href="#/mapas/diario">${st.dailies[today] ? 'Ver o diário de hoje' : 'Jogar o diário'}</a>`}
          <a class="btn" href="#/1x1/novo/mapas">⚔️ Desafiar no 1x1</a>
        </div>
      </section>
      ${rs.length ? `<section class="card"><h2>Rodada a rodada</h2><ol class="res-list">${linhas}</ol></section>` : ''}
      ${creditosMapas()}`;
    root.querySelector('[data-act="share"]')?.addEventListener('click', () => {
      void shareOrCopy(texto, root.querySelector<HTMLElement>('[data-share-status]')!);
    });
    root.querySelector('[data-act="nova"]')?.addEventListener('click', () => void iniciar());
    if (diario) mountRankingPanel(root.querySelector('[data-rk-panel]'), 'mapas_daily', today);
    const cd = root.querySelector<HTMLElement>('[data-countdown]');
    if (cd) {
      const tick = () => {
        const ms = msUntilNextDaily();
        cd.textContent = [Math.floor(ms / 3600000), Math.floor((ms % 3600000) / 60000), Math.floor((ms % 60000) / 1000)]
          .map((n) => String(n).padStart(2, '0'))
          .join(':');
      };
      tick();
      relogio = window.setInterval(tick, 1000);
    }
    root.focus();
  }

  // Clicar na aba da tela em que já se está (mesmo hash) não dispara o roteador: recomeça aqui.
  const mesmoHash = (e: Event) => {
    const a = (e.target as HTMLElement).closest?.('a');
    if (!a || a.getAttribute('href') !== location.hash || !root.contains(a)) return;
    e.preventDefault();
    if (relogio !== undefined) window.clearInterval(relogio);
    relogio = undefined;
    void iniciar();
  };
  root.addEventListener('click', mesmoHash);
  void iniciar();
  return () => {
    disposed = true;
    pararRelogio();
    mm?.destroy();
    root.removeEventListener('click', mesmoHash);
    if (relogio !== undefined) window.clearInterval(relogio);
  };
}

function veredito(score: number): string {
  const pct = score / PONTOS_MAX_PARTIDA;
  if (pct >= 0.85) return 'Radiante. Você conhece cada canto.';
  if (pct >= 0.65) return 'Imortal! Mapa na palma da mão.';
  if (pct >= 0.45) return 'Diamante. Bom senso de mapa.';
  if (pct >= 0.25) return 'Ouro. Dá para treinar os callouts!';
  return 'Ferro… hora de abrir o modo prática.';
}
