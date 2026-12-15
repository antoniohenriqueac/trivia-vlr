import { fracaoMaestria, nivelMaestria } from '../game/maestria';
import { formatPoints } from '../game/scoring';
import type { RankedMastery } from '../online/ranked';
import { esc } from './html';

const pct = (f: number) => Math.round(f * 100);

/**
 * Maestria por mapa: um cartão por mapa com o nível, a barra de lugares cravados e os números das
 * rodadas. Os mapas mais dominados vêm primeiro; os que o jogador ainda não jogou ficam no fim.
 * `dono`: o texto fala com o próprio jogador ("você") ou sobre outra pessoa (perfil público).
 */
export function maestriaHtml(m: RankedMastery, dono = true): string {
  if (!m.places) return '<p class="muted rk-vazia">A maestria aparece quando o competitivo tiver fotos no sorteio.</p>';
  const mapas = [...m.maps].sort(
    (a, b) => Number(b.rounds > 0) - Number(a.rounds > 0) || fracaoMaestria(b.mastered, b.places) - fracaoMaestria(a.mastered, a.places) || b.rounds - a.rounds || a.name.localeCompare(b.name),
  );
  const cartoes = mapas
    .map((x) => {
      const f = fracaoMaestria(x.mastered, x.places);
      const nivel = nivelMaestria(x.mastered, x.places, x.rounds);
      const semJogo = x.rounds === 0;
      return `<li class="mt-mapa${semJogo ? ' mt-mapa-novo' : ''}${nivel ? ` mt-${nivel.classe}` : ''}">
          <p class="mt-nome"><b>${esc(x.name)}</b>${nivel ? `<span class="mt-nivel">${nivel.nome}</span>` : ''}</p>
          <div class="mt-barra" role="img" aria-label="${x.mastered} de ${x.places} lugares cravados"><i style="width:${pct(f)}%"></i></div>
          <p class="mt-num"><b>${x.mastered}</b> de ${x.places} ${x.places === 1 ? 'lugar cravado' : 'lugares cravados'}</p>
          <p class="mt-sub">${
            semJogo
              ? 'Ainda sem rodadas neste mapa'
              : `média ${formatPoints(x.average ?? 0)} · ${formatPoints(x.rounds)} ${x.rounds === 1 ? 'rodada' : 'rodadas'}${x.seen < x.places ? ` · ${x.places - x.seen} ${x.places - x.seen === 1 ? 'lugar' : 'lugares'} sem ver` : ''}`
          }</p>
        </li>`;
    })
    .join('');
  const total = fracaoMaestria(m.mastered, m.places);
  return `<div class="mt">
      <div class="mt-total">
        <p class="mt-total-num"><span><b>${m.mastered}</b> de ${m.places} lugares cravados</span><small>${pct(total)}%</small></p>
        <div class="mt-barra mt-barra-total" aria-hidden="true"><i style="width:${pct(total)}%"></i></div>
      </div>
      <ul class="mt-mapas">${cartoes}</ul>
      <p class="fine">${dono ? 'Você crava' : 'O jogador crava'} um lugar quando faz ${formatPoints(m.threshold)} pontos ou mais nele numa partida da fila do competitivo (1x1). Vale a melhor pontuação: lugar cravado não se perde. Fotos novas no jogo abrem lugares novos.</p>
    </div>`;
}
