import { fmtMult } from '../game/duelo';
import { nomeExibido } from '../game/mapas';
import { formatPoints } from '../game/scoring';
import { getAccount, onlineEnabled } from '../online/api';
import { fmtQuando, getRankedMatch, type RankedMatch, type RankedMatchRound, type RankedOutcome } from '../online/ranked';
import { vidaHtml } from './duelo';
import { esc } from './html';
import { mapaDe, pistaHtml, urlAsset } from './mapas';
import { minimapaHtml, montarMinimapa, type Marca, type Minimapa } from './minimapa';

/**
 * Resultados de uma partida do competitivo (#/ranked/partida/<id>): rodada a rodada, a foto (ou o nome
 * do callout), o lugar certo e os dois palpites no minimapa, os pontos, o dano e a vida depois da rodada.
 * Com "/replay" no fim da rota (ou o botão), as rodadas passam sozinhas.
 */

/** Tempo de cada rodada no replay. */
export const REPLAY_MS = 3500;

const TITULO: Record<RankedOutcome, string> = { win: 'Vitória', loss: 'Derrota', draw: 'Empate' };

const distTexto = (r: Pick<RankedMatchRound, 'dist' | 'mapaErrado'>) =>
  r.mapaErrado ? `mapa errado (${esc(mapaDe(r.mapaErrado).nome)})` : r.dist === null ? 'sem palpite' : `a ${r.dist} px`;
const tempoTexto = (ms: number | null) => (ms === null ? '' : ` <small class="muted">em ${(ms / 1000).toFixed(1).replace('.', ',')} s</small>`);

export function mountRankedPartida(main: HTMLElement, matchId: string, replay = false): () => void {
  let alive = true;
  let partida: RankedMatch | null = null;
  let i = 0;
  let tocando = false;
  let timer: number | undefined;
  let mm: Minimapa | null = null;

  const casca = (corpo: string) => `<section class="card ranked rkp"><p class="eyebrow">Competitivo · Partida</p>${corpo}
      <p class="rkp-voltar"><a class="btn" href="#/ranked">← Voltar ao competitivo</a></p></section>`;

  if (!onlineEnabled() || !getAccount()) {
    main.innerHTML = casca('<h1>Partida</h1><p class="muted">Entre na sua conta para rever as suas partidas.</p>');
    return () => {};
  }

  const parar = () => {
    tocando = false;
    window.clearTimeout(timer);
  };

  function agendar() {
    window.clearTimeout(timer);
    if (!tocando || !partida) return;
    timer = window.setTimeout(() => {
      if (!alive || !partida) return;
      if (i >= partida.rounds.length - 1) {
        parar();
        draw();
        return;
      }
      i++;
      draw();
      agendar();
    }, REPLAY_MS);
  }

  function draw() {
    const p = partida;
    if (!alive || !p) return;
    mm?.destroy();
    mm = null;
    const eu = getAccount()?.nickname ?? 'Você';
    const cabeca = `<div class="rkp-topo">
        <h1 class="rkp-tit rkp-${p.outcome}">${TITULO[p.outcome]} <small>contra ${esc(p.opponent)}</small></h1>
        <span class="muted">${esc(fmtQuando(p.at))}${p.points ? ` · ${p.points > 0 ? '+' : '−'}${formatPoints(Math.abs(p.points))} pts na semana` : ''}</span>
      </div>`;
    if (!p.rounds.length) {
      main.innerHTML = casca(`${cabeca}<p class="muted">Nenhuma rodada foi jogada nesta partida.</p>`);
      return;
    }
    const r = p.rounds[i];
    const mapa = mapaDe(r.mapa);
    const ultima = i === p.rounds.length - 1;
    const golpe =
      r.target === null
        ? 'Empate na rodada: ninguém perdeu vida.'
        : r.target === 'opp'
          ? `Você tirou <b>${formatPoints(r.damage)}</b> de vida de ${esc(p.opponent)}`
          : `${esc(p.opponent)} tirou <b>${formatPoints(r.damage)}</b> da sua vida`;
    const conta = r.target === null ? '' : ` <small>(${formatPoints(Math.abs(r.pontos - r.opp.pontos))} de diferença ${fmtMult(r.mult)})</small>`;
    const selo = r.kind === 'nome' ? 'só o nome' : r.hidden ? 'mapa oculto' : r.zoom > 1 ? 'detalhe com zoom' : '';
    const pontos = p.rounds
      .map(
        (x, n) =>
          `<li><button type="button" class="rkp-dot${n === i ? ' rkp-dot-on' : ''} ${x.target === 'opp' ? 'rkp-dot-bom' : x.target === 'me' ? 'rkp-dot-ruim' : ''}" data-rkp-ir="${n}" aria-label="Rodada ${n + 1}"${n === i ? ' aria-current="step"' : ''}>${n + 1}</button></li>`,
      )
      .join('');
    main.innerHTML = casca(`${cabeca}
      <div class="mapas live-mapas duelo rkp-jogo">
        <div class="du-placar">
          ${vidaHtml(eu, r.life.me, p.startLife, { mine: true, golpe: r.target === 'me' ? r.damage : 0, status: `${formatPoints(r.pontos)} pts na rodada`, statusClass: r.target === 'opp' ? 'du-st-ok' : '' })}
          <span class="du-vs" aria-hidden="true">VS</span>
          ${vidaHtml(p.opponent, r.life.opp, p.startLife, { golpe: r.target === 'opp' ? r.damage : 0, status: `${formatPoints(r.opp.pontos)} pts na rodada`, statusClass: r.target === 'me' ? 'du-st-ok' : '' })}
        </div>
        <div class="rkp-controles">
          <button type="button" class="btn small" data-rkp="antes"${i === 0 ? ' disabled' : ''} aria-label="Rodada anterior">←</button>
          <ol class="rkp-dots" aria-label="Rodadas">${pontos}</ol>
          <button type="button" class="btn small" data-rkp="depois"${ultima ? ' disabled' : ''} aria-label="Próxima rodada">→</button>
          <button type="button" class="btn small ${tocando ? '' : 'primary'}" data-rkp="replay">${tocando ? '⏸ Pausar' : ultima ? '↻ Replay do início' : '▶ Replay'}</button>
        </div>
        ${tocando ? `<span class="rkp-progresso" aria-hidden="true"><span style="animation-duration:${REPLAY_MS}ms"></span></span>` : ''}
        <div class="mp-jogo">
          <div class="mp-pista">${pistaHtml(r.foto ? { mapa: r.mapa, foto: r.foto } : { mapa: r.mapa, nome: r.nome, nomePt: r.nomePt })}</div>
          <div class="mp-lado"><p class="mp-mapa">Rodada <b>${i + 1}</b> de ${p.rounds.length} · Mapa: <b>${esc(mapa.nome)}</b>${selo ? ` <small class="rk-selo">${selo}</small>` : ''}</p>
            ${minimapaHtml(mapa, urlAsset(mapa.minimapa))}
            <div class="mp-acoes"><div class="mp-revela du-revela">
              <p class="mp-revela-nome">${esc(nomeExibido(r))} <span class="muted">· ${esc(mapa.nome)}</span></p>
              <p class="mp-revela-num"><span>Você: <b>${distTexto(r)}</b>${tempoTexto(r.timeMs)}</span><span class="mp-revela-pts">${formatPoints(r.pontos)} pts</span></p>
              <p class="mp-revela-num"><span>${esc(p.opponent)}: <b>${distTexto(r.opp)}</b>${tempoTexto(r.opp.timeMs)}</span><span class="mp-revela-pts">${formatPoints(r.opp.pontos)} pts</span></p>
              <p class="du-golpe-txt${r.target === 'me' ? ' bad' : ''}">${golpe}${conta}</p>
            </div></div>
          </div>
        </div>
      </div>`);

    const el = main.querySelector<HTMLElement>('[data-minimapa]');
    if (el) {
      mm = montarMinimapa(el);
      const marcas: Marca[] = [];
      // Palpite em outro mapa (mapa escondido) não tem lugar neste minimapa.
      if (r.opp.palpite && !r.opp.mapaErrado) marcas.push({ p: { x: r.opp.palpite[0], y: r.opp.palpite[1] }, tipo: 'outro', rotulo: p.opponent });
      if (r.palpite && !r.mapaErrado) marcas.push({ p: { x: r.palpite[0], y: r.palpite[1] }, tipo: 'palpite', rotulo: 'Você' });
      mm.revelar(r, marcas);
    }
    const ir = (n: number) => {
      parar();
      i = Math.max(0, Math.min(p.rounds.length - 1, n));
      draw();
    };
    main.querySelector('[data-rkp="antes"]')?.addEventListener('click', () => ir(i - 1));
    main.querySelector('[data-rkp="depois"]')?.addEventListener('click', () => ir(i + 1));
    main.querySelectorAll<HTMLButtonElement>('[data-rkp-ir]').forEach((b) => b.addEventListener('click', () => ir(Number(b.dataset.rkpIr))));
    main.querySelector('[data-rkp="replay"]')?.addEventListener('click', () => {
      if (tocando) parar();
      else {
        if (i >= p.rounds.length - 1) i = 0;
        tocando = true;
        agendar();
      }
      draw();
    });
  }

  const teclas = (e: KeyboardEvent) => {
    if (!partida || e.altKey || e.ctrlKey || e.metaKey || (e.target as HTMLElement | null)?.closest?.('[data-minimapa], input, textarea')) return;
    if (e.key === 'ArrowLeft') main.querySelector<HTMLButtonElement>('[data-rkp="antes"]')?.click();
    else if (e.key === 'ArrowRight') main.querySelector<HTMLButtonElement>('[data-rkp="depois"]')?.click();
  };
  document.addEventListener('keydown', teclas);

  async function load() {
    main.innerHTML = casca('<h1>Partida</h1><p class="muted">Carregando a partida…</p>');
    const r = await getRankedMatch(matchId);
    if (!alive) return;
    if (!r.ok) {
      main.innerHTML = casca(`<h1>Partida</h1><p class="muted">${esc(r.status === 0 ? 'Sem conexão com o servidor agora.' : r.status === 404 ? 'Essa partida não foi encontrada entre as suas.' : r.error)}</p>
        ${r.status === 404 ? '' : '<button class="btn primary" data-rkp-retry>Tentar de novo</button>'}`);
      main.querySelector('[data-rkp-retry]')?.addEventListener('click', () => void load());
      return;
    }
    partida = r.data;
    if (replay && partida.rounds.length > 1) {
      tocando = true;
      agendar();
    }
    draw();
  }

  void load();
  return () => {
    alive = false;
    parar();
    mm?.destroy();
    document.removeEventListener('keydown', teclas);
  };
}
