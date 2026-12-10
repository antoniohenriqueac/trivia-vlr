/**
 * Dicas dos jogadores para o site: ideia de jogo novo ou melhoria num jogo que já existe.
 * Só regras puras (o que é válido); o servidor guarda e só o dono do site lê.
 */
export const DICA_MAX = 500;
export const DICA_MIN = 10;
/** Quantas dicas um jogador pode mandar por dia. */
export const DICAS_POR_DIA = 5;

export type TipoDica = 'jogo-novo' | 'melhoria';
export const JOGOS_DICA = [
  { id: 'mapas', nome: 'Mapas' },
  { id: 'trivia', nome: 'Trivia' },
  { id: 'jogador', nome: 'Jogador do dia' },
  { id: 'top5', nome: 'Top 5' },
  { id: 'maior-menor', nome: 'Maior ou menor' },
  { id: 'competitivo', nome: 'Competitivo / Duelo de Mapas' },
  { id: '1x1', nome: '1x1 e Duo' },
  { id: 'streamer', nome: 'Modo streamer' },
  { id: 'site', nome: 'O site em geral' },
] as const;
export const nomeJogoDica = (id: string | null | undefined) => JOGOS_DICA.find((j) => j.id === id)?.nome ?? '';

export interface DicaNova {
  tipo: TipoDica;
  /** Só na melhoria: qual jogo. */
  jogo: string | null;
  texto: string;
}

/** Lê uma dica vinda da rede; devolve a dica limpa ou a mensagem do que está errado. */
export function lerDica(raw: unknown): DicaNova | string {
  const o = (raw ?? {}) as { tipo?: unknown; jogo?: unknown; texto?: unknown };
  if (o.tipo !== 'jogo-novo' && o.tipo !== 'melhoria') return 'escolha se é um jogo novo ou uma melhoria';
  const texto = typeof o.texto === 'string' ? o.texto.replace(/\r\n?/g, '\n').trim() : '';
  if (texto.length < DICA_MIN) return `escreva pelo menos ${DICA_MIN} caracteres`;
  if (texto.length > DICA_MAX) return `a dica pode ter até ${DICA_MAX} caracteres`;
  if (o.tipo === 'jogo-novo') return { tipo: 'jogo-novo', jogo: null, texto };
  if (typeof o.jogo !== 'string' || !JOGOS_DICA.some((j) => j.id === o.jogo)) return 'escolha qual jogo você quer melhorar';
  return { tipo: 'melhoria', jogo: o.jogo, texto };
}
