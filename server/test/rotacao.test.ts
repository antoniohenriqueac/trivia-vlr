import { afterEach, describe, expect, it } from 'vitest';
import { RODADA_MAPA_OCULTO } from '../../src/game/duelo';
import { ROTACAO_INICIO, rotacaoDaSemana } from '../../src/game/rotacao';
import { zerarCacheDetalhes, type Linha } from '../src/core/detalhes';
import { dadosMapas, idsMapas } from '../src/core/mapas';
import { MIN_FOTOS_ROTACAO, chaveItem, dueloItens, dueloRules, localDoItem, rotacaoDoCompetitivo } from '../src/live/modes/duelo';
import { duplasRules } from '../src/live/modes/duplas';
import { rotacaoJson } from '../src/routes/ranked';

/** Rotação de mapas no sorteio das partidas da fila. */
describe('rotação de mapas no competitivo', () => {
  // Uma quarta-feira da primeira semana com rotação, e uma da semana anterior.
  const dentro = Date.parse(`${ROTACAO_INICIO}T15:00:00Z`) + 2 * 86_400_000;
  const antes = dentro - 7 * 86_400_000;
  const marcado = Date.parse('2026-12-01T15:00:00Z');
  const linha = (foto_id: string): Linha => ({ foto_id, slot: 1, estado: 'ok', fx: 0.5, fy: 0.5, x: 0.25, y: 0.75, at: marcado });
  const comTodas = () => zerarCacheDetalhes(dadosMapas.fotos.map((f) => linha(f.id)));
  const daSemana = rotacaoDaSemana(ROTACAO_INICIO, idsMapas)!;
  afterEach(() => zerarCacheDetalhes());

  it('antes da estreia vale tudo; depois, só os mapas da semana', () => {
    comTodas();
    expect(rotacaoDoCompetitivo(antes)).toBeNull();
    expect(rotacaoDoCompetitivo(dentro)).toEqual(daSemana);
    const partidas = Array.from({ length: 12 }, (_, i) => dueloItens(`s${i}`, dentro, null, [], 1, undefined, true));
    const itens = partidas.flatMap((p) => p.slice(0, RODADA_MAPA_OCULTO));
    expect(itens.length).toBe(12 * RODADA_MAPA_OCULTO);
    expect(itens.every((it) => !it.oculto && daSemana.includes(localDoItem(it).mapa))).toBe(true);
    // Do mapa escondido em diante cai qualquer mapa, sem repetir foto da partida.
    const escondidas = partidas.flatMap((p) => p.slice(RODADA_MAPA_OCULTO));
    expect(escondidas.every((it) => it.oculto)).toBe(true);
    expect(escondidas.some((it) => !daSemana.includes(localDoItem(it).mapa))).toBe(true);
    expect(new Set(escondidas.map((it) => localDoItem(it).mapa)).size).toBe(idsMapas.length);
    for (const p of partidas) expect(new Set(p.map((it) => it.id)).size).toBe(p.length);
    // Os 7 mapas da semana aparecem nas 7 primeiras rodadas (mapas diferentes enquanto houver).
    expect(new Set(dueloItens('s0', dentro, null, [], 1, undefined, true).slice(0, daSemana.length).map((it) => localDoItem(it).mapa)).size).toBe(daSemana.length);
  });

  it('sem pedir rotação (salas entre amigos) continuam todos os mapas', () => {
    comTodas();
    const mapas = new Set(Array.from({ length: 12 }, (_, i) => dueloItens(`s${i}`, dentro, null)).flat().map((it) => localDoItem(it).mapa));
    expect(mapas.size).toBeGreaterThan(daSemana.length);
    // Sala com opção (só fotos inteiras) também não entra na rotação, mesmo que a peçam.
    const sala = new Set(Array.from({ length: 12 }, (_, i) => dueloItens(`s${i}`, dentro, null, [], 1, 'foto', true)).flat().map((it) => localDoItem(it).mapa));
    expect(sala.size).toBeGreaterThan(daSemana.length);
  });

  it('com fotos com detalhe de menos nos mapas da semana, a rotação não vale', () => {
    const poucas = dadosMapas.fotos.filter((f) => daSemana.includes(f.mapa)).slice(0, MIN_FOTOS_ROTACAO - 1);
    const fora = dadosMapas.fotos.filter((f) => !daSemana.includes(f.mapa));
    zerarCacheDetalhes([...poucas, ...fora].map((f) => linha(f.id)));
    expect(rotacaoDoCompetitivo(dentro)).toBeNull();
    const mapas = new Set(Array.from({ length: 12 }, (_, i) => dueloItens(`s${i}`, dentro, null, [], 1, undefined, true)).flat().map((it) => localDoItem(it).mapa));
    expect([...mapas].some((m) => !daSemana.includes(m))).toBe(true);
    expect(rotacaoJson(new Date(dentro)).maps).toBeNull();
  });

  it('as fotos que ninguém viu há pouco vêm antes das vistas', () => {
    comTodas();
    const pool = dadosMapas.fotos.filter((f) => daSemana.includes(f.mapa));
    // Só 5 fotos "novas": elas abrem a partida, e as vistas só vêm depois.
    const novas = pool.slice(0, 5).map((f) => f.id);
    const evitar = pool.filter((f) => !novas.includes(f.id)).map((f) => chaveItem({ id: f.id, tipo: 'foto' }));
    for (let i = 0; i < 6; i++) {
      const itens = dueloItens(`s${i}`, dentro, null, evitar, 1, undefined, true);
      expect(itens.slice(0, 5).map((it) => it.id).sort()).toEqual([...novas].sort());
      expect(itens.length).toBeGreaterThan(5);
    }
  });

  it('o mesmo pedido sorteia a mesma partida, e a partida da fila (1x1 e duplas) usa a rotação', () => {
    comTodas();
    expect(dueloItens('x', dentro, null, [], 1, undefined, true)).toEqual(dueloItens('x', dentro, null, [], 1, undefined, true));
    const g = dueloRules.create({ seed: 'fila-1', startsAt: dentro, seats: 2, cal: null, rotacao: true });
    expect(g.itens.slice(0, RODADA_MAPA_OCULTO).every((it) => daSemana.includes(localDoItem(it).mapa))).toBe(true);
    const d = duplasRules.create({ seed: 'fila-2', startsAt: dentro, seats: 4, cal: null, rotacao: true });
    expect(d.itens.slice(0, RODADA_MAPA_OCULTO).every((it) => daSemana.includes(localDoItem(it).mapa))).toBe(true);
  });

  it('o site recebe os mapas da semana, os de fora e a próxima troca', () => {
    comTodas();
    const r = rotacaoJson(new Date(dentro));
    expect(r.maps).toHaveLength(daSemana.length);
    expect(r.out).toHaveLength(idsMapas.length - daSemana.length);
    expect(r.next?.in).toHaveLength(2);
    expect(r.next?.out).toHaveLength(2);
    expect(r.next?.at).toBe(Date.parse(`${ROTACAO_INICIO}T03:00:00Z`) + 7 * 86_400_000);
    // Na semana anterior à estreia: ainda todos os mapas, e a virada anuncia os 7.
    const a = rotacaoJson(new Date(antes));
    expect(a.maps).toBeNull();
    expect(a.next?.maps).toHaveLength(daSemana.length);
    expect(a.next?.in).toEqual([]);
  });
});
