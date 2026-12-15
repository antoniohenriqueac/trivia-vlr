import type { LTItem } from '../../src/data/linha';
import itens from './linha-do-tempo.json';

/** Itens da Linha do tempo (só no servidor). Fontes e conferência: ver src/data/linha.ts. */
export const ltItens = itens as LTItem[];
