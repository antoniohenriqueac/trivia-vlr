import { beforeEach, describe, expect, it, vi } from 'vitest';
import { guardarPendente, lerPendente, limparPendente, resgatarPendente, urlDoConvite } from '../src/online/convite';

/** Link de convite de amigo: o código guardado até existir uma conta. */

const mem = new Map<string, string>();
beforeEach(() => {
  mem.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  });
});

describe('convite de amigo', () => {
  it('monta o link do convite', () => {
    expect(urlDoConvite('abcdefgh23', 'https://triviavlr.com.br/')).toBe('https://triviavlr.com.br/#/convite/abcdefgh23');
  });
  it('guarda, lê e esquece o convite pendente; código malformado não vale', () => {
    expect(lerPendente()).toBeNull();
    guardarPendente('abcdefgh23');
    expect(lerPendente()).toBe('abcdefgh23');
    limparPendente();
    expect(lerPendente()).toBeNull();
    guardarPendente('<script>');
    expect(lerPendente()).toBeNull();
  });
  it('sem conta, o convite continua guardado', async () => {
    guardarPendente('abcdefgh23');
    expect(await resgatarPendente()).toBeNull();
    expect(lerPendente()).toBe('abcdefgh23');
  });
});
