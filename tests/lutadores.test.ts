import { describe, expect, it } from 'vitest';
import { lutadoresHtml } from '../src/ui/duelo';

const PX = 'av:x:6.3.0.0.0.0.0.0';
const eu = { avatar: PX, nick: 'Ana' };

describe('bonecos pixel em cima do placar da partida', () => {
  it('todo mundo tem boneco: sem avatar pixel (foto ou nada), o sorteado pelo apelido', () => {
    const h = lutadoresHtml([{ avatar: null, nick: 'Beto' }], [{ avatar: 'https://exemplo.com/a.png', nick: 'Caio' }]);
    expect(h.match(/class="sb-boneco /g)).toHaveLength(2);
    // O mesmo apelido dá sempre o mesmo boneco.
    expect(lutadoresHtml([{ avatar: null, nick: 'Beto' }], [])).toBe(lutadoresHtml([{ avatar: null, nick: 'beto' }], []));
  });

  it('quem venceu a rodada comemora e o outro lado apanha', () => {
    const h = lutadoresHtml([eu], [eu], 'me');
    expect(h.match(/av-px-comemora/g)).toHaveLength(1);
    expect(h).toContain('pose-double-biceps/');
    expect(h).toContain('sb-bonecos sb-bonecos-opp sb-apanha');
    expect(h).not.toContain('sb-bonecos-me sb-apanha');
  });

  it('no fim da partida, quem venceu comemora', () => {
    expect(lutadoresHtml([eu], [eu], 'opp', true)).toContain('pose-comemorar/');
  });

  it('no Duo, os dois de cada dupla', () => {
    const h = lutadoresHtml([eu, eu], [{ nick: 'X' }, eu]);
    expect(h.match(/class="sb-boneco /g)).toHaveLength(4);
  });
});
