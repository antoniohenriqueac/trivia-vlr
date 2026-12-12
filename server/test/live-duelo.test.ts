import { describe, expect, it } from 'vitest';
import {
  APRESSA_MS,
  MAX_RODADAS,
  REVELA_DUELO_MS,
  RODADA_DUELO_MS,
  RODADA_MAPA_OCULTO,
  VIDA_INICIAL,
  multDuelo,
  multRodada,
  multSequencia,
  type DueloView,
} from '../../src/game/duelo';
import { temFoto } from '../../src/game/mapas';
import { LIVE_ONLY_MODES, finish, newRoom, join, setReady, tick } from '../src/live/engine';
import { RULES } from '../src/live/modes';
import { chaveItem, dueloRules, localDoItem, type DueloGame } from '../src/live/modes/duelo';
import { LATE_GRACE_MS } from '../src/live/modes/trivia';

/** Duelo de Mapas: rodadas sincronizadas, vida, dano pela diferença, 10 s depois do 1º palpite. */

const T0 = 1_000_000;
const novo = (seed = 'sala-1'): DueloGame => dueloRules.create({ seed, startsAt: T0, seats: 2, cal: null });
const local = (g: DueloGame, i = g.round) => localDoItem(g.itens[i]);
/** Palpite em cheio (com o mapa, se a rodada esconde o mapa). */
const certo = (g: DueloGame, i = g.round) => {
  const l = local(g, i);
  return g.itens[i].oculto ? [l.x, l.y, l.mapa] : [l.x, l.y];
};
/** Palpite que vale 0 pontos: o canto mais longe do alvo. */
const longe = (g: DueloGame, i = g.round) => {
  const l = local(g, i);
  const p = [l.x < 0.5 ? 1 : 0, l.y < 0.5 ? 1 : 0];
  return g.itens[i].oculto ? [...p, l.mapa] : p;
};
const pin = (g: DueloGame, seat: number, p: unknown, now: number) => dueloRules.move(g, seat, { t: 'pin', round: g.round, p }, now);
/** Joga a rodada atual (assento 0 acerta, 1 erra feio) e abre a próxima. Devolve o instante seguinte. */
function rodada(g: DueloGame, now: number, vencedor = 0): number {
  expect(pin(g, vencedor, certo(g), now + 1000).ok).toBe(true);
  expect(pin(g, 1 - vencedor, longe(g), now + 2000).ok).toBe(true);
  const depois = now + 2000 + REVELA_DUELO_MS;
  dueloRules.tick(g, depois);
  return depois;
}

describe('multiplicadores', () => {
  it('sequência: ×1, ×1,5, ×2… com teto ×3', () => {
    expect([0, 1, 2, 3, 4, 9].map(multSequencia)).toEqual([1, 1.5, 2, 2.5, 3, 3]);
  });
  it('rodada: ×1 nas 5 primeiras, depois +0,5 por rodada', () => {
    expect([0, 4, 5, 6, 14].map(multRodada)).toEqual([1, 1, 1.5, 2, 6]);
    expect(multDuelo(5, 1)).toBe(2.25);
  });
});

describe('Duelo de Mapas', () => {
  it('sorteia os itens, só fotos, igual para a mesma semente e diferente para outra', () => {
    const g = novo();
    expect(g.itens).toHaveLength(MAX_RODADAS);
    expect(new Set(g.itens.map((i) => i.id)).size).toBe(MAX_RODADAS);
    expect(novo().itens).toEqual(g.itens);
    expect(novo('sala-2').itens.map((i) => i.id)).not.toEqual(g.itens.map((i) => i.id));
    const tipos = new Set<string>();
    for (let s = 0; s < 20; s++) for (const it of novo(`s${s}`).itens) tipos.add(temFoto(localDoItem(it)) ? (it.oculto ? 'oculto' : it.zoom > 1 ? 'detalhe' : 'foto') : 'nome');
    // Sem detalhe publicado não há recorte nem callout: foto inteira, com ou sem o mapa escondido.
    expect([...tipos].sort()).toEqual(['foto', 'oculto']);
    // Mapa escondido só nas rodadas finais e só em foto.
    g.itens.forEach((it, i) => it.oculto && expect(i >= RODADA_MAPA_OCULTO && it.tipo === 'foto' && temFoto(localDoItem(it))).toBe(true));
    // O item é do tipo que diz ser (fotos e callouts dividem ids).
    g.itens.forEach((it) => expect(temFoto(localDoItem(it))).toBe(it.tipo === 'foto'));
  });

  it('ponto marcado sem confirmar (rascunho): não aperta o relógio, não aparece para o outro e vale quando o tempo acaba', () => {
    const g = novo();
    const rasc = (seat: number, p: unknown, now: number) => dueloRules.move(g, seat, { t: 'pin', round: g.round, rascunho: true, p }, now);
    expect(rasc(0, longe(g), T0 + 1000)).toEqual({ ok: true, changed: true });
    // Pode trocar à vontade: vale o último.
    expect(rasc(0, certo(g), T0 + 2000)).toEqual({ ok: true, changed: true });
    expect(g.roundEnd).toBe(T0 + RODADA_DUELO_MS);
    expect((dueloRules.view(g, 0, false, T0 + 2000) as DueloView).atual).toMatchObject({ euPalpitei: false, oppPalpitou: false });
    expect((dueloRules.view(g, 1, false, T0 + 2000) as DueloView).atual).toMatchObject({ euPalpitei: false, oppPalpitou: false });
    expect(JSON.stringify(dueloRules.view(g, 1, false, T0 + 2000))).not.toContain(String((certo(g) as number[])[0]));
    // Rascunho inválido ou de outra rodada é ignorado em silêncio (sem erro na tela de quem só clicou).
    expect(rasc(1, [9, 9], T0 + 2500)).toEqual({ ok: true, changed: false });
    expect(dueloRules.move(g, 1, { t: 'pin', round: 5, rascunho: true, p: [0.5, 0.5] }, T0 + 2500)).toEqual({ ok: true, changed: false });
    // O tempo acaba: o assento 0 leva os pontos do ponto marcado; o 1, que não marcou nada, fica sem palpite.
    expect(dueloRules.tick(g, T0 + RODADA_DUELO_MS + LATE_GRACE_MS)).toBe(true);
    const r = (dueloRules.view(g, 0, false, T0 + RODADA_DUELO_MS + LATE_GRACE_MS) as DueloView).rodadas[0];
    expect(r.palpite).not.toBeNull();
    expect(r.pontos).toBeGreaterThan(0);
    expect(r.opp.palpite).toBeNull();
    expect(r.alvo).toBe('opp');
    // Confirmar depois de marcar continua valendo como antes (e aí sim aperta o relógio do outro).
    const t = g.revealUntil! + 1000;
    dueloRules.tick(g, g.revealUntil!);
    expect(rasc(0, longe(g), t).ok).toBe(true);
    expect(pin(g, 0, certo(g), t + 500).ok).toBe(true);
    expect(g.roundEnd).toBe(t + 500 + APRESSA_MS);
    expect(rasc(0, longe(g), t + 600)).toEqual({ ok: true, changed: false });
  });
  it('a sala pode pedir só fotos ou só callouts; sem opção, misturado', () => {
    const com = (opts: unknown) => dueloRules.create({ seed: 'sala-1', startsAt: T0, seats: 2, cal: null, opts }).itens;
    const fotos = com({ tipo: 'foto' });
    const nomes = com({ tipo: 'nome' });
    expect(fotos).toHaveLength(MAX_RODADAS);
    expect(nomes).toHaveLength(MAX_RODADAS);
    expect(fotos.every((i) => i.tipo === 'foto' && i.zoom === 1 && !i.oculto)).toBe(true);
    expect(nomes.every((i) => i.tipo === 'nome' && !i.oculto)).toBe(true);
    expect(com(undefined)).toEqual(novo().itens);
  });

  it('respeita `evitar` no sorteio', () => {
    const base = novo().itens.map(chaveItem);
    const g = dueloRules.create({ seed: 'sala-1', startsAt: T0, seats: 2, cal: null, evitar: base });
    expect(g.itens.some((i) => base.includes(chaveItem(i)))).toBe(false);
  });

  it('a rodada em jogo não entrega a posição nem o palpite do oponente', () => {
    const g = novo();
    pin(g, 1, certo(g), T0 + 3000);
    const v = dueloRules.view(g, 0, false, T0 + 3000) as DueloView;
    expect(v.atual).toMatchObject({ euPalpitei: false, oppPalpitou: true });
    expect(JSON.stringify(v)).not.toMatch(/"x"|"y"|"palpite"/);
    expect(v.vida).toEqual({ me: VIDA_INICIAL, opp: VIDA_INICIAL });
  });

  it('o primeiro palpite deixa só 10 s para o outro; sem palpite vale 0', () => {
    const g = novo();
    expect(dueloRules.wake(g)).toBe(T0 + RODADA_DUELO_MS + LATE_GRACE_MS);
    pin(g, 0, certo(g), T0 + 4000);
    expect(g.roundEnd).toBe(T0 + 4000 + APRESSA_MS);
    expect(dueloRules.tick(g, g.roundEnd + LATE_GRACE_MS)).toBe(true);
    expect(g.revealUntil).not.toBeNull();
    expect(g.vida).toEqual([VIDA_INICIAL, VIDA_INICIAL - 1000]);
    expect(pin(g, 1, [0.5, 0.5], g.roundEnd + LATE_GRACE_MS + 1)).toMatchObject({ ok: false });
  });

  it('palpite nos últimos segundos não ganha tempo extra', () => {
    const g = novo();
    pin(g, 0, certo(g), T0 + RODADA_DUELO_MS - 2000);
    expect(g.roundEnd).toBe(T0 + RODADA_DUELO_MS);
  });

  it('dano = diferença × multiplicador; a sequência cresce e zera ao perder a rodada', () => {
    const g = novo();
    let t = rodada(g, T0);
    expect(g.vida).toEqual([VIDA_INICIAL, VIDA_INICIAL - 1000]);
    t = rodada(g, t);
    expect(g.vida[1]).toBe(VIDA_INICIAL - 1000 - 1500);
    expect(g.sequencia).toEqual([2, 0]);
    t = rodada(g, t, 1);
    expect(g.vida[0]).toBe(VIDA_INICIAL - 1000);
    expect(g.sequencia).toEqual([0, 1]);
    const v = dueloRules.view(g, 0, false, t) as DueloView;
    expect(v.rodadas).toHaveLength(3);
    expect(v.rodadas[0]).toMatchObject({ alvo: 'opp', dano: 1000, mult: 1, pontos: 1000 });
    expect(v.rodadas[2]).toMatchObject({ alvo: 'me', dano: 1000 });
    expect(v.rodadas[2].opp.pontos).toBe(1000);
    expect(v.mult).toEqual({ me: 1, opp: 1.5 });
  });

  it('empate na rodada não tira vida nem mexe na sequência', () => {
    const g = novo();
    pin(g, 0, certo(g), T0 + 1000);
    pin(g, 1, certo(g), T0 + 1500);
    expect(g.vida).toEqual([VIDA_INICIAL, VIDA_INICIAL]);
    expect(g.fechos[0]).toMatchObject({ alvo: null, dano: 0 });
  });

  it('os dois longe (0 pts): quem ficou mais perto tira vida pela diferença de distância', () => {
    const g = novo();
    const l = local(g);
    // Dois palpites a mais de 350 px do alvo (0 pontos), um bem mais perto que o outro.
    const a = [l.x < 0.5 ? l.x + 0.36 : l.x - 0.36, l.y];
    const b = [l.x < 0.5 ? l.x + 0.5 : l.x - 0.5, l.y];
    pin(g, 0, b, T0 + 1000);
    pin(g, 1, a, T0 + 1500);
    const f = g.fechos[0];
    expect(f.pontos).toEqual([0, 0]);
    expect(f.alvo).toBe(0);
    // 0,14 do lado do minimapa (1024 px) ≈ 143 px de diferença.
    expect(f.dano).toBeGreaterThan(135);
    expect(f.dano).toBeLessThan(150);
    expect(g.vida).toEqual([VIDA_INICIAL - f.dano, VIDA_INICIAL]);
    expect(g.sequencia).toEqual([0, 1]);
  });

  it('palpite que vale 0 pontos ainda ganha de quem não palpitou', () => {
    const g = novo();
    const l = local(g);
    pin(g, 0, [l.x < 0.5 ? l.x + 0.5 : l.x - 0.5, l.y], T0 + 1000);
    dueloRules.tick(g, g.roundEnd + LATE_GRACE_MS);
    const f = g.fechos[0];
    expect(f.pontos).toEqual([0, 0]);
    expect(f.alvo).toBe(1);
    // Sem palpite conta como 1000 px: 1000 − 512.
    expect(f.dano).toBe(488);
    // Ninguém palpitou: empate.
    const h = novo('sala-2');
    dueloRules.tick(h, h.roundEnd + LATE_GRACE_MS);
    expect(h.fechos[0]).toMatchObject({ alvo: null, dano: 0 });
  });

  it('mapa escondido: palpite sem o mapa é recusado; mapa errado vale 0', () => {
    const g = novo();
    let t = T0;
    // Empata até chegar a uma rodada de mapa escondido.
    while (!g.itens[g.round].oculto) {
      pin(g, 0, certo(g), t + 1000);
      pin(g, 1, certo(g), t + 1000);
      t += 1000 + REVELA_DUELO_MS;
      dueloRules.tick(g, t);
    }
    const l = local(g);
    expect(pin(g, 0, [l.x, l.y], t + 500)).toMatchObject({ ok: false });
    const outro = g.itens.map((i) => localDoItem(i).mapa).find((m) => m !== l.mapa)!;
    expect(pin(g, 0, [l.x, l.y, outro], t + 600).ok).toBe(true);
    expect(pin(g, 1, certo(g), t + 700).ok).toBe(true);
    expect(g.fechos[g.round]).toMatchObject({ alvo: 0, pontos: [0, 1000] });
  });

  it('acaba quando a vida zera; vence quem sobrou', () => {
    const g = novo();
    let t = T0;
    while (!dueloRules.isOver(g)) t = rodada(g, t);
    expect(g.vida[1]).toBe(0);
    expect(g.round).toBeLessThan(MAX_RODADAS - 1);
    expect(dueloRules.wake(g)).toBeNull();
    const a = dueloRules.outcome(g, 0, t);
    const b = dueloRules.outcome(g, 1, t);
    expect(a).toMatchObject({ finished: true, solved: true, score: VIDA_INICIAL });
    expect(a.key[0]).toBeGreaterThan(b.key[0]);
    expect(dueloRules.reason(0, true)).toBe('vida');
    expect(pin(g, 0, [0.5, 0.5], t)).toMatchObject({ ok: false });
  });

  it('15 rodadas empatadas: acaba no teto e desempata no tempo', () => {
    const g = novo();
    let t = T0;
    for (let i = 0; i < MAX_RODADAS; i++) {
      pin(g, 0, certo(g), t + 1000);
      pin(g, 1, certo(g), t + 3000);
      t += 3000 + REVELA_DUELO_MS;
      dueloRules.tick(g, t);
    }
    expect(dueloRules.isOver(g)).toBe(true);
    expect(g.fechos).toHaveLength(MAX_RODADAS);
    const a = dueloRules.outcome(g, 0, t);
    const b = dueloRules.outcome(g, 1, t);
    expect(a.key.slice(0, 2)).toEqual(b.key.slice(0, 2));
    expect(a.key[2]).toBeGreaterThan(b.key[2]);
    expect(dueloRules.reason(1, true)).toBe('pontos');
    expect(dueloRules.reason(2, true)).toBe('tempo');
  });

  it('no motor da sala: larga, joga e decide; abandono é derrota', () => {
    expect(LIVE_ONLY_MODES).toContain('duelo');
    const s = newRoom('ABCDEF', 'duelo', { playerId: 'a', nickname: 'A', ticketHash: 'x' }, T0);
    join(s, { playerId: 'b', nickname: 'B', ticketHash: 'y' }, T0);
    setReady(s, 0, true, T0, RULES);
    setReady(s, 1, true, T0, RULES);
    tick(s, s.startsAt!, RULES);
    expect(s.phase).toBe('playing');
    finish(s, s.startsAt! + 5000, RULES, [{ seat: 0, status: 'abandono' }]);
    expect(s.result).toMatchObject({ winner: 1, reason: 'abandono' });
  });
});
