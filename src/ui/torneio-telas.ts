import { RODADA_DUELO_MS, type DueloView } from '../game/duelo';
import { REGRAS_DUELO, nomeExibido } from '../game/mapas';
import { formatPoints } from '../game/scoring';
import { TORNEIO_ATRASOS, nomeDaFase, type TorneioPublico } from '../game/torneio';
import { getAccount, onlineEnabled } from '../online/api';
import { avatarHtml } from '../online/ranked';
import { FilaComAtraso, atrasoSalvo, getTelasTorneio, goTorneio, largadaTorneio, salvarAtraso, type TelaTorneio, type TelasTorneio } from '../online/torneio';
import { esc } from './html';
import { mapaDe, pistaHtml } from './mapas';
import { chaveHtml, goHtml, hrefTorneio, ondeDoGo } from './torneio';

/**
 * #/torneio/<código>/telas — as partidas em curso de um campeonato, lado a lado: a foto da rodada, a
 * vida dos dois e quem já palpitou (o que o "assistir" mostra, em miniatura). Para o organizador
 * transmitir: dá para atrasar a tela inteira alguns segundos, para o chat não soprar a resposta.
 * Clicar numa partida abre ela inteira (#/assistir/<sala>).
 */

export const TELAS_MS = 2500;

const pct = (v: number, max: number) => `${Math.max(0, Math.min(100, Math.round((v / max) * 100)))}%`;

/** O que a miniatura mostra no meio: a pista da rodada aberta, o resultado da fechada ou a espera. */
function meioHtml(tela: TelaTorneio): string {
  const v = tela.view;
  const g = v.game;
  if (v.phase === 'waiting' || v.phase === 'created') {
    const falta = v.players.filter((p) => !p.connected).map((p) => esc(p.nickname));
    return `<div class="tt-espera"><p>Esperando ${falta.length ? falta.join(' e ') : 'a largada'}…</p>${v.prazo ? `<p class="muted">W.O. em <b data-tt-prazo="${v.prazo}"></b></p>` : ''}</div>`;
  }
  if (v.phase === 'ready' || !g) return '<div class="tt-espera"><p>Largando…</p></div>';
  if (v.phase === 'finished') {
    const w = v.result?.winner;
    return `<div class="tt-espera tt-fim"><p>${w === null || w === undefined ? 'Sem vencedor' : `🏆 <b>${esc(v.players[w].nickname)}</b> venceu`}</p></div>`;
  }
  if (g.revealUntil !== null || !g.atual) {
    const r = g.rodadas[g.rodadas.length - 1];
    if (!r) return '<div class="tt-espera"><p>Carregando…</p></div>';
    const quem = r.alvo === null ? 'Empate na rodada' : `${esc(v.players[r.alvo === 'opp' ? 0 : 1].nickname)} tirou <b>${formatPoints(r.dano)}</b>`;
    return `<div class="tt-pista tt-revela">${pistaHtml(r.foto ? { mapa: r.mapa, foto: r.foto, det: r.det } : { mapa: r.mapa, nome: r.nome, nomePt: r.nomePt })}
        <p class="tt-result"><span>${esc(nomeExibido(r))} · ${esc(mapaDe(r.mapa).nome)}</span><span>${formatPoints(r.pontos)} × ${formatPoints(r.opp.pontos)}</span><span>${quem}</span></p></div>`;
  }
  const at = g.atual;
  return `<div class="tt-pista">${pistaHtml(at, { ...REGRAS_DUELO, nome: 'Detalhe', zoom: at.zoom }, g.sal)}
      <span class="tt-tempo"><span data-tt-bar="${g.roundEnd}"></span></span>
      <p class="tt-mapa">${at.oculto ? '🙈 Mapa escondido' : esc(mapaDe(at.mapa).nome)}</p></div>`;
}

/** Uma partida em miniatura. */
export function telaHtml(tela: TelaTorneio, fases: number): string {
  const v = tela.view;
  const g: DueloView | null = v.game;
  const lado = (i: 0 | 1) => {
    const p = v.players[i];
    const vida = g ? (i === 0 ? g.vida.me : g.vida.opp) : null;
    const max = g?.vidaMax ?? 1;
    const ja = g?.atual && g.revealUntil === null ? (i === 0 ? g.atual.euPalpitei : g.atual.oppPalpitou) : null;
    const st = !p.connected ? '<span class="tt-st tt-off">fora</span>' : ja === null ? '' : ja ? '<span class="tt-st tt-ok">✓ palpitou</span>' : '<span class="tt-st">pensando…</span>';
    return `<div class="tt-lado${v.result?.winner === i ? ' tt-venceu' : ''}">
        <span class="tt-quem">${avatarHtml(v.avatars?.[i] ?? null, p.nickname, 'tt-foto')}<b>${esc(p.nickname)}</b>${st}</span>
        <span class="tt-vida" aria-label="Vida de ${esc(p.nickname)}"><span style="width:${vida === null ? '100%' : pct(vida, max)}"></span></span>
        <span class="tt-vida-num">${vida === null ? '' : formatPoints(Math.max(0, vida))}</span>
      </div>`;
  };
  const rodada = g && v.phase === 'playing' ? `Rodada ${g.round + 1}` : '';
  return `<li class="tt-tela"><a href="#/assistir/${esc(tela.sala)}" title="Abrir esta partida inteira">
      <p class="tt-cab"><span>${nomeDaFase(tela.fase, fases)}</span><span>${rodada}</span></p>
      ${lado(0)}${lado(1)}
      ${meioHtml(tela)}
    </a></li>`;
}

export function telasHtml(d: TelasTorneio, atraso: number): string {
  const t: TorneioPublico = d.torneio;
  const fases = t.rodadas.length;
  const seletor = `<label class="tt-atraso">Atraso da tela
      <select data-tt-atraso>${TORNEIO_ATRASOS.map((s) => `<option value="${s}"${s === atraso ? ' selected' : ''}>${s === 0 ? 'sem atraso' : `${s} segundos`}</option>`).join('')}</select></label>`;
  const corpo =
    t.status === 'andamento'
      ? d.telas.length
        ? `<ul class="tt-grade tt-grade-${Math.min(d.telas.length, 4)}">${d.telas.map((x) => telaHtml(x, fases)).join('')}</ul>`
        : '<p class="muted tt-vazio">Nenhuma partida em curso agora. As próximas aparecem aqui sozinhas.</p>'
      : `<p class="lead tt-vazio">${t.status === 'encerrado' ? `O campeonato acabou${t.campeao !== null && t.campeao >= 0 ? `: 🏆 <b>${esc(t.jogadores[t.campeao].nick)}</b> é o campeão.` : '.'}` : t.status === 'cancelado' ? 'O campeonato foi cancelado.' : 'O campeonato ainda não começou.'}</p>`;
  return `<div class="tt-topo"><div><p class="eyebrow">Campeonato · partidas ao vivo</p><h1>📺 ${esc(t.nome)}</h1></div>
      <div class="tt-ctrl">${seletor}<a class="btn small" href="${hrefTorneio(t.code)}">← Chave</a></div></div>
    ${atraso ? `<p class="tt-aviso">Tela com ${atraso} s de atraso: o que aparece aqui já aconteceu. Use na transmissão para ninguém soprar a resposta para quem está jogando.</p>` : '<p class="tt-aviso muted">Vai transmitir? Escolha um atraso: sem ele, quem assiste à live vê a foto junto com quem está jogando.</p>'}
    <div data-tt-go></div>
    ${corpo}
    ${t.rodadas.length ? `<h2>Chave</h2>${chaveHtml(t)}` : ''}`;
}

/** Muda quando a tela precisa ser redesenhada (relógios e barras são atualizados por fora). */
export const chaveTelas = (d: TelasTorneio, atraso: number) =>
  JSON.stringify([
    atraso,
    d.torneio.status,
    d.torneio.rodadas.map((r) => r.map((c) => [c.a, c.b, c.vit, c.sala, c.fim, c.vencedor, c.go])),
    d.telas.map((x) => [x.sala, x.view.phase, x.view.players.map((p) => p.connected), x.view.game ? [x.view.game.round, x.view.game.revealUntil !== null, x.view.game.atual?.euPalpitei, x.view.game.atual?.oppPalpitou] : null]),
  ]);

export function mountTorneioTelas(main: HTMLElement, code: string): () => void {
  let alive = true;
  let atraso = atrasoSalvo();
  let chave = '';
  /** Diferença entre o relógio do servidor e o daqui, do estado que está na tela. */
  let offset = 0;
  let poll: number | undefined;
  let relogio: number | undefined;
  const fila = new FilaComAtraso<TelasTorneio>();
  const casca = (corpo: string) => `<section class="card torneio tt">${corpo}</section>`;

  if (!onlineEnabled() || !getAccount()) {
    main.innerHTML = casca(`<h1>Partidas ao vivo</h1><p class="muted">Entre na sua conta para assistir às partidas do campeonato.</p><p><a class="btn" href="${hrefTorneio(code)}">← Chave</a></p>`);
    return () => {};
  }

  /** "Agora" do servidor para o que está na tela (já descontado o atraso). */
  const agora = () => Date.now() - atraso * 1000 + offset;

  function draw() {
    if (!alive) return;
    const x = fila.em(Date.now(), atraso * 1000);
    if (!x) return;
    offset = x.v.torneio.serverNow - x.at;
    const k = chaveTelas(x.v, atraso);
    if (k !== chave) {
      chave = k;
      main.innerHTML = casca(telasHtml(x.v, atraso));
    }
    // O painel do GO usa sempre o estado mais novo (sem atraso): o organizador decide com o que vale agora.
    const novo = fila.em(Date.now(), 0)?.v.torneio;
    const go = main.querySelector<HTMLElement>('[data-tt-go]');
    const html = novo ? goHtml(novo, ocupado) : '';
    if (go && go.dataset.html !== html) {
      go.dataset.html = html;
      go.innerHTML = html;
    }
    const now = agora();
    main.querySelectorAll<HTMLElement>('[data-tt-bar]').forEach((el) => {
      el.style.width = pct(Number(el.dataset.ttBar) - now, RODADA_DUELO_MS);
    });
    main.querySelectorAll<HTMLElement>('[data-tt-prazo]').forEach((el) => {
      const falta = Math.max(0, Math.ceil((Number(el.dataset.ttPrazo) - now) / 1000));
      el.textContent = `${Math.floor(falta / 60)}:${String(falta % 60).padStart(2, '0')}`;
    });
  }

  let ocupado = false;
  main.addEventListener('click', onClick);
  async function onClick(ev: MouseEvent) {
    const alvo = ev.target as HTMLElement;
    const go = alvo.closest<HTMLElement>('[data-tn-go]')?.dataset.tnGo;
    const lg = alvo.closest<HTMLElement>('[data-tn-largada]')?.dataset.tnLargada;
    if ((!go && !lg) || ocupado) return;
    ocupado = true;
    draw();
    const r = go ? await goTorneio(code, ondeDoGo(go)) : await largadaTorneio(code, lg === 'manual');
    if (!alive) return;
    ocupado = false;
    // A resposta traz só o campeonato: entra na fila com as partidas que já estavam na tela.
    const ult = fila.em(Date.now(), 0);
    if (r.ok && ult) fila.por({ torneio: r.data, telas: ult.v.telas }, Date.now());
    draw();
  }
  main.addEventListener('change', onChange);
  function onChange(ev: Event) {
    const sel = (ev.target as HTMLElement).closest<HTMLSelectElement>('[data-tt-atraso]');
    if (!sel) return;
    atraso = Number(sel.value) || 0;
    salvarAtraso(atraso);
    draw();
  }

  async function load() {
    if (!alive) return;
    const r = await getTelasTorneio(code);
    if (!alive) return;
    if (r.ok) {
      fila.por(r.data, Date.now());
      draw();
      // Campeonato acabado não muda mais (a tela atrasada continua andando até chegar ao fim).
      if (r.data.torneio.status === 'encerrado' || r.data.torneio.status === 'cancelado') return;
    } else if (r.status === 401 || r.status === 403 || r.status === 404) {
      main.innerHTML = casca(`<h1>Partidas ao vivo</h1><p class="muted">${esc(r.status === 404 ? 'Esse campeonato não foi encontrado.' : `${r.error.charAt(0).toUpperCase()}${r.error.slice(1)}.`)}</p><p><a class="btn" href="${hrefTorneio(code)}">← Chave</a></p>`);
      return;
    }
    poll = window.setTimeout(() => void load(), TELAS_MS);
  }

  main.innerHTML = casca('<h1>Partidas ao vivo</h1><p class="muted">Abrindo as partidas…</p>');
  relogio = window.setInterval(draw, 250);
  void load();
  return () => {
    alive = false;
    main.removeEventListener('change', onChange);
    main.removeEventListener('click', onClick);
    window.clearTimeout(poll);
    window.clearInterval(relogio);
  };
}
