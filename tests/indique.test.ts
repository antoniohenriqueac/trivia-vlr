import { describe, expect, it } from 'vitest';
import { indicadosHtml, recompensasHtml } from '../src/ui/indique';
import { SKINS_INDICACAO } from '../src/game/skins';

describe('indique um amigo', () => {
  it('três skins, em 1, 5 e 20 amigos', () => {
    expect(SKINS_INDICACAO.map((x) => x.item.meta!.n)).toEqual([1, 5, 20]);
  });
  it('as recompensas mostram o que já liberou e o que falta', () => {
    const h = recompensasHtml(5, () => '');
    expect(h.match(/✓ Liberada/g)).toHaveLength(2);
    expect(h).toContain('5 de 20');
    expect(recompensasHtml(0, () => '')).toContain('0 de 1');
  });
  it('a lista mostra quem já valeu e quem ainda está jogando', () => {
    const h = indicadosHtml({ code: 'x', valid: 1, needDays: 3, list: [{ nickname: '<b>Beto', avatar: null, at: 1, days: 3, valid: true }, { nickname: 'Caio', avatar: null, at: 1, days: 1, valid: false }] });
    expect(h).toContain('✓ valeu');
    expect(h).toContain('jogou 1 de 3 dias');
    expect(h).toContain('&lt;b&gt;Beto');
    expect(indicadosHtml({ code: 'x', valid: 0, needDays: 3, list: [] })).toContain('Ninguém entrou');
  });
});
