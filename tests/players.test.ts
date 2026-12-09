import { describe, expect, it } from 'vitest';
import { AGENTES, FUNCOES, PAISES, REGIOES, TIMES } from '../src/data/players';
import { playerById, players } from '../server/data/players';
import { normalize } from '../src/game/match';
import {
  MAX_PALPITES,
  acertou,
  buscarJogadores,
  compararPalpite,
  gradeEmoji,
  idadeEm,
  jogadorAleatorio,
  jogadorDoDia,
  jogadorExato,
} from '../src/game/jogador';
import { addDays, LAUNCH_DATE } from '../src/game/daily';
import { shareJogadorText } from '../src/game/share';
import { computeJogadorStats, emptyJogador, emptyStore, loadStore, type JogadorRecord } from '../src/game/storage';

const HOJE = '2026-12-05';
const p = (id: string) => {
  const found = playerById.get(id);
  if (!found) throw new Error(`jogador ${id} não existe`);
  return found;
};

describe('dados dos jogadores', () => {
  it('tem entre 180 e 260 jogadores', () => {
    expect(players.length).toBeGreaterThanOrEqual(180);
    expect(players.length).toBeLessThanOrEqual(260);
  });

  it('ids e nomes/aliases são únicos (normalizados)', () => {
    const ids = new Set<string>();
    const dono = new Map<string, string>();
    for (const pl of players) {
      expect(ids.has(pl.id), `id duplicado: ${pl.id}`).toBe(false);
      ids.add(pl.id);
      expect(pl.id, `id fora do padrão: ${pl.id}`).toMatch(/^[a-z0-9]+$/);
      expect(normalize(pl.nome), `id ≠ nick normalizado: ${pl.id}`).toBe(pl.id);
      for (const forma of [pl.nome, ...(pl.aliases ?? [])]) {
        const k = normalize(forma);
        expect(k.length, `nome vazio em ${pl.id}`).toBeGreaterThan(0);
        expect(dono.get(k) ?? pl.id, `"${forma}" pertence a ${dono.get(k)} e ${pl.id}`).toBe(pl.id);
        dono.set(k, pl.id);
      }
    }
  });

  it('enums válidos (time, país, função, agente)', () => {
    for (const pl of players) {
      expect(TIMES[pl.time], `time de ${pl.id}`).toBeDefined();
      expect(REGIOES[TIMES[pl.time].regiao], `região de ${pl.id}`).toBeDefined();
      expect(PAISES[pl.pais], `país de ${pl.id}`).toBeDefined();
      expect(FUNCOES[pl.funcao], `função de ${pl.id}`).toBeDefined();
      expect(AGENTES[pl.agente], `agente de ${pl.id}`).toBeDefined();
    }
  });

  it('função bate com a classe do agente principal, ou é flex', () => {
    // Exceções conscientes: t3xture e Jemkin jogam a maioria dos mapas de duelista, mas o agente individual mais jogado é Chamber.
    const excecoes = new Set(['t3xture', 'jemkin']);
    for (const pl of players) {
      if (pl.funcao === 'flex' || excecoes.has(pl.id)) continue;
      expect(AGENTES[pl.agente].classe, `${pl.id}: ${pl.funcao} com ${pl.agente}`).toBe(pl.funcao);
    }
  });

  it('idade e ano de estreia fazem sentido', () => {
    for (const pl of players) {
      expect(pl.nascimento, `nascimento de ${pl.id}`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      const d = new Date(`${pl.nascimento}T00:00:00Z`);
      expect(d.toISOString().slice(0, 10), `data inválida: ${pl.id}`).toBe(pl.nascimento);
      const idade = idadeEm(pl.nascimento, HOJE);
      expect(idade, `idade de ${pl.id}`).toBeGreaterThanOrEqual(16);
      expect(idade, `idade de ${pl.id}`).toBeLessThanOrEqual(40);
      expect(Number.isInteger(pl.estreia), `estreia de ${pl.id}`).toBe(true);
      expect(pl.estreia, `estreia de ${pl.id}`).toBeGreaterThanOrEqual(TIMES[pl.time].regiao === 'china' ? 2024 : 2023);
      expect(pl.estreia, `estreia de ${pl.id}`).toBeLessThanOrEqual(2026);
      // Ninguém estreia em liga internacional antes dos 15 anos.
      expect(pl.estreia - Number(pl.nascimento.slice(0, 4)), `estreia cedo demais: ${pl.id}`).toBeGreaterThanOrEqual(15);
    }
  });

  it('cada time tem de 3 a 5 jogadores e as 4 regiões aparecem', () => {
    const porTime = new Map<string, number>();
    for (const pl of players) porTime.set(pl.time, (porTime.get(pl.time) ?? 0) + 1);
    for (const t of Object.keys(TIMES)) {
      expect(porTime.get(t) ?? 0, `jogadores no time ${t}`).toBeGreaterThanOrEqual(3);
      expect(porTime.get(t) ?? 0, `jogadores no time ${t}`).toBeLessThanOrEqual(5);
    }
    expect(new Set(players.map((pl) => TIMES[pl.time].regiao)).size).toBe(4);
  });

  it('brasileiros e times brasileiros bem representados', () => {
    expect(players.filter((pl) => pl.pais === 'br').length).toBeGreaterThanOrEqual(10);
    for (const t of ['loud', 'furia', 'mibr']) expect(players.filter((pl) => pl.time === t).length).toBeGreaterThanOrEqual(4);
  });
});

describe('idadeEm', () => {
  it('só soma um ano no dia do aniversário', () => {
    expect(idadeEm('2003-06-15', '2026-06-14')).toBe(22);
    expect(idadeEm('2003-06-15', '2026-06-15')).toBe(23);
    expect(idadeEm('2003-06-15', '2026-12-05')).toBe(23);
  });
});

describe('compararPalpite', () => {
  const cores = (a: string, b: string) => compararPalpite(p(a), p(b), HOJE).map((c) => c.cor);

  it('o próprio jogador é tudo verde e sem setas', () => {
    for (const pl of players) {
      const cs = compararPalpite(pl, pl, HOJE);
      expect(acertou(cs)).toBe(true);
      expect(cs.every((c) => c.seta === null)).toBe(true);
    }
  });

  it('jogadores diferentes nunca são tudo verde (senão a partida ficaria ambígua)', () => {
    for (const a of players) for (const b of players) if (a !== b) expect(acertou(compararPalpite(a, b, HOJE)), `${a.id} × ${b.id}`).toBe(false);
  });

  it('time: verde no mesmo time, amarelo na mesma liga, cinza fora dela', () => {
    expect(cores('aspas', 'verno')[0]).toBe('certo');
    expect(cores('aspas', 'tkzin')[0]).toBe('parcial');
    expect(cores('aspas', 'derke')[0]).toBe('errado');
    expect(cores('aspas', 'tkzin')[1]).toBe('certo');
    expect(cores('aspas', 'derke')[1]).toBe('errado');
  });

  it('país: amarelo no mesmo continente', () => {
    expect(cores('aspas', 'less')[2]).toBe('certo');
    expect(cores('aspas', 'saadhak')[2]).toBe('parcial');
    expect(cores('aspas', 'boaster')[2]).toBe('errado');
  });

  it('função: amarelo quando um dos dois é flex; agente: amarelo na mesma classe', () => {
    const duelista = players.find((x) => x.funcao === 'duelista' && x.agente === 'jett')!;
    const outroDuelista = players.find((x) => x.funcao === 'duelista' && x.agente === 'neon')!;
    const flex = players.find((x) => x.funcao === 'flex')!;
    const controlador = players.find((x) => x.funcao === 'controlador' && x.agente === 'omen')!;
    const c = (a: typeof duelista, b: typeof duelista) => compararPalpite(a, b, HOJE);
    expect(c(duelista, outroDuelista)[3].cor).toBe('certo');
    expect(c(duelista, outroDuelista)[4].cor).toBe('parcial');
    expect(c(duelista, flex)[3].cor).toBe('parcial');
    expect(c(flex, duelista)[3].cor).toBe('parcial');
    expect(c(duelista, controlador)[3].cor).toBe('errado');
    expect(c(duelista, controlador)[4].cor).toBe('errado');
  });

  it('idade e estreia: setas apontam para o valor do jogador secreto', () => {
    // Boaster (1995, estreia 2023) × tkzin (2008, estreia 2026)
    const [, , , , , idade, estreia] = compararPalpite(p('tkzin'), p('boaster'), HOJE);
    expect(idade).toMatchObject({ cor: 'errado', seta: 'cima' });
    expect(estreia).toMatchObject({ cor: 'errado', seta: 'baixo' });
    const inv = compararPalpite(p('boaster'), p('tkzin'), HOJE);
    expect(inv[5].seta).toBe('baixo');
    expect(inv[6].seta).toBe('cima');
    // aspas (jun/2003) × leaf (nov/2003): mesma idade em dez/2026; aspas × Less (2005): 2 anos → amarelo
    expect(compararPalpite(p('aspas'), p('leaf'), HOJE)[5]).toMatchObject({ cor: 'certo', seta: null });
    expect(compararPalpite(p('aspas'), p('less'), HOJE)[5]).toMatchObject({ cor: 'parcial', seta: 'baixo' });
  });
});

describe('jogadorDoDia', () => {
  it('é determinístico e sempre da lista', () => {
    expect(jogadorDoDia(HOJE, players)).toBe(jogadorDoDia(HOJE, [...players].reverse()));
    expect(players).toContain(jogadorDoDia(HOJE, players));
  });

  it('não repete ninguém dentro de um ciclo completo', () => {
    const vistos = new Set<string>();
    for (let i = 0; i < players.length; i++) vistos.add(jogadorDoDia(addDays(LAUNCH_DATE, i), players).id);
    expect(vistos.size).toBe(players.length);
    const segundo = new Set<string>();
    for (let i = 0; i < players.length; i++) segundo.add(jogadorDoDia(addDays(LAUNCH_DATE, players.length + i), players).id);
    expect(segundo.size).toBe(players.length);
  });

  it('modo livre não repete o jogador anterior', () => {
    for (let i = 0; i < 50; i++) expect(jogadorAleatorio(players, 'aspas').id).not.toBe('aspas');
    expect(jogadorAleatorio(players, undefined, () => 0)).toBe(players[0]);
  });
});

describe('busca / autocomplete', () => {
  it('prefixo vem antes de "contém", ignora caixa e respeita o limite', () => {
    const r = buscarJogadores('As', players);
    expect(r.map((x) => x.id).slice(0, 3)).toEqual(expect.arrayContaining(['aspas', 'ash', 'asuna']));
    expect(buscarJogadores('a', players).length).toBe(8);
    expect(buscarJogadores('', players)).toEqual([]);
    expect(buscarJogadores('zzzz', players)).toEqual([]);
  });

  it('exclui quem já foi chutado e aceita alias', () => {
    expect(buscarJogadores('aspas', players, ['aspas'])).toEqual([]);
    expect(jogadorExato('SPIKE', players)?.id).toBe('spikezin');
    expect(jogadorExato('spikezin', players)?.id).toBe('spikezin');
    expect(jogadorExato('f0rsaken', players)?.id).toBe('f0rsaken');
    expect(jogadorExato('ninguem', players)).toBeUndefined();
  });
});

describe('compartilhamento e estatísticas', () => {
  it('grade de emojis sem spoiler', () => {
    const linhas = [compararPalpite(p('derke'), p('aspas'), HOJE), compararPalpite(p('aspas'), p('aspas'), HOJE)];
    const grid = gradeEmoji(linhas);
    expect(grid.split('\n')).toHaveLength(2);
    expect(grid.split('\n')[1]).toBe('🟩🟩🟩🟩🟩🟩🟩');
    const txt = shareJogadorText({ mode: 'diaria', key: HOJE, won: true, guesses: 2, max: MAX_PALPITES, grid });
    expect(txt).toContain('Jogador do dia #5 · 05/12/2026');
    expect(txt).toContain('🎯 2/8');
    expect(txt.toLowerCase()).not.toContain('aspas');
    expect(shareJogadorText({ mode: 'livre', key: 'x', won: false, guesses: 8, max: 8, grid })).toContain('🎯 X/8');
  });

  it('sequência conta vitórias em dias seguidos', () => {
    const st = emptyJogador();
    const rec = (key: string, won: boolean, n: number): JogadorRecord => ({
      key,
      secretId: 'aspas',
      guesses: new Array(n).fill('derke'),
      won,
      finishedAt: 0,
    });
    st.dailies['2026-12-01'] = rec('2026-12-01', true, 3);
    st.dailies['2026-12-02'] = rec('2026-12-02', true, 3);
    st.dailies['2026-12-03'] = rec('2026-12-03', false, 8);
    st.dailies['2026-12-04'] = rec('2026-12-04', true, 1);
    let s = computeJogadorStats(st, '2026-12-05', MAX_PALPITES);
    expect(s).toMatchObject({ played: 4, won: 3, currentStreak: 1, bestStreak: 2 });
    expect(s.distribution).toEqual([1, 0, 2, 0, 0, 0, 0, 0]);
    st.dailies['2026-12-05'] = rec('2026-12-05', true, 8);
    s = computeJogadorStats(st, '2026-12-05', MAX_PALPITES);
    expect(s.currentStreak).toBe(2);
    expect(computeJogadorStats(st, '2026-12-07', MAX_PALPITES).currentStreak).toBe(0);
  });

  it('store antigo (sem o modo novo) carrega com estado vazio do jogador', () => {
    const antigo = JSON.stringify({ ...emptyStore(), jogador: undefined });
    const s = loadStore({ getItem: () => antigo });
    expect(s.jogador).toEqual(emptyJogador());
    expect(s.dailies).toEqual({});
  });
});
