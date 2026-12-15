/**
 * Metadados do modo "Linha do tempo" (tipos e rótulos). Os ITENS com as datas (o gabarito)
 * vivem só no servidor: server/data/linha-do-tempo.json, gerado por scripts/linha-do-tempo/.
 *
 * DADOS ATÉ: 15/12/2026. Nada foi preenchido de memória. Cada data só entra se bater em duas
 * conferências:
 * - Lançamento de agente/mapa: o campo `added` da ficha no VALORANT Wiki oficial
 *   (wiki.playvalorant.com), a data do mesmo patch nas notas do patch (wiki do Fandom) e,
 *   nos agentes novos, o `releaseDate` da valorant-api.com. Vale quem tem a mesma data em pelo
 *   menos duas. Agentes e mapas do beta fechado ficam de fora (não têm data de lançamento própria).
 * - Grande final de evento internacional do VCT: o fim do evento na página dele no VLR.gg e o dia
 *   da partida "Grand Final" na lista de partidas, com no máximo 1 dia de diferença (fuso). Por
 *   causa desse dia de fuso, a tela mostra só mês e ano das finais.
 * Quem não bate fica de fora (hoje: Vyse, Corrode e Summit).
 */

export type LTTipo = 'agente' | 'mapa' | 'evento';

export interface LTItem {
  /** Identificador estável. */
  id: string;
  tipo: LTTipo;
  /** Como aparece na tela. Nunca leva o ano (as finais são "Fulano vence o Masters Tal"). */
  nome: string;
  /** AAAA-MM-DD. */
  data: string;
}

/** O que aparece embaixo do nome, no lugar do time do Top 5. */
export const LT_TIPO: Record<LTTipo, string> = {
  agente: 'Agente · lançamento',
  mapa: 'Mapa · lançamento',
  evento: 'Grande final',
};

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** Data como aparece na resposta: dia/mês/ano nos lançamentos; só mês e ano nas finais. */
export function ltDataTexto(item: LTItem): string {
  const [a, m, d] = item.data.split('-');
  if (item.tipo !== 'evento') return `${d}/${m}/${a}`;
  return `${MESES[Number(m) - 1]}/${a}`;
}
