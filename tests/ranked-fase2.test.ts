import { describe, expect, it, vi } from 'vitest';
import { avatarHtml, hrefPerfil } from '../src/online/ranked';
import { graficoRating } from '../src/ui/ranked-perfil';

describe('foto de perfil', () => {
  it('só endereço https vira imagem; o resto mostra a inicial do apelido', () => {
    expect(avatarHtml('https://cdn.discordapp.com/avatars/1/a.png', 'opala')).toMatch(/^<img class="rk-avatar" src="https:\/\/cdn\.discordapp\.com\/avatars\/1\/a\.png"/);
    // Sem foto: o avatar pixel sorteado pelo apelido.
    for (const nada of [null, undefined, '']) expect(avatarHtml(nada, 'opala')).toContain('/pixel/avatar/');
    for (const ruim of ['javascript:alert(1)', 'http://sem-tls.example/a.png', '//cdn.example/a.png']) {
      const h = avatarHtml(ruim, 'opala');
      expect(h).not.toContain('<img');
      expect(h).toContain('>O</span>');
    }
  });
  it('escapa aspas e sinais no endereço e na inicial', () => {
    const h = avatarHtml('https://x.example/a.png?"><script>', '<b>');
    expect(h).not.toContain('<script>');
    expect(h).toContain('&quot;&gt;&lt;script&gt;');
    expect(avatarHtml('javascript:x', '<b>')).toContain('>&lt;</span>');
    expect(avatarHtml(null, '<b>')).not.toContain('<b>');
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

describe('divisões', () => {
  it('o nome leva a divisão; o Radiante e quem não tem divisão ficam só com a liga', async () => {
    const { nomeLiga, urlEmblema } = await import('../src/online/ranked');
    expect(nomeLiga(3, 2)).toBe('Ouro II');
    expect(nomeLiga(0, 1)).toBe('Ferro I');
    expect(nomeLiga(7, 3)).toBe('Imortal III');
    expect(nomeLiga(8, 2)).toBe('Radiante');
    expect(nomeLiga(3)).toBe('Ouro');
    expect(nomeLiga(8, 1)).toBe('Radiante');
    expect(nomeLiga(3, 9)).toBe('Ouro');
    expect(nomeLiga(null, 2)).toBe('Sem liga');
    expect(urlEmblema(3, 2)).toMatch(/ranked\/ligas\/ouro-2\.webp$/);
    expect(urlEmblema(3)).toMatch(/ranked\/ligas\/ouro\.webp$/);
    expect(urlEmblema(8, 1)).toMatch(/ranked\/ligas\/radiante\.webp$/);
    expect(urlEmblema(null, 1)).toMatch(/sem-liga\.webp$/);
  });

  it('no tema pixel, a divisão vira 1, 2 ou 3 estrelas (arquivo por divisão); Radiante e sem divisão, o da liga', async () => {
    const { urlEmblema } = await import('../src/online/ranked');
    vi.stubGlobal('document', { body: { classList: { contains: (c: string) => c === 'px' } } });
    try {
      expect(urlEmblema(1, 2)).toMatch(/pixel\/ligas\/bronze-2\.png$/);
      expect(urlEmblema(7, 3)).toMatch(/pixel\/ligas\/imortal-3\.png$/);
      expect(urlEmblema(1)).toMatch(/pixel\/ligas\/bronze\.png$/);
      expect(urlEmblema(8, 1)).toMatch(/pixel\/ligas\/radiante\.png$/);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
