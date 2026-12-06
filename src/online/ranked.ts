import { api, onlineEnabled, setAccount } from './api';
import { saveTicket } from './live';

/**
 * Cliente do ranked (Duelo de Mapas com ligas semanais). A conta é a de sempre; o ranked
 * exige vinculá-la ao Discord. A fila é por batidas: POST /api/ranked/queue a cada ~2 s até
 * vir a sala (código + ingresso), que é uma sala 1x1 comum — o jogo acontece em #/1x1/<código>.
 */

export const LIGAS = ['Ferro', 'Bronze', 'Prata', 'Ouro', 'Platina', 'Diamante', 'Ascendente', 'Imortal', 'Radiante'] as const;
export const nomeLiga = (i: number | null | undefined) => (i === null || i === undefined ? 'Sem liga' : (LIGAS[i] ?? 'Sem liga'));
/** Classe do chip da liga (as cores vêm do cartaz: .liga-ferro … .liga-radiante). */
export const classeLiga = (i: number) => `liga-${(LIGAS[i] ?? 'Ferro').toLowerCase()}`;

export type Zona = 'sobe' | 'cai' | null;

export interface RankedGroupRow {
  rank: number;
  nickname: string;
  points: number;
  games: number;
  wins: number;
  zone: Zona;
  me: boolean;
}

export interface RankedMe {
  /** O ranked está aberto neste servidor (fila + Discord configurados)? */
  open: boolean;
  discord: { configured: boolean; linked: boolean; name: string | null };
  placement: { played: number; total: number; done: boolean };
  /** 0 = Ferro … 8 = Radiante; null = ainda na colocação. */
  league: number | null;
  record: { games: number; wins: number; losses: number; draws: number };
  week: { from: string; endsAt: number; minGamesToPromote: number };
  entry: { points: number; games: number; wins: number } | null;
  group: { league: number; rows: RankedGroupRow[] } | null;
  /** Última semana fechada em que o jogador disputou. */
  last: { week: string; league: number; result: 'subiu' | 'caiu' | 'ficou'; newLeague: number } | null;
}

export type QueueStatus =
  | { status: 'waiting'; waitedMs: number; inQueue: number; pollMs: number }
  | { status: 'matched'; code: string; ticket: string; opponent: string };

export const getRankedMe = () => api<RankedMe>('/api/ranked/me');

let aberto: boolean | null = null;
/** O ranked já abriu? (público; guardado enquanto a página estiver aberta) */
export async function rankedOpen(): Promise<boolean> {
  if (!onlineEnabled()) return false;
  if (aberto !== null) return aberto;
  const r = await api<{ open: boolean }>('/api/ranked/status', { auth: false });
  if (r.ok) aberto = r.data.open;
  return r.ok && r.data.open;
}

/** Começa o vínculo com o Discord: devolve a URL para onde mandar o navegador. */
export const startDiscord = () => api<{ url: string }>('/api/auth/discord/start', { method: 'POST', body: {} });

/** O Discord já era de outra conta: a volta do login traz "entrar-<código>". */
export const codigoDeLogin = (motivo: string | undefined) => (motivo?.startsWith('entrar-') ? motivo.slice(7) : null);

export interface LoginPendente {
  /** Apelido da conta dona do Discord. */
  nickname: string;
  /** Apelido da conta deste aparelho. */
  current: string;
  /** Quantos resultados a conta deste aparelho tem (o que "juntar" levaria). */
  history: number;
}
export const discordPending = (code: string) => api<LoginPendente>('/api/auth/discord/pending', { method: 'POST', body: { code } });

/** Entra na conta do Discord neste aparelho; `merge` leva junto o histórico da conta atual. */
export async function discordLogin(code: string, merge: boolean) {
  const r = await api<{ playerId: string; token: string; nickname: string; merged: boolean }>('/api/auth/discord/login', { method: 'POST', body: { code, merge } });
  if (r.ok) setAccount({ playerId: r.data.playerId, token: r.data.token, nickname: r.data.nickname });
  return r;
}

/** Uma batida na fila. Quando vem a partida, o ingresso da sala já fica salvo. */
export async function queueBeat() {
  const r = await api<QueueStatus>('/api/ranked/queue', { method: 'POST', body: {} });
  if (r.ok && r.data.status === 'matched') saveTicket(r.data.code, r.data.ticket);
  return r;
}

export const queueLeave = () => api<{ ok: boolean }>('/api/ranked/queue', { method: 'DELETE' });

/** "2 d 5 h", "3 h 20 min", "12 min" até a virada da semana. */
export function fmtAteVirada(ms: number): string {
  if (ms <= 0) return 'a qualquer momento';
  const min = Math.floor(ms / 60_000);
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  if (d > 0) return `${d} d ${h} h`;
  if (h > 0) return `${h} h ${min % 60} min`;
  return `${Math.max(1, min)} min`;
}

/** Mensagem da volta do login com Discord (#/ranked/discord/<motivo>). */
export function mensagemDiscord(motivo: string): { ok: boolean; text: string } {
  switch (motivo) {
    case 'ok':
      return { ok: true, text: 'Discord vinculado! Agora é só buscar partida.' };
    case 'em-uso':
      return { ok: false, text: 'Esse Discord já está vinculado a outra conta do Trivia VLR. Entre com o Discord de novo para abrir aquela conta aqui.' };
    case 'cancelado':
      return { ok: false, text: 'O login com Discord foi cancelado.' };
    case 'expirou':
      return { ok: false, text: 'O pedido de login expirou. Tente de novo.' };
    default:
      return { ok: false, text: 'Não deu para falar com o Discord agora. Tente de novo em instantes.' };
  }
}
