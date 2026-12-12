import { describe, expect, it } from 'vitest';
import { BUSCA_MIN, buscaJogadorHtml, letrasDaBusca, opcaoHtml } from '../src/ui/busca-jogador';

describe('caixa "Procurar jogador"', () => {
  it('é um formulário de busca com a lista de sugestões fechada', () => {
    const html = buscaJogadorHtml();
    expect(html).toContain('role="search"');
    expect(html).toContain('role="combobox"');
    expect(html).toMatch(/<ul[^>]*role="listbox"[^>]*hidden/);
  });

  it('conta só letras e números, como o servidor', () => {
    expect(BUSCA_MIN).toBe(2);
    expect(letrasDaBusca(' á ')).toBe(1);
    expect(letrasDaBusca('a.b')).toBe(2);
    expect(letrasDaBusca('%_-')).toBe(0);
  });

  it('cada sugestão mostra o apelido (escapado) e a liga', () => {
    const semLiga = opcaoHtml({ nickname: '<b>x', avatar: null, league: null }, 0);
    expect(semLiga).toContain('data-nick="&lt;b&gt;x"');
    expect(semLiga).not.toContain('<b>x');
    expect(semLiga).toContain('Sem liga');
    expect(opcaoHtml({ nickname: 'Ana', avatar: null, league: 3, division: 2 }, 1)).toMatch(/id="bj-opt-1"[\s\S]*Ouro/);
  });
});
