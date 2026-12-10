import { api } from './api';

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
}

export interface FriendsList {
  max: number;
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

/** Em que pé está a amizade com `nick`, a partir da lista. */
export function estadoAmizade(l: FriendsList, nick: string): 'amigo' | 'recebido' | 'enviado' | null {
  const tem = (xs: Friend[]) => xs.some((x) => x.nickname === nick);
  return tem(l.friends) ? 'amigo' : tem(l.incoming) ? 'recebido' : tem(l.outgoing) ? 'enviado' : null;
}
