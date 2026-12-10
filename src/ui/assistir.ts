import { RODADA_DUELO_MS, fmtMult, type DueloRodada, type DueloView } from '../game/duelo';
import { REGRAS_DUELO, nomeExibido } from '../game/mapas';
import { formatPoints } from '../game/scoring';
import { getAccount, onlineEnabled } from '../online/api';
import { watchRoom, type RoomView } from '../online/live';
import { hrefPerfil } from '../online/ranked';
import { vidaHtml } from './duelo';
import { esc } from './html';
import { mapaDe, pistaHtml, pistaInteira, urlAsset } from './mapas';
import { minimapaHtml, montarMinimapa, type Marca, type Minimapa } from './minimapa';

/**
 * #/assistir/<código> — assistir a uma partida do Duelo de Mapas de um amigo. A tela pede o estado
 * ao servidor a cada 2 s. Com a rodada aberta aparecem só a pista, o relógio e quem já palpitou;
 * os palpites e a resposta só aparecem quando a rodada fecha (como para os próprios jogadores).
 */

export const ASSISTIR_MS = 2000;

type Vista = RoomView<DueloView>;
const distTexto = (r: Pick<DueloRodada, 'dist' | 'mapaErrado'>) => (r.mapaErrado ? `mapa errado (${esc(mapaDe(r.mapaErrado).nome)})` : r.dist === null ? 'sem palpite' : `a ${r.dist} px`);

/** Muda quando a tela precisa ser redesenhada (o relógio e o "já palpitou" são atualizados por fora). */
export const chaveAssistir = (v: Vista) => `${v.phase}|${v.matchNo}|${v.game?.round ?? -1}|${v.game ? v.game.revealUntil !== null : ''}|${v.players.map((p) => p.connected).join()}`;

/** O placar dos dois (o assento 0 à esquerda). `ultima` = rodada fechada sendo mostrada. */
function placarHtml(v: Vista, g: DueloView, ultima: DueloRodada | null): string {
  const [a, b] = v.players;
  const liga = (i: number) => (v.ranked ? (v.leagues?.[i] ?? null) : undefined);
  const st = (quem: 'me' | 'opp') => {
    if (ultima) return { status: `${formatPoints(quem === 'me' ? ultima.pontos : ultima.opp.pontos)} pts na rodada`, statusClass: ultima.alvo && ultima.alvo !== quem ? 'du-st-ok' : '' };
    const ja = quem === 'me' ? g.atual?.euPalpitei : g.atual?.oppPalpitou;
    return ja ? { status: '✓ já palpitou', statusClass: 'du-st-ok' } : { status: 'pensando…' };
  };
  const golpe = (quem: 'me' | 'opp') => (ultima && ultima.alvo === quem ? ultima.dano : 0);
  // "du-me" só pinta o lado esquerdo; o "você" do placar não aparece para quem assiste.
  return `<div class="du-placar as-placar">
      ${vidaHtml(a.nickname, g.vida.me, g.vidaMax, { golpe: golpe('me'), sequencia: g.sequencia.me, offline: !a.connected, liga: liga(0), ...st('me') }).replace('du-opp', 'du-me')}
      <span class="du-vs" aria-hidden="true">VS</span>
      ${vidaHtml(b.nickname, g.vida.opp, g.vidaMax, { golpe: golpe('opp'), sequencia: g.sequencia.opp, offline: !b.connected, liga: liga(1), ...st('opp') }).replace('data-du-st="opp"', 'data-du-st="opp2"')}
    </div>`;
}

export function assistirHtml(v: Vista): string {
  const [a, b] = v.players;
  const titulo = `<div class="as-topo"><p class="eyebrow"><span class="as-aovivo">${v.phase === 'finished' ? 'Encerrada' : '● Ao vivo'}</span> ${v.ranked ? 'Competitivo' : '1x1'} · Duelo de Mapas</p>
      <h1><a href="${hrefPerfil(a.nickname)}">${esc(a.nickname)}</a> <small>contra</small> <a href="${hrefPerfil(b.nickname)}">${esc(b.nickname)}</a></h1></div>`;
  const g = v.game;
  if (!g || (v.phase !== 'playing' && v.phase !== 'finished')) return `${titulo}<p class="muted live-pulse">A partida ainda vai começar…</p>`;
  if (v.phase === 'finished') {
    const w = v.result?.winner;
    const linhas = g.rodadas
      .map(
        (r, i) => `<li class="res-row"><div class="res-top"><span class="res-n">${i + 1}</span><span class="res-q">${esc(nomeExibido(r))} <span class="muted">· ${esc(mapaDe(r.mapa).nome)}</span></span></div>
          <div class="duel-line${r.pontos > r.opp.pontos ? ' won' : ''}"><span class="duel-who">${esc(a.nickname)}</span><span class="duel-ans">${distTexto(r)}</span><span class="res-pts">${formatPoints(r.pontos)}</span></div>
          <div class="duel-line${r.opp.pontos > r.pontos ? ' won' : ''}"><span class="duel-who">${esc(b.nickname)}</span><span class="duel-ans">${distTexto(r.opp)}</span><span class="res-pts">${formatPoints(r.opp.pontos)}</span></div></li>`,
      )
      .join('');
    return `${titulo}<div class="mapas live-mapas duelo">${placarHtml(v, g, null).replace(/pensando…/g, '')}</div>
      <p class="as-fim">${w === null || w === undefined ? 'Deu empate.' : `🏆 <b>${esc(v.players[w].nickname)}</b> venceu.`}</p>
      ${linhas ? `<h2>Rodada a rodada</h2><ol class="res-list">${linhas}</ol>` : ''}`;
  }
  if (g.revealUntil !== null || !g.atual) {
    const r = g.rodadas[g.rodadas.length - 1];
    if (!r) return `${titulo}<p class="muted">Carregando a rodada…</p>`;
    const mapa = mapaDe(r.mapa);
    const golpe =
      r.alvo === null ? 'Empate na rodada: ninguém perde vida.' : `${esc(r.alvo === 'opp' ? a.nickname : b.nickname)} tirou <b>${formatPoints(r.dano)}</b> de vida de ${esc(r.alvo === 'opp' ? b.nickname : a.nickname)} <small>(${fmtMult(r.mult)})</small>`;
    return `${titulo}<div class="mapas live-mapas duelo">${placarHtml(v, g, r)}
      <p class="mp-status"><span>Rodada <b>${g.round + 1}</b> de até ${g.total}</span></p>
      <div class="mp-jogo"><div class="mp-pista">${pistaHtml(r.foto ? { mapa: r.mapa, foto: r.foto, det: r.det } : { mapa: r.mapa, nome: r.nome, nomePt: r.nomePt })}</div>
        <div class="mp-lado"><p class="mp-mapa">Mapa: <b>${esc(mapa.nome)}</b></p>${minimapaHtml(mapa, urlAsset(mapa.minimapa))}
          <div class="mp-acoes"><div class="mp-revela du-revela" role="status">
            <p class="mp-revela-nome">${esc(nomeExibido(r))} <span class="muted">· ${esc(mapa.nome)}</span></p>
            <p class="mp-revela-num"><span>${esc(a.nickname)}: <b>${distTexto(r)}</b></span><span class="mp-revela-pts">${formatPoints(r.pontos)} pts</span></p>
            <p class="mp-revela-num"><span>${esc(b.nickname)}: <b>${distTexto(r.opp)}</b></span><span class="mp-revela-pts">${formatPoints(r.opp.pontos)} pts</span></p>
            <p class="du-golpe-txt">${golpe}</p>
          </div></div>
          <p class="live-pulse">Próxima rodada em <b data-as-next></b>…</p></div></div></div>`;
  }
  const at = g.atual;
  return `${titulo}<div class="mapas live-mapas duelo">${placarHtml(v, g, null)}
    <p class="mp-status"><span>Rodada <b>${g.round + 1}</b> de até ${g.total}</span></p>
    <div class="mp-jogo"><div class="mp-pista">${pistaHtml(at, { ...REGRAS_DUELO, nome: 'Detalhe', zoom: at.zoom }, g.sal)}
        <div class="mp-tempo"><span class="mp-tempo-barra"><span data-as-bar></span></span><b data-as-sec></b></div></div>
      <div class="mp-lado"><p class="mp-mapa">${at.oculto ? 'Mapa escondido: eles também precisam acertar o mapa.' : `Mapa: <b>${esc(mapaDe(at.mapa).nome)}</b>`}</p>
        <p class="as-espera muted">Os dois estão palpitando. Os palpites e o lugar certo aparecem quando a rodada fechar.</p></div></div></div>`;
}

export function mountAssistir(main: HTMLElement, code: string): () => void {
  let alive = true;
  let v: Vista | null = null;
  let chave = '';
  let offset = 0;
  let mm: Minimapa | null = null;
  let poll: number | undefined;
  let relogio: number | undefined;

  const casca = (corpo: string) => `<section class="card live as">${corpo}<p class="as-voltar"><a class="btn" href="#/ranked">← Competitivo</a></p></section>`;
  if (!onlineEnabled() || !getAccount()) {
    main.innerHTML = casca('<h1>Assistir partida</h1><p class="muted">Entre na sua conta para assistir às partidas dos seus amigos.</p>');
    return () => {};
  }

  function draw() {
    if (!v) return;
    mm?.destroy();
    mm = null;
    main.innerHTML = casca(assistirHtml(v));
    const g = v.game;
    const el = main.querySelector<HTMLElement>('[data-minimapa]');
    const r = g?.rodadas[g.rodadas.length - 1];
    if (el && g && r && v.phase === 'playing') {
      pistaInteira(main);
      mm = montarMinimapa(el);
      const marcas: Marca[] = [];
      if (r.opp.palpite && !r.opp.mapaErrado) marcas.push({ p: { x: r.opp.palpite[0], y: r.opp.palpite[1] }, tipo: 'outro', rotulo: v.players[1].nickname });
      if (r.palpite && !r.mapaErrado) marcas.push({ p: { x: r.palpite[0], y: r.palpite[1] }, tipo: 'palpite', rotulo: v.players[0].nickname });
      mm.revelar(r, marcas);
    }
    tick();
  }

  /** Relógio e "já palpitou", sem redesenhar a tela. */
  function tick() {
    const g = v?.game;
    if (!v || !g || v.phase !== 'playing') return;
    const now = Date.now() + offset;
    const next = main.querySelector<HTMLElement>('[data-as-next]');
    if (next && g.revealUntil !== null) next.textContent = `${Math.max(0, Math.ceil((g.revealUntil - now) / 1000))}s`;
    const bar = main.querySelector<HTMLElement>('[data-as-bar]');
    const sec = main.querySelector<HTMLElement>('[data-as-sec]');
    if (!bar || !sec || !g.atual) return;
    const left = Math.max(0, g.roundEnd - now);
    bar.style.width = `${Math.min(100, (left / RODADA_DUELO_MS) * 100)}%`;
    sec.textContent = `${Math.ceil(left / 1000)}s`;
    for (const [sel, ja] of [['opp', g.atual.euPalpitei], ['opp2', g.atual.oppPalpitou]] as const) {
      const el = main.querySelector<HTMLElement>(`[data-du-st="${sel}"]`);
      if (!el || el.textContent === 'desconectado') continue;
      const txt = ja ? '✓ já palpitou' : 'pensando…';
      if (el.textContent !== txt) el.textContent = txt;
      el.classList.toggle('du-st-ok', ja);
    }
  }

  async function load() {
    if (!alive) return;
    if (!document.hidden || !v) {
      const r = await watchRoom(code);
      if (!alive) return;
      if (!r.ok) {
        // Rede ou servidor ocupado: tenta de novo; o resto (sem permissão, sala sumiu) para aqui.
        if (r.status === 0 || r.status === 429 || r.status >= 500) {
          if (!v) main.innerHTML = casca('<h1>Assistir partida</h1><p class="muted">Sem conexão com o servidor agora. Tentando de novo…</p>');
        } else {
          main.innerHTML = casca(`<h1>Assistir partida</h1><p class="muted">${esc(v && r.status === 404 ? 'A sala desta partida já foi encerrada.' : r.status === 404 ? 'Essa partida não foi encontrada. Ela pode já ter acabado.' : r.error.charAt(0).toUpperCase() + r.error.slice(1) + '.')}</p>`);
          return;
        }
      } else {
        v = r.data as Vista;
        offset = v.serverNow - Date.now();
        const k = chaveAssistir(v);
        if (k !== chave) {
          chave = k;
          draw();
        } else tick();
        // Partida encerrada não muda mais.
        if (v.phase === 'finished') return;
      }
    }
    poll = window.setTimeout(() => void load(), ASSISTIR_MS);
  }

  main.innerHTML = casca('<h1>Assistir partida</h1><p class="muted">Abrindo a partida…</p>');
  relogio = window.setInterval(tick, 250);
  void load();
  return () => {
    alive = false;
    window.clearTimeout(poll);
    window.clearInterval(relogio);
    mm?.destroy();
  };
}
