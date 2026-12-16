import { APRESSA_MS, RODADA_DUELO_MS, type DueloRodada, type DueloView } from '../game/duelo';
import { REGRAS_DUELO, nomeExibido } from '../game/mapas';
import { formatPoints } from '../game/scoring';
import { getAccount, onlineEnabled } from '../online/api';
import { watchRoom, type RoomView } from '../online/live';
import { TORNEIO_ATRASOS } from '../game/torneio';
import { FilaComAtraso, atrasoSalvo, salvarAtraso } from '../online/torneio';
import { avatarHtml, hrefPerfil } from '../online/ranked';
import { avisoOcultoHtml, placarDueloHtml, relogio as relogioTxt, resultadoRodadaHtml, revelaDueloHtml, type RodadaFechada } from './duelo';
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

/** O placar dos dois, o mesmo da partida (o assento 0 à esquerda). `ultima` = rodada fechada sendo mostrada. */
function placarHtml(v: Vista, g: DueloView, ultima: DueloRodada | null, encerrada = false): string {
  const lado = (i: number) => ({
    nome: v.players[i].nickname,
    liga: v.ranked ? (v.leagues?.[i] ?? null) : undefined,
    avatar: v.avatars?.[i] ?? null,
    offline: !v.players[i].connected,
  });
  return placarDueloHtml(g, ultima, { me: lado(0), opp: lado(1), encerrada });
}

export function assistirHtml(v: Vista): string {
  const [a, b] = v.players;
  const titulo = `<div class="as-topo"><p class="eyebrow"><span class="as-aovivo">${v.phase === 'finished' ? 'Encerrada' : '● Ao vivo'}</span> ${v.torneio ? 'Campeonato' : v.ranked ? 'Competitivo' : '1x1'} · Duelo de Mapas</p>
      <h1><a href="${hrefPerfil(a.nickname)}">${esc(a.nickname)}</a> <small>contra</small> <a href="${hrefPerfil(b.nickname)}">${esc(b.nickname)}</a></h1></div>`;
  const g = v.game;
  if (!g || (v.phase !== 'playing' && v.phase !== 'finished')) return `${titulo}<p class="muted live-pulse">A partida ainda vai começar…</p>`;
  if (v.phase === 'finished') {
    const w = v.result?.winner;
    const linhas = g.rodadas
      .map(
        (r, i) => `<li class="res-row"><div class="res-top"><span class="res-n">${i + 1}</span><span class="res-q">${esc(nomeExibido(r))} <span class="muted">· ${esc(mapaDe(r.mapa).nome)}</span></span></div>
          <div class="duel-line${r.pontos > r.opp.pontos ? ' won' : ''}"><span class="duel-who">${avatarHtml(v.avatars?.[0] ?? null, a.nickname, 'duel-foto')}<span>${esc(a.nickname)}</span></span><span class="duel-ans">${distTexto(r)}</span><span class="res-pts">${formatPoints(r.pontos)}</span></div>
          <div class="duel-line${r.opp.pontos > r.pontos ? ' won' : ''}"><span class="duel-who">${avatarHtml(v.avatars?.[1] ?? null, b.nickname, 'duel-foto')}<span>${esc(b.nickname)}</span></span><span class="duel-ans">${distTexto(r.opp)}</span><span class="res-pts">${formatPoints(r.opp.pontos)}</span></div></li>`,
      )
      .join('');
    return `${titulo}<div class="mapas live-mapas duelo">${placarHtml(v, g, null, true)}</div>
      <p class="as-fim">${w === null || w === undefined ? 'Deu empate.' : `🏆 <b>${esc(v.players[w].nickname)}</b> venceu.`}</p>
      ${linhas ? `<h2>Rodada a rodada</h2><ol class="res-list">${linhas}</ol>` : ''}`;
  }
  if (g.revealUntil !== null || !g.atual) {
    const r = g.rodadas[g.rodadas.length - 1];
    if (!r) return `${titulo}<p class="muted">Carregando a rodada…</p>`;
    const mapa = mapaDe(r.mapa);
    const fechada: RodadaFechada = {
      me: { nome: esc(a.nickname), dist: distTexto(r), pontos: r.pontos },
      opp: { nome: esc(b.nickname), dist: distTexto(r.opp), pontos: r.opp.pontos },
      alvo: r.alvo,
      dano: r.dano,
      mult: r.mult,
      voce: false,
    };
    return `${titulo}<div class="mapas live-mapas duelo">${placarHtml(v, g, r)}${resultadoRodadaHtml(fechada)}${avisoOcultoHtml(g, g.vida.me <= 0 || g.vida.opp <= 0)}
      <div class="mp-jogo"><div class="mp-pista">${pistaHtml(r.foto ? { mapa: r.mapa, foto: r.foto, det: r.det, autor: r.autor } : { mapa: r.mapa, nome: r.nome, nomePt: r.nomePt })}</div>
        <div class="mp-lado"><p class="mp-mapa">Mapa: <b>${esc(mapa.nome)}</b></p>${minimapaHtml(mapa, urlAsset(mapa.minimapa))}
          <div class="mp-acoes">${revelaDueloHtml(esc(nomeExibido(r)), esc(mapa.nome), fechada)}</div>
          <p class="live-pulse">Próxima rodada em <b data-as-next></b>…</p></div></div></div>`;
  }
  const at = g.atual;
  return `${titulo}<div class="mapas live-mapas duelo">${placarHtml(v, g, null)}${avisoOcultoHtml(g)}
    <div class="mp-jogo"><div class="mp-pista">${pistaHtml(at, { ...REGRAS_DUELO, nome: 'Detalhe', zoom: at.zoom }, g.sal)}
        <div class="mp-tempo"><span class="mp-tempo-barra"><span data-as-bar></span></span></div></div>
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

  // Delay da tela, para quem transmite a partida que está assistindo (o chat não sopra a resposta para quem joga).
  // No campeonato vale o escolhido nas partidas dele; nas outras (competitivo, amigos), escolhe-se aqui mesmo.
  const fila = new FilaComAtraso<Vista>();
  const deCampeonato = () => !!(v?.torneio || fila.em(Date.now(), 0)?.v.torneio);
  const atrasoMs = () => atrasoSalvo() * 1000;
  const delayHtml = () =>
    deCampeonato()
      ? atrasoMs()
        ? `<p class="fine as-atraso">Tela com ${atrasoMs() / 1000} s de delay (escolhido nas partidas do campeonato).</p>`
        : ''
      : `<p class="fine as-atraso"><label>📺 Delay da tela <select data-as-delay>${TORNEIO_ATRASOS.map((seg) => `<option value="${seg}"${seg * 1000 === atrasoMs() ? ' selected' : ''}>${seg === 0 ? 'sem delay' : `${seg} segundos`}</option>`).join('')}</select></label>${
          atrasoMs() ? ` O que aparece aqui já aconteceu há ${atrasoMs() / 1000} s.` : ' Vai transmitir? Escolha um delay, para ninguém soprar a resposta para quem está jogando.'
        }</p>`;
  const casca = (corpo: string) =>
    `<section class="card live as">${corpo}${delayHtml()}<p class="as-voltar">${
      v?.torneio ? `<a class="btn" href="#/torneio/${esc(v.torneio)}/telas">← Partidas do campeonato</a>` : '<a class="btn" href="#/ranked">← Competitivo</a>'
    }</p></section>`;
  const trocarDelay = (ev: Event) => {
    const sel = (ev.target as HTMLElement).closest<HTMLSelectElement>('[data-as-delay]');
    if (!sel) return;
    salvarAtraso(Number(sel.value) || 0);
    chave = '';
    mostrar();
  };
  if (!onlineEnabled() || !getAccount()) {
    main.innerHTML = casca('<h1>Assistir partida</h1><p class="muted">Entre na sua conta para assistir às partidas dos seus amigos.</p>');
    return () => {};
  }
  main.addEventListener('change', trocarDelay);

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
    const now = Date.now() - atrasoMs() + offset;
    const next = main.querySelector<HTMLElement>('[data-as-next]');
    const rel = main.querySelector<HTMLElement>('[data-du-rel]');
    if (next && g.revealUntil !== null) {
      next.textContent = `${Math.max(0, Math.ceil((g.revealUntil - now) / 1000))}s`;
      // No placar, o relógio (apagado) conta para a próxima rodada.
      if (rel) rel.textContent = relogioTxt(g.revealUntil - now);
      rel?.closest('.sb-meio')?.classList.add('sb-meio-espera');
    }
    const bar = main.querySelector<HTMLElement>('[data-as-bar]');
    if (!bar || !rel || !g.atual || g.revealUntil !== null) return;
    const left = Math.max(0, g.roundEnd - now);
    bar.style.width = `${Math.min(100, (left / RODADA_DUELO_MS) * 100)}%`;
    rel.textContent = relogioTxt(left);
    rel.closest('.sb-meio')?.classList.toggle('sb-meio-fim', left < APRESSA_MS || g.atual.euPalpitei !== g.atual.oppPalpitou);
    for (const [sel, ja] of [['me', g.atual.euPalpitei], ['opp', g.atual.oppPalpitou]] as const) {
      const el = main.querySelector<HTMLElement>(`[data-du-st="${sel}"]`);
      if (!el || el.textContent === 'desconectado') continue;
      const txt = ja ? '✓ já palpitou' : 'pensando…';
      if (el.textContent !== txt) el.textContent = txt;
      el.classList.toggle('du-st-ok', ja);
    }
  }

  /** Põe na tela o estado mais novo que já pode aparecer (com atraso, o de alguns segundos atrás). */
  function mostrar() {
    const x = fila.em(Date.now(), atrasoMs());
    if (!x) return;
    v = x.v;
    offset = v.serverNow - x.at;
    const k = chaveAssistir(v);
    if (k !== chave) {
      chave = k;
      draw();
    } else tick();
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
        fila.por(r.data as Vista, Date.now());
        mostrar();
        // Partida encerrada não muda mais (com atraso, o relógio da tela leva a fila até o fim).
        if ((r.data as Vista).phase === 'finished') return;
      }
    }
    poll = window.setTimeout(() => void load(), ASSISTIR_MS);
  }

  main.innerHTML = casca('<h1>Assistir partida</h1><p class="muted">Abrindo a partida…</p>');
  relogio = window.setInterval(() => (fila.em(Date.now(), 0) ? mostrar() : tick()), 250);
  void load();
  return () => {
    alive = false;
    window.clearTimeout(poll);
    window.clearInterval(relogio);
    mm?.destroy();
    main.removeEventListener('change', trocarDelay);
  };
}
