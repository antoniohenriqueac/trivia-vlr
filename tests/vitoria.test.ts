import { describe, expect, it } from 'vitest';
import { vitoriaHtml } from '../src/ui/vitoria';

describe('tela de vitória', () => {
  it('quem venceu aparece fazendo o double bíceps, com o apelido', () => {
    const h = vitoriaHtml({ vencedores: [{ nick: 'Ana', avatar: 'av:x:6.3.0.0.0.0.0.0' }], voce: true });
    expect(h).toContain('VITÓRIA!');
    expect(h).toContain('pose-double-biceps/');
    expect(h).toContain('>Ana</p>');
  });

  it('para quem perdeu, VENCEDOR (ou VENCEDORES, no Duo); quem usa foto aparece com o boneco do apelido', () => {
    expect(vitoriaHtml({ vencedores: [{ nick: 'Bia', avatar: 'https://exemplo.com/a.png' }], voce: false })).toContain('VENCEDOR!');
    const duo = vitoriaHtml({ vencedores: [{ nick: 'Bia' }, { nick: 'Caio' }], voce: false });
    expect(duo).toContain('VENCEDORES!');
    expect(duo.match(/class="vit-boneco /g)).toHaveLength(2);
    expect(duo).toContain('Bia e Caio');
  });

  it('empate mostra os dois lados e escapa os apelidos', () => {
    const h = vitoriaHtml({ vencedores: [], voce: false, empatados: [{ nick: '<b>' }, { nick: 'Duda' }] });
    expect(h).toContain('EMPATE!');
    expect(h).toContain('&lt;b&gt; × Duda');
    expect(h).not.toContain('<b>');
  });
});
