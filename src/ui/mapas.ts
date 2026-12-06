import dadosJson from '../data/mapas.json';
import { dailyNumber, formatDateBR, msUntilNextDaily } from '../game/daily';
import {
  DIFICULDADES,
  RODADAS_MAPAS,
  avaliar,
  ehDificuldade,
  estiloRecorte,
  maxPartida,
  nomeExibido,
  pontosBase,
  sortearRecorte,
  cliqueParaNorm,
  gradeMapas,
  locaisDaVariante,
  rodadasAleatorias,
  rodadasDoDia,
  totalMapas,
  type DadosMapas,
  type Dificuldade,
  type Local,
  type LocalFoto,
  type Ponto,
  type Recorte,
  type RodadaMapas,
  type Variante,
} from '../game/mapas';
import { formatPoints } from '../game/scoring';
import { shareMapasText } from '../game/share';
import { saveStore, type Store } from '../game/storage';
import { esc, shareOrCopy } from './html';

const dados = dadosJson as unknown as DadosMapas;

/** Fotos e minimapas são servidos pelo próprio site (public/mapas), respeitando o BASE_PATH do build. */
export const urlAsset = (caminho: string) => `${import.meta.env.BASE_URL}${caminho.replace(/^\/+/, '')}`;

export interface MapasOptions {
  modo: 'solo' | 'diario';
  /** Data de hoje em America/Sao_Paulo (AAAA-MM-DD). */
  today: string;
}

const VARIANTE_KEY = 'trivia-vlr:mapas-variante';

function lerVariante(): Variante {
  try {
    return localStorage.getItem(VARIANTE_KEY) === 'nome' ? 'nome' : 'foto';
  } catch {
    return 'foto';
  }
}

function gravarVariante(v: Variante) {
  try {
    localStorage.setItem(VARIANTE_KEY, v);
  } catch {
    /* sem storage: só não lembra a escolha */
  }
}

const DIFICULDADE_KEY = 'trivia-vlr:mapas-dificuldade';

function lerDificuldade(): Dificuldade {
  try {
    const v = localStorage.getItem(DIFICULDADE_KEY);
    return ehDificuldade(v) ? v : 'facil';
  } catch {
    return 'facil';
  }
}

function gravarDificuldade(d: Dificuldade) {
  try {
    localStorage.setItem(DIFICULDADE_KEY, d);
  } catch {
    /* sem storage: só não lembra a escolha */
  }
}

const mapaDe = (id: string) => dados.mapas.find((m) => m.id === id)!;
const temFoto = (l: Local): l is LocalFoto => 'foto' in l;
const fmtDist = (d: number | null) => (d === null ? '—' : `${d} px`);

/** Créditos e aviso da Riot (aparece no fim da tela do modo). */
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
 * Monta o modo Mapas. Solo: N rodadas aleatórias (mapas variados), com o seletor
 * "Com foto" / "Só o nome". Diário: as mesmas N rodadas (com foto) para todo mundo no dia,
 * uma tentativa (cada rodada respondida fica gravada na hora em `store.mapas`).
 * Tudo roda no navegador: as posições vêm de src/data/mapas.json (não há gabarito secreto).
 */
export function mountMapas(root: HTMLElement, store: Store, opts: MapasOptions): () => void {
  const { modo, today } = opts;
  const st = store.mapas;
  let disposed = false;
  let variante: Variante = modo === 'diario' ? 'foto' : lerVariante();
  /** Escolha do seletor (lembrada); só vale no solo com foto. */
  let dificuldadeEscolhida: Dificuldade = lerDificuldade();
  /** Dificuldade da partida em jogo: o diário e o "Só o nome" são sempre fáceis. */
  const dificuldade = (): Dificuldade => (modo === 'solo' && variante === 'foto' ? dificuldadeEscolhida : 'facil');
  /** Dificuldade com que a partida atual começou (vale para o resultado). */
  let difPartida: Dificuldade = 'facil';
  let locais: Local[] = [];
  /** Recorte da foto de cada rodada: sorteado uma vez em novaSolo(), reaproveitado em todo render/resize. */
  let recortes: Recorte[] = [];
  let rodadas: RodadaMapas[] = [];
  /** Palpite atual (ainda não confirmado) da rodada em jogo. */
  let palpite: Ponto | null = null;
  /** A rodada atual já foi confirmada (mostrando a resposta). */
  let revelada = false;
  const persist = () => saveStore(store);

  function novaSolo() {
    locais = rodadasAleatorias(locaisDaVariante(dados, variante), RODADAS_MAPAS, st.recentes);
    difPartida = dificuldade();
    recortes = locais.map(() => sortearRecorte(DIFICULDADES[difPartida].zoom));
    st.recentes = [...locais.map((l) => l.id), ...st.recentes.filter((id) => !locais.some((l) => l.id === id))].slice(0, 60);
    persist();
    rodadas = [];
    palpite = null;
    revelada = false;
  }

  function iniciar() {
    if (modo === 'diario') {
      locais = rodadasDoDia(today, dados);
      difPartida = 'facil';
      recortes = locais.map(() => sortearRecorte(1));
      const feito = st.dailies[today];
      if (feito) return renderFim(feito.rodadas);
      if (!st.daily || st.daily.key !== today) {
        st.daily = { key: today, rodadas: [] };
        persist();
      }
      rodadas = st.daily.rodadas;
      palpite = null;
      revelada = false;
      if (rodadas.length >= locais.length) return terminar();
    } else novaSolo();
    render();
  }

  const atual = () => locais[rodadas.length - (revelada ? 1 : 0)];
  const indice = () => rodadas.length - (revelada ? 1 : 0);

  function cabecalho(): string {
    const n = dailyNumber(today);
    return `<div class="mp-head">
        <div>
          <p class="eyebrow">Mapas · Beta</p>
          <h1>🗺️ Mapas</h1>
        </div>
        <nav class="mp-tabs" aria-label="Modo">
          <a href="#/mapas"${modo === 'solo' ? ' aria-current="page"' : ''}>Solo</a>
          <a href="#/mapas/diario"${modo === 'diario' ? ' aria-current="page"' : ''}>Diário #${n}</a>
        </nav>
      </div>`;
  }

  function seletor(): string {
    if (modo !== 'solo') return `<p class="muted mp-sub">${formatDateBR(today)} · as mesmas ${RODADAS_MAPAS} fotos para todo mundo hoje · uma tentativa</p>`;
    const b = (v: Variante, rot: string) =>
      `<button type="button" class="mp-seg-btn" role="radio" aria-checked="${variante === v}" data-variante="${v}">${rot}</button>`;
    const seg = `<div class="mp-seg" role="radiogroup" aria-label="Variante">${b('foto', '📷 Com foto')}${b('nome', '🔤 Só o nome')}</div>`;
    if (variante !== 'foto') return seg;
    const d = (k: Dificuldade) => {
      const { nome, zoom, mult } = DIFICULDADES[k];
      const dica = zoom === 1 ? 'foto inteira' : `zoom ${fmtX(zoom)} num recorte aleatório`;
      return `<button type="button" class="mp-seg-btn" role="radio" aria-checked="${dificuldadeEscolhida === k}" data-dificuldade="${k}"
          title="${nome}: ${dica} · pontos ${fmtX(mult)}">${nome} <small>${fmtX(mult)}</small></button>`;
    };
    return `<div class="mp-seletores">${seg}<div class="mp-seg mp-seg-dif" role="radiogroup" aria-label="Dificuldade (zoom na foto)">${d('facil')}${d('medio')}${d('dificil')}</div></div>`;
  }

  function pontinhos(): string {
    return `<ol class="mp-dots" aria-label="Rodadas">${locais
      .map((_, i) => {
        const r = rodadas[i];
        const pb = r ? pontosBase(r) : 0;
        const cls = r ? (pb >= 900 ? 'top' : pb >= 500 ? 'bom' : pb > 0 ? 'meh' : 'zero') : i === indice() ? 'atual' : '';
        return `<li class="mp-dot ${cls}" title="Rodada ${i + 1}${r ? `: ${r.pontos} pts` : ''}"></li>`;
      })
      .join('')}</ol>`;
  }

  function render() {
    if (disposed) return;
    const loc = atual();
    const mapa = mapaDe(loc.mapa);
    const i = indice();
    const rec = recortes[i] ?? sortearRecorte(1);
    const zoomado = rec.zoom > 1;
    const est = estiloRecorte(rec);
    const pista = temFoto(loc)
      ? `<figure class="mp-foto${zoomado ? ' mp-foto-zoom' : ''}" data-foto>
          <img src="${esc(urlAsset(loc.foto))}" width="1280" height="720" draggable="false" decoding="async"
            style="width:${est.width};height:${est.height};left:${est.left};top:${est.top}"
            alt="Foto${zoomado ? ` (recorte com zoom ${fmtX(rec.zoom)})` : ''} de um lugar do mapa ${esc(mapa.nome)} — onde ela foi tirada?" />
          ${zoomado ? `<figcaption class="mp-foto-zoom-tag">${DIFICULDADES[difPartida].nome} · zoom ${fmtX(rec.zoom)}</figcaption>` : ''}
        </figure>`
      : `<div class="mp-nome-card"><span class="mp-nome-rot">Callout</span><b class="mp-nome">${esc(nomeExibido(loc))}</b><span class="mp-nome-mapa">${esc(mapa.nome)}</span></div>`;
    root.innerHTML = `<section class="card mapas">
        ${cabecalho()}
        ${seletor()}
        <div class="mp-status">
          <span>Rodada <b>${i + 1}</b> de ${locais.length}</span>
          ${pontinhos()}
          <span><b data-total>${formatPoints(totalMapas(rodadas))}</b> / ${formatPoints(maxPartida(difPartida, locais.length))} pts</span>
        </div>
        <div class="mp-jogo">
          <div class="mp-pista">${pista}</div>
          <div class="mp-lado">
            <p class="mp-mapa">Mapa: <b>${esc(mapa.nome)}</b></p>
            <div class="mp-minimapa" data-minimapa tabindex="0" role="application"
              aria-label="Minimapa de ${esc(mapa.nome)}. Clique ou toque onde fica o lugar; no teclado, setas movem o marcador e Enter confirma.">
              <img src="${esc(urlAsset(mapa.minimapa))}" width="1024" height="1024" alt="" draggable="false" />
              <svg class="mp-linha" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true"><line data-linha x1="0" y1="0" x2="0" y2="0" /></svg>
              <span class="mp-pin mp-pin-palpite" data-pin-palpite hidden></span>
              <span class="mp-pin mp-pin-certo" data-pin-certo hidden></span>
            </div>
            <div class="mp-acoes" data-acoes></div>
          </div>
        </div>
      </section>
      ${creditosMapas()}`;

    root.querySelectorAll<HTMLButtonElement>('[data-variante]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const v = btn.dataset.variante as Variante;
        if (v === variante) return;
        variante = v;
        gravarVariante(v);
        novaSolo();
        render();
      }),
    );
    root.querySelectorAll<HTMLButtonElement>('[data-dificuldade]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const d = btn.dataset.dificuldade;
        if (!ehDificuldade(d) || d === dificuldadeEscolhida) return;
        dificuldadeEscolhida = d;
        gravarDificuldade(d);
        novaSolo();
        render();
      }),
    );

    const mm = root.querySelector<HTMLElement>('[data-minimapa]')!;
    mm.addEventListener('click', (e) => {
      if (revelada) return;
      palpite = cliqueParaNorm(e.clientX, e.clientY, mm.getBoundingClientRect());
      desenhar();
    });
    mm.addEventListener('keydown', (e) => {
      const passo = e.shiftKey ? 0.05 : 0.01;
      const mov: Record<string, [number, number]> = { ArrowLeft: [-passo, 0], ArrowRight: [passo, 0], ArrowUp: [0, -passo], ArrowDown: [0, passo] };
      if (mov[e.key] && !revelada) {
        e.preventDefault();
        const p = palpite ?? { x: 0.5, y: 0.5 };
        const clamp = (n: number) => Math.min(1, Math.max(0, n));
        palpite = { x: clamp(p.x + mov[e.key][0]), y: clamp(p.y + mov[e.key][1]) };
        desenhar();
      } else if ((e.key === 'Enter' || e.key === ' ') && palpite && !revelada) {
        e.preventDefault();
        confirmar();
      }
    });
    desenhar();
  }

  /** Atualiza marcadores, linha e botões sem redesenhar a tela (a foto não pisca). */
  function desenhar() {
    const loc = atual();
    const pin = (sel: string, p: Ponto | null) => {
      const el = root.querySelector<HTMLElement>(sel);
      if (!el) return;
      el.hidden = !p;
      if (p) {
        el.style.left = `${p.x * 100}%`;
        el.style.top = `${p.y * 100}%`;
      }
    };
    const r = revelada ? rodadas[rodadas.length - 1] : null;
    // Depois de confirmar, a foto abre inteira (só para conferir; o palpite já foi dado).
    const foto = root.querySelector<HTMLElement>('[data-foto]');
    if (foto?.classList.contains('mp-foto-zoom')) foto.classList.toggle('mp-foto-revelada', revelada);
    pin('[data-pin-palpite]', revelada ? (r?.palpite ?? null) : palpite);
    pin('[data-pin-certo]', revelada ? loc : null);
    const linha = root.querySelector<SVGLineElement>('[data-linha]');
    if (linha) {
      const a = r?.palpite;
      linha.style.display = revelada && a ? '' : 'none';
      if (revelada && a) {
        linha.setAttribute('x1', String(a.x));
        linha.setAttribute('y1', String(a.y));
        linha.setAttribute('x2', String(loc.x));
        linha.setAttribute('y2', String(loc.y));
      }
    }
    const acoes = root.querySelector<HTMLElement>('[data-acoes]')!;
    if (!revelada) {
      acoes.innerHTML = `<button type="button" class="btn primary big mp-confirmar" data-confirmar${palpite ? '' : ' disabled'}>
          ${palpite ? 'Confirmar palpite' : 'Clique no minimapa'}</button>`;
      acoes.querySelector('[data-confirmar]')!.addEventListener('click', confirmar);
      return;
    }
    const ultima = rodadas.length >= locais.length;
    acoes.innerHTML = `<div class="mp-revela" role="status">
        <p class="mp-revela-nome">${esc(nomeExibido(loc))}</p>
        <p class="mp-revela-num"><span>a <b>${fmtDist(r!.dist)}</b></span><span class="mp-revela-pts">+${formatPoints(r!.pontos)} pts${r!.base !== undefined ? ` <small>(${formatPoints(r!.base)} ${fmtX(DIFICULDADES[difPartida].mult)})</small>` : ''}</span></p>
      </div>
      <button type="button" class="btn primary big mp-confirmar" data-proxima>${ultima ? 'Ver resultado' : 'Próxima rodada →'}</button>`;
    const prox = acoes.querySelector<HTMLButtonElement>('[data-proxima]')!;
    prox.addEventListener('click', () => {
      if (ultima) return terminar();
      revelada = false;
      palpite = null;
      render();
      root.querySelector<HTMLElement>('[data-minimapa]')?.focus({ preventScroll: true });
    });
    prox.focus({ preventScroll: true });
  }

  function confirmar() {
    if (revelada || !palpite) return;
    const loc = atual();
    const res = avaliar(loc, palpite, DIFICULDADES[difPartida].mult);
    rodadas.push(res);
    revelada = true;
    if (modo === 'diario' && st.daily) {
      st.daily.rodadas = rodadas;
      persist();
    }
    const total = root.querySelector<HTMLElement>('[data-total]');
    if (total) total.textContent = formatPoints(totalMapas(rodadas));
    const dots = root.querySelector<HTMLElement>('.mp-dots');
    if (dots) dots.outerHTML = pontinhos();
    desenhar();
    // Já baixa a próxima foto enquanto o jogador olha a resposta.
    const prox = locais[rodadas.length];
    if (prox && temFoto(prox)) new Image().src = urlAsset(prox.foto);
  }

  function terminar() {
    const score = totalMapas(rodadas);
    if (modo === 'diario') {
      if (!st.dailies[today]) st.dailies[today] = { key: today, rodadas: [...rodadas], score, finishedAt: Date.now() };
      st.daily = null;
    } else {
      st.soloJogadas++;
      st.soloRecorde = Math.max(st.soloRecorde, score);
    }
    persist();
    renderFim(rodadas);
  }

  function renderFim(rs: RodadaMapas[]) {
    if (disposed) return;
    const score = totalMapas(rs);
    const diario = modo === 'diario';
    const dif = diario ? 'facil' : difPartida;
    const max = maxPartida(dif, rs.length || RODADAS_MAPAS);
    const texto = diario ? shareMapasText({ key: today, score, max, grid: gradeMapas(rs) }) : '';
    const difInfo = DIFICULDADES[dif];
    const linhaDif =
      !diario && variante === 'foto'
        ? `<p class="mp-dif-res">Dificuldade: <b>${difInfo.nome}</b> · ${difInfo.zoom === 1 ? 'foto inteira' : `zoom ${fmtX(difInfo.zoom)}`} · pontos ${fmtX(difInfo.mult)}</p>`
        : '';
    const linhas = rs
      .map((r, i) => {
        const loc = locais.find((l) => l.id === r.id) ?? [...dados.fotos, ...dados.callouts].find((l) => l.id === r.id);
        const mapa = loc ? mapaDe(loc.mapa).nome : '';
        return `<li class="res-row"><div class="res-top">
            <span class="res-n">${i + 1}</span>
            <span class="res-q">${esc(loc ? nomeExibido(loc) : r.id)} <span class="muted">· ${esc(mapa)}</span></span>
            <span class="res-pts">${formatPoints(r.pontos)}</span></div>
            <div class="res-a muted">Distância: ${fmtDist(r.dist)}${r.base !== undefined ? ` · ${formatPoints(r.base)} pts × ${fmtX(difInfo.mult).replace('×', '')}` : ''}</div></li>`;
      })
      .join('');
    root.innerHTML = `<section class="card result mapas">
        ${cabecalho()}
        <p class="big-score"><b>${formatPoints(score)}</b> <span>/ ${formatPoints(max)}</span></p>
        ${linhaDif}
        <p class="squares" aria-hidden="true">${gradeMapas(rs)}</p>
        <p class="lead">${veredito(score, max)}${diario ? '' : ` Recorde no solo: <b>${formatPoints(st.soloRecorde)}</b>.`}</p>
        ${
          diario
            ? `<div class="share">
                <pre class="share-text" aria-label="Texto para compartilhar">${esc(texto)}</pre>
                <button class="btn primary" data-act="share">Compartilhar resultado</button>
                <p class="fine" role="status" data-share-status>O card não mostra os lugares — sem spoiler.</p>
              </div>
              <p class="muted">Próximo diário em <b data-countdown>--:--:--</b> (meia-noite de Brasília). O diário de mapas fica só neste navegador (não entra no ranking).</p>`
            : ''
        }
        <div class="hero-actions">
          ${diario ? '<a class="btn primary" href="#/mapas">Jogar o solo</a>' : '<button class="btn primary" data-act="nova">Jogar de novo</button>'}
          ${diario ? '' : `<a class="btn" href="#/mapas/diario">${st.dailies[today] ? 'Ver o diário de hoje' : 'Jogar o diário'}</a>`}
          <a class="btn" href="#/">Todos os jogos</a>
        </div>
      </section>
      <section class="card"><h2>Rodada a rodada</h2><ol class="res-list">${linhas}</ol></section>
      ${creditosMapas()}`;
    root.querySelector('[data-act="share"]')?.addEventListener('click', () => {
      void shareOrCopy(texto, root.querySelector<HTMLElement>('[data-share-status]')!);
    });
    root.querySelector('[data-act="nova"]')?.addEventListener('click', () => {
      novaSolo();
      render();
    });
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

  let relogio: number | undefined;
  // Clicar na aba/menu da tela em que já se está (mesmo hash) não dispara o roteador: recomeça aqui.
  const mesmoHash = (e: Event) => {
    const a = (e.target as HTMLElement).closest?.('a');
    if (!a || a.getAttribute('href') !== location.hash || !root.contains(a)) return;
    e.preventDefault();
    if (relogio !== undefined) window.clearInterval(relogio);
    relogio = undefined;
    iniciar();
  };
  root.addEventListener('click', mesmoHash);
  iniciar();
  return () => {
    disposed = true;
    root.removeEventListener('click', mesmoHash);
    if (relogio !== undefined) window.clearInterval(relogio);
  };
}

/** 1.25 → "1,25×". */
const fmtX = (n: number) => `${String(Math.round(n * 100) / 100).replace('.', ',')}×`;

function veredito(score: number, max: number): string {
  const pct = max > 0 ? score / max : 0;
  if (pct >= 0.85) return 'Radiante. Você conhece cada canto.';
  if (pct >= 0.65) return 'Imortal! Mapa na palma da mão.';
  if (pct >= 0.45) return 'Diamante. Bom senso de mapa.';
  if (pct >= 0.25) return 'Ouro. Dá para treinar os callouts!';
  return 'Ferro… hora de abrir o modo prática.';
}
