import { describe, expect, it } from 'vitest';
import {
  RespostasChat,
  casarCallout,
  lerComando,
  lerComandoMod,
  lerEstadoLive,
  normalizar,
  ordenarPlacar,
  placarVsVazio,
  pontosDoChat,
  somarRodada,
  somarVs,
  vencedorPartida,
  vencedorRodada,
  type LinhaPlacar,
} from '../src/game/mapas-chat';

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

describe('streamer contra o chat', () => {
  const pts = new Map([
    ['A Main', 400],
    ['A Site', 900],
    ['B Main', 100],
  ]);
  it('vale o callout mais votado; empate de votos fica com o de mais pontos; ninguém = 0', () => {
    expect(pontosDoChat([{ callout: 'A Main', votos: 3 }, { callout: 'A Site', votos: 1 }], pts)).toEqual({ callout: 'A Main', votos: 3, pontos: 400 });
    expect(pontosDoChat([{ callout: 'B Main', votos: 2 }, { callout: 'A Site', votos: 2 }], pts)).toEqual({ callout: 'A Site', votos: 2, pontos: 900 });
    expect(pontosDoChat([], pts)).toEqual({ callout: null, votos: 0, pontos: 0 });
  });

  it('rodada e partida: quem não marcou vale 0; empate em rodadas decide nos pontos', () => {
    expect(vencedorRodada(800, 400)).toBe('streamer');
    expect(vencedorRodada(null, 10)).toBe('chat');
    expect(vencedorRodada(null, null)).toBe('empate');
    let p = placarVsVazio();
    p = somarVs(p, 800, 400);
    p = somarVs(p, 100, 900);
    p = somarVs(p, 500, 500);
    expect(p).toEqual({ streamer: { rodadas: 1, pontos: 1400 }, chat: { rodadas: 1, pontos: 1800 }, empates: 1 });
    expect(vencedorPartida(p)).toBe('chat');
  });

  it('estado da sobreposição: rejeita lixo e corta listas longas', () => {
    expect(lerEstadoLive(null)).toBeNull();
    expect(lerEstadoLive({ v: 2, fase: 'rodada', rodada: 0, total: 10 })).toBeNull();
    const e = lerEstadoLive({ v: 1, fase: 'rodada', rodada: 0, total: 10, lideres: Array(9).fill({ nome: 'x', pontos: 1 }) });
    expect(e?.lideres).toHaveLength(5);
    expect(e?.revelacao).toBeNull();
  });
});

describe('comandos de moderador e estado com pausa/dificuldade', () => {
  it('lerComandoMod: só a palavra; maiúsculas e acento não importam', () => {
    expect(lerComandoMod('!pular')).toBe('pular');
    expect(lerComandoMod('  !PAUSAR ')).toBe('pausar');
    expect(lerComandoMod('!voltar')).toBe('continuar');
    expect(lerComandoMod('!continuar')).toBe('continuar');
    expect(lerComandoMod('!próxima')).toBe('proxima');
    expect(lerComandoMod('!fim')).toBe('fim');
    expect(lerComandoMod('!pular agora')).toBeNull();
    expect(lerComandoMod('pular')).toBeNull();
    expect(lerComandoMod('!r a main')).toBeNull();
  });

  it('lerEstadoLive: pausa e dificuldade (dificuldade estranha é descartada)', () => {
    const base = { v: 1, fase: 'rodada', rodada: 2, total: 10, lideres: [] };
    const e = lerEstadoLive({ ...base, pausado: true, atual: { mapa: 'ascent', foto: 'mapas/f/x.webp', dif: 'dificil', sal: 'mchat.1' } });
    expect(e?.pausado).toBe(true);
    expect(e?.atual).toMatchObject({ dif: 'dificil', sal: 'mchat.1' });
    expect(lerEstadoLive({ ...base, atual: { mapa: 'ascent', dif: 'extrema' } })?.atual?.dif).toBeUndefined();
    expect(lerEstadoLive({ ...base, pausado: 'sim' })?.pausado).toBe(false);
  });
});
