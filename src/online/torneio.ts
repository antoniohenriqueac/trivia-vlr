import type { DueloView } from '../game/duelo';
import type { TorneioPublico, TorneioStatus } from '../game/torneio';
import { api } from './api';
import type { RoomView } from './live';

/** Campeonatos (#/torneio): mata-mata de Duelo de Mapas. Ver server/src/routes/torneios.ts. */

export interface MeuTorneio {
  code: string;
  nome: string;
  status: TorneioStatus;
  inscritos: number;
  criadoEm: number;
}

/** Uma partida em curso, como no "assistir" (o lado `a` do confronto é o assento 0). */
export interface TelaTorneio {
  sala: string;
  fase: number;
  jogo: number;
  view: RoomView<DueloView> & { spectator: true };
}
export interface TelasTorneio {
  torneio: TorneioPublico;
  telas: TelaTorneio[];
}

const rota = (code: string, resto = '') => `/api/torneios/${encodeURIComponent(code)}${resto}`;

export const criarTorneio = (o: { nome: string; vagas: number; finalMd3: boolean; participar: boolean; manual: boolean }) => api<TorneioPublico>('/api/torneios', { method: 'POST', body: o });
export const getMeusTorneios = () => api<{ torneios: MeuTorneio[] }>('/api/torneios/meus');
export const getTorneio = (code: string) => api<TorneioPublico>(rota(code));
export const getTelasTorneio = (code: string) => api<TelasTorneio>(rota(code, '/telas'));
export type AcaoTorneio = 'inscrever' | 'sair' | 'iniciar' | 'cancelar';
export const acaoTorneio = (code: string, acao: AcaoTorneio) => api<TorneioPublico>(rota(code, `/${acao}`), { method: 'POST', body: {} });
export const removerDoTorneio = (code: string, nickname: string) => api<TorneioPublico>(rota(code, '/remover'), { method: 'POST', body: { nickname } });

/** Largada manual: o GO do organizador numa partida (`fase` e `jogo`) ou em todas as que esperam. */
export const goTorneio = (code: string, onde?: { fase: number; jogo: number }) => api<TorneioPublico>(rota(code, '/go'), { method: 'POST', body: onde ?? {} });
export const largadaTorneio = (code: string, manual: boolean) => api<TorneioPublico>(rota(code, '/largada'), { method: 'POST', body: { manual } });

const CHAVE_ATRASO = 'triviavlr:torneio-atraso';
/** Atraso (segundos) escolhido na tela de transmissão; vale também no "assistir" das partidas de campeonato. */
export function atrasoSalvo(): number {
  try {
    const n = Number(localStorage.getItem(CHAVE_ATRASO));
    return Number.isFinite(n) && n > 0 && n <= 60 ? n : 0;
  } catch {
    return 0;
  }
}
export function salvarAtraso(seg: number) {
  try {
    localStorage.setItem(CHAVE_ATRASO, String(seg));
  } catch {
    /* modo privado */
  }
}

/**
 * Fila de estados recebidos, para mostrar com atraso: `por` guarda o que chegou, `em` devolve o mais
 * novo que já tem pelo menos `atrasoMs` (ou o mais antigo, enquanto nenhum tem).
 */
export class FilaComAtraso<T> {
  private itens: { at: number; v: T }[] = [];
  por(v: T, at: number) {
    this.itens.push({ at, v });
    // Um minuto e pouco de histórico basta (o maior atraso é de 60 s).
    while (this.itens.length > 1 && at - this.itens[0].at > 90_000) this.itens.shift();
  }
  em(agora: number, atrasoMs: number): { at: number; v: T } | null {
    if (!this.itens.length) return null;
    let achado = this.itens[0];
    for (const x of this.itens) if (x.at <= agora - atrasoMs) achado = x;
    return achado;
  }
  limpar() {
    this.itens = [];
  }
}
