import { describe, expect, it } from 'vitest';
import { habilidadeById, habilidades } from '../server/data/habilidades-dia';
import { habilidadeState } from '../server/src/core/play';
import { AGENTES_DIA, agenteById } from '../src/data/agentes-dia';
import { addDays } from '../src/game/daily';
import { FRACOES_HAB, MAX_PALPITES_HAB, descricaoVisivel, gradeHab, habilidadeDoDia, palavrasDoNome, quantasVisiveis } from '../src/game/habilidade';
import { normalize } from '../src/game/match';
import { shareHabText } from '../src/game/share';

const h = (id: string) => habilidadeById.get(id)!;

describe('dados da Habilidade do dia', () => {
  it('4 habilidades (Q, E, C, X) de cada um dos 30 agentes, com texto', () => {
    expect(habilidades.length).toBe(AGENTES_DIA.length * 4);
    for (const a of AGENTES_DIA) expect(habilidades.filter((x) => x.agente === a.id).map((x) => x.tecla).sort(), a.id).toEqual(['c', 'e', 'q', 'x']);
    for (const x of habilidades) {
      expect(x.id).toBe(`${x.agente}-${x.tecla}`);
      expect(x.descricao.split(' ').length, x.id).toBeGreaterThanOrEqual(5);
      expect(x.descricao, x.id).not.toMatch(/[<>]/);
    }
  });

  it('as 4 habilidades de um agente têm nomes diferentes (o bônus sempre tem 4 opções)', () => {
    for (const a of AGENTES_DIA) expect(new Set(habilidades.filter((x) => x.agente === a.id).map((x) => x.nome)).size, a.id).toBe(4);
  });
});

describe('descrição escondida', () => {
  it('o nome da habilidade e o do agente nunca aparecem antes do fim', () => {
    for (const x of habilidades) {
      const nomes = [x.nome, agenteById.get(x.agente)!.nome].map((n) => n.split(/\s+/).map(normalize).join(' '));
      for (let erros = 0; erros < MAX_PALPITES_HAB; erros++) {
        const vistas = descricaoVisivel(x, agenteById.get(x.agente)!.nome, erros).map((p) => (typeof p === 'string' ? normalize(p) : '_')).join(' ');
        for (const n of nomes) expect(` ${vistas} `.includes(` ${n} `), `${x.id} erros=${erros}: ${n}`).toBe(false);
      }
    }
  });

  it('cada erro mostra pelo menos as mesmas palavras de antes, e no fim mostra tudo', () => {
    const x = h('astra-x');
    let antes = 0;
    for (let erros = 0; erros < FRACOES_HAB.length; erros++) {
      const vis = descricaoVisivel(x, 'Astra', erros);
      const n = vis.filter((p) => typeof p === 'string').length;
      expect(n).toBeGreaterThanOrEqual(antes);
      antes = n;
    }
    expect(descricaoVisivel(x, 'Astra', 0, true).join(' ')).toBe(x.descricao);
  });

  it('acha o nome em qualquer caixa e com pontuação em volta', () => {
    expect([...palavrasDoNome(['EQUIPE', 'um', 'Estopim.', 'DISPARE'], 'Estopim', 'Breach')]).toEqual([2]);
    expect([...palavrasDoNome(['equipe', 'falha', 'tectônica', 'x'], 'Falha Tectônica', 'Breach')].sort()).toEqual([1, 2]);
    expect(quantasVisiveis(10, 0)).toBe(3);
    expect(quantasVisiveis(10, 99)).toBe(10);
  });
});

describe('habilidade do dia', () => {
  it('não repete antes de todas as 120 saírem', () => {
    const ids = Array.from({ length: habilidades.length }, (_, i) => habilidadeDoDia(addDays('2026-12-01', i), habilidades).id);
    expect(new Set(ids).size).toBe(habilidades.length);
  });
});

describe('servidor: estado da partida', () => {
  const sec = h('jett-e');

  it('começa sem nome, sem tecla e sem função', () => {
    const v = habilidadeState(sec, [], undefined);
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.view.tecla).toBeUndefined();
    expect(v.view.funcao).toBeUndefined();
    expect(v.view.secret).toBeUndefined();
    expect(JSON.stringify(v.view)).not.toContain(sec.nome);
  });

  it('tecla com 2 erros, função com 4', () => {
    const v2 = habilidadeState(sec, ['sage', 'omen'], undefined);
    expect(v2.ok && v2.view.tecla).toBe('e');
    expect(v2.ok && v2.view.funcao).toBeUndefined();
    const v4 = habilidadeState(sec, ['sage', 'omen', 'sova', 'raze'], undefined);
    expect(v4.ok && v4.view.funcao).toBe('duelista');
  });

  it('acertou o agente: bônus com as 4 opções, sem revelar o nome até a escolha', () => {
    const v = habilidadeState(sec, ['sage', 'jett'], undefined);
    expect(v.ok && v.view.won && !v.view.fim).toBe(true);
    if (!v.ok) return;
    expect(v.view.bonus!.opcoes).toHaveLength(4);
    expect(v.view.bonus!.opcoes).toContain(sec.nome);
    expect(v.view.secret).toBeUndefined();
    const errado = v.view.bonus!.opcoes.find((o) => o !== sec.nome)!;
    const f = habilidadeState(sec, ['sage', 'jett'], errado);
    expect(f.ok && f.view.fim && f.view.bonus!.certo === false && f.view.secret!.nome).toBe(sec.nome);
    const c = habilidadeState(sec, ['jett'], sec.nome);
    expect(c.ok && c.view.bonus!.certo).toBe(true);
  });

  it('perdeu: acaba sem bônus e mostra tudo', () => {
    const v = habilidadeState(sec, ['sage', 'omen', 'sova', 'raze', 'viper', 'breach'], undefined);
    expect(v.ok && v.view.fim && !v.view.won && !v.view.bonus).toBe(true);
    expect(v.ok && v.view.palavras.join(' ')).toBe(sec.descricao);
  });

  it('recusa bônus sem acerto, opção inventada, palpite repetido ou depois do acerto', () => {
    expect(habilidadeState(sec, ['sage'], sec.nome).ok).toBe(false);
    expect(habilidadeState(sec, ['jett'], 'Inventada').ok).toBe(false);
    expect(habilidadeState(sec, ['sage', 'sage'], undefined).ok).toBe(false);
    expect(habilidadeState(sec, ['jett', 'sage'], undefined).ok).toBe(false);
  });
});

describe('compartilhar', () => {
  it('sem spoiler, com a estrela do bônus', () => {
    const t = shareHabText({ mode: 'diaria', key: '2026-12-17', won: true, guesses: 2, max: MAX_PALPITES_HAB, bonus: true, grid: gradeHab(2, true, true) });
    expect(t).toContain('Habilidade do dia #');
    expect(t).toContain('🟥🟩 ⭐');
    expect(t).toContain('#/habilidade');
    expect(t).not.toContain('Jett');
  });
});

describe('ranking', () => {
  it('pontos: 1º palpite com bônus = 1.000, sem bônus = 850; 6º palpite = 100; errar = 0', async () => {
    const { habilidadeScore, agenteScore } = await import('../server/src/core/puzzles');
    expect(habilidadeScore(true, 1, true)).toBe(1000);
    expect(habilidadeScore(true, 1, false)).toBe(850);
    expect(habilidadeScore(true, 6, false)).toBe(100);
    expect(habilidadeScore(false, 6, false)).toBe(0);
    expect(agenteScore(true, 1)).toBe(1000);
    expect(agenteScore(true, 6)).toBe(250);
    expect(agenteScore(false, 6)).toBe(0);
  });
});
