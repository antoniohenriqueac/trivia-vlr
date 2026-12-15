import dadosJson from '../data/mapas.json';
import { nomeExibido, type MapaInfo, type PalpiteRede } from '../game/mapas';
import { formatPoints } from '../game/scoring';
import { mapasDiarioStats, type MapasStats } from '../online/play';
import { esc } from './html';

/**
 * Estatísticas do diário de mapas, no fim do diário (hoje e arquivo):
 *  - "melhor que X% dos N jogadores" + histograma da pontuação (sempre);
 *  - mapa de calor de cada rodada (onde todo mundo marcou), só com o dia FECHADO — o
 *    servidor nem manda posições do dia corrente, para não dar spoiler.
 * Conta só quem joga com apelido (é o que chega ao servidor).
 */

const MAPAS = (dadosJson as { mapas: MapaInfo[] }).mapas;
const mapaDe = (id: string) => MAPAS.find((m) => m.id === id) ?? { id, nome: id, minimapa: '' };
const urlAsset = (caminho: string) => (/^https?:\/\//.test(caminho) ? caminho : `${import.meta.env.BASE_URL}${caminho.replace(/^\/+/, '')}`);

/** Abaixo disso, percentil e histograma não dizem nada: mostra só a contagem. */
export const MIN_JOGADORES_STATS = 5;

/** % de jogadores com pontuação menor (0–100, arredondado para baixo). */
export function melhorQue(abaixo: number, jogadores: number): number {
  return jogadores > 0 ? Math.floor((Math.max(0, Math.min(abaixo, jogadores)) / jogadores) * 100) : 0;
}

/** Faixa do histograma (0–9) de uma pontuação de 0–5.000. */
export const faixaDe = (score: number) => Math.max(0, Math.min(9, Math.floor(score / 500)));

function resumoHtml(s: MapasStats, score: number | null): string {
  const n = s.jogadores;
  const quem = `${formatPoints(n)} ${n === 1 ? 'jogador' : 'jogadores'}`;
  const sufixo = s.fechado ? '' : ' até agora';
  if (n < MIN_JOGADORES_STATS) {
    return `<p class="mp-st-lead">${n ? `${quem} com apelido${sufixo}.` : `Ninguém com apelido jogou este diário${sufixo}.`} As comparações aparecem a partir de ${MIN_JOGADORES_STATS}.</p>`;
  }
  const pct = score !== null && s.abaixo !== null ? melhorQue(s.abaixo, n) : null;
  const max = Math.max(1, ...s.histograma);
  const minha = score === null ? -1 : faixaDe(score);
  const barras = s.histograma
    .map(
      (v, i) =>
        `<li class="mp-st-bar${i === minha ? ' mp-st-eu' : ''}" style="--h:${Math.round((v / max) * 100)}%" title="${formatPoints(i * 500)}–${formatPoints(i === 9 ? 5000 : i * 500 + 499)}: ${v}"><span></span></li>`,
    )
    .join('');
  return `${pct !== null ? `<p class="mp-st-lead">Você foi melhor que <b>${pct}%</b> dos ${quem}${sufixo}.</p>` : `<p class="mp-st-lead">${quem}${sufixo}.</p>`}
    <ol class="mp-st-hist" aria-label="Quantos jogadores em cada faixa de pontos (0 a 5.000)">${barras}</ol>
    <p class="mp-st-eixo fine muted"><span>0</span><span>2.500</span><span>5.000</span></p>`;
}

export function calorHtml(s: Pick<MapasStats, 'rodadas'>, meus: PalpiteRede[] | null): string {
  if (!s.rodadas) return '';
  const cards = s.rodadas
    .map((r, i) => {
      const mapa = mapaDe(r.mapa);
      const eu = meus?.[i];
      const pontos = r.palpites.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="0.012" />`).join('');
      return `<figure class="mp-calor">
          <div class="mp-calor-mapa">
            <img src="${esc(urlAsset(mapa.minimapa))}" alt="" width="1024" height="1024" loading="lazy" decoding="async" />
            <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
              <g class="mp-calor-pts">${pontos}</g>
              ${eu ? `<circle class="mp-calor-eu" cx="${eu[0]}" cy="${eu[1]}" r="0.018" />` : ''}
              <circle class="mp-calor-certo" cx="${r.x}" cy="${r.y}" r="0.02" />
            </svg>
          </div>
          <figcaption><b>${i + 1}.</b> ${esc(nomeExibido(r))} <span class="muted">· ${esc(mapa.nome)} · ${r.palpites.length} ${r.palpites.length === 1 ? 'palpite' : 'palpites'}</span></figcaption>
        </figure>`;
    })
    .join('');
  return `<h3>Onde todo mundo marcou</h3>
    <p class="fine muted"><span class="mp-leg mp-leg-certo"></span> lugar certo${meus?.some(Boolean) ? ' · <span class="mp-leg mp-leg-eu"></span> você' : ''} · <span class="mp-leg mp-leg-pts"></span> palpites de todos</p>
    <div class="mp-calor-grade">${cards}</div>`;
}

/**
 * Monta o bloco de estatísticas em `el`. `score` = pontos do diário (0–5.000) de quem está vendo;
 * `meus` = os palpites dele (para aparecer no mapa de calor).
 */
export function montarStatsMapas(el: HTMLElement | null, o: { date: string; score: number | null; meus: PalpiteRede[] | null }): () => void {
  if (!el) return () => {};
  let vivo = true;
  el.innerHTML = `<section class="card mp-stats" aria-busy="true"><h2>Estatísticas do diário</h2><p class="muted">Carregando…</p></section>`;
  void mapasDiarioStats(o.date, o.score ?? undefined).then((r) => {
    if (!vivo) return;
    if (!r.ok) {
      el.innerHTML = `<section class="card mp-stats"><h2>Estatísticas do diário</h2><p class="muted">Não deu para carregar as estatísticas agora.</p></section>`;
      return;
    }
    const s = r.data;
    el.innerHTML = `<section class="card mp-stats">
        <h2>Estatísticas do diário</h2>
        ${resumoHtml(s, o.score)}
        ${s.fechado ? calorHtml(s, o.meus) : '<p class="muted mp-st-volte">Amanhã, depois que o diário virar, aparece aqui onde todo mundo marcou cada foto.</p>'}
        <p class="fine muted">Conta só quem joga com apelido (é o que chega ao servidor).</p>
      </section>`;
  });
  return () => {
    vivo = false;
  };
}
