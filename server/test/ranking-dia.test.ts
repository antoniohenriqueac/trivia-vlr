import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/game/daily';
import { rankingDoDiaServer, rankingLivre, top5DoDiaServer } from '../src/core/dailies';

const CAL = { salt: 'x'.repeat(40), since: '2026-12-01' };

describe('sorteio do Ranking do dia', () => {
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
