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

  it('os avatares antigos aparecem como o avatar pixel sorteado pelo apelido, em qualquer lista', () => {
    const h = avatarHtml('av:3:7', 'Ana');
    expect(h).toContain('/pixel/avatar/');
    expect(h).not.toContain(FIGURAS_AVATAR[7]);
    expect(h).toBe(avatarHtml(codigoPessoa(pessoaDoNick('Bia')), 'Ana'));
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
    // Na tela, quem não tem foto aparece com o avatar pixel sorteado pelo apelido (sempre o mesmo).
    const h = avatarHtml(null, 'Ana');
    expect(h).toContain('/pixel/avatar/');
    expect(h).toBe(avatarHtml(null, ' ana '));
    expect(h).not.toBe(avatarHtml(null, 'Bia'));
  });

});

import { codigoPessoa as cod, lerPessoa as ler, lerSkin, pessoaDoNick as doNick } from '../src/game/avatar';
import { TODAS_SKINS, skinsBatidas, skinsFaltando, textoMeta, textoProgresso } from '../src/game/skins';

describe('skins do avatar', () => {
  const p = doNick('Ana');
  it('o código guarda a skin no fim e continua valendo sem ela', () => {
    const c = cod(p, { fundo: 3, acessorio: 0, moldura: 1, mascote: 0, borda: 0 });
    expect(c).toMatch(/~3\.0\.1\.0\.0$/);
    expect(ler(c)).toEqual(p);
    expect(lerSkin(c)).toEqual({ fundo: 3, acessorio: 0, moldura: 1, mascote: 0, borda: 0 });
    // Código de antes das bordas (quatro peças) continua valendo.
    expect(lerSkin(`${cod(p)}~3.0.1.0`)).toEqual({ fundo: 3, acessorio: 0, moldura: 1, mascote: 0, borda: 0 });
    expect(lerSkin(`${cod(p)}~0.0.0.0.2`)?.borda).toBe(2);
    expect(ler(`${cod(p)}~0.0.0.0.34`)).toBeNull();
    expect(cod(p, { fundo: 0, acessorio: 0, moldura: 0, mascote: 0, borda: 0 })).toBe(cod(p));
    expect(lerSkin(cod(p))).toBeNull();
    expect(ler(`${cod(p)}~99.0.0.0`)).toBeNull();
    expect(ler(`${cod(p)}~1.0.0`)).toBeNull();
  });
  it('toda skin tem meta e raridade', () => {
    expect(TODAS_SKINS).toHaveLength(65);
    for (const x of TODAS_SKINS) expect(x.item.meta && x.item.raridade, x.item.nome).toBeTruthy();
  });
  it('metas: o que já bateu, o que falta e os textos', () => {
    const prog = { dias: 7, seguidos: 2, v1x1: 0, jrank: 0, vrank: 0, liga: -1, degrau: -1, amigos: 1, indicados: 0 };
    expect(skinsBatidas(prog).sort()).toEqual(['acessorio:gato', 'fundo:confete', 'fundo:neon', 'mascote:pintinho']);
    expect(skinsFaltando({ fundo: 1, acessorio: 7, moldura: 0, mascote: 0, borda: 0 }, new Set(['fundo:neon']))).toEqual(['acessorio:coroa']);
    expect(textoMeta({ tipo: 'liga', n: 7 })).toBe('Chegue à liga Imortal no competitivo');
    expect(textoProgresso({ tipo: 'dias', n: 30 }, prog)).toBe('você tem 7 de 30');
    expect(textoProgresso({ tipo: 'liga', n: 3 }, prog)).toBe('você ainda não tem liga');
  });
});
