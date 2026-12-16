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
  CAOS_BUFFS,
  CAOS_DEBUFFS,
  FATOR_CRITICO,
  FATOR_ESCUDO,
  RAIO_RADAR,
  CAOS_NO_COMPETITIVO,
  CAOS_SO_ADMIN,
  CRED_BASE,
  CRED_DERROTA,
  CRED_INICIAL,
  PRECO_BUFF,
  PRECO_DEBUFF,
  REVELA_COMPRA_MS,
  vencedorDuelo,
  FASE_COMPRA_MS,
  PRONTO_MS,
  CONTAGEM_LOJA_MS,
  caosNoCompetitivo,
  escolhasDuelo,
  podeCriarCaos,
  fatorCaos,
  lerOpcoesDuelo,
  type DueloView,
} from '../../src/game/duelo';
import { temFoto } from '../../src/game/mapas';
import { LIVE_ONLY_MODES, finish, newRankedRoom, newRoom, join, setReady, tick, tickRanked, view } from '../src/live/engine';
import { RULES } from '../src/live/modes';
import { chaveItem, dueloRules, localDoItem, sorteiosDoCaos, type DueloGame } from '../src/live/modes/duelo';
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

describe('modo live na fila do competitivo', () => {
  it('quem pediu fica sem nome, foto e liga para o adversário até a partida começar', () => {
    const s = newRankedRoom('LIV234', 'duelo', [{ playerId: 'a', nickname: 'Streamer', ticketHash: 'x' }, { playerId: 'b', nickname: 'Rival', ticketHash: 'y' }], [], T0, [6, 3], ['https://x/a.png', null]);
    s.ocultos = [true, false];
    const [doRival, doStreamer] = [view(s, 1, T0, RULES), view(s, 0, T0, RULES)];
    expect(doRival.players.map((p) => p.nickname)).toEqual(['Adversário', 'Rival']);
    expect(doRival.avatars![0]).toBeNull();
    expect((doRival as { leagues?: unknown[] }).leagues).toEqual([null, 3]);
    expect(JSON.stringify(doRival)).not.toContain('Streamer');
    // O próprio streamer vê tudo normalmente.
    expect(doStreamer.players.map((p) => p.nickname)).toEqual(['Streamer', 'Rival']);
    s.seats.forEach((p) => (p.connected = true));
    tickRanked(s, T0, RULES);
    // Na contagem ainda está escondido; quando a partida começa, aparece.
    expect(view(s, 1, T0, RULES).players[0].nickname).toBe('Adversário');
    tick(s, s.startsAt!, RULES);
    expect(s.phase).toBe('playing');
    expect(view(s, 1, s.startsAt!, RULES).players[0].nickname).toBe('Streamer');
  });
});

describe('empate na rodada', () => {
  it('mesmos pontos é empate, mesmo com distâncias diferentes; só com os dois zerados vale o mais perto', () => {
    expect(vencedorDuelo({ pontos: 1000, dist: 3 }, { pontos: 1000, dist: 9 })).toBeNull();
    expect(vencedorDuelo({ pontos: 640, dist: 120 }, { pontos: 640, dist: 121 })).toBeNull();
    expect(vencedorDuelo({ pontos: 641, dist: 120 }, { pontos: 640, dist: 90 })).toBe(0);
    expect(vencedorDuelo({ pontos: 0, dist: 700 }, { pontos: 0, dist: 500 })).toBe(1);
    expect(vencedorDuelo({ pontos: 0, dist: null }, { pontos: 0, dist: null })).toBeNull();
  });
});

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

describe('Duelo caótico: as cartas e os efeitos (aqui com o sorteio, que as partidas não usam mais)', () => {
  const caotico = (seed = 'caos-1'): DueloGame => {
    const g = dueloRules.create({ seed, startsAt: T0, seats: 2, cal: null, rotacao: true });
    g.caos = sorteiosDoCaos(seed, g.itens, 2);
    return g;
  };
  /** Acha uma semente em que a 1ª rodada tem as vantagens pedidas (assento 0, assento 1). */
  const com = (b0: string, b1: string): DueloGame => {
    for (let s = 0; s < 500; s++) {
      const g = caotico(`c${s}`);
      if (g.caos![0][0].buff === b0 && g.caos![0][1].buff === b1) return g;
    }
    throw new Error(`sem semente para ${b0}/${b1}`);
  };

  it('o sorteio não é mais opção de sala; as salas comuns não têm sorteio, e a fila só com o aviso do motor', () => {
    expect(lerOpcoesDuelo({ tipo: 'caos' })).toBe('erro');
    expect(novo().caos).toBeUndefined();
    expect((dueloRules.view(novo(), 0, false, T0) as DueloView).caos).toBeUndefined();
    expect(dueloRules.create({ seed: 'x', startsAt: T0, seats: 2, cal: null, rotacao: true }).caos).toBeUndefined();
    // Com o aviso do motor (fila e campeonato), a partida é com loja, com ou sem a rotação de mapas.
    expect(dueloRules.create({ seed: 'x', startsAt: T0, seats: 2, cal: null, caos: true }).loja).toBeDefined();
    expect(dueloRules.create({ seed: 'x', startsAt: T0, seats: 2, cal: null }).loja).toBeUndefined();
  });

  it('competitivo: toda partida da fila é com loja, em qualquer liga; as fotos não mudam e o Radar não é vendido no mapa escondido', () => {
    expect([[4, 4], [0, 8], [null, 5], undefined].map((l) => caosNoCompetitivo(l as never, true))).toEqual([true, true, true, true]);
    expect(caosNoCompetitivo([8, 8], false)).toBe(false);
    expect([podeCriarCaos(true), podeCriarCaos(false)]).toEqual([true, !CAOS_SO_ADMIN]);
    const sala = (leagues: (number | null)[]) => {
      const s = newRankedRoom('ABC234', 'duelo', [{ playerId: 'a', nickname: 'A', ticketHash: 'x' }, { playerId: 'b', nickname: 'B', ticketHash: 'y' }], [], T0, leagues);
      s.seats.forEach((p) => (p.connected = true));
      tickRanked(s, T0, RULES);
      return s.game as DueloGame;
    };
    const [alta, colocacao] = [sala([6, 8]), sala([null, 0])];
    for (const g of [alta, colocacao]) expect(!!g.loja).toBe(CAOS_NO_COMPETITIVO);
    expect(alta.itens).toEqual(colocacao.itens);
    // Partida de campeonato: também com loja (sem a rotação de mapas da fila).
    const t = newRankedRoom('TRN234', 'duelo', [{ playerId: 'a', nickname: 'A', ticketHash: 'x' }, { playerId: 'b', nickname: 'B', ticketHash: 'y' }], [], T0, undefined, undefined, undefined, 'tn1');
    t.seats.forEach((p) => (p.connected = true));
    tickRanked(t, T0, RULES);
    expect(!!(t.game as DueloGame).loja).toBe(CAOS_NO_COMPETITIVO);
    // Às vésperas do mapa escondido, o Radar sai da loja (ele mostraria o mapa).
    const g = dueloRules.create({ seed: 'f1', startsAt: T0, seats: 2, cal: null, rotacao: true, caos: true });
    const antes = g.itens.findIndex((it) => it.oculto) - 1;
    expect(antes).toBeGreaterThanOrEqual(0);
    g.round = antes;
    g.revealUntil = T0 + 5000;
    g.loja!.creditos = [600, 600];
    expect(dueloRules.move(g, 0, { t: 'compra', round: antes + 1, compra: { buff: 'radar', debuff: null } }, T0)).toMatchObject({ ok: false, error: 'o Radar não vale com o mapa escondido' });
    expect(dueloRules.move(g, 0, { t: 'compra', round: antes + 1, compra: { buff: 'escudo', debuff: null } }, T0)).toMatchObject({ ok: true });
    expect((dueloRules.view(g, 0, false, T0) as DueloView).loja!.semRadar).toBe(true);
  });

  it('sorteia uma vantagem e uma sacanagem por rodada para cada um, igual para a mesma semente', () => {
    const g = caotico();
    expect(g.caos).toHaveLength(g.itens.length);
    expect(caotico().caos).toEqual(g.caos);
    const [buffs, debuffs] = [new Set<string>(), new Set<string>()];
    for (let s = 0; s < 10; s++)
      for (const r of caotico(`v${s}`).caos!) {
        expect(r).toHaveLength(2);
        for (const c of r) {
          buffs.add(c.buff!);
          debuffs.add(c.debuff!);
        }
      }
    expect([...buffs].sort()).toEqual(Object.keys(CAOS_BUFFS).sort());
    expect([...debuffs].sort()).toEqual(Object.keys(CAOS_DEBUFFS).sort());
  });

  it('Crítico de quem vence e Escudo de quem perde entram no multiplicador', () => {
    expect(fatorCaos('critico', 'escudo')).toBe(FATOR_CRITICO * FATOR_ESCUDO);
    expect(fatorCaos('escudo', 'critico')).toBe(1);
    const critico = com('critico', 'radar');
    expect((dueloRules.view(critico, 0, false, T0) as DueloView).mult).toEqual({ me: FATOR_CRITICO, opp: 1 });
    rodada(critico, T0);
    expect(critico.fechos[0]).toMatchObject({ alvo: 1, mult: FATOR_CRITICO, dano: 1000 * FATOR_CRITICO });
    expect(critico.vida).toEqual([VIDA_INICIAL, VIDA_INICIAL - 1000 * FATOR_CRITICO]);
    // O Crítico de quem perde não vale nada.
    const perdeu = com('radar', 'critico');
    rodada(perdeu, T0);
    expect(perdeu.fechos[0]).toMatchObject({ alvo: 1, mult: 1, dano: 1000 });
    const escudo = com('radar', 'escudo');
    rodada(escudo, T0);
    expect(escudo.fechos[0]).toMatchObject({ alvo: 1, mult: FATOR_ESCUDO, dano: 1000 * FATOR_ESCUDO });
  });

  it('os dois veem o sorteio da rodada aberta; a Limpeza anula a sacanagem; fechada, ele fica na rodada', () => {
    const g = com('limpeza', 'critico');
    const [v0, v1] = [dueloRules.view(g, 0, false, T0) as DueloView, dueloRules.view(g, 1, false, T0) as DueloView];
    expect(v0.caos!.me).toEqual({ buff: 'limpeza', debuff: null });
    expect(v0.caos!.opp).toEqual({ buff: 'critico', debuff: g.caos![0][1].debuff });
    expect(v1.caos).toEqual({ me: v0.caos!.opp, opp: v0.caos!.me });
    pin(g, 0, certo(g), T0 + 1000);
    pin(g, 1, longe(g), T0 + 2000);
    const f = dueloRules.view(g, 0, false, T0 + 2500) as DueloView;
    // Na revelação o sorteio da próxima ainda não saiu, e o multiplicador mostrado é o puro.
    expect(f.caos).toBeNull();
    expect(f.rodadas[0].caos).toEqual(v0.caos);
    expect(f.mult.me).toBe(multDuelo(1, 1));
    expect((dueloRules.summary(g) as { caos: unknown[] }).caos).toHaveLength(1);
  });

  it('Radar: só quem tirou recebe o círculo, e o lugar certo fica dentro dele', () => {
    const g = com('radar', 'escudo');
    const [v0, v1] = [dueloRules.view(g, 0, false, T0) as DueloView, dueloRules.view(g, 1, false, T0) as DueloView];
    expect(v1.atual!.regiao).toBeUndefined();
    const [x, y, raio] = v0.atual!.regiao!;
    const l = local(g);
    expect(raio).toBeCloseTo(RAIO_RADAR / 1024, 3);
    expect(Math.hypot(x - l.x, y - l.y)).toBeLessThan(raio);
    // O centro não é o lugar certo.
    for (let s = 0, iguais = 0; s < 30; s++) {
      const c = caotico(`r${s}`).caos![0][0];
      if (c.dx === 0 && c.dy === 0) iguais++;
      expect(iguais).toBeLessThan(2);
    }
  });
});

describe('Duelo caótico com loja', () => {
  const comLoja = (seed = 'loja-1'): DueloGame => dueloRules.create({ seed, startsAt: T0, seats: 2, cal: null, opts: { tipo: 'compra' } });
  const compra = (g: DueloGame, seat: number, c: unknown, now: number, round = g.round + 1) => dueloRules.move(g, seat, { t: 'compra', round, compra: c }, now);
  /** Fecha a rodada atual (assento 0 acerta, 1 erra feio) e devolve o instante da revelação. */
  const fechar = (g: DueloGame, now: number) => {
    pin(g, 0, certo(g), now + 1000);
    pin(g, 1, longe(g), now + 2000);
    return now + 2000;
  };

  it('começa com créditos e a 1ª rodada sem cartas; só o dono cria (as escolhas de quem não é dono não a mostram)', () => {
    const g = comLoja();
    expect(g.loja!.creditos).toEqual([CRED_INICIAL, CRED_INICIAL]);
    expect(g.caos).toEqual([[expect.objectContaining({ buff: null, debuff: null }), expect.objectContaining({ buff: null, debuff: null })]]);
    // As fotos são as do competitivo, com o mapa escondido.
    expect(g.itens.some((i) => i.oculto)).toBe(true);
    expect(lerOpcoesDuelo({ tipo: 'compra' })).toEqual({ tipo: 'compra' });
    expect(escolhasDuelo(false).some((e) => e.tipo === 'compra')).toBe(!CAOS_SO_ADMIN);
    expect(escolhasDuelo(true).some((e) => e.tipo === 'compra')).toBe(true);
    const v = dueloRules.view(g, 0, false, T0) as DueloView;
    expect(v.loja).toEqual({ creditos: { me: CRED_INICIAL, opp: CRED_INICIAL }, ganho: null, compra: null });
  });

  it('a loja só abre entre as rodadas, para a próxima, e não passa do saldo', () => {
    const g = comLoja();
    expect(compra(g, 0, { buff: 'limpeza' }, T0 + 500)).toMatchObject({ ok: false });
    const t = fechar(g, T0);
    expect(g.revealUntil).toBe(t + REVELA_COMPRA_MS);
    // Créditos da rodada: base + pontos ÷ 10; quem perdeu ganha o bônus de derrota.
    expect(g.loja!.ganho).toEqual([CRED_BASE + 100, CRED_BASE + CRED_DERROTA]);
    expect(g.loja!.creditos).toEqual([CRED_INICIAL + CRED_BASE + 100, CRED_INICIAL + CRED_BASE + CRED_DERROTA]);
    expect(compra(g, 0, { buff: 'critico' }, t + 100, g.round)).toMatchObject({ ok: false, error: 'essa loja já fechou' });
    expect(compra(g, 0, { buff: 'nada' }, t + 100)).toMatchObject({ ok: false, error: 'compra inválida' });
    expect(compra(g, 1, { buff: 'radar' }, t + 100)).toMatchObject({ ok: false, error: 'créditos insuficientes' });
    expect(compra(g, 0, { buff: 'critico', debuff: 'pb' }, t + 100)).toMatchObject({ ok: true });
    // Trocar substitui a compra inteira (o saldo mostrado já desconta).
    expect(compra(g, 0, { buff: 'critico', debuff: 'smoke' }, t + 200)).toMatchObject({ ok: false, error: 'créditos insuficientes' });
    expect(compra(g, 0, { buff: null, debuff: 'cabeca' }, t + 200)).toMatchObject({ ok: true });
    const v0 = dueloRules.view(g, 0, false, t + 300) as DueloView;
    expect(v0.loja!.compra).toEqual({ buff: null, debuff: 'cabeca' });
    expect(v0.loja!.creditos.me).toBe(CRED_INICIAL + CRED_BASE + 100 - PRECO_DEBUFF.cabeca);
    // O oponente não vê a compra nem o saldo descontado.
    const v1 = dueloRules.view(g, 1, false, t + 300) as DueloView;
    expect(v1.loja!.creditos.opp).toBe(CRED_INICIAL + CRED_BASE + 100);
    expect(JSON.stringify(v1)).not.toContain('cabeca');
    expect(compra(g, 0, { buff: 'escudo' }, t + REVELA_COMPRA_MS)).toMatchObject({ ok: false });
  });

  it('na rodada seguinte: a vantagem fica com quem comprou, a sacanagem vai para o outro e os créditos saem', () => {
    const g = comLoja();
    // A Limpeza é a vantagem mais cara: quem perde junta créditos por algumas rodadas até alcançá-la.
    for (let i = 0; i < 2; i++) dueloRules.tick(g, fechar(g, g.roundStart) + REVELA_COMPRA_MS);
    const t = fechar(g, g.roundStart);
    expect(compra(g, 0, { buff: 'critico', debuff: 'pb' }, t + 100)).toMatchObject({ ok: true });
    expect(compra(g, 1, { buff: 'limpeza', debuff: 'pb' }, t + 100)).toMatchObject({ ok: false, error: 'créditos insuficientes' });
    expect(compra(g, 1, { buff: 'limpeza' }, t + 100)).toMatchObject({ ok: true });
    const antes = [...g.loja!.creditos];
    dueloRules.tick(g, g.revealUntil!);
    expect(g.round).toBe(3);
    expect(g.caos![3].map((c) => [c.buff, c.debuff])).toEqual([['critico', null], ['limpeza', 'pb']]);
    expect(g.loja!.creditos).toEqual([antes[0] - PRECO_BUFF.critico - PRECO_DEBUFF.pb, antes[1] - PRECO_BUFF.limpeza]);
    const v1 = dueloRules.view(g, 1, false, g.roundStart) as DueloView;
    // A Limpeza do assento 1 anula o Preto e branco que ele sofreria; o Crítico do 0 entra no multiplicador dele.
    expect(v1.caos).toEqual({ me: { buff: 'limpeza', debuff: null }, opp: { buff: 'critico', debuff: null } });
    expect(v1.mult.opp).toBe(multDuelo(3, 3) * FATOR_CRITICO);
    // A loja da rodada seguinte começa vazia.
    expect(g.loja!.pend).toEqual([{ buff: null, debuff: null }, { buff: null, debuff: null }]);
    // E a Limpeza é mesmo a vantagem mais cara.
    expect(Math.max(...Object.values(PRECO_BUFF))).toBe(PRECO_BUFF.limpeza);
  });

  it('"Pronto" dos dois abre a rodada logo; mexer na compra desfaz; nunca corta o resultado da rodada', () => {
    const pronto = (g: DueloGame, seat: number, now: number) => dueloRules.move(g, seat, { t: 'pronto', round: g.round + 1 }, now);
    const g = comLoja();
    expect(pronto(g, 0, T0 + 500)).toMatchObject({ ok: false });
    const t = fechar(g, T0);
    const fim = t + REVELA_COMPRA_MS;
    const naLoja = fim - FASE_COMPRA_MS + 2000;
    expect(pronto(g, 0, naLoja)).toMatchObject({ ok: true });
    expect(g.revealUntil).toBe(fim);
    expect((dueloRules.view(g, 1, false, naLoja) as DueloView).loja!.pronto).toEqual({ me: false, opp: true });
    // Mexeu na compra: deixa de estar pronto.
    expect(compra(g, 0, { buff: 'escudo' }, naLoja + 100)).toMatchObject({ ok: true });
    expect(pronto(g, 1, naLoja + 200)).toMatchObject({ ok: true });
    expect(g.revealUntil).toBe(fim);
    expect(pronto(g, 0, naLoja + 300)).toMatchObject({ ok: true });
    expect(g.revealUntil).toBe(naLoja + 300 + PRONTO_MS);
    dueloRules.tick(g, g.revealUntil!);
    expect(g.round).toBe(1);
    expect(g.caos![1][0].buff).toBe('escudo');
    expect(g.loja!.pronto).toEqual([false, false]);
    // Os dois prontos ainda durante o resultado: a rodada só abre quando a fase de compra começaria.
    const t2 = fechar(g, g.roundStart);
    pronto(g, 0, t2 + 100);
    pronto(g, 1, t2 + 200);
    expect(g.revealUntil).toBe(t2 + REVELA_COMPRA_MS - FASE_COMPRA_MS);
  });

  it('a loja fecha nos últimos 3 s, que são da contagem antes da rodada', () => {
    const g = comLoja();
    const t = fechar(g, T0);
    const fim = t + REVELA_COMPRA_MS;
    expect(compra(g, 0, { debuff: 'pb' }, fim - CONTAGEM_LOJA_MS - 100)).toMatchObject({ ok: true });
    expect(compra(g, 0, { debuff: 'smoke' }, fim - CONTAGEM_LOJA_MS)).toMatchObject({ ok: false });
    expect(dueloRules.move(g, 1, { t: 'pronto', round: g.round + 1 }, fim - 1000)).toMatchObject({ ok: false });
  });

  it('Radar comprado: só quem comprou recebe o círculo, com o lugar certo dentro', () => {
    const g = comLoja('loja-radar');
    // Junta créditos por algumas rodadas sem comprar nada.
    for (let i = 0; i < 2; i++) dueloRules.tick(g, fechar(g, g.roundStart) + REVELA_COMPRA_MS);
    const t = fechar(g, g.roundStart);
    expect(compra(g, 0, { buff: 'radar' }, t + 100)).toMatchObject({ ok: true });
    dueloRules.tick(g, g.revealUntil!);
    const [v0, v1] = [dueloRules.view(g, 0, false, g.roundStart) as DueloView, dueloRules.view(g, 1, false, g.roundStart) as DueloView];
    expect(v1.atual!.regiao).toBeUndefined();
    const [x, y, raio] = v0.atual!.regiao!;
    const l = local(g);
    expect(Math.hypot(x - l.x, y - l.y)).toBeLessThan(raio);
  });
});
