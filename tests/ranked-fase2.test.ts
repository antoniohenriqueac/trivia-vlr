import { describe, expect, it } from 'vitest';
import { avatarHtml, hrefPerfil } from '../src/online/ranked';
import { graficoRating } from '../src/ui/ranked-perfil';

describe('foto de perfil', () => {
  it('só endereço https vira imagem; o resto mostra a inicial do apelido', () => {
    expect(avatarHtml('https://cdn.discordapp.com/avatars/1/a.png', 'opala')).toMatch(/^<img class="rk-avatar" src="https:\/\/cdn\.discordapp\.com\/avatars\/1\/a\.png"/);
    for (const ruim of [null, undefined, '', 'javascript:alert(1)', 'http://sem-tls.example/a.png', '//cdn.example/a.png']) {
      const h = avatarHtml(ruim, 'opala');
      expect(h).not.toContain('<img');
      expect(h).toContain('>O</span>');
    }
  });
  it('escapa aspas e sinais no endereço e na inicial', () => {
    const h = avatarHtml('https://x.example/a.png?"><script>', '<b>');
    expect(h).not.toContain('<script>');
    expect(h).toContain('&quot;&gt;&lt;script&gt;');
    expect(avatarHtml(null, '<b>')).toContain('>&lt;</span>');
    expect(avatarHtml(null, '  ')).toContain('>?</span>');
  });
  it('o link do perfil codifica o apelido', () => {
    expect(hrefPerfil('Ana Clara')).toBe('#/perfil/Ana%20Clara');
  });
});

describe('gráfico do rating', () => {
  it('com menos de dois pontos não desenha', () => {
    expect(graficoRating([1000])).not.toContain('<svg');
  });
  it('desenha um ponto por partida e diz se subiu ou caiu', () => {
    const sobe = graficoRating([1000, 1020, 1010, 1040]);
    expect(sobe).toContain('rk-grafico-sobe');
    expect(sobe.match(/<polyline[^>]*points="([^"]*)"/)![1].split(' ')).toHaveLength(4);
    expect(sobe).toContain('últimas 3 partidas');
    expect(sobe).toContain('mín. 1.000 · máx. 1.040');
    expect(graficoRating([1000, 980])).toContain('rk-grafico-cai');
    // Série plana não divide por zero.
    expect(graficoRating([1000, 1000])).not.toContain('NaN');
  });
});
