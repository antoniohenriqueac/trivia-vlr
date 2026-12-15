import { api } from './api';

export interface MissaoPasse {
  id: string;
  text: string;
  n: number;
  progress: number;
  done: boolean;
  points: number;
}
/** O passe do jogador (GET /api/passe). */
export interface Passe {
  points: number;
  level: number;
  perLevel: number;
  /** Os prêmios do passe que a conta tem ("px:…"). */
  owned: string[];
  /** Prêmios liberados e missões completadas agora (neste pedido). */
  unlocked: string[];
  earned: { text: string; points: number }[];
  daily: { date: string; endsIn: number; missions: MissaoPasse[] };
  weekly: { from: string; to: string; endsIn: number; missions: MissaoPasse[] };
}
export const getPasse = () => api<Passe>('/api/passe');
