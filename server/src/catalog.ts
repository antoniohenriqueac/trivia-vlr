import type { CategoryFile } from '../../src/data/types';
import { flattenPrompts, sortCategories, type PromptWithCategory } from '../../src/data/catalog';
import agentes from '../data/categories/agentes.json';
import armas from '../data/categories/armas.json';
import campeonatos from '../data/categories/campeonatos.json';
import cenarioBr from '../data/categories/cenario-br.json';
import habilidades from '../data/categories/habilidades.json';
import jogadores from '../data/categories/jogadores.json';
import lore from '../data/categories/lore.json';
import mapas from '../data/categories/mapas.json';
import nacionalidades from '../data/categories/nacionalidades.json';
import skins from '../data/categories/skins.json';
import times from '../data/categories/times.json';

/**
 * Perguntas e respostas da Trivia, que agora vivem SÓ no servidor (server/data/categories) —
 * nada é duplicado. O Worker não tem `import.meta.glob`, então a lista é explícita;
 * o teste `tests/server-core.test.ts` falha se algum JSON da pasta ficar de fora.
 */
const FILES = [agentes, armas, campeonatos, cenarioBr, habilidades, jogadores, lore, mapas, nacionalidades, skins, times] as unknown as CategoryFile[];

export const serverCategories: CategoryFile[] = sortCategories(FILES);
export const serverPrompts: PromptWithCategory[] = flattenPrompts(serverCategories);
export const serverPromptById = new Map(serverPrompts.map((p) => [p.id, p]));
