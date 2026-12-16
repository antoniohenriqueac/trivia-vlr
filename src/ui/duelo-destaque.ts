import { VIDA_INICIAL } from '../game/duelo';
import { formatPoints } from '../game/scoring';

/**
 * O cartão do Duelo de Mapas 1x1 em evidência (no hub e na página de Mapas): é o jogo para chamar um
 * amigo, igual ao competitivo e sem valer rating. Leva direto para a criação da sala.
 */
export function dueloDestaqueHtml(): string {
  return `<a class="du-destaque" href="#/1x1/novo/duelo" data-jogo="duelo-1x1">
      <span class="du-destaque-ico" aria-hidden="true">⚔️</span>
      <span class="du-destaque-txt"><b>Duelo de Mapas 1x1 <i class="du-destaque-selo">chame um amigo</i></b>
        <small>${formatPoints(VIDA_INICIAL)} de vida para cada um e o mesmo lugar para os dois: quem marca mais perto no minimapa tira vida do outro. Igual ao competitivo, sem valer rating.</small></span>
      <span class="du-destaque-cta" aria-hidden="true">Desafiar →</span>
    </a>`;
}
