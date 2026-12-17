import { describe, expect, it } from 'vitest';
import { AGENTES_DIA, agenteById } from '../src/data/agentes-dia';
import { AGENTES } from '../src/data/players';
import { ATRIBUTOS_AG, MAX_PALPITES_AG, agenteDoDia, compararAgente } from '../src/game/agente';
import { addDays } from '../src/game/daily';
import { buscarJogadores, jogadorExato } from '../src/game/jogador';
import { shareAgenteText } from '../src/game/share';
import { agenteState } from '../server/src/core/play';

const ag = (id: string) => agenteById.get(id)!;

describe('dados do Agente do dia', () => {
  it('30 agentes com id único, até a Hush', () => {
    expect(AGENTES_DIA.length).toBe(30);
    expect(agenteById.size).toBe(AGENTES_DIA.length);
    expect(agenteById.has('hush')).toBe(true);
  });

  it('a função bate com a tabela de agentes do Jogador do dia', () => {
    for (const [id, a] of Object.entries(AGENTES)) {
      const ficha = agenteById.get(id);
      expect(ficha, id).toBeDefined();
      expect(ficha!.funcao, id).toBe(a.classe);
      expect(ficha!.nome, id).toBe(a.nome);
    }
  });

  it('anos entre 2020 e 2026; só Omen, KAY/O e Vyse sem país', () => {
    for (const a of AGENTES_DIA) expect(a.ano >= 2020 && a.ano <= 2026, a.id).toBe(true);
    expect(AGENTES_DIA.filter((a) => !a.origem).map((a) => a.id).sort()).toEqual(['kayo', 'omen', 'vyse']);
  });

  it('dois agentes diferentes nunca ficam com tudo verde (o jogo sempre consegue separar)', () => {
    for (const a of AGENTES_DIA)
      for (const b of AGENTES_DIA)
        if (a.id !== b.id) expect(compararAgente(a, b).every((c) => c.cor === 'certo'), `${a.id} × ${b.id}`).toBe(false);
  });
});

describe('comparação', () => {
  it('o próprio agente é tudo verde', () => {
    const c = compararAgente(ag('jett'), ag('jett'));
    expect(c.map((x) => x.attr)).toEqual([...ATRIBUTOS_AG]);
    expect(c.every((x) => x.cor === 'certo' && x.seta === null)).toBe(true);
  });

  it('origem: mesmo país verde, mesmo continente amarelo; Escócia é Reino Unido; Turquia é Europa e Ásia', () => {
    const origem = (a: string, b: string) => compararAgente(ag(a), ag(b)).find((x) => x.attr === 'origem')!.cor;
    expect(origem('sage', 'iso')).toBe('certo');
    expect(origem('clove', 'phoenix')).toBe('certo');
    expect(origem('jett', 'yoru')).toBe('parcial');
    expect(origem('fade', 'killjoy')).toBe('parcial');
    expect(origem('fade', 'jett')).toBe('parcial');
    expect(origem('raze', 'jett')).toBe('errado');
    expect(origem('omen', 'kayo')).toBe('certo');
    expect(origem('omen', 'jett')).toBe('errado');
  });

  it('ano: seta para o secreto e amarelo com 1 ano de diferença', () => {
    const ano = (palpite: string, secreto: string) => compararAgente(ag(palpite), ag(secreto)).find((x) => x.attr === 'ano')!;
    expect(ano('jett', 'hush')).toEqual({ attr: 'ano', cor: 'errado', seta: 'cima' });
    expect(ano('yoru', 'jett')).toEqual({ attr: 'ano', cor: 'parcial', seta: 'baixo' });
  });
});

describe('agente secreto do dia', () => {
  it('ninguém se repete antes de todos os 30 saírem', () => {
    const ids = Array.from({ length: AGENTES_DIA.length }, (_, i) => agenteDoDia(addDays('2026-12-01', i), AGENTES_DIA).id);
    expect(new Set(ids).size).toBe(AGENTES_DIA.length);
  });
});

describe('servidor: estado da partida', () => {
  const secreto = ag('reyna');

  it('não revela o secreto antes do fim', () => {
    const v = agenteState(secreto, ['jett', 'sage']);
    expect(v.ok && v.view.done).toBe(false);
    expect(v.ok && v.view.secret).toBeUndefined();
    expect(v.ok && v.view.rows.map((r) => r.agente.id)).toEqual(['jett', 'sage']);
  });

  it('acertou: acaba e mostra o secreto', () => {
    const v = agenteState(secreto, ['jett', 'reyna']);
    expect(v.ok && v.view.won && v.view.done && v.view.secret?.id).toBe('reyna');
  });

  it(`gastou os ${MAX_PALPITES_AG} palpites: acaba como derrota`, () => {
    const v = agenteState(secreto, ['jett', 'sage', 'omen', 'raze', 'sova', 'viper']);
    expect(v.ok && !v.view.won && v.view.done && v.view.secret?.id).toBe('reyna');
  });

  it('recusa palpite repetido, desconhecido, depois do acerto ou além do limite', () => {
    expect(agenteState(secreto, ['jett', 'jett']).ok).toBe(false);
    expect(agenteState(secreto, ['tenz']).ok).toBe(false);
    expect(agenteState(secreto, ['reyna', 'jett']).ok).toBe(false);
    expect(agenteState(secreto, ['jett', 'sage', 'omen', 'raze', 'sova', 'viper', 'yoru']).ok).toBe(false);
  });
});

describe('busca e compartilhar', () => {
  it('acha por apelido e ignora caixa e barra', () => {
    expect(jogadorExato('kj', AGENTES_DIA)?.id).toBe('killjoy');
    expect(jogadorExato('kayo', AGENTES_DIA)?.id).toBe('kayo');
    expect(buscarJogadores('ki', AGENTES_DIA).map((a) => a.id)).toContain('killjoy');
  });

  it('o card não mostra o nome do agente', () => {
    const t = shareAgenteText({ mode: 'diaria', key: '2026-12-17', won: true, guesses: 3, max: MAX_PALPITES_AG, grid: '⬛🟨⬛⬛🟩\n🟩🟩🟩🟩🟩' });
    expect(t).toContain('Agente do dia #');
    expect(t).toContain(`3/${MAX_PALPITES_AG}`);
    expect(t).toContain('#/agente');
    expect(t.toLowerCase()).not.toContain('reyna');
  });
});
