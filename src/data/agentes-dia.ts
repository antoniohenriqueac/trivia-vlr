import type { ClasseAgente } from './players';

/**
 * Fichas dos agentes do modo "Agente do dia". São dados públicos (o site usa para mostrar os palpites); o agente
 * secreto de cada dia é sorteado só no servidor (server/src/core/dailies.ts).
 *
 * Conferido em dez/2026, até a Hush (out/2026). Revisar quando sair agente novo.
 * - Função e gênero: descrição oficial de cada agente no cliente (valorant-api.com, pt-BR/en-US). KAY/O é uma máquina
 *   tratada no masculino pelo jogo; Clove usa linguagem neutra ("elu").
 * - Origem: mesma fonte das perguntas de origem da Trivia (server/data/categories/lore.json e agentes.json). Omen, KAY/O e
 *   Vyse não têm país revelado. Clove é da Escócia (conta como Reino Unido); a Turquia (Fade) é Europa e Ásia.
 * - Ano: lançamento do agente (Liquipedia e releaseDate do cliente); os da beta fechada contam como 2020.
 */

export type Genero = 'feminino' | 'masculino' | 'neutro';
export type ContinenteAgente = 'americas' | 'europa' | 'asia' | 'africa' | 'oceania';

export interface Origem {
  /** País (id estável; o mesmo para Escócia e Reino Unido). */
  pais: string;
  /** Nome mostrado. */
  nome: string;
  /** Código ISO de 2 letras, para a bandeira. */
  iso: string;
  continentes: ContinenteAgente[];
}

export interface AgenteFicha {
  id: string;
  nome: string;
  aliases?: string[];
  funcao: ClasseAgente;
  genero: Genero;
  /** `null` = país não revelado pela Riot. */
  origem: Origem | null;
  ano: number;
}

const o = (pais: string, nome: string, iso: string, ...continentes: ContinenteAgente[]): Origem => ({ pais, nome, iso, continentes });
const BR = o('brasil', 'Brasil', 'br', 'americas');
const EUA = o('eua', 'EUA', 'us', 'americas');
const CHINA = o('china', 'China', 'cn', 'asia');

export const AGENTES_DIA: AgenteFicha[] = [
  { id: 'astra', nome: 'Astra', funcao: 'controlador', genero: 'feminino', origem: o('gana', 'Gana', 'gh', 'africa'), ano: 2021 },
  { id: 'breach', nome: 'Breach', aliases: ['Brich'], funcao: 'iniciador', genero: 'masculino', origem: o('suecia', 'Suécia', 'se', 'europa'), ano: 2020 },
  { id: 'brimstone', nome: 'Brimstone', aliases: ['Brim'], funcao: 'controlador', genero: 'masculino', origem: EUA, ano: 2020 },
  { id: 'chamber', nome: 'Chamber', funcao: 'sentinela', genero: 'masculino', origem: o('franca', 'França', 'fr', 'europa'), ano: 2021 },
  { id: 'clove', nome: 'Clove', funcao: 'controlador', genero: 'neutro', origem: o('reino-unido', 'Escócia', 'gb', 'europa'), ano: 2024 },
  { id: 'cypher', nome: 'Cypher', aliases: ['Cifra', 'Cipher', 'Saifer'], funcao: 'sentinela', genero: 'masculino', origem: o('marrocos', 'Marrocos', 'ma', 'africa'), ano: 2020 },
  { id: 'deadlock', nome: 'Deadlock', aliases: ['DL'], funcao: 'sentinela', genero: 'feminino', origem: o('noruega', 'Noruega', 'no', 'europa'), ano: 2023 },
  { id: 'fade', nome: 'Fade', funcao: 'iniciador', genero: 'feminino', origem: o('turquia', 'Turquia', 'tr', 'europa', 'asia'), ano: 2022 },
  { id: 'gekko', nome: 'Gekko', funcao: 'iniciador', genero: 'masculino', origem: EUA, ano: 2023 },
  { id: 'harbor', nome: 'Harbor', funcao: 'controlador', genero: 'masculino', origem: o('india', 'Índia', 'in', 'asia'), ano: 2022 },
  { id: 'hush', nome: 'Hush', funcao: 'duelista', genero: 'feminino', origem: CHINA, ano: 2026 },
  { id: 'iso', nome: 'Iso', funcao: 'duelista', genero: 'masculino', origem: CHINA, ano: 2023 },
  { id: 'jett', nome: 'Jett', funcao: 'duelista', genero: 'feminino', origem: o('coreia-do-sul', 'Coreia do Sul', 'kr', 'asia'), ano: 2020 },
  { id: 'kayo', nome: 'KAY/O', aliases: ['KAYO', 'KO', 'Kay o'], funcao: 'iniciador', genero: 'masculino', origem: null, ano: 2021 },
  { id: 'killjoy', nome: 'Killjoy', aliases: ['KJ'], funcao: 'sentinela', genero: 'feminino', origem: o('alemanha', 'Alemanha', 'de', 'europa'), ano: 2020 },
  { id: 'miks', nome: 'Miks', funcao: 'controlador', genero: 'masculino', origem: o('croacia', 'Croácia', 'hr', 'europa'), ano: 2026 },
  { id: 'neon', nome: 'Neon', funcao: 'duelista', genero: 'feminino', origem: o('filipinas', 'Filipinas', 'ph', 'asia'), ano: 2022 },
  { id: 'omen', nome: 'Omen', funcao: 'controlador', genero: 'masculino', origem: null, ano: 2020 },
  { id: 'phoenix', nome: 'Phoenix', funcao: 'duelista', genero: 'masculino', origem: o('reino-unido', 'Reino Unido', 'gb', 'europa'), ano: 2020 },
  { id: 'raze', nome: 'Raze', funcao: 'duelista', genero: 'feminino', origem: BR, ano: 2020 },
  { id: 'reyna', nome: 'Reyna', funcao: 'duelista', genero: 'feminino', origem: o('mexico', 'México', 'mx', 'americas'), ano: 2020 },
  { id: 'sage', nome: 'Sage', funcao: 'sentinela', genero: 'feminino', origem: CHINA, ano: 2020 },
  { id: 'skye', nome: 'Skye', funcao: 'iniciador', genero: 'feminino', origem: o('australia', 'Austrália', 'au', 'oceania'), ano: 2020 },
  { id: 'sova', nome: 'Sova', funcao: 'iniciador', genero: 'masculino', origem: o('russia', 'Rússia', 'ru', 'europa'), ano: 2020 },
  { id: 'tejo', nome: 'Tejo', funcao: 'iniciador', genero: 'masculino', origem: o('colombia', 'Colômbia', 'co', 'americas'), ano: 2025 },
  { id: 'veto', nome: 'Veto', funcao: 'sentinela', genero: 'masculino', origem: o('senegal', 'Senegal', 'sn', 'africa'), ano: 2025 },
  { id: 'viper', nome: 'Viper', funcao: 'controlador', genero: 'feminino', origem: EUA, ano: 2020 },
  { id: 'vyse', nome: 'Vyse', funcao: 'sentinela', genero: 'feminino', origem: null, ano: 2024 },
  { id: 'waylay', nome: 'Waylay', funcao: 'duelista', genero: 'feminino', origem: o('tailandia', 'Tailândia', 'th', 'asia'), ano: 2025 },
  { id: 'yoru', nome: 'Yoru', funcao: 'duelista', genero: 'masculino', origem: o('japao', 'Japão', 'jp', 'asia'), ano: 2021 },
];

export const agenteById = new Map(AGENTES_DIA.map((a) => [a.id, a]));

export const GENEROS: Record<Genero, string> = { feminino: 'Feminino', masculino: 'Masculino', neutro: 'Não binárie' };
export const CONTINENTES_AGENTE: Record<ContinenteAgente, string> = {
  americas: 'Américas',
  europa: 'Europa',
  asia: 'Ásia',
  africa: 'África',
  oceania: 'Oceania',
};
