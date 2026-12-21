import { api } from './api';

/** Painel do Valorun Rally do dono do site (#/admin/rally): o 1x1 por link e ao vivo. */

export interface RallyAdmin {
  resumo: {
    /** Desafios por link ainda no ar (os vencidos, com mais de 30 dias, somem). */
    desafios: number;
    desafiosSemana: number;
    /** Quantas contas aceitaram algum desafio, e quantas voltas mandaram no total. */
    aceites: number;
    tentativas: number;
    /** Rodadas ao vivo terminadas. */
    corridas: number;
    corridasSemana: number;
    abandonos: number;
    /** Contas diferentes que já jogaram algum 1x1. */
    pilotos: number;
  };
  porEtapa: { etapa: string; desafios: number; corridas: number }[];
  desafios: {
    code: string;
    nick: string;
    etapa: string;
    carro: string;
    tempo: number;
    criadoEm: number;
    expiraEm: number;
    aceites: number;
    tentativas: number;
    melhor: { nick: string; tempo: number } | null;
  }[];
  corridas: {
    code: string;
    rodada: number;
    etapa: string;
    carro: string;
    pilotos: { nick: string; tempo: number | null; venceu: boolean }[];
    quando: number;
  }[];
}

export const getRallyAdmin = () => api<RallyAdmin>('/api/admin/rally');
