import { describe, expect, it } from 'vitest';
import { FIGURAS_AVATAR, FUNDOS_AVATAR, ORDEM_PESSOA, PECAS_PESSOA, avatarDoSite, codigoAvatar, codigoPessoa, lerAvatar, lerPessoa, pessoaAleatoria, pessoaDoNick } from '../src/game/avatar';
import { pessoaHtml } from '../src/ui/avatar-pessoa';
import { avatarHtml } from '../src/online/ranked';

describe('avatar do site', () => {
  it('o código vai e volta, e o que está fora das listas não vale', () => {
    expect(lerAvatar(codigoAvatar(3, 7))).toEqual({ fundo: 3, figura: 7 });
    expect(lerAvatar(`av:${FUNDOS_AVATAR.length}:0`)).toBeNull();
    expect(lerAvatar(`av:0:${FIGURAS_AVATAR.length}`)).toBeNull();
    expect(lerAvatar('https://cdn.discordapp.com/avatars/1/a.png')).toBeNull();
    expect(lerAvatar('av:1:2"><script>')).toBeNull();
    expect(lerAvatar(null)).toBeNull();
  });

  it('aparece desenhado no lugar da foto, em qualquer lista', () => {
    const h = avatarHtml('av:3:7', 'Ana');
    expect(h).toContain('<svg class="rk-avatar rk-avatar-feito"');
    expect(h).toContain(FIGURAS_AVATAR[7]);
    expect(h).not.toContain('<img');
    // Foto das redes e "sem foto" continuam como eram.
    expect(avatarHtml('https://cdn.discordapp.com/avatars/1/a.png', 'Ana')).toContain('<img');
  });

  it('pessoa: o código vai e volta, e peça fora da lista ou faltando não vale', () => {
    const p = pessoaAleatoria(() => 0.5);
    expect(lerPessoa(codigoPessoa(p))).toEqual(p);
    expect(avatarDoSite(codigoPessoa(p))).toBe(true);
    expect(avatarDoSite('av:3:7')).toBe(true);
    const zeros = ORDEM_PESSOA.map(() => 0);
    expect(lerPessoa(`av:a:${zeros.join('.')}`)).not.toBeNull();
    expect(lerPessoa(`av:a:${zeros.slice(1).join('.')}`)).toBeNull();
    const fora = [...zeros];
    fora[ORDEM_PESSOA.indexOf('cabelo')] = PECAS_PESSOA.cabelo.length;
    expect(lerPessoa(`av:a:${fora.join('.')}`)).toBeNull();
    expect(lerPessoa('av:a:1.2"><script>')).toBeNull();
    // O código do boneco antigo continua valendo: vira um boneco novo, sempre o mesmo.
    const antigo = 'av:p:5.1.1.0.1.0.0.0.0.0.6.0';
    expect(lerPessoa(antigo)).toEqual(lerPessoa(antigo));
    expect(lerPessoa(antigo)).not.toBeNull();
    expect(lerPessoa('av:p:5.1')).toBeNull();
    expect(avatarDoSite('https://exemplo.com/x.png')).toBe(false);
  });

  it('pessoa: desenha um SVG, e cada cópia tem os próprios ids', () => {
    const p = pessoaAleatoria(() => 0.3);
    const a = pessoaHtml(p, 'rk-avatar');
    const b = pessoaHtml(p, 'rk-avatar');
    expect(a.startsWith('<svg class="rk-avatar"')).toBe(true);
    const ids = (h: string) => [...h.matchAll(/id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids(a).length).toBeGreaterThan(0);
    expect(ids(a).some((i) => ids(b).includes(i))).toBe(false);
    // Toda referência aponta para um id que existe na mesma cópia.
    for (const m of a.matchAll(/url\(#([^)]+)\)/g)) expect(ids(a)).toContain(m[1]);
  });

  it('sem foto: o boneco sorteado pelo apelido, sempre o mesmo para o mesmo apelido', () => {
    expect(pessoaDoNick('Ana')).toEqual(pessoaDoNick(' ana '));
    expect(codigoPessoa(pessoaDoNick('Ana'))).not.toBe(codigoPessoa(pessoaDoNick('Bia')));
    // Antes do desenho chegar, a inicial com a marca para trocar; depois, o próprio boneco.
    const h = avatarHtml(null, 'Ana');
    expect(h.includes(`data-av-pessoa="${codigoPessoa(pessoaDoNick('Ana'))}"`) || h.startsWith('<svg class="rk-avatar rk-avatar-feito"')).toBe(true);
  });

});
