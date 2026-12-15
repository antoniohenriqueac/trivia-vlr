import type { CXFonte } from '../../src/game/conexoes';
import { serverPrompts } from '../src/catalog';

/**
 * Grupos do modo "Conexões" (só no servidor). Cada grupo é uma pergunta do catálogo da Trivia:
 * o título sai do enunciado e os itens são as respostas dela — a fonte de cada lista está no
 * campo `note` da pergunta (server/data/categories/*.json).
 *
 * Só entram perguntas com critério OBJETIVO e lista FECHADA (todas as respostas possíveis estão
 * na lista). É isso que garante que um nome fora da lista não pertence ao grupo. Ficam de fora:
 * - critério de interpretação ("agente que cria parede", "arma com nome de criatura", "coleção
 *   famosa pela faca");
 * - listas abertas ("jogador profissional da América do Norte", "organização brasileira que já
 *   teve time", casters, técnicos, gente da Riot);
 * - skins por arma (cada coleção tem várias armas: daria quadros que ninguém confere de cabeça).
 * Ao criar pergunta nova na Trivia, ela só vira grupo se for acrescentada aqui.
 */
const FAMILIAS: Record<string, string[]> = {
  agentes: ['agentes-01', 'agentes-02', 'agentes-03', 'agentes-04', 'agentes-08', 'agentes-09', 'agentes-10', 'agentes-11', 'agentes-12', 'agentes-14', 'agentes-18', 'lore-04', 'lore-07', 'lore-08', 'lore-20'],
  armas: ['armas-01', 'armas-02', 'armas-03', 'armas-04', 'armas-05', 'armas-06', 'armas-07', 'armas-08', 'armas-16', 'armas-17', 'armas-18', 'armas-19', 'armas-20'],
  habilidades: [
    'habilidades-04', 'habilidades-05', 'habilidades-06', 'habilidades-07',
    ...Array.from({ length: 33 }, (_, i) => `habilidades-${13 + i}`).filter((id) => !['habilidades-15', 'habilidades-16', 'habilidades-17'].includes(id)),
  ],
  mapas: ['mapas-03', 'mapas-04', 'mapas-06', 'mapas-07', 'mapas-08', 'mapas-21', 'mapas-22', 'mapas-23', 'mapas-24', 'mapas-25', 'mapas-26', 'mapas-27', 'mapas-28', 'mapas-29', 'mapas-30'],
  callouts: Array.from({ length: 11 }, (_, i) => `mapas-${10 + i}`),
  times: [
    'times-01', 'times-02', 'times-03', 'times-04', 'times-05', 'times-06', 'times-07', 'times-08', 'times-11', 'times-12', 'times-13',
    ...Array.from({ length: 21 }, (_, i) => `times-${14 + i}`),
    'campeonatos-13', 'campeonatos-18', 'campeonatos-19', 'campeonatos-20', 'campeonatos-21', 'campeonatos-22',
    ...Array.from({ length: 11 }, (_, i) => `cenario-br-${String(i + 1).padStart(2, '0')}`),
  ],
  jogadores: [
    'jogadores-01', 'jogadores-02', 'jogadores-03', 'jogadores-04', 'jogadores-06', 'jogadores-07', 'jogadores-10',
    ...Array.from({ length: 25 }, (_, i) => `jogadores-${17 + i}`),
    'campeonatos-06',
    ...Array.from({ length: 13 }, (_, i) => `nacionalidades-${String(i + 1).padStart(2, '0')}`),
  ],
};

/** "Cite um agente Sentinela" → "Agente Sentinela". */
export function tituloDoGrupo(pergunta: string): string {
  const t = pergunta
    .replace(/^Cite\s+(?:um\s+dos\s+|uma\s+das\s+|um\s+|uma\s+|o\s+|a\s+)?/i, '')
    // Ressalvas da pergunta da Trivia que não mudam quem pertence ao grupo.
    .replace(/\s*\((?:Masters até|vale )[^)]*\)/gi, '')
    .trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

const porId = new Map(serverPrompts.map((p) => [p.id, p]));

export const cxFontes: CXFonte[] = Object.entries(FAMILIAS).flatMap(([familia, ids]) =>
  ids
    .filter((id) => porId.has(id))
    .map((id) => {
      const p = porId.get(id)!;
      return { id, titulo: tituloDoGrupo(p.question), familia, itens: p.answers.map((a) => a.name) };
    }),
);
