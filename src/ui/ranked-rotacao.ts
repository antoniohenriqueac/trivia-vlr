import type { RankedRotation } from '../online/ranked';
import { diaMesBR } from '../game/temporada';
import { esc } from './html';

const lista = (nomes: string[], cls = '') => `<ul class="rk-rot-mapas${cls ? ` ${cls}` : ''}">${nomes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>`;

/**
 * Bloco "Mapas da semana" do painel do competitivo: os mapas em rotação nesta semana e o que entra
 * e sai na próxima virada. Fica fechado (um clique abre), para o painel não virar uma parede de texto. Antes da estreia (ou sem fotos suficientes), avisa o que vem na segunda.
 */
export function rotacaoHtml(r: RankedRotation | undefined): string {
  if (!r) return '';
  const virada = r.next ? diaMesBR(r.next.at) : '';
  if (!r.maps) {
    // Ainda sem rotação: todos os mapas valem; a próxima virada (se houver) estreia a rotação.
    if (!r.next) return '';
    return `<details class="rk-rot rk-rot-breve">
        <summary class="rk-rot-tit">🗺️ Rotação de mapas <small>a partir de ${virada}</small></summary>
        <p class="rk-rot-sub">Hoje valem os ${r.total} mapas. Na virada de segunda o competitivo passa a ter ${r.next.maps.length} por semana:</p>
        ${lista(r.next.maps)}
      </details>`;
  }
  const troca =
    r.next && (r.next.in.length || r.next.out.length)
      ? `<p class="rk-rot-troca">Na virada (${virada}): ${r.next.in.length ? `entra${r.next.in.length === 1 ? '' : 'm'} <b>${r.next.in.map(esc).join('</b> e <b>')}</b>` : ''}${
          r.next.in.length && r.next.out.length ? '; ' : ''
        }${r.next.out.length ? `sai${r.next.out.length === 1 ? '' : 'm'} <b>${r.next.out.map(esc).join('</b> e <b>')}</b>` : ''}.</p>`
      : '';
  return `<details class="rk-rot">
      <summary class="rk-rot-tit">🗺️ Mapas da semana <small>${r.maps.length} de ${r.total}</small></summary>
      ${lista(r.maps)}
      ${r.out.length ? `<details class="rk-rot-fora"><summary>Fora nesta semana (${r.out.length})</summary>${lista(r.out, 'rk-rot-mapas-fora')}</details>` : ''}
      ${troca}
      <p class="rk-rot-troca">No mapa escondido (rodada 10 em diante) pode cair qualquer mapa.</p>
    </details>`;
}
