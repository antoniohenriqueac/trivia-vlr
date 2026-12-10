import { describe, expect, it } from 'vitest';
import { FIGURAS_AVATAR, FUNDOS_AVATAR, codigoAvatar, lerAvatar } from '../src/game/avatar';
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
    expect(avatarHtml(null, 'Ana')).toContain('rk-avatar-vazio');
  });
});
