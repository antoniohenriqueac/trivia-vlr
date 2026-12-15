import { nivelMaestria, progressoMaestria, proximoNivel } from '../game/maestria';
import { formatPoints } from '../game/scoring';
import type { RankedMastery } from '../online/ranked';
import { esc } from './html';

const lugares = (n: number) => (n === 1 ? 'lugar cravado' : 'lugares cravados');

/**
 * Maestria por mapa: um cartão por mapa com o nível, quantos lugares já foram cravados, a barra
 * até o próximo nível e os números das rodadas. Não mostra quantos lugares existem: a conta só
 * sobe. Os mapas mais dominados vêm primeiro; os que o jogador ainda não jogou ficam no fim.
 * `dono`: o texto fala com o próprio jogador ("você") ou sobre outra pessoa (perfil público).
 */
export function maestriaHtml(m: RankedMastery, dono = true): string {
  const mapas = [...m.maps].sort((a, b) => Number(b.rounds > 0) - Number(a.rounds > 0) || b.mastered - a.mastered || b.rounds - a.rounds || a.name.localeCompare(b.name));
  const cartoes = mapas
    .map((x) => {
      const nivel = nivelMaestria(x.mastered, x.rounds);
      const prox = proximoNivel(x.mastered);
      const semJogo = x.rounds === 0;
      const falta = prox ? `${prox.de - x.mastered} para ${prox.nome}` : 'nível máximo';
      return `<li class="mt-mapa${semJogo ? ' mt-mapa-novo' : ''}${nivel ? ` mt-${nivel.classe}` : ''}">
          <p class="mt-nome"><b>${esc(x.name)}</b>${nivel ? `<span class="mt-nivel">${nivel.nome}</span>` : ''}</p>
          <div class="mt-barra" role="img" aria-label="${prox ? `Faltam ${falta}` : 'Nível máximo'}"><i style="width:${Math.round(progressoMaestria(x.mastered) * 100)}%"></i></div>
          <p class="mt-num"><b>${formatPoints(x.mastered)}</b> ${lugares(x.mastered)}</p>
          <p class="mt-sub">${
            semJogo ? 'Ainda sem rodadas neste mapa' : `${prox ? `faltam ${falta}` : falta} · média ${formatPoints(x.average ?? 0)} · ${formatPoints(x.rounds)} ${x.rounds === 1 ? 'rodada' : 'rodadas'}`
          }</p>
        </li>`;
    })
    .join('');
  return `<div class="mt">
      <div class="mt-total">
        <p class="mt-total-num"><span><b>${formatPoints(m.mastered)}</b> ${lugares(m.mastered)}</span><small>${formatPoints(m.rounds)} ${m.rounds === 1 ? 'rodada' : 'rodadas'}</small></p>
      </div>
      <ul class="mt-mapas">${cartoes}</ul>
      <p class="fine">${dono ? 'Você crava' : 'O jogador crava'} um lugar quando acerta em cheio (${formatPoints(m.threshold)} pontos) numa rodada de uma partida da fila do competitivo (1x1). Cada detalhe é um lugar, e lugar cravado não se perde.</p>
    </div>`;
}
