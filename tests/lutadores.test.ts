import { describe, expect, it } from 'vitest';
import { lutadoresHtml } from '../src/ui/duelo';

const PX = 'av:x:6.3.0.0.0.0.0.0';

describe('bonecos pixel em cima do placar da partida', () => {
  it('só aparecem quando alguém da partida usa avatar pixel', () => {
    expect(lutadoresHtml([null], ['https://exemplo.com/a.png'])).toBe('');
    expect(lutadoresHtml([PX], [null])).toContain('sb-bonecos-me');
  });

  it('quem venceu a rodada comemora e o outro lado apanha', () => {
    const h = lutadoresHtml([PX], [PX], 'me');
    expect(h.match(/av-px-comemora/g)).toHaveLength(1);
    expect(h).toContain('pose-double-biceps/');
    expect(h).toContain('sb-bonecos sb-bonecos-opp sb-apanha');
    expect(h).not.toContain('sb-bonecos-me sb-apanha');
  });

  it('no Duo, os dois de cada dupla', () => {
    const h = lutadoresHtml([PX, PX], [null, PX]);
    expect(h.match(/class="sb-boneco /g)).toHaveLength(3);
  });
});
