import { describe, expect, it } from 'vitest';
import { METRICAS } from '../src/data/top5';
import { addDays } from '../src/game/daily';
import {
  MAX_TENTATIVAS_RK,
  OPCOES_RK,
  acertouRk,
  avaliarRk,
  codificarRk,
  decodificarRk,
  gabaritoRk,
  gradeRk,
  opcoesRk,
} from '../src/game/rankingdia';
import { shareRankingDiaText } from '../src/game/share';
import { rodadasRanking } from '../server/data/ranking-dia';
import { top5Rounds } from '../server/data/top5';
import { rankingDoDiaServer, rankingLivre, top5DoDiaServer } from '../server/src/core/dailies';
import { rankingState } from '../server/src/core/play';
import { rankingDiaScore } from '../server/src/core/puzzles';

const CAL = { salt: 'x'.repeat(40), since: '2026-12-01' };

describe('dados do Ranking do dia', () => {
  it('todas as rodadas do Top 5 entram, cada uma com 7 jogadores de fora', () => {
    expect(rodadasRanking.length).toBe(top5Rounds.length);
    for (const r of rodadasRanking) expect(r.iscas.length, r.id).toBe(7);
  });

  it('12 nomes diferentes por rodada, e os de fora com valor abaixo do 5º (do 6º ao 12º, em ordem)', () => {
    for (const r of rodadasRanking) {
      const nomes = [...r.itens, ...r.iscas].map(([n]) => n.toLowerCase());
      expect(new Set(nomes).size, r.id).toBe(OPCOES_RK);
      const quinto = r.itens[4][2];
      const vals = r.iscas.map(([, , v]) => v);
      for (const v of vals) expect(v, r.id).toBeLessThan(quinto);
      for (let i = 1; i < vals.length; i++) expect(vals[i], r.id).toBeLessThanOrEqual(vals[i - 1]);
      for (const [, time] of r.iscas) expect(time, r.id).toMatch(/^[A-Z0-9Ü]{2,5}$/);
    }
  });
});

describe('regras', () => {
  const r = rodadasRanking[0];
  const gab = gabaritoRk(r);

  it('as opções saem sempre na mesma ordem, e o gabarito aponta para o top 5 na ordem', () => {
    expect(opcoesRk(r)).toEqual(opcoesRk(r));
    const ops = opcoesRk(r);
    expect(gab.map((i) => ops[i].nome)).toEqual(r.itens.map(([n]) => n));
  });

  it('verde no lugar certo, amarelo no top 5 em outro lugar, cinza fora', () => {
    expect(acertouRk(avaliarRk(gab, gab))).toBe(true);
    const fora = Array.from({ length: OPCOES_RK }, (_, i) => i).find((i) => !gab.includes(i))!;
    const p = [gab[1], gab[0], gab[2], gab[3], fora];
    expect(avaliarRk(p, gab)).toEqual(['parcial', 'parcial', 'certo', 'certo', 'errado']);
  });

  it('lê só 5 índices diferentes de 0 a 11', () => {
    expect(decodificarRk(codificarRk([3, 7, 0, 11, 5]))).toEqual([3, 7, 0, 11, 5]);
    for (const x of ['3,7,0,11', '3,7,0,11,11', '3,7,0,12,5', 'a,b,c,d,e', '', 5, null]) expect(decodificarRk(x), String(x)).toBeNull();
  });

  it('grade sem spoiler', () => {
    expect(gradeRk([['certo', 'parcial', 'errado', 'certo', 'certo']])).toBe('🟩🟨⬛🟩🟩');
  });
});

describe('servidor', () => {
  const r = rodadasRanking[3];
  const gab = gabaritoRk(r);
  const fora = Array.from({ length: OPCOES_RK }, (_, i) => i).filter((i) => !gab.includes(i));

  it('no meio da partida não mostra o ranking; no fim mostra os 12 na ordem', () => {
    const errada = codificarRk([fora[0], gab[1], gab[2], gab[3], gab[4]]);
    const v = rankingState(r, [errada]);
    if (!v.ok) throw new Error(v.error);
    expect(v.view.done).toBe(false);
    expect(v.view.secret).toBeUndefined();
    expect(v.view.opcoes).toHaveLength(OPCOES_RK);
    expect(JSON.stringify(v.view)).not.toMatch(/valor|lugar/);
    const fim = rankingState(r, [errada, codificarRk(gab)]);
    if (!fim.ok) throw new Error(fim.error);
    expect(fim.view.won).toBe(true);
    expect(fim.view.secret!.map((x) => x.nome)).toEqual([...r.itens, ...r.iscas].map(([n]) => n));
    expect(fim.view.secret![0].valor).toBe(METRICAS[r.metrica].formata(r.itens[0][2]));
  });

  it('perde depois de 5 tentativas; recusa repetido, inválido e tentativa depois do acerto', () => {
    const errada = codificarRk([fora[0], fora[1], fora[2], fora[3], fora[4]]);
    const v = rankingState(r, Array(MAX_TENTATIVAS_RK).fill(errada));
    expect(v.ok && v.view.done && !v.view.won).toBe(true);
    expect(rankingState(r, Array(MAX_TENTATIVAS_RK + 1).fill(errada)).ok).toBe(false);
    expect(rankingState(r, ['1,1,2,3,4']).ok).toBe(false);
    expect(rankingState(r, [codificarRk(gab), errada]).ok).toBe(false);
  });

  it('pontos: 1.000 na 1ª, −150 por tentativa; sem acertar, 50 por verde (até 200)', () => {
    expect([1, 2, 3, 4, 5].map((t) => rankingDiaScore(true, t, 5))).toEqual([1000, 850, 700, 550, 400]);
    expect(rankingDiaScore(false, 5, 3)).toBe(150);
    expect(rankingDiaScore(false, 5, 4)).toBe(200);
  });

  it('a do dia nunca é a mesma pergunta do Top 5 do dia (com e sem o sal)', () => {
    for (const cal of [null, CAL]) {
      for (let i = 0; i < 400; i++) {
        const d = addDays('2026-11-01', i);
        expect(rankingDoDiaServer(d, cal).id, d).not.toBe(top5DoDiaServer(d, cal).id);
      }
    }
  });

  it('o modo livre não cai na de ontem nem na de hoje (nem nas do Top 5)', () => {
    const hoje = '2026-12-18';
    const evitar = new Set([hoje, addDays(hoje, -1)].flatMap((d) => [rankingDoDiaServer(d, CAL).id, top5DoDiaServer(d, CAL).id]));
    for (let i = 0; i < 200; i++) expect(evitar.has(rankingLivre(`s${i}`, CAL, hoje).id)).toBe(false);
  });
});

describe('card', () => {
  it('diz as tentativas e leva para o jogo', () => {
    const t = shareRankingDiaText({ mode: 'diaria', key: '2026-12-21', won: true, tentativas: 3, max: 5, grid: '🟩' });
    expect(t).toContain('Ranking do dia #');
    expect(t).toContain('📊 3/5');
    expect(t).toContain('#/ranking-do-dia');
  });
});
