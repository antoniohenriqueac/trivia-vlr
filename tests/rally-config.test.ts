import { describe, expect, it } from 'vitest';
import { RALLY_CONFIG_PATH, rallyConfigJs } from '../scripts/rally-config';

/** O Dustline Rally (página estática) recebe o endereço da API por rally/config.js. */
describe('rally/config.js', () => {
  it('publica a URL da API sem a barra do fim', () => {
    expect(RALLY_CONFIG_PATH).toBe('rally/config.js');
    expect(rallyConfigJs('https://api.exemplo.dev/ ')).toBe('window.TRIVIA_VLR = {"api":"https://api.exemplo.dev"};\n');
  });
  it('sem API: endereço vazio (o jogo esconde o 1x1)', () => {
    expect(rallyConfigJs('')).toBe('window.TRIVIA_VLR = {"api":""};\n');
  });
});
