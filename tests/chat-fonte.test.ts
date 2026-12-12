import { describe, expect, it } from 'vitest';
import { canalInfo, kickWsUrl, limparCanal } from '../src/online/chat-fonte';
import { campoCanalHtml, guiaHtml, logoPlataforma } from '../src/ui/plataforma';

describe('canal da live: Twitch ou Kick', () => {
  it('limpa o que a pessoa digitou conforme a plataforma', () => {
    expect(limparCanal(' Meu_Canal ', 'twitch')).toBe('meu_canal');
    expect(limparCanal('tck', 'kick')).toBe('kick:tck');
    expect(limparCanal('some-name', 'kick')).toBe('kick:some-name');
    expect(limparCanal('some-name', 'twitch')).toBeNull();
    expect(limparCanal('a b', 'kick')).toBeNull();
  });

  it('um link colado decide a plataforma sozinho', () => {
    expect(limparCanal('https://kick.com/TCK', 'twitch')).toBe('kick:tck');
    expect(limparCanal('https://www.twitch.tv/OpalaTV?x=1', 'kick')).toBe('opalatv');
    expect(limparCanal('kick:tck', 'twitch')).toBe('kick:tck');
  });

  it('descreve o canal para as telas', () => {
    expect(canalInfo('opalatv')).toEqual({ plataforma: 'twitch', nome: 'opalatv', rotulo: 'twitch.tv/opalatv', url: 'https://twitch.tv/opalatv' });
    expect(canalInfo('kick:tck')).toEqual({ plataforma: 'kick', nome: 'tck', rotulo: 'kick.com/tck', url: 'https://kick.com/tck' });
  });

  it('monta o endereço da ponte da Kick', () => {
    expect(kickWsUrl('https://api.x', 'tck', 'k.1.ab', '!r')).toBe('wss://api.x/api/kick/chat/ws?canal=tck&ticket=k.1.ab&p=!r');
  });

  it('o campo mostra as duas plataformas e o guia numera os passos', () => {
    const campo = campoCanalHtml('c', 'kick:tck');
    expect(campo).toContain('data-plat="kick"');
    expect(campo).toContain('value="tck"');
    expect(campo).toContain('data-plat-op="twitch"');
    expect(logoPlataforma('kick')).toContain('plat-logo-kick');
    const guia = guiaHtml([{ tit: 'Um', txt: 'a' }, { tit: 'Dois', txt: 'b' }]);
    expect(guia.match(/guia-n/g)).toHaveLength(2);
  });
});
