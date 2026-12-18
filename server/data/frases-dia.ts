import type { Frase } from '../../src/game/frase';
import { agenteById } from '../../src/data/agentes-dia';
import lista from './frases-dia.json';

/**
 * Falas do modo "Frase do dia" (só no servidor: a fala é o conteúdo do jogo). Fonte: páginas "<Agente>/Quotes" da wiki
 * de VALORANT no Fandom (texto original em inglês e a situação, pela seção da página), conferidas em dez/2026; o quem
 * fala foi conferido pelo nome do arquivo de áudio. A tradução é livre (não é a dublagem). Ficam de fora as falas que
 * dizem o nome do próprio agente ou de uma habilidade dele. A Hush ainda não tem falas na wiki.
 */
export const frases: Frase[] = (lista as Frase[]).filter((f) => agenteById.has(f.agente));
export const fraseById = new Map(frases.map((f) => [f.id, f]));
