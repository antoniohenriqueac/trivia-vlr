import { describe, expect, it } from 'vitest';
import { calloutById, fotoById as localById } from '../src/core/mapas';
import { MAX_MS, RODADA_MS, RODADAS_1X1, mapasRules, type MapasGame } from '../src/live/modes/mapas';

/** Mapas 1x1: mesmas fotos, relógio por foto, a próxima foto só sai quando o jogador abre. */

const T0 = 1_000_000;
const novo = (seats = 2): MapasGame => mapasRules.create({ seed: 'sala-1', startsAt: T0, seats, cal: null });
const certo = (g: MapasGame, i: number) => {
  const l = localById(g.ids[i])!;
  return [l.x, l.y];
};

describe('Mapas 1x1', () => {
  it('sorteia 5 fotos de mapas diferentes, igual para a mesma semente', () => {
    const g = novo();
    expect(g.ids).toHaveLength(RODADAS_1X1);
    expect(new Set(g.ids.map((id) => localById(id)!.mapa)).size).toBe(RODADAS_1X1);
    expect(novo().ids).toEqual(g.ids);
    expect(MAX_MS).toBeGreaterThan(RODADAS_1X1 * RODADA_MS);
  });

  it('toda rodada é uma foto, mesmo quando existe um callout com o mesmo id', () => {
    for (let s = 0; s < 30; s++) {
      const g = mapasRules.create({ seed: `s${s}`, startsAt: T0, seats: 2, cal: null });
      expect((mapasRules.view(g, 0, false, T0) as any).me.atual.foto).toMatch(/\.webp$/);
    }
  });

  it('a foto em jogo vem sem posição; o palpite revela só aquela e esconde a próxima até "next"', () => {
    const g = novo();
    const v0 = mapasRules.view(g, 0, false, T0) as any;
    expect(v0.me.atual.foto).toBe((localById(g.ids[0]) as { foto?: string }).foto);
    expect(JSON.stringify(v0.me.atual)).not.toMatch(/"x"|"y"/);
    expect(mapasRules.move(g, 0, { t: 'pin', round: 0, p: certo(g, 0) }, T0 + 5000).ok).toBe(true);
    const v1 = mapasRules.view(g, 0, false, T0 + 5000) as any;
    expect(v1.me.rodadas[0]).toMatchObject({ pontos: 1000, dist: 0 });
    expect(v1.me.atual).toBeNull();
    expect(mapasRules.move(g, 0, { t: 'pin', round: 1, p: [0.5, 0.5] }, T0 + 6000)).toMatchObject({ ok: false });
    mapasRules.move(g, 0, { t: 'next' }, T0 + 9000);
    expect((mapasRules.view(g, 0, false, T0 + 9000) as any).me.atual.foto).toBe((localById(g.ids[1]) as { foto?: string }).foto);
    // O oponente vê só contagem e pontos.
    const opp = mapasRules.view(g, 1, false, T0 + 9000) as any;
    expect(opp.opp).toEqual({ count: 1, score: 1000, done: false });
  });

  it('rodada sem palpite no tempo vale 0; jogada atrasada é recusada', () => {
    const g = novo();
    expect(mapasRules.wake(g)).toBe(T0 + RODADA_MS);
    expect(mapasRules.tick(g, T0 + RODADA_MS)).toBe(true);
    expect(g.palpites[0]).toEqual([null]);
    expect(mapasRules.move(g, 0, { t: 'pin', round: 0, p: [0.1, 0.1] }, T0 + RODADA_MS + 1)).toMatchObject({ ok: false });
  });

  it('ponto marcado sem confirmar (rascunho) vale quando o tempo da rodada acaba', () => {
    const g = novo();
    expect(mapasRules.move(g, 0, { t: 'pin', round: 0, rascunho: true, p: [0.1, 0.1] }, T0 + 1000)).toEqual({ ok: true, changed: true });
    expect(mapasRules.move(g, 0, { t: 'pin', round: 0, rascunho: true, p: certo(g, 0) }, T0 + 2000)).toEqual({ ok: true, changed: true });
    // Não fecha a rodada nem aparece como palpite.
    expect(g.palpites[0]).toEqual([]);
    expect((mapasRules.view(g, 1, false, T0 + 2000) as any).opp).toMatchObject({ count: 0, score: 0 });
    expect(mapasRules.tick(g, T0 + RODADA_MS)).toBe(true);
    expect(g.palpites[0]).toEqual([certo(g, 0)]);
    expect(g.palpites[1]).toEqual([null]);
    expect((mapasRules.view(g, 0, false, T0 + RODADA_MS) as any).me.score).toBe(1000);
    // Rascunho fora de hora (rodada já fechada) é ignorado em silêncio, e não vaza para a rodada seguinte.
    expect(mapasRules.move(g, 0, { t: 'pin', round: 0, rascunho: true, p: [0.2, 0.2] }, T0 + RODADA_MS + 5)).toEqual({ ok: true, changed: false });
    mapasRules.move(g, 0, { t: 'next' }, T0 + RODADA_MS + 1000);
    expect(mapasRules.tick(g, T0 + 2 * RODADA_MS + 1000)).toBe(true);
    expect(g.palpites[0][1]).toBeNull();
  });

  it('mais pontos vence; empate desempata no tempo', () => {
    const g = novo();
    for (let i = 0; i < RODADAS_1X1; i++) {
      const t = T0 + i * 10_000;
      if (i > 0) {
        mapasRules.move(g, 0, { t: 'next' }, t);
        mapasRules.move(g, 1, { t: 'next' }, t);
      }
      mapasRules.move(g, 0, { t: 'pin', round: i, p: certo(g, i) }, t + 1000);
      mapasRules.move(g, 1, { t: 'pin', round: i, p: [0, 0] }, t + 2000);
    }
    expect(mapasRules.isOver(g)).toBe(true);
    const a = mapasRules.outcome(g, 0, T0 + 99_000);
    const b = mapasRules.outcome(g, 1, T0 + 99_000);
    expect(a.score).toBe(5000);
    expect(a.key[0]).toBeGreaterThan(b.key[0]);
    expect(mapasRules.reason(0, true)).toBe('pontos');
    const fim = mapasRules.view(g, 1, true, T0 + 99_000) as any;
    expect(fim.opp.rodadas).toHaveLength(RODADAS_1X1);
  });

  it('desafio por link: junta os jogos solo', () => {
    const a = mapasRules.create({ seed: 's', startsAt: T0, seats: 1, cal: null });
    const b = mapasRules.create({ seed: 's', startsAt: T0 + 50_000, seats: 1, cal: null });
    mapasRules.move(a, 0, { t: 'pin', round: 0, p: [0.5, 0.5] }, T0 + 1000);
    const g = mapasRules.combine([a, b], 0);
    expect(g.palpites[0]).toHaveLength(1);
    expect(g.palpites[1]).toHaveLength(0);
    expect(g.roundAt).toEqual([null, T0 + 50_000]);
  });

  it('opções da sala: callouts mostram só o nome, com o tempo do nível', () => {
    const g = mapasRules.create({ seed: 'sala-1', startsAt: T0, seats: 2, cal: null, opts: { variante: 'nome', dificuldade: 'dificil' } });
    expect(g.ids).toHaveLength(RODADAS_1X1);
    const l = calloutById(g.ids[0])!;
    const v = mapasRules.view(g, 0, false, T0) as any;
    expect(v.opts).toEqual({ variante: 'nome', dificuldade: 'dificil' });
    expect(v.rodadaMs).toBe(30_000);
    expect(v.me.atual).toMatchObject({ mapa: l.mapa, nome: l.nome });
    expect(v.me.atual.foto).toBeUndefined();
    expect(mapasRules.wake(g)).toBe(T0 + 30_000);
    expect(mapasRules.move(g, 0, { t: 'pin', round: 0, p: [l.x, l.y] }, T0 + 1000).ok).toBe(true);
    expect((mapasRules.view(g, 0, false, T0 + 1000) as any).me.rodadas[0]).toMatchObject({ pontos: 1000, nome: l.nome });
    // Sem palpite em 30 s, a rodada vale 0.
    expect(mapasRules.tick(g, T0 + 30_000)).toBe(true);
    expect(g.palpites[1]).toEqual([null]);
  });

  it('opções da sala: na Extrema o mapa vem escondido e o palpite traz o mapa escolhido', () => {
    const g = mapasRules.create({ seed: 'sala-1', startsAt: T0, seats: 2, cal: null, opts: { variante: 'foto', dificuldade: 'extrema' } });
    const l = localById(g.ids[0])!;
    const v = mapasRules.view(g, 0, false, T0) as any;
    expect(v.me.atual.mapa).toBe('');
    expect(v.rodadaMs).toBe(45_000);
    expect(typeof v.sal).toBe('string');
    expect(mapasRules.move(g, 0, { t: 'pin', round: 0, p: [l.x, l.y] }, T0 + 1000)).toMatchObject({ ok: false });
    expect(mapasRules.move(g, 0, { t: 'pin', round: 0, p: [l.x, l.y, 'narnia'] }, T0 + 1000)).toMatchObject({ ok: false });
    expect(mapasRules.move(g, 0, { t: 'pin', round: 0, p: [l.x, l.y, l.mapa] }, T0 + 1000).ok).toBe(true);
    expect((mapasRules.view(g, 0, false, T0 + 1000) as any).me.rodadas[0]).toMatchObject({ pontos: 1000, mapa: l.mapa });
    // Mapa errado vale 0.
    const outro = localById(g.ids[1])!.mapa;
    expect(mapasRules.move(g, 1, { t: 'pin', round: 0, p: [l.x, l.y, outro] }, T0 + 2000).ok).toBe(true);
    expect((mapasRules.view(g, 1, false, T0 + 2000) as any).me.rodadas[0]).toMatchObject({ pontos: 0, mapaErrado: outro });
  });

  it('opções da sala: Fácil de fotos tem relógio de 60 s; opções inválidas viram o 1x1 de sempre', () => {
    const facil = mapasRules.create({ seed: 'sala-1', startsAt: T0, seats: 2, cal: null, opts: { variante: 'foto', dificuldade: 'facil' } });
    expect((mapasRules.view(facil, 0, false, T0) as any).rodadaMs).toBe(60_000);
    expect(facil.ids).toEqual(novo().ids);
    const ruim = mapasRules.create({ seed: 'sala-1', startsAt: T0, seats: 2, cal: null, opts: { variante: 'nome', dificuldade: 'extrema' } });
    expect(ruim.opts).toBeUndefined();
    expect((mapasRules.view(ruim, 0, false, T0) as any).opts).toBeUndefined();
  });
});
