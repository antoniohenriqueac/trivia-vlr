import { dueloDestaqueHtml } from './duelo-destaque';
import { fimDoDiaHtml } from './fim-dia';
import dadosJson from '../data/mapas.json';
import { archiveDates, dailyNumber, formatDateBR, msUntilNextDaily } from '../game/daily';
import {
  DIFICULDADES,
  DIFICULDADE_PADRAO,
  dificuldadesDe,
  PONTOS_MAX_PARTIDA,
  REGRAS_DIARIO,
  REGRAS_DUELO,
  RODADAS_MAPAS,
  chaveJogo,
  estiloRecorte,
  gradeMapas,
  maxPartida,
  nomeExibido,
  pontosComMultiplicador,
  recorteDaRodada,
  recorteNoFoco,
  registrarVista,
  semanaDe,
  sequenciaMapas,
  totalComMultiplicador,
  type Dificuldade,
  type MapaInfo,
  type RegrasDificuldade,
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
import { montarStatsMapas } from './mapas-stats';
import { mountRankingPanel } from './ranking';

/** Só a lista de mapas e minimapas fica no site; posições e fotos de cada rodada vêm do servidor. */
export const MAPAS: MapaInfo[] = (dadosJson as { mapas: MapaInfo[] }).mapas;
export const mapaDe = (id: string): MapaInfo => MAPAS.find((m) => m.id === id) ?? { id, nome: id, minimapa: '' };

/**
 * Fotos e minimapas são servidos pelo próprio site (public/mapas), respeitando o BASE_PATH do build.
 * As fotos enviadas por jogadores vêm com o endereço completo (são servidas pela API) e passam como estão.
 */
export const urlAsset = (caminho: string) => (/^https?:\/\//.test(caminho) ? caminho : `${import.meta.env.BASE_URL}${caminho.replace(/^\/+/, '')}`);

export interface MapasOptions {
  modo: 'solo' | 'diario';
  /** Solo: "foto" (jogo de fotos) ou "nome" (jogo de callouts). O diário é sempre "foto". */
  variante?: Variante;
  /** Solo: dificuldade escolhida ANTES de entrar no jogo (padrão: a máxima). */
  dificuldade?: Dificuldade;
  /** Data de hoje em America/Sao_Paulo (AAAA-MM-DD). */
  today: string;
  /** Diário: dia a jogar (padrão: hoje). Antes de hoje = arquivo (fora do ranking e da sequência). */
  data?: string;
}

/** Identidade de cada dificuldade nas telas de escolha (cada uma é como um jogo à parte, com recorde próprio). */
export const ESTILO_DIFICULDADE: Record<Dificuldade, { emoji: string; hue: number; fotos: string; callouts: string }> = {
  dificil: {
    emoji: '🔬',
    hue: 352,
    fotos: 'Zoom de 3,5× num detalhe sorteado da foto, que começa desfocado. 30 s por rodada.',
    callouts: 'Só o nome do lugar e 30 s por rodada para achar no minimapa.',
  },
  medio: {
    emoji: '🔍',
    hue: 42,
    fotos: 'Zoom de 2× num recorte sorteado da foto. 60 s por rodada.',
    callouts: 'Só o nome do lugar e 60 s por rodada.',
  },
  facil: {
    emoji: '🖼️',
    hue: 150,
    fotos: 'A foto inteira, sem tempo. Bom para aprender os cantos de cada mapa.',
    callouts: 'Só o nome do lugar, sem tempo. Bom para decorar os nomes.',
  },
  extrema: {
    emoji: '🕵️',
    hue: 275,
    fotos: 'O Difícil sem o nome do mapa: descubra o mapa e depois o lugar. Zoom de 3,5× num detalhe, 45 s. Mapa errado vale 0.',
    callouts: '',
  },
};

const raizJogo = (v: Variante) => (v === 'nome' ? '#/mapas/callouts' : '#/mapas/fotos');
/** Rota de um jogo solo, ex.: "#/mapas/fotos/dificil". */
export const hrefJogo = (v: Variante, dif: Dificuldade) => `${raizJogo(v)}/${dif}`;
/** Nome curto do jogo, ex.: "Fotos · Difícil". */
export const nomeJogo = (v: Variante, dif: Dificuldade) => `${v === 'nome' ? 'Lugares' : 'Fotos'} · ${DIFICULDADES[dif].nome}`;
/** 1.25 → "1,25×". */
export const fmtX = (n: number) => `${String(Math.round(n * 100) / 100).replace('.', ',')}×`;

const fmtDist = (d: number | null) => (d === null ? 'sem palpite' : `${d} px`);
/** Distância ou "mapa errado (Bind)" na Extrema. */
export const distTexto = (r: RodadaRevelada) => (r.mapaErrado ? `mapa errado (${mapaDe(r.mapaErrado).nome})` : fmtDist(r.dist));
const toPonto = (p: PalpiteRede): Ponto | null => (p ? { x: p[0], y: p[1] } : null);

/** Créditos e aviso da Riot (aparece no fim das telas do modo). */
export function creditosMapas(): string {
  return `<section class="card mp-creditos fine">
    <p><b>Créditos.</b> Fotos dos locais e posições dos marcadores: <a href="https://wiki.playvalorant.com" target="_blank" rel="noopener">VALORANT Wiki</a>
      (conteúdo do wiki sob <a href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noopener">CC BY-SA 3.0</a>;
      as screenshots são da Riot Games). Minimapas e nomes oficiais dos lugares: <a href="https://valorant-api.com" target="_blank" rel="noopener">valorant-api.com</a>.
      As imagens são cópias servidas pelo próprio Trivia VLR.</p>
    <p lang="en">Trivia VLR was created under Riot Games' "Legal Jibber Jabber" policy using assets owned by Riot Games. Riot Games does not endorse or sponsor this project.</p>
    <p>O Trivia VLR foi criado sob a política “Legal Jibber Jabber” da Riot Games, usando recursos de propriedade da Riot Games. A Riot Games não endossa nem patrocina este projeto.</p>
  </section>`;
}

/**
 * Pista da rodada: a foto (com o recorte/desfoque das regras) ou o card com o nome do callout
 * (em pt-BR). O recorte é sorteado por `sal` (a partida) + foto: igual em todo re-render e resize.
 * A img fica maior que o quadro 16:9 (overflow escondido), sem pinça nem arrasto.
 */
/** "📍 Lugar errado?" de uma rodada de detalhe (abre a janela do reporte; ver reporte-lugar.ts). */
export function botaoReporteHtml(r: { foto: string; mapa: string; det: [number, number]; certo: [number, number] }): string {
  return `<button type="button" class="btn small ghost mp-reportar" data-reporte-lugar data-foto="${esc(r.foto)}" data-mapa="${esc(r.mapa)}" data-fx="${r.det[0]}" data-fy="${r.det[1]}" data-cx="${r.certo[0]}" data-cy="${r.certo[1]}">📍 Lugar errado?</button>`;
}
/** No fim da partida, em cima da lista das rodadas: o convite para revisar os lugares (só se houve rodada de detalhe). */
export const chamadaReporteHtml = () =>
  '<p class="rl-chamada"><span aria-hidden="true">📍</span> <span><b>Algum lugar estava errado?</b> Ajude a melhorar a qualidade do jogo: nas rodadas de detalhe abaixo, toque em <b>Lugar errado?</b> e marque no mapa onde fica.</span></p>';

export function pistaHtml(r: RodadaPublica & { det?: [number, number]; autor?: string; certo?: [number, number] }, regras: RegrasDificuldade = REGRAS_DUELO, sal = ''): string {
  const mapa = mapaDe(r.mapa);
  if (!r.foto) {
    return `<div class="mp-nome-card"><span class="mp-nome-rot">Lugar</span><b class="mp-nome">${esc(nomeExibido(r))}</b><span class="mp-nome-mapa">${esc(mapa.nome)}</span></div>`;
  }
  // Rodada de detalhe: o recorte fica em volta do detalhe marcado (o servidor manda o centro) e vale o lugar DELE.
  const rec = r.foco ? recorteNoFoco(regras.zoom, r.foco) : recorteDaRodada(r.foto, regras.zoom, sal);
  const zoom = rec.zoom > 1;
  const e = estiloRecorte(rec);
  const estilo = zoom ? `width:${e.width};height:${e.height};left:${e.left};top:${e.top}` : '';
  const varsDesfoque = regras.blur ? ` style="--blur:${regras.blur}px;--nitidez:${regras.nitidezMs}ms"` : '';
  // Avisos: o desfoque é de propósito (não é a internet) e o zoom mostra só um detalhe da foto.
  const avisoDesfoque = regras.blur
    ? `<span class="mp-foto-aviso" data-aviso-desfoque>⏳ Desfocada de propósito · ${regras.pixel ? 'fica pixelada' : 'fica nítida'} em ${Math.round(regras.nitidezMs / 1000)} s</span>`
    : '';
  const dicaZoom = zoom && r.foco
    ? `<p class="mp-foto-dica mp-foto-dica-det" data-dica-zoom><span aria-hidden="true">🎯</span> <span>Marque no mapa <b>onde fica o ponto</b>.</span></p>`
    : zoom
    ? `<p class="mp-foto-dica" data-dica-zoom><span aria-hidden="true">📍</span> <span>Isto é só um <b>pedaço ampliado</b> da foto (zoom ${fmtX(rec.zoom)}).
        Marque no mapa <b>de onde a foto foi tirada</b> — onde a câmera estava —, não o detalhe que você está vendo.
        No fim da rodada a foto aparece inteira.</span></p>`
    : '';
  // Rodada de detalhe: um ponto em cima do detalhe (o meio do recorte, como a mira do admin; sai do meio só quando o
  // detalhe está perto da borda da foto e o recorte encosta nela). Some quando a foto aparece inteira.
  const pct = (v: number) => `${Math.round(v * 1e4) / 1e2}%`;
  const alvo = zoom && r.foco
    ? `<i class="mp-foto-alvo" style="left:${pct((r.foco[0] - rec.x) * rec.zoom)};top:${pct((r.foco[1] - rec.y) * rec.zoom)}" aria-hidden="true"></i>`
    : '';
  // Pixelado: um canvas pequeno por cima da foto, com o mesmo recorte (desenhado em `animarPista`).
  const pixelado = regras.pixel ? `<canvas class="mp-foto-px" data-pixel="${regras.pixel}" data-rec="${rec.x},${rec.y},${rec.zoom}" aria-hidden="true"></canvas>` : '';
  return `<figure class="mp-foto${regras.blur ? ' mp-desfoque' : ''}${regras.pixel ? ' mp-pixelada' : ''}${zoom ? ' mp-foto-zoom' : ''}"${varsDesfoque}><img src="${esc(urlAsset(r.foto))}" width="1280" height="720" draggable="false"
      alt="Foto${zoom ? ` (recorte com zoom ${fmtX(rec.zoom)})` : ''} de um lugar ${r.mapa ? `do mapa ${esc(mapa.nome)}` : 'de um mapa escondido'} — ${r.foco ? 'onde fica o ponto marcado nela?' : 'onde ela foi tirada?'}" decoding="async"${estilo ? ` style="${estilo}"` : ''} data-foto />${pixelado}${
        zoom ? `<figcaption class="mp-foto-zoom-tag">${esc(regras.nome)} · zoom ${fmtX(rec.zoom)}</figcaption>` : ''
      }${avisoDesfoque}${alvo}${
        r.det ? `<i class="mp-foto-det${zoom ? ' mp-foto-det-zoom' : ''}" style="left:${Math.round(r.det[0] * 1e4) / 1e2}%;top:${Math.round(r.det[1] * 1e4) / 1e2}%" title="O detalhe que valia nesta rodada" aria-hidden="true"></i>` : ''
      }</figure>${r.det ? `<p class="mp-foto-dica mp-foto-dica-det mp-foto-nota-det"><span aria-hidden="true">🎯</span> <span>Valia o lugar do <b>ponto vermelho</b>, não o da câmera.</span>${
        // Revelação com o lugar certo: quem jogou pode reportar que o lugar do ponto está errado.
        r.certo && r.mapa ? botaoReporteHtml({ foto: r.foto, mapa: r.mapa, det: r.det, certo: r.certo }) : ''
      }</p>` : ''}${
    // Foto enviada por um jogador: o crédito aparece só depois do palpite (o servidor só manda o autor na revelação).
    r.autor ? `<p class="mp-foto-autor">📸 Foto enviada por <a href="#/perfil/${encodeURIComponent(r.autor)}">${esc(r.autor)}</a></p>` : ''
  }${dicaZoom}`;
}

/** Depois de montar a pista: dispara o "desfoque que some" e, ao revelar, mostra a foto inteira. */
export function animarPista(root: HTMLElement) {
  const fig = root.querySelector<HTMLElement>('.mp-desfoque');
  const cv = root.querySelector<HTMLCanvasElement>('canvas[data-pixel]');
  const img = root.querySelector<HTMLImageElement>('[data-foto]');
  if (cv && img) {
    const desenhar = () => {
      const [x, y, z] = (cv.dataset.rec ?? '').split(',').map(Number);
      const ctx = cv.getContext('2d');
      if (!ctx || !img.naturalWidth || !(z > 0)) return;
      cv.width = Number(cv.dataset.pixel) || 110;
      cv.height = Math.round((cv.width * 9) / 16);
      ctx.drawImage(img, x * img.naturalWidth, y * img.naturalHeight, img.naturalWidth / z, img.naturalHeight / z, 0, 0, cv.width, cv.height);
      cv.classList.add('mp-foto-px-ok');
    };
    if (img.complete && img.naturalWidth) desenhar();
    else img.addEventListener('load', desenhar, { once: true });
  }
  if (fig) requestAnimationFrame(() => requestAnimationFrame(() => fig.classList.add('mp-nitido')));
}
export function pistaInteira(root: HTMLElement, det?: [number, number]) {
  const img = root.querySelector<HTMLElement>('[data-foto]');
  if (!img) return;
  const fig = img.closest('figure');
  fig?.classList.add('mp-nitido', 'mp-inteira');
  // Rodada que valia pelo detalhe e foi desenhada sem ele (a resposta chegou depois): marca o ponto agora.
  if (det && fig && !fig.querySelector('.mp-foto-det')) {
    const pct = (n: number) => `${Math.round(n * 1e4) / 1e2}%`;
    fig.insertAdjacentHTML('beforeend', `<i class="mp-foto-det" style="left:${pct(det[0])};top:${pct(det[1])}" title="O detalhe que valia nesta rodada" aria-hidden="true"></i>`);
  }
}

/** Relógio da rodada (barra + segundos). `aoAcabar` roda uma vez. Retorna o "parar". */
/** Extrema (mapa escondido): a grade "Qual é o mapa?" (botões com `data-mapa`). */
export function escolhaMapaHtml(): string {
  return `<p class="mp-mapa">Mapa: <b>???</b></p>
    <div class="mp-escolha-mapa" role="group" aria-label="Qual é o mapa?">
      <p class="mp-escolha-tit">Qual é o mapa?</p>
      <div class="mp-mapas-grade">${MAPAS.map((m) => `<button type="button" class="btn mp-mapa-btn" data-mapa="${esc(m.id)}">${esc(m.nome)}</button>`).join('')}</div>
    </div>`;
}

/**
 * Relógio que dá para congelar (Mapas no chat: `!pausar` de moderador). Chamar o próprio
 * relógio para de vez, como antes; `pausar`/`continuar` congelam e retomam com o tempo que restava.
 */
export interface Relogio {
  (): void;
  pausar(): void;
  continuar(): void;
  /** Quando acaba (ms, Date.now) — null se pausado ou parado. */
  fimEm(): number | null;
}

export function relogioRodada(el: HTMLElement | null, segundos: number, aoAcabar: () => void): Relogio {
  const total = segundos * 1000;
  let fim = Date.now() + total;
  let resta = total;
  let parado = !el || !segundos;
  let pausado = false;
  let id: number | undefined;
  const desenhar = (ms: number) => {
    if (!el) return;
    el.innerHTML = `<span class="mp-tempo-barra"><span style="width:${(ms / total) * 100}%"></span></span><b>${pausado ? '⏸ ' : ''}${Math.ceil(ms / 1000)}s</b>`;
    el.classList.toggle('mp-tempo-fim', ms < 10_000);
    el.classList.toggle('mp-tempo-pausa', pausado);
  };
  const tick = () => {
    if (parado || pausado) return;
    const ms = Math.max(0, fim - Date.now());
    desenhar(ms);
    if (ms <= 0) {
      parar();
      aoAcabar();
    }
  };
  function parar() {
    parado = true;
    window.clearInterval(id);
  }
  if (!parado) {
    id = window.setInterval(tick, 250);
    tick();
  }
  const r = (() => parar()) as Relogio;
  r.pausar = () => {
    if (parado || pausado) return;
    resta = Math.max(0, fim - Date.now());
    pausado = true;
    desenhar(resta);
  };
  r.continuar = () => {
    if (parado || !pausado) return;
    pausado = false;
    fim = Date.now() + resta;
    tick();
  };
  r.fimEm = () => (parado || pausado ? null : fim);
  return r;
}

/** Bloco "você errou por X" depois de confirmar (nome em pt-BR; `mult` = multiplicador do solo). */
export function revelaHtml(r: RodadaRevelada, mult = 1): string {
  const pts = pontosComMultiplicador(r.pontos, mult);
  return `<div class="mp-revela" role="status">
      <p class="mp-revela-nome">${esc(nomeExibido(r))} <span class="muted">· ${esc(mapaDe(r.mapa).nome)}</span></p>
      <p class="mp-revela-num"><span>${
        r.mapaErrado ? `Mapa errado: você escolheu <b>${esc(mapaDe(r.mapaErrado).nome)}</b>` : r.dist === null ? 'Tempo esgotado' : `a <b>${fmtDist(r.dist)}</b>`
      }</span><span class="mp-revela-pts">+${formatPoints(pts)} pts${
        mult !== 1 && r.pontos > 0 ? ` <small>(${formatPoints(r.pontos)} ${fmtX(mult)})</small>` : ''
      }</span></p>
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
 * Monta um jogo do modo Mapas. Solo: o jogo (Fotos ou Callouts) e a dificuldade vêm da rota,
 * escolhidos antes nas telas de `mountMapasMenu`; partida sorteada pelo servidor (semente
 * assinada). Diário: as mesmas 5 fotos para todo mundo, regras fixas (as do Difícil, 5 s de desfoque),
 * uma tentativa; os palpites ficam gravados em `store.mapas` a cada rodada e o resultado vai
 * para o ranking (o servidor recalcula tudo).
 */
export function mountMapas(root: HTMLElement, store: Store, opts: MapasOptions): () => void {
  const { modo, today } = opts;
  if (!onlineEnabled()) {
    root.innerHTML = offlineHtml();
    return () => {};
  }
  const st = store.mapas;
  /** Dia do diário (hoje, ou um dia passado pelo arquivo). */
  const dia = modo === 'diario' && opts.data && opts.data < today ? opts.data : today;
  const arquivo = modo === 'diario' && dia < today;
  /** Registro do diário desse dia: o jogado no próprio dia vale mais que o do arquivo. */
  const registro = () => st.dailies[dia] ?? (arquivo ? st.arquivo?.[dia] : undefined);
  let pararStats: () => void = () => {};
  const variante: Variante = modo === 'diario' ? 'foto' : (opts.variante ?? 'foto');
  // A Extrema (mapa escondido) só existe no jogo de fotos.
  const difPedida: Dificuldade = opts.dificuldade ?? DIFICULDADE_PADRAO;
  const difSolo: Dificuldade = dificuldadesDe(variante).includes(difPedida) ? difPedida : DIFICULDADE_PADRAO;
  /** Regras da partida: as da dificuldade no solo; fixas no diário. */
  const regras: RegrasDificuldade = modo === 'diario' ? REGRAS_DIARIO : DIFICULDADES[difSolo];
  const mult = regras.mult;
  const maximo = modo === 'diario' ? PONTOS_MAX_PARTIDA : maxPartida(difSolo);
  const chave = chaveJogo(variante, difSolo);
  /** Extrema: o servidor não manda o mapa; o jogador escolhe o mapa e depois marca o lugar. */
  const oculto = modo === 'solo' && !!regras.mapaOculto;
  let mapaEscolhido: string | null = null;
  /** Fotos já vistas no começo da partida: a MESMA lista vai em toda chamada (o sorteio do servidor depende dela). */
  let vistasPartida: string[] = [];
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
  const ref = (): MapasRef =>
    modo === 'diario'
      ? { date: dia }
      : { seed: seed!, variante, ...(oculto ? { oculto: true } : {}), ...(variante === 'foto' ? { dif: difSolo } : {}), ...(variante === 'foto' && vistasPartida.length ? { vistas: vistasPartida } : {}) };
  /** Sal do recorte: a semente da partida (cada partida sorteia recortes novos). */
  const sal = () => (modo === 'diario' ? dia : (seed ?? ''));

  async function iniciar(): Promise<void> {
    pararRelogio();
    revelada = false;
    palpite = null;
    mapaEscolhido = null;
    if (modo === 'diario') {
      const feito = registro();
      if (feito && feito.rodadas.length) return renderFim(feito.rodadas, feito.score);
      if (arquivo) {
        // Arquivo: a partida fica só na memória até terminar (recarregar recomeça o dia).
        palpites = [];
        return carregar();
      }
      if (!st.daily || st.daily.key !== today) {
        st.daily = { key: today, palpites: feito ? feito.palpites : [] };
        persist();
      }
      palpites = [...st.daily.palpites];
    } else {
      palpites = [];
      vistasPartida = [...(st.vistas ?? [])];
      root.innerHTML = loadingHtml('Sorteando os lugares…');
      const r = await newSeed('mapas');
      if (disposed) return;
      if (!r.ok) return showFailure(root, r, () => void iniciar());
      seed = r.data;
    }
    await carregar();
  }

  async function carregar(): Promise<void> {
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
    if (modo === 'diario')
      return `<div class="mp-head">
          <div><p class="eyebrow">Mapas · ${arquivo ? `Arquivo · ${formatDateBR(dia)}` : 'Diário'}</p><h1>📅 Diário de mapas #${dailyNumber(dia)}</h1></div>
          <a class="btn small" href="${arquivo ? '#/mapas/arquivo' : '#/mapas'}">← ${arquivo ? 'Arquivo' : 'Jogos de mapas'}</a>
        </div>`;
    const e = ESTILO_DIFICULDADE[difSolo];
    return `<div class="mp-head">
        <div><p class="eyebrow">Mapas · ${variante === 'nome' ? 'Lugares' : 'Fotos'}</p><h1>${e.emoji} ${esc(DIFICULDADES[difSolo].nome)}</h1></div>
        <a class="btn small" href="${raizJogo(variante)}">← Trocar dificuldade</a>
      </div>`;
  }

  /** "Zoom 3,5× num recorte sorteado · 30 s por rodada · pontos 1,5× · até 7.500" */
  const regrasTexto = () =>
    [
      regras.mapaOculto ? 'mapa escondido' : '',
      variante === 'foto' ? (regras.zoom > 1 ? `zoom ${fmtX(regras.zoom)} num recorte sorteado` : 'foto inteira') : 'só o nome do lugar',
      regras.tempo ? `${regras.tempo} s por rodada` : 'sem tempo',
      `pontos ${fmtX(mult)} · até ${formatPoints(maximo)}`,
    ]
      .filter(Boolean)
      .join(' · ')
      .replace(/^./, (c) => c.toUpperCase());

  function subtitulo(): string {
    if (modo !== 'solo') {
      return arquivo
        ? `<p class="muted mp-sub">Diário de ${formatDateBR(dia)} · zoom 3,5× num detalhe, ${REGRAS_DIARIO.tempo} s por rodada · arquivo: não vale para o ranking nem para a sequência</p>`
        : `<p class="muted mp-sub">${formatDateBR(today)} · as mesmas ${RODADAS_MAPAS} fotos para todo mundo hoje · zoom 3,5× num detalhe, desfocado nos primeiros ${REGRAS_DIARIO.nitidezMs / 1000} s · ${REGRAS_DIARIO.tempo} s por rodada · uma tentativa · vale para o ranking</p>`;
    }
    return `<p class="muted mp-sub">${esc(regrasTexto())}</p>`;
  }

  function render() {
    // Na última rodada revelada o servidor já manda `atual: null` (não há próxima foto).
    if (disposed || !view || (!revelada && !view.atual)) return;
    pararRelogio();
    const i = palpites.length - (revelada ? 1 : 0);
    const rodadaAtual = revelada ? view.rodadas[i] : null;
    // Foto que apareceu conta como vista (solo e diário): o solo vai evitar repeti-la.
    if (!revelada && view.atual?.foto) {
      st.vistas = registrarVista(st.vistas ?? [], view.atual.foto);
      persist();
    }
    const publica: RodadaPublica & { det?: [number, number]; autor?: string } = revelada ? { mapa: rodadaAtual!.mapa, foto: rodadaAtual!.foto, nome: rodadaAtual!.foto ? undefined : rodadaAtual!.nome, det: rodadaAtual!.det, autor: rodadaAtual!.autor } : view.atual!;
    root.innerHTML = `<section class="card mapas">
        ${cabecalho()}
        ${subtitulo()}
        <div class="mp-status">
          <span>Rodada <b>${i + 1}</b> de ${view.total}</span>
          ${pontinhos(view.total, view.rodadas, i)}
          <span><b>${formatPoints(totalComMultiplicador(view.rodadas, mult))}</b> / ${formatPoints(maximo)} pts</span>
        </div>
        <div class="mp-jogo">
          <div class="mp-pista">${pistaHtml(publica, regras, sal())}<div class="mp-tempo" data-tempo></div></div>
          <div class="mp-lado" data-lado></div>
        </div>
      </section>
      ${creditosMapas()}`;

    lado(rodadaAtual);
    if (revelada && rodadaAtual) {
      pistaInteira(root);
    } else {
      animarPista(root);
      const t = regras.tempo;
      pararRelogio = relogioRodada(root.querySelector('[data-tempo]'), t, () => void confirmar(true));
    }
    acoes();
  }

  /**
   * Coluna do minimapa. Redesenhada sozinha (sem reiniciar o relógio) quando, na Extrema,
   * o jogador escolhe ou troca o mapa.
   */
  function lado(rodadaAtual: RodadaRevelada | null) {
    const el = root.querySelector<HTMLElement>('[data-lado]');
    if (!el || !view) return;
    mm?.destroy();
    mm = null;
    // Revelada: sempre o mapa certo. Em jogo: o da rodada, ou (Extrema) o escolhido.
    const id = rodadaAtual ? rodadaAtual.mapa : oculto ? mapaEscolhido : view.atual!.mapa;
    if (!id) {
      el.innerHTML = `${escolhaMapaHtml()}<div class="mp-acoes" data-acoes></div>`;
      el.querySelectorAll<HTMLButtonElement>('[data-mapa]').forEach((b) =>
        b.addEventListener('click', () => {
          mapaEscolhido = b.dataset.mapa!;
          palpite = null;
          lado(null);
          el.querySelector<HTMLElement>('[data-minimapa]')?.focus({ preventScroll: true });
        }),
      );
      acoes();
      return;
    }
    const mapa = mapaDe(id);
    const trocar = oculto && !rodadaAtual;
    el.innerHTML = `<p class="mp-mapa">${trocar ? 'Seu palpite: ' : 'Mapa: '}<b>${esc(mapa.nome)}</b>${
      trocar ? ' <button type="button" class="btn small ghost mp-trocar" data-trocar>Trocar mapa</button>' : ''
    }</p>
      ${minimapaHtml(mapa, urlAsset(mapa.minimapa))}
      <div class="mp-acoes" data-acoes></div>`;
    el.querySelector('[data-trocar]')?.addEventListener('click', () => {
      mapaEscolhido = null;
      palpite = null;
      lado(null);
      el.querySelector<HTMLElement>('[data-mapa]')?.focus({ preventScroll: true });
    });
    mm = montarMinimapa(el.querySelector<HTMLElement>('[data-minimapa]')!, {
      onPalpite: (p) => {
        palpite = p;
        acoes();
      },
      onConfirmar: () => void confirmar(),
    });
    if (rodadaAtual) {
      // Mapa errado: o marcador do palpite estava em outro mapa, então não aparece aqui.
      const p = rodadaAtual.mapaErrado ? null : toPonto(rodadaAtual.palpite);
      mm.revelar(rodadaAtual, p ? [{ p, tipo: 'palpite' }] : []);
    } else if (palpite) mm.setPalpite(palpite);
    acoes();
  }

  function acoes() {
    const el = root.querySelector<HTMLElement>('[data-acoes]');
    if (!el || !view) return;
    if (!revelada) {
      el.innerHTML = `<button type="button" class="btn primary big mp-confirmar" data-confirmar${palpite && !enviando ? '' : ' disabled'}>
          ${enviando ? 'Conferindo…' : palpite ? 'Confirmar palpite' : oculto && !mapaEscolhido ? 'Escolha o mapa' : 'Clique no minimapa'}</button>`;
      el.querySelector('[data-confirmar]')!.addEventListener('click', () => void confirmar());
      return;
    }
    const r = view.rodadas[view.rodadas.length - 1];
    el.innerHTML = `${revelaHtml(r, mult)}
      <button type="button" class="btn primary big mp-confirmar" data-proxima>${view.done ? 'Ver resultado' : 'Próxima rodada →'}</button>`;
    const prox = el.querySelector<HTMLButtonElement>('[data-proxima]')!;
    prox.addEventListener('click', () => {
      if (view!.done) return terminar();
      revelada = false;
      palpite = null;
      mapaEscolhido = null;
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
    const novo: PalpiteRede = !palpite
      ? null
      : oculto
        ? mapaEscolhido
          ? [palpite.x, palpite.y, mapaEscolhido]
          : null
        : [palpite.x, palpite.y];
    const tentativa = [...palpites, novo];
    // Diário: grava ANTES de mandar (recarregar a página não devolve a rodada).
    if (modo === 'diario' && !arquivo && st.daily) {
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
      if (modo === 'diario' && !arquivo) {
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
    if (arquivo) {
      st.arquivo = { ...(st.arquivo ?? {}), [dia]: { key: dia, palpites: [...palpites], rodadas: view.rodadas, score: view.score, finishedAt: Date.now() } };
      persist();
    } else if (modo === 'diario') {
      if (!st.dailies[today] || !st.dailies[today].rodadas.length) {
        st.dailies[today] = { key: today, palpites: [...palpites], rodadas: view.rodadas, score: view.score, finishedAt: Date.now() };
      }
      st.daily = null;
      persist();
      queueResult(today, { mode: 'mapas_daily', palpites: st.dailies[today].palpites.map((p) => (p ? [p[0], p[1]] : null)) });
    } else {
      st.soloJogadas++;
      const total = totalComMultiplicador(view.rodadas, mult);
      st.soloRecorde = Math.max(st.soloRecorde, total);
      st.recordes = { ...(st.recordes ?? {}), [chave]: Math.max(st.recordes?.[chave] ?? 0, total) };
      persist();
    }
    renderFim(view.rodadas, modo === 'diario' ? view.score : totalComMultiplicador(view.rodadas, mult));
  }

  function renderFim(rs: RodadaRevelada[], score: number) {
    if (disposed) return;
    mm?.destroy();
    mm = null;
    const diario = modo === 'diario';
    const hoje = diario && !arquivo;
    const texto = hoje ? shareMapasText({ key: today, score, max: PONTOS_MAX_PARTIDA, grid: gradeMapas(rs) }) : '';
    const seqDias = hoje ? sequenciaMapas(st.dailies, today) : null;
    const m = diario ? 1 : mult;
    const linhas = rs
      .map(
        (r, i) => `<li class="res-row"><div class="res-top">
            <span class="res-n">${i + 1}</span>
            <span class="res-q">${esc(nomeExibido(r))} <span class="muted">· ${esc(mapaDe(r.mapa).nome)}</span></span>
            <span class="res-pts">${formatPoints(pontosComMultiplicador(r.pontos, m))}</span></div>
            <div class="res-a muted">Distância: ${distTexto(r)}${m !== 1 && r.pontos > 0 ? ` · ${formatPoints(r.pontos)} pts ${fmtX(m)}` : ''}</div></li>`,
      )
      .join('');
    root.innerHTML = `<section class="card result mapas">
        ${cabecalho()}
        <p class="big-score"><b>${formatPoints(score)}</b> <span>/ ${formatPoints(maximo)}</span></p>
        ${diario ? '' : `<p class="mp-dif-res">Jogo: <b>${esc(nomeJogo(variante, difSolo))}</b> · ${esc(regrasTexto())}</p>`}
        <p class="squares" aria-hidden="true">${gradeMapas(rs)}</p>
        <p class="lead">${veredito(score, maximo)}${diario ? '' : ` Recorde em ${esc(nomeJogo(variante, difSolo))}: <b>${formatPoints(st.recordes?.[chave] ?? score)}</b>.`}</p>
        ${seqDias && seqDias.atual ? `<p class="mp-seq">🔥 <b>${seqDias.atual}</b> ${seqDias.atual === 1 ? 'dia' : 'dias seguidos'} no diário${seqDias.melhor > seqDias.atual ? ` · recorde: ${seqDias.melhor}` : ''}</p>` : ''}
        ${arquivo ? `<p class="muted">Arquivo · ${formatDateBR(dia)} · não vale para o ranking nem para a sequência.</p>` : ''}
        ${hoje ? fimDoDiaHtml({ feito: 'Diário de mapas de hoje concluído', proximo: 'Próximo diário' }) : ''}
        ${
          hoje
            ? `<div class="share">
                <pre class="share-text" aria-label="Texto para compartilhar">${esc(texto)}</pre>
                <button class="btn primary" data-act="share">Compartilhar resultado</button>
                <p class="fine" role="status" data-share-status>O card não mostra os lugares — sem spoiler.</p>
              </div>
              <div data-rk-panel></div>`
            : ''
        }
        <div class="hero-actions">
          ${diario ? '<a class="btn primary" href="#/mapas">Jogos de mapas</a><a class="btn" href="#/mapas/arquivo">📚 Arquivo de diários</a>' : '<button class="btn primary" data-act="nova">Jogar de novo</button>'}
          ${diario ? '' : `<a class="btn" href="${raizJogo(variante)}">Trocar dificuldade</a>`}
          ${diario ? '' : `<a class="btn" href="#/mapas/diario">${st.dailies[today] ? 'Ver o diário de hoje' : 'Jogar o diário'}</a>`}
          <a class="btn" href="#/1x1/novo/mapas">⚔️ Desafiar no 1x1</a>
        </div>
      </section>
      ${diario ? '<div data-mp-stats></div>' : ''}
      ${rs.length ? `<section class="card"><h2>Rodada a rodada</h2><ol class="res-list">${linhas}</ol></section>` : ''}
      ${creditosMapas()}`;
    pararStats();
    if (diario) {
      const meus = registro()?.palpites ?? palpites;
      pararStats = montarStatsMapas(root.querySelector('[data-mp-stats]'), { date: dia, score, meus });
    }
    root.querySelector('[data-act="share"]')?.addEventListener('click', () => {
      void shareOrCopy(texto, root.querySelector<HTMLElement>('[data-share-status]')!);
    });
    root.querySelector('[data-act="nova"]')?.addEventListener('click', () => void iniciar());
    if (hoje) mountRankingPanel(root.querySelector('[data-rk-panel]'), 'mapas_daily', today);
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
    pararStats();
    mm?.destroy();
    root.removeEventListener('click', mesmoHash);
    if (relogio !== undefined) window.clearInterval(relogio);
  };
}

export interface MapasMenuOptions {
  /** "jogos": escolher o jogo; "fotos"/"callouts": escolher a dificuldade desse jogo. */
  tela: 'jogos' | Variante;
  today: string;
}

function cardMenu(o: { href: string; emoji: string; nome: string; desc: string; status: string; hue: number; badge?: string; attrs?: string; largo?: boolean }): string {
  return `<div class="mode-wrap${o.largo ? ' mode-wide' : ''}" style="--hue:${o.hue}"><a class="mode" href="${esc(o.href)}"${o.attrs ?? ''}>
      <span class="mode-emoji" aria-hidden="true">${o.emoji}</span>
      <span class="mode-body">
        <span class="mode-name">${esc(o.nome)}${o.badge ? ` <span class="mode-badge">${esc(o.badge)}</span>` : ''}</span>
        <span class="mode-desc">${esc(o.desc)}</span>
        <span class="mode-status">${esc(o.status)}</span>
      </span>
      <span class="mode-go" aria-hidden="true">→</span>
    </a></div>`;
}

/**
 * Telas de escolha do modo Mapas, antes de entrar num jogo:
 *   #/mapas            Fotos, Callouts (dois jogos diferentes), diário, 1x1 e chat da live;
 *   #/mapas/fotos      a dificuldade do jogo de fotos (Difícil primeiro: é o padrão);
 *   #/mapas/callouts   a dificuldade do jogo de callouts.
 * Cada dificuldade é um jogo à parte, com o seu recorde.
 */
export function mountMapasMenu(root: HTMLElement, store: Store, opts: MapasMenuOptions): () => void {
  const st = store.mapas;
  const rec = (k: string) => st.recordes?.[k] ?? 0;
  const melhor = (v: Variante) => Math.max(0, ...dificuldadesDe(v).map((d) => rec(chaveJogo(v, d))));
  let corpo: string;
  if (opts.tela === 'jogos') {
    const feito = st.dailies[opts.today];
    const semanal = st.semanal?.[semanaDe(opts.today)];
    const seq = sequenciaMapas(st.dailies, opts.today);
    const bf = melhor('foto');
    const bc = melhor('nome');
    const extra = (href: string, emoji: string, nome: string, info: string, attrs = '') =>
      `<a class="mp-extra" href="${esc(href)}"${attrs}><span aria-hidden="true">${emoji}</span><b>${esc(nome)}</b>${info ? `<small>${esc(info)}</small>` : ''}</a>`;
    corpo = `<div class="mp-head"><div><p class="eyebrow">Mapas · Beta</p><h1>🗺️ Mapas</h1></div></div>
      <nav class="modes mp-menu" aria-label="Jogos de mapas">
        ${cardMenu({
          href: '#/mapas/diario',
          emoji: '📅',
          nome: `Diário de mapas #${dailyNumber(opts.today)}`,
          desc: `${RODADAS_MAPAS} fotos, as mesmas para todo mundo hoje. Uma tentativa; vale para o ranking.`,
          status: [feito ? `Hoje: ${formatPoints(feito.score)} pts ✓` : 'Diário de hoje disponível', seq.atual ? `🔥 ${seq.atual} ${seq.atual === 1 ? 'dia' : 'dias seguidos'}` : '']
            .filter(Boolean)
            .join(' · '),
          hue: 205,
          attrs: ' data-jogo="diario"',
          largo: true,
        })}
        <div class="mode-wide mp-menu-duelo">${dueloDestaqueHtml()}</div>
        ${cardMenu({
          href: '#/mapas/fotos',
          emoji: '📷',
          nome: 'Fotos',
          desc: 'Veja a foto e marque no minimapa de onde ela foi tirada.',
          status: bf ? `Melhor: ${formatPoints(bf)} pts` : 'Treino livre',
          hue: 182,
          attrs: ' data-jogo="fotos"',
        })}
        ${cardMenu({
          href: '#/mapas/callouts',
          emoji: '📍',
          nome: 'Lugares',
          desc: 'Veja o nome do lugar e marque no minimapa onde ele fica.',
          status: bc ? `Melhor: ${formatPoints(bc)} pts` : 'Treino livre',
          hue: 275,
          attrs: ' data-jogo="callouts"',
        })}
      </nav>
      <p class="mp-extras-tit">Mais</p>
      <nav class="mp-extras" aria-label="Mais jogos de mapas">
        ${extra('#/mapas/semanal', '🏆', 'Semanal', semanal?.enviado ? `${semanal.enviado.rank}º ✓` : semanal?.palpites.length ? 'em andamento' : '', ' data-jogo="semanal"')}
        ${extra('#/mapas/arquivo', '📚', 'Arquivo', `${archiveDates(opts.today).length} dias`)}
        ${extra('#/1x1/novo/mapas', '⚔️', '1x1', '')}
        ${extra('#/mapas/chat', '🎥', 'No chat da live', '')}
      </nav>
      <a class="mp-enviar" href="#/mapas/enviar">
        <span class="mp-enviar-ico" aria-hidden="true">📸</span>
        <span class="mp-enviar-txt"><b>Ajude o jogo a crescer: envie uma foto</b>
          <small>Quanto mais fotos, mais lugares novos para todo mundo adivinhar. As aprovadas entram no jogo com o seu apelido nos créditos.</small></span>
        <span class="mp-enviar-cta" aria-hidden="true">Enviar →</span>
      </a>`;
  } else {
    const v = opts.tela;
    const fotos = v === 'foto';
    corpo = `<div class="mp-head">
        <div><p class="eyebrow">Mapas · ${fotos ? 'Fotos' : 'Lugares'}</p><h1>${fotos ? '📷' : '📍'} Escolha a dificuldade</h1></div>
        <a class="btn small" href="#/mapas">← Jogos de mapas</a>
      </div>
      <p class="lead mp-lead">${
        fotos
          ? 'Quanto mais difícil, mais zoom num pedaço sorteado da foto, menos tempo — e mais pontos.'
          : 'Quanto mais difícil, menos tempo para achar o lugar — e mais pontos.'
      } Cada dificuldade tem o seu recorde.</p>
      <nav class="modes mp-menu mp-difs" aria-label="Dificuldade">
        ${dificuldadesDe(v).map((d) => {
          const { nome, mult, tempo, zoom, mapaOculto } = DIFICULDADES[d];
          const e = ESTILO_DIFICULDADE[d];
          const r = rec(chaveJogo(v, d));
          const info = [mapaOculto ? 'Mapa escondido' : '', fotos ? (zoom > 1 ? `Zoom ${fmtX(zoom)}` : 'Foto inteira') : '', tempo ? `${tempo} s` : 'Sem tempo', `pontos ${fmtX(mult)}`, `até ${formatPoints(maxPartida(d))}`]
            .filter(Boolean)
            .join(' · ');
          return cardMenu({
            href: hrefJogo(v, d),
            emoji: e.emoji,
            nome,
            badge: d === DIFICULDADE_PADRAO ? 'Padrão' : undefined,
            desc: fotos ? e.fotos : e.callouts,
            status: `${info}${r ? ` · recorde ${formatPoints(r)}` : ''}`,
            hue: e.hue,
            attrs: ` data-dificuldade="${d}"`,
            largo: true,
          });
        }).join('')}
      </nav>`;
  }
  root.innerHTML = `<section class="card mapas mp-escolha">${corpo}</section>${creditosMapas()}`;
  // O padrão já vem com o foco (Fotos; Difícil): Enter entra direto.
  root.querySelector<HTMLElement>(opts.tela === 'jogos' ? '[data-jogo="fotos"]' : `[data-dificuldade="${DIFICULDADE_PADRAO}"]`)?.focus({ preventScroll: true });
  return () => {};
}

/**
 * Arquivo do diário de mapas (#/mapas/arquivo): os dias desde o lançamento, do mais recente
 * ao mais antigo. Jogar um dia passado não vale para o ranking nem para a sequência; o
 * resultado mostra as estatísticas e o mapa de calor daquele dia.
 */
export function mountMapasArquivo(root: HTMLElement, store: Store, opts: { today: string }): () => void {
  const st = store.mapas;
  const seq = sequenciaMapas(st.dailies, opts.today);
  const dias = archiveDates(opts.today);
  const linhas = dias.length
    ? dias
        .map((k) => {
          const noDia = st.dailies[k];
          const rec = noDia ?? st.arquivo?.[k];
          const status = rec?.rodadas.length
            ? `<span class="arc-score">${formatPoints(rec.score)} pts</span> <span class="arc-sq">${gradeMapas(rec.rodadas)}</span>${noDia ? '' : ' <span class="muted">· arquivo</span>'}`
            : '<span class="muted">Não jogado</span>';
          return `<li class="arc-row">
              <div><b>#${dailyNumber(k)}</b> · ${formatDateBR(k)}</div>
              <div class="arc-status">${status}</div>
              <div class="arc-actions"><a class="btn small${rec?.rodadas.length ? '' : ' primary'}" href="#/mapas/diario/${k}">${rec?.rodadas.length ? 'Ver' : 'Jogar'}</a></div>
            </li>`;
        })
        .join('')
    : '<li class="muted">Ainda não há diários anteriores. Volte amanhã!</li>';
  root.innerHTML = `<section class="card mapas">
      <div class="mp-head">
        <div><p class="eyebrow">Mapas · Diário</p><h1>📚 Arquivo de diários</h1></div>
        <a class="btn small" href="#/mapas">← Jogos de mapas</a>
      </div>
      <p class="lead mp-lead">Jogue os diários que você perdeu. Valem só para você: não entram no ranking nem na sequência. No fim, veja
        onde todo mundo marcou cada foto.</p>
      <p class="mp-seq">${seq.atual ? `🔥 Sequência atual: <b>${seq.atual}</b> ${seq.atual === 1 ? 'dia' : 'dias'}` : 'Sem sequência no momento'}${seq.melhor ? ` · recorde: <b>${seq.melhor}</b>` : ''}
        · <a href="#/mapas/diario">${st.dailies[opts.today] ? 'Ver o diário de hoje' : 'Jogar o diário de hoje'}</a></p>
      <ol class="arc-list">${linhas}</ol>
    </section>${creditosMapas()}`;
  return () => {};
}

function veredito(score: number, max = PONTOS_MAX_PARTIDA): string {
  const pct = max > 0 ? score / max : 0;
  if (pct >= 0.85) return 'Radiante. Você conhece cada canto.';
  if (pct >= 0.65) return 'Imortal! Mapa na palma da mão.';
  if (pct >= 0.45) return 'Diamante. Bom senso de mapa.';
  if (pct >= 0.25) return 'Ouro. Dá para treinar os nomes dos lugares!';
  return 'Ferro… hora de abrir o modo prática.';
}
