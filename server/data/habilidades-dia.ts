import type { Habilidade } from '../../src/game/habilidade';
import { agenteById } from '../../src/data/agentes-dia';
import lista from './habilidades-dia.json';

/**
 * Habilidades do modo "Habilidade do dia" (só no servidor: a descrição é o conteúdo do jogo). Geradas por
 * scripts/habilidades/gerar.mjs a partir da valorant-api.com (dados do cliente, pt-BR). DADOS ATÉ: 17/12/2026 (até a Hush).
 * Só entram habilidades de agentes que estão no Agente do dia (de lá vêm o nome e a função do agente).
 */
export const habilidades: Habilidade[] = (lista as Habilidade[]).filter((h) => agenteById.has(h.agente));
export const habilidadeById = new Map(habilidades.map((h) => [h.id, h]));
