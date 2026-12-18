import { api } from './api';

/** Painel da Trivia do dono do site (#/admin/trivia): votar nas respostas que a galera mais falaria. */

export interface TriviaAdminAnswer {
  id: string;
  name: string;
  /** % estimada do catálogo. */
  estimated: number;
  /** % pelos votos; null enquanto a pergunta não tem votos suficientes. */
  voted: number | null;
  votes: number;
  /** Quantos jogadores deram esta resposta de verdade. */
  given: number;
}
export interface TriviaAdminPrompt {
  id: string;
  question: string;
  votes: number;
  /** Quantos jogaram a pergunta de verdade (acertando ou não). */
  plays: number;
  /** O que digitaram e o jogo recusou: o total de vezes e os textos mais frequentes (falta em servidor antigo). */
  rejectedTotal?: number;
  rejected?: { key: string; text: string; suggested: string; n: number }[];
  answers: TriviaAdminAnswer[];
}
export interface TriviaAdmin {
  minVotes: number;
  categories: { id: string; name: string; emoji: string; prompts: number; voted: number }[];
  category: string;
  prompts: TriviaAdminPrompt[];
}

export const getTriviaAdmin = (cat = '') => api<TriviaAdmin>(`/api/admin/trivia${cat ? `?cat=${encodeURIComponent(cat)}` : ''}`);
export const votarTrivia = (promptId: string, answerId: string, delta: number) =>
  api<{ ok: true; prompt: TriviaAdminPrompt }>('/api/admin/trivia/voto', { method: 'POST', body: { promptId, answerId, delta } });
export const zerarVotosTrivia = (promptId: string) => api<{ ok: true; prompt: TriviaAdminPrompt }>('/api/admin/trivia/voto', { method: 'POST', body: { promptId, reset: true } });
export const apagarRecusaTrivia = (promptId: string, key: string) => api<{ ok: true; prompt: TriviaAdminPrompt }>('/api/admin/trivia/recusa', { method: 'POST', body: { promptId, key } });
