import { describe, expect, it } from 'vitest';
import { MAX_RODADAS, VIDA_INICIAL, danoDuelo, fmtMult, multDuelo, multRodada, multSequencia } from '../src/game/duelo';
import { LIGAS, classeLiga, fmtAteVirada, mensagemDiscord, nomeLiga } from '../src/online/ranked';
import { LIGAS as LIGAS_CARTAZ } from '../src/ui/ranked-teaser';
import { LIGAS as LIGAS_SERVIDOR } from '../server/src/core/leagues';

describe('duelo: contas do dano', () => {
  it('dano = diferença × multiplicador, nunca negativo', () => {
    expect(danoDuelo(1000, 400, 1)).toBe(600);
    expect(danoDuelo(800, 500, 1.5)).toBe(450);
    expect(danoDuelo(300, 300, 3)).toBe(0);
    expect(danoDuelo(100, 300, 2)).toBe(0);
  });
  it('o multiplicador cresce com a sequência (até ×3) e nas rodadas finais', () => {
    expect(multSequencia(0)).toBe(1);
    expect(multSequencia(10)).toBe(3);
    expect(multRodada(0)).toBe(1);
    expect(multRodada(MAX_RODADAS - 1)).toBeGreaterThan(multRodada(5));
    expect(multDuelo(6, 2)).toBe(4);
    expect(fmtMult(1.5)).toBe('×1,5');
    expect(fmtMult(2)).toBe('×2');
  });
  it('a partida sempre pode acabar: nas rodadas finais um acerto contra um erro tira muita vida', () => {
    expect(danoDuelo(1000, 0, multDuelo(MAX_RODADAS - 1, 0))).toBeGreaterThanOrEqual(VIDA_INICIAL);
  });
});

describe('ranked: textos e ligas', () => {
  it('as ligas são as mesmas no cartaz, na tela e no servidor', () => {
    expect([...LIGAS]).toEqual([...LIGAS_CARTAZ]);
    expect([...LIGAS]).toEqual([...LIGAS_SERVIDOR]);
    expect(nomeLiga(0)).toBe('Ferro');
    expect(nomeLiga(8)).toBe('Radiante');
    expect(nomeLiga(null)).toBe('Sem liga');
    expect(classeLiga(5)).toBe('liga-diamante');
  });
  it('tempo até a virada', () => {
    expect(fmtAteVirada(0)).toBe('a qualquer momento');
    expect(fmtAteVirada(30_000)).toBe('1 min');
    expect(fmtAteVirada(3 * 3_600_000 + 20 * 60_000)).toBe('3 h 20 min');
    expect(fmtAteVirada(2 * 86_400_000 + 5 * 3_600_000)).toBe('2 d 5 h');
  });
  it('mensagens da volta do Discord', () => {
    expect(mensagemDiscord('ok').ok).toBe(true);
    expect(mensagemDiscord('em-uso')).toMatchObject({ ok: false });
    expect(mensagemDiscord('em-uso').text).toMatch(/outra conta/);
    expect(mensagemDiscord('qualquer-coisa').ok).toBe(false);
  });
});
