import { describe, expect, it } from 'vitest';
import { RespostasChat, casarCallout, lerComando, normalizar, ordenarPlacar, somarRodada, type LinhaPlacar } from '../src/game/mapas-chat';

const NOMES = ['A Main', 'A Site', 'A Lobby', 'Mid Top', 'Mid Bottom', 'Mid Courtyard', 'Defender Side Spawn', 'Attacker Side Spawn', 'B Garage'];

describe('mapas no chat', () => {
  it('normaliza acento, caixa e pontuação', () => {
    expect(normalizar('  Mid-Tóp!! ')).toBe('mid top');
  });

  it('lê só mensagens com o comando', () => {
    expect(lerComando('!r a main')).toBe('a main');
    expect(lerComando('!R   Mid Top ')).toBe('Mid Top');
    expect(lerComando('!ra main')).toBeNull();
    expect(lerComando('!r')).toBeNull();
    expect(lerComando('a main')).toBeNull();
    expect(lerComando('!palpite b', '!palpite')).toBe('b');
  });

  it('casa o texto com o callout oficial', () => {
    expect(casarCallout('a main', NOMES)).toBe('A Main');
    expect(casarCallout('amain', NOMES)).toBe('A Main');
    expect(casarCallout('MID TOP', NOMES)).toBe('Mid Top');
    expect(casarCallout('garage', NOMES)).toBe('B Garage');
    expect(casarCallout('courtyard', NOMES)).toBe('Mid Courtyard');
    expect(casarCallout('def spawn', NOMES)).toBe('Defender Side Spawn');
    expect(casarCallout('atk spawn', NOMES)).toBe('Attacker Side Spawn');
  });

  it('aceita também o nome oficial em pt-BR e devolve o inglês (chave)', () => {
    const pt = { 'A Main': 'A Principal', 'Mid Top': 'Meio Topo', 'Mid Bottom': 'Meio Churros', 'Defender Side Spawn': 'Surgimento no Lado Defensor' };
    expect(casarCallout('a principal', NOMES, pt)).toBe('A Main');
    expect(casarCallout('Meio Topo', NOMES, pt)).toBe('Mid Top');
    expect(casarCallout('churros', NOMES, pt)).toBe('Mid Bottom');
    expect(casarCallout('surgimento defensor', NOMES, pt)).toBe('Defender Side Spawn');
    expect(casarCallout('a main', NOMES, pt)).toBe('A Main');
    const rs = new RespostasChat();
    expect(rs.responder('u1', 'Ana', 'a principal', NOMES, pt)).toBe('A Main');
  });

  it('ambíguo ou desconhecido não conta', () => {
    expect(casarCallout('mid', NOMES)).toBeNull();
    expect(casarCallout('a', NOMES)).toBeNull();
    expect(casarCallout('heaven', NOMES)).toBeNull();
    expect(casarCallout('spawn', NOMES)).toBeNull();
  });

  it('vale a última resposta de cada pessoa', () => {
    const r = new RespostasChat();
    expect(r.responder('1', 'ana', 'a main', NOMES)).toBe('A Main');
    expect(r.responder('2', 'bia', 'a main', NOMES)).toBe('A Main');
    expect(r.responder('2', 'bia', 'xyz', NOMES)).toBeNull();
    expect(r.responder('1', 'ana', 'mid top', NOMES)).toBe('Mid Top');
    expect(r.total).toBe(2);
    expect(r.contagem()).toEqual([
      { callout: 'A Main', votos: 1 },
      { callout: 'Mid Top', votos: 1 },
    ]);
    r.remover('2');
    expect(r.total).toBe(1);
  });

  it('soma e ordena o placar', () => {
    const placar = new Map<string, LinhaPlacar>();
    const pts = new Map([
      ['A Main', 1000],
      ['Mid Top', 300],
    ]);
    somarRodada(placar, [{ userId: '1', nome: 'ana', callout: 'Mid Top' }, { userId: '2', nome: 'bia', callout: 'A Main' }], pts);
    somarRodada(placar, [{ userId: '1', nome: 'ana', callout: 'A Main' }], pts);
    const o = ordenarPlacar(placar);
    expect(o.map((l) => [l.nome, l.pontos, l.cravadas, l.rodadas])).toEqual([
      ['ana', 1300, 1, 2],
      ['bia', 1000, 1, 1],
    ]);
  });
});
