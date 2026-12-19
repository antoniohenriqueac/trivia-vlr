import { describe, expect, it } from 'vitest';
import { MODES, MODES_POR_ENVIO, MODE_NAMES } from '../server/src/core/modes';
import { MODE_LABEL, PELO_ACERTO, RANKED_MODES, isPeloAcerto } from '../src/online/payload';
import { rankingTabs } from '../src/ui/ranking';

/** Os cinco jogos que entram no ranking pelo fim da diária (/api/play/acerto). */
describe('jogos do ranking: site e servidor iguais', () => {
  it('os mesmos modos e nomes dos dois lados', () => {
    expect([...RANKED_MODES].sort()).toEqual([...MODES].sort());
    for (const m of MODES) expect(MODE_LABEL[m], m).toBe(MODE_NAMES[m]);
  });

  it('pelo acerto = os modos que o envio de diárias não aceita', () => {
    expect(Object.keys(PELO_ACERTO).sort()).toEqual(MODES.filter((m) => !(MODES_POR_ENVIO as readonly string[]).includes(m)).sort());
    expect(isPeloAcerto('conexoes')).toBe(true);
    expect(isPeloAcerto('top5')).toBe(false);
  });

  it('cada jogo tem a sua aba no Ranking', () => {
    for (const [slug, mode] of [
      ['linha-do-tempo', 'linha_do_tempo'],
      ['conexoes', 'conexoes'],
      ['trajetoria', 'trajetoria'],
      ['maior-ou-menor', 'maior_ou_menor'],
      ['flash', 'flash'],
      ['agente', 'agente_do_dia'],
      ['habilidade', 'habilidade_do_dia'],
      ['arma', 'arma_do_dia'],
      ['frase', 'frase_do_dia'],
      ['ranking-do-dia', 'ranking_do_dia'],
    ])
      expect(rankingTabs(slug).tab.mode, slug).toBe(mode);
  });
});
