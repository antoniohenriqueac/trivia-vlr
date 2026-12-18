import { describe, expect, it } from 'vitest';
import { AGENTES_DIA, agenteById } from '../src/data/agentes-dia';
import { MAX_PALPITES_FRASE, SITUACOES, fraseDoDia, opcoesBonusFrase, type Situacao } from '../src/game/frase';
import { addDays } from '../src/game/daily';
import { shareFraseText } from '../src/game/share';
import { frases, fraseById } from '../server/data/frases-dia';
import { fraseState } from '../server/src/core/play';
import { fraseScore } from '../server/src/core/puzzles';

describe('dados da Frase do dia', () => {
  it('mais de 200 falas, ids únicos, de quase todos os agentes (a Hush ainda não tem falas na wiki)', () => {
    expect(frases.length).toBeGreaterThan(200);
    expect(fraseById.size).toBe(frases.length);
    const agentes = new Set(frases.map((f) => f.agente));
    expect(AGENTES_DIA.filter((a) => !agentes.has(a.id)).map((a) => a.id)).toEqual(['hush']);
  });

  it('cada fala tem original, tradução e uma situação conhecida; nenhuma repete', () => {
    for (const f of frases) {
      expect(agenteById.has(f.agente), f.id).toBe(true);
      expect(f.en.length > 10 && f.pt.length > 10, f.id).toBe(true);
      expect(Object.keys(SITUACOES), f.id).toContain(f.situacao);
    }
    expect(new Set(frases.map((f) => f.en)).size).toBe(frases.length);
  });

  it('nenhuma fala diz o nome do próprio agente (no original ou na tradução)', () => {
    for (const f of frases) {
      const nome = agenteById.get(f.agente)!.nome.replace(/[/]/g, '\\/');
      const re = new RegExp(`(^|[^\\p{L}])${nome}($|[^\\p{L}])`, 'iu');
      for (const t of [f.en, f.pt]) expect(re.test(t), `${f.id}: ${t}`).toBe(false);
    }
  });
});

describe('bônus', () => {
  it('4 opções diferentes, uma delas a certa, sempre as mesmas para a mesma fala', () => {
    for (const f of frases) {
      const o = opcoesBonusFrase(f);
      expect(o.length).toBe(4);
      expect(new Set(o).size).toBe(4);
      expect(o).toContain(f.situacao);
      expect(opcoesBonusFrase(f)).toEqual(o);
    }
  });

  it('a certa não fica sempre na mesma posição', () => {
    const pos = new Set(frases.map((f) => opcoesBonusFrase(f).indexOf(f.situacao)));
    expect(pos.size).toBe(4);
  });
});

describe('frase secreta do dia', () => {
  it('nenhuma se repete antes de todas saírem', () => {
    const ids = Array.from({ length: 60 }, (_, i) => fraseDoDia(addDays('2026-12-01', i), frases).id);
    expect(new Set(ids).size).toBe(60);
  });
});

describe('servidor: estado da partida', () => {
  const f = frases.find((x) => x.agente === 'jett')!;
  const errados = ['sage', 'omen', 'viper', 'raze', 'sova', 'reyna', 'yoru'].filter((x) => x !== f.agente);

  it('mostra a fala desde o começo, mas não o agente nem a situação', () => {
    const v = fraseState(f, [], undefined);
    expect(v.ok && v.view.en).toBe(f.en);
    expect(v.ok && v.view.pt).toBe(f.pt);
    expect(v.ok && (v.view.secret || v.view.funcao || v.view.genero || v.view.bonus)).toBeFalsy();
  });

  it('pistas: função com 2 erros, gênero com 4', () => {
    const d2 = fraseState(f, errados.slice(0, 2), undefined);
    expect(d2.ok && d2.view.funcao).toBe('duelista');
    expect(d2.ok && d2.view.genero).toBeUndefined();
    const d4 = fraseState(f, errados.slice(0, 4), undefined);
    expect(d4.ok && d4.view.genero).toBe('feminino');
  });

  it('acertou: abre o bônus sem dizer a situação; respondeu, acaba', () => {
    const v = fraseState(f, ['sage', 'jett'], undefined);
    expect(v.ok && v.view.won && !v.view.fim && v.view.bonus?.opcoes.length).toBe(4);
    expect(v.ok && v.view.secret).toBeUndefined();
    const certa = fraseState(f, ['sage', 'jett'], f.situacao);
    expect(certa.ok && certa.view.fim && certa.view.bonus?.certo && certa.view.secret?.situacao).toBe(f.situacao);
    const outra = opcoesBonusFrase(f).find((x) => x !== f.situacao)!;
    const errada = fraseState(f, ['sage', 'jett'], outra);
    expect(errada.ok && errada.view.fim && errada.view.bonus?.certo).toBe(false);
  });

  it(`gastou os ${MAX_PALPITES_FRASE} palpites: acaba como derrota, com a resposta`, () => {
    const v = fraseState(f, errados.slice(0, 6), undefined);
    expect(v.ok && !v.view.won && v.view.fim && v.view.secret?.agente).toBe('jett');
  });

  it('recusa palpite repetido, desconhecido, depois do acerto, bônus sem acerto ou fora das opções', () => {
    expect(fraseState(f, ['sage', 'sage'], undefined).ok).toBe(false);
    expect(fraseState(f, ['tenz'], undefined).ok).toBe(false);
    expect(fraseState(f, ['jett', 'sage'], undefined).ok).toBe(false);
    expect(fraseState(f, ['sage'], 'inicio').ok).toBe(false);
    const fora = (Object.keys(SITUACOES) as Situacao[]).find((x) => !opcoesBonusFrase(f).includes(x))!;
    expect(fraseState(f, ['jett'], fora).ok).toBe(false);
  });
});

describe('ranking e compartilhar', () => {
  it('mesma conta da Habilidade do dia: 850 − 150 por palpite a mais, +150 pelo bônus', () => {
    expect(fraseScore(true, 1, true)).toBe(1000);
    expect(fraseScore(true, 1, false)).toBe(850);
    expect(fraseScore(true, 6, false)).toBe(100);
    expect(fraseScore(false, 6, false)).toBe(0);
  });

  it('o card não mostra a fala nem o agente', () => {
    const f = frases[0];
    const t = shareFraseText({ mode: 'diaria', key: '2026-12-20', won: true, guesses: 2, max: MAX_PALPITES_FRASE, bonus: true, grid: '🟥🟩 ⭐' });
    expect(t).toContain('Frase do dia #');
    expect(t).toContain('#/frase');
    expect(t).not.toContain(f.en);
    expect(t.toLowerCase()).not.toContain(agenteById.get(f.agente)!.nome.toLowerCase());
  });
});
