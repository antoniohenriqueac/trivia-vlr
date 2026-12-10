import { describe, expect, it } from 'vitest';
import { MAX_RODADAS, VIDA_INICIAL, baseDuelo, contaDuelo, danoDuelo, fmtMult, multDuelo, multRodada, multSequencia, vencedorDuelo } from '../src/game/duelo';
import { LIGAS, classeLiga, fmtAteVirada, mensagemDiscord, nomeLiga } from '../src/online/ranked';
import { LIGAS as LIGAS_CARTAZ } from '../src/ui/ranked-teaser';
import { LIGAS as LIGAS_SERVIDOR } from '../server/src/core/leagues';

describe('duelo: contas do dano', () => {
  it('base do dano: diferença de pontos ou de distância, a que for maior; sem palpite conta como 1000 px', () => {
    const p = (pontos: number, dist: number | null) => ({ pontos, dist });
    // Perto do alvo valem os pontos.
    expect(baseDuelo(p(1000, 0), p(560, 100))).toBe(440);
    // Os dois longe: 7 pts contra 0, mas 225 px mais perto.
    expect(vencedorDuelo(p(7, 323), p(0, 548))).toBe(0);
    expect(baseDuelo(p(7, 323), p(0, 548))).toBe(225);
    // 0 pts contra quem não palpitou (ou errou o mapa).
    expect(vencedorDuelo(p(0, null), p(0, 584))).toBe(1);
    expect(baseDuelo(p(0, 584), p(0, null))).toBe(416);
    // Nunca passa de 1000: acerto perfeito contra ninguém.
    expect(baseDuelo(p(1000, 0), p(0, null))).toBe(1000);
    expect(baseDuelo(p(0, 2000), p(0, null))).toBe(0);
    expect(vencedorDuelo(p(0, null), p(0, null))).toBeNull();
    expect(vencedorDuelo(p(500, 110), p(500, 110))).toBeNull();
  });
  it('a conta em texto diz de onde veio o dano', () => {
    expect(contaDuelo(1200, 2, 600)).toBe('600 de diferença ×2');
    expect(contaDuelo(450, 2, 7)).toBe('225 px mais perto ×2');
  });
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
