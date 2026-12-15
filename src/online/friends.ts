import { API_URL, api } from './api';
import { RoomSocket, type ConnStatus } from './live';

/** Amigos do competitivo: pedidos pelo apelido, lista por liga e pedidos pendentes. */

export interface Friend {
  nickname: string;
  avatar: string | null;
  league: number | null;
  division: number | null;
  /** Só de quem já tem o rating visível. */
  rating: number | null;
  games: number;
  wins: number;
  /** Pontos do amigo nesta semana. */
  weekPoints: number;
  /** Presença (só de amigos aceitos): está com o site aberto agora, o que faz, e quando foi visto por último. */
  online?: boolean;
  state?: EstadoPresenca | null;
  lastSeen?: number | null;
  /** Sala do Duelo de Mapas em que o amigo está jogando agora: dá para assistir. */
  room?: string;
  /** Mensagens do chat de amigos que ele mandou e você ainda não abriu. */
  unread?: number;
}

export type EstadoPresenca = 'online' | 'fila' | 'partida';

/** Convite de um amigo para uma sala 1x1 que ele criou. */
export interface FriendInvite {
  nickname: string;
  avatar: string | null;
  code: string;
  mode: string;
  at: number;
  expiresAt: number;
}

export interface FriendsList {
  max: number;
  /** O jogador aceita receber pedidos de amizade? (ausente = sim). */
  acceptRequests?: boolean;
  /** Convites para um 1x1 que ainda valem. */
  invites?: FriendInvite[];
  /** Do nível mais alto para o mais baixo; no mesmo nível, por pontos da semana. */
  friends: Friend[];
  /** Pedidos que o jogador recebeu e ainda não respondeu. */
  incoming: Friend[];
  /** Pedidos que o jogador fez e esperam resposta. */
  outgoing: Friend[];
}

export const getFriends = () => api<FriendsList>('/api/friends');
/** Pede amizade; se o outro já tinha pedido, a amizade já fica aceita. */
export const addFriend = (nickname: string) => api<{ nickname: string; status: 'pending' | 'accepted' }>('/api/friends', { method: 'POST', body: { nickname } });
export const acceptFriend = (nickname: string) => api<{ nickname: string; status: 'accepted' }>('/api/friends/accept', { method: 'POST', body: { nickname } });
/** Desfaz a amizade, recusa o pedido recebido ou cancela o pedido feito. */
export const removeFriend = (nickname: string) => api<{ ok: boolean }>('/api/friends/remove', { method: 'POST', body: { nickname } });

/** Liga ou desliga o recebimento de pedidos de amizade; `clear` também recusa os que estavam esperando. */
export const setAcceptRequests = (acceptRequests: boolean, clear = false) => api<{ ok: boolean; acceptRequests: boolean }>('/api/friends/settings', { method: 'POST', body: { acceptRequests, clear } });

/** Em que pé está a amizade com `nick`, a partir da lista. */
export function estadoAmizade(l: FriendsList, nick: string): 'amigo' | 'recebido' | 'enviado' | null {
  const tem = (xs: Friend[]) => xs.some((x) => x.nickname === nick);
  return tem(l.friends) ? 'amigo' : tem(l.incoming) ? 'recebido' : tem(l.outgoing) ? 'enviado' : null;
}

/** "Estou com o site aberto" (ou 'off' ao sair). Devolve de quanto em quanto tempo bater e quantos pedidos esperam resposta. */
export const pingPresence = (state: EstadoPresenca | 'off', room?: string | null, o: { token?: string; keepalive?: boolean } = {}, ranked = false) =>
  api<{ everyMs: number; requests: number }>('/api/presence', { method: 'POST', body: { state, ...(room ? { room } : {}), ...(ranked ? { ranked: true } : {}) }, ...o });
/** Chama o amigo para a sala 1x1 `code`, que você acabou de criar. */
export const inviteFriend = (nickname: string, code: string, mode: string) => api<{ ok: boolean }>('/api/friends/invite', { method: 'POST', body: { nickname, code, mode } });
/** Some com o convite que esse amigo mandou (você recusou ou já entrou). */
export const dismissInvite = (nickname: string) => api<{ ok: boolean }>('/api/friends/invite/dismiss', { method: 'POST', body: { nickname } });

/** Os amigos na ordem da barra lateral: online primeiro (por apelido), depois os offline, do visto há menos tempo. */
export function ordemDaBarra(friends: Friend[]): Friend[] {
  return friends.slice().sort((a, b) => Number(!!b.online) - Number(!!a.online) || (a.online ? a.nickname.localeCompare(b.nickname) : (b.lastSeen ?? 0) - (a.lastSeen ?? 0) || a.nickname.localeCompare(b.nickname)));
}

// ------------------------------------------------------------------ chat de amigos

/** Conversa só entre dois amigos. As mensagens chegam por WebSocket enquanto a conversa está aberta. */
export const DM_MAX = 300;

export interface DmMsg {
  id: number;
  /** Fui eu que mandei? */
  eu: boolean;
  text: string;
  at: number;
}

export type DmEvento = { t: 'oi'; msgs: DmMsg[]; pode: boolean; motivo: string | null } | { t: 'msg'; m: DmMsg } | { t: 'erro'; text: string };

/** Abre a conversa com o amigo `nickname` (null se o chat está fora do ar ou vocês não são amigos). */
export async function conectarConversa(nickname: string, o: { onEvento(e: DmEvento): void; onStatus(s: ConnStatus, detail?: string): void }): Promise<RoomSocket<DmEvento> | null> {
  // O "ingresso" que o socket guarda já é o pedaço da URL com a sala e o ingresso dela.
  const ticket = async () => {
    const r = await api<{ ticket: string; room: string }>('/api/friends/chat/ticket', { method: 'POST', body: { nickname } });
    return r.ok ? `room=${encodeURIComponent(r.data.room)}&ticket=${encodeURIComponent(r.data.ticket)}` : null;
  };
  const t = await ticket();
  if (!t) return null;
  return new RoomSocket<DmEvento>(t, {
    url: (q) => `${API_URL.replace(/^http/, 'ws')}/api/friends/chat/ws?${q}`,
    pingMs: 25_000,
    onMessage: o.onEvento,
    onStatus: o.onStatus,
    refresh: ticket,
    endCodes: { 4410: 'Vocês não são mais amigos.' },
  });
}

/** Quantas mensagens novas há no total. */
export const mensagensNovas = (l: FriendsList | null) => (l ? l.friends.reduce((n, f) => n + (f.unread ?? 0), 0) : 0);
