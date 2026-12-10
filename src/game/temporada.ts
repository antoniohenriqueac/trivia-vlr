/**
 * Temporada do competitivo e os selos de incentivo. Usado no site e no servidor (o servidor importa daqui).
 *
 * - Temporada 1: acaba na virada de segunda 01/03/2027 (meia-noite de Brasília). Nessa hora o elo de cada
 *   um fica gravado no perfil ("Temporada 1: Platina II"). As ligas não zeram.
 * - Fundador: quem terminou a MD3 até a virada de segunda 11/01/2027 (meia-noite de Brasília).
 * - Primeiro a chegar: o primeiro jogador a alcançar cada liga de Platina para cima ganha selo para sempre.
 */

export const TEMPORADA_ATUAL = 1;
/** Fim da Temporada 1: 01/03/2027 00:00 em Brasília (03:00 UTC), junto com a virada da semana. */
export const FIM_TEMPORADA = Date.parse('2027-03-01T03:00:00Z');
/** Quem termina a MD3 antes disto ganha o selo Fundador: 11/01/2027 00:00 em Brasília. */
export const FUNDADOR_ATE = Date.parse('2027-01-11T03:00:00Z');
/** O selo "1º a chegar" vale da Platina (liga 4) para cima: até o Ouro dá para chegar já na MD3. */
export const PRIMEIRA_LIGA_COM_SELO = 4;

/** A temporada já acabou neste instante? */
export const temporadaEncerrada = (agora: number) => agora >= FIM_TEMPORADA;

/** "01/03" de um instante, no horário de Brasília. */
export function diaMesBR(ms: number): string {
  const d = new Date(ms - 3 * 3_600_000);
  const z = (n: number) => String(n).padStart(2, '0');
  return `${z(d.getUTCDate())}/${z(d.getUTCMonth() + 1)}`;
}

/** Quanto falta para a temporada acabar, curto: "81 dias", "1 dia", "5 h", "acabou". */
export function faltaTemporada(agora: number): string {
  const ms = FIM_TEMPORADA - agora;
  if (ms <= 0) return 'acabou';
  const dias = Math.floor(ms / 86_400_000);
  if (dias >= 1) return `${dias} ${dias === 1 ? 'dia' : 'dias'}`;
  return `${Math.max(1, Math.ceil(ms / 3_600_000))} h`;
}
