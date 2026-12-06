import { describe, expect, it } from 'vitest';
import { CHAVE_RE } from '../src/online/api';
import { hrefMinhaPosicao } from '../src/ui/conta';

describe('minha conta', () => {
  it('chave de acesso: aceita o token gerado (base64url de 32 bytes) e recusa lixo', () => {
    expect(CHAVE_RE.test('a'.repeat(43))).toBe(true);
    expect(CHAVE_RE.test('Ab9_-xYz0123456789abcdefghijklmnopqrstuvwx')).toBe(true);
    expect(CHAVE_RE.test('curta')).toBe(false);
    expect(CHAVE_RE.test('tem espaço no meio de uma chave longa')).toBe(false);
    expect(CHAVE_RE.test('')).toBe(false);
  });

  it('"ver no ranking" leva direto à sua linha', () => {
    expect(hrefMinhaPosicao('hoje')).toBe('#/ranking/geral/hoje?eu');
    expect(hrefMinhaPosicao('sempre')).toBe('#/ranking/geral/sempre?eu');
  });
});
