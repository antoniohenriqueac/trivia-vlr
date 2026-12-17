import { describe, expect, it } from 'vitest';
import { ARMAS_DIA, armaById } from '../src/data/armas-dia';
import { ATRIBUTOS_ARMA, MAX_PALPITES_ARMA, armaDoDia, compararArma } from '../src/game/arma';
import { addDays } from '../src/game/daily';
import { buscarJogadores, jogadorExato } from '../src/game/jogador';
import { shareArmaText } from '../src/game/share';
import { armaState } from '../server/src/core/play';
import { armaScore } from '../server/src/core/puzzles';

const arma = (id: string) => armaById.get(id)!;

describe('dados da Arma do dia', () => {
  it('20 armas com id único, sem a faca', () => {
    expect(ARMAS_DIA.length).toBe(20);
    expect(armaById.size).toBe(ARMAS_DIA.length);
    expect(armaById.has('vandal') && armaById.has('phantom') && armaById.has('operator')).toBe(true);
    expect(ARMAS_DIA.some((a) => /faca|melee|knife/i.test(a.nome))).toBe(false);
  });

  it('números com sentido: só a Classic é grátis; tudo positivo', () => {
    expect(ARMAS_DIA.filter((a) => a.preco === 0).map((a) => a.id)).toEqual(['classic']);
    for (const a of ARMAS_DIA) {
      expect(a.preco >= 0 && a.preco <= 5000, a.id).toBe(true);
      expect(a.danoCabeca > 0 && a.cadencia > 0 && a.pente > 0, a.id).toBe(true);
    }
  });

  it('duas armas diferentes nunca ficam com tudo verde (o jogo sempre consegue separar)', () => {
    for (const a of ARMAS_DIA)
      for (const b of ARMAS_DIA)
        if (a.id !== b.id) expect(compararArma(a, b).every((c) => c.cor === 'certo'), `${a.id} × ${b.id}`).toBe(false);
  });
});

describe('comparação', () => {
  it('um atributo por coluna, na ordem', () => {
    expect(compararArma(arma('vandal'), arma('phantom')).map((c) => c.attr)).toEqual([...ATRIBUTOS_ARMA]);
  });

  it('a própria arma: tudo verde, sem seta', () => {
    expect(compararArma(arma('vandal'), arma('vandal')).every((c) => c.cor === 'certo' && c.seta === null)).toBe(true);
  });

  it('Vandal × Phantom: mesmo tipo, preço e disparo; dano perto; cadência e pente com seta', () => {
    const c = Object.fromEntries(compararArma(arma('vandal'), arma('phantom')).map((x) => [x.attr, x]));
    expect(c.tipo.cor).toBe('certo');
    expect(c.preco).toEqual({ attr: 'preco', cor: 'certo', seta: null });
    expect(c.danoCabeca).toEqual({ attr: 'danoCabeca', cor: 'parcial', seta: 'baixo' });
    expect(c.cadencia).toEqual({ attr: 'cadencia', cor: 'parcial', seta: 'cima' });
    expect(c.pente).toEqual({ attr: 'pente', cor: 'parcial', seta: 'cima' });
    expect(c.disparo.cor).toBe('certo');
  });

  it('longe: cinza, com a seta para o lado certo', () => {
    const c = Object.fromEntries(compararArma(arma('classic'), arma('operator')).map((x) => [x.attr, x]));
    expect(c.preco).toEqual({ attr: 'preco', cor: 'errado', seta: 'cima' });
    expect(c.pente.cor).toBe('errado');
    expect(c.tipo.cor).toBe('errado');
    expect(c.disparo.cor).toBe('certo');
  });
});

describe('arma secreta do dia', () => {
  it('nenhuma se repete antes de todas as 20 saírem', () => {
    const ids = Array.from({ length: ARMAS_DIA.length }, (_, i) => armaDoDia(addDays('2026-12-01', i), ARMAS_DIA).id);
    expect(new Set(ids).size).toBe(ARMAS_DIA.length);
  });
});

describe('servidor: estado da partida', () => {
  const secreta = arma('vandal');

  it('não revela a secreta antes do fim', () => {
    const v = armaState(secreta, ['classic', 'spectre']);
    expect(v.ok && v.view.done).toBe(false);
    expect(v.ok && v.view.secret).toBeUndefined();
    expect(v.ok && v.view.rows.map((r) => r.arma.id)).toEqual(['classic', 'spectre']);
  });

  it('acertou: acaba e mostra a secreta', () => {
    const v = armaState(secreta, ['phantom', 'vandal']);
    expect(v.ok && v.view.won && v.view.done && v.view.secret?.id).toBe('vandal');
  });

  it(`gastou os ${MAX_PALPITES_ARMA} palpites: acaba como derrota`, () => {
    const v = armaState(secreta, ['classic', 'ghost', 'sheriff', 'spectre', 'judge', 'odin']);
    expect(v.ok && !v.view.won && v.view.done && v.view.secret?.id).toBe('vandal');
  });

  it('recusa palpite repetido, desconhecido, depois do acerto ou além do limite', () => {
    expect(armaState(secreta, ['ghost', 'ghost']).ok).toBe(false);
    expect(armaState(secreta, ['faca']).ok).toBe(false);
    expect(armaState(secreta, ['vandal', 'ghost']).ok).toBe(false);
    expect(armaState(secreta, ['classic', 'ghost', 'sheriff', 'spectre', 'judge', 'odin', 'ares']).ok).toBe(false);
  });
});

describe('ranking', () => {
  it('1º palpite = 1.000, −150 por palpite a mais; errou = 0', () => {
    expect(armaScore(true, 1)).toBe(1000);
    expect(armaScore(true, 6)).toBe(250);
    expect(armaScore(false, 6)).toBe(0);
  });
});

describe('busca e compartilhar', () => {
  it('acha pelo nome, sem ligar para caixa', () => {
    expect(jogadorExato('VANDAL', ARMAS_DIA)?.id).toBe('vandal');
    expect(buscarJogadores('sh', ARMAS_DIA).map((a) => a.id)).toEqual(expect.arrayContaining(['sheriff', 'shorty']));
  });

  it('o card não mostra o nome da arma', () => {
    const t = shareArmaText({ mode: 'diaria', key: '2026-12-19', won: true, guesses: 2, max: MAX_PALPITES_ARMA, grid: '🟩🟩🟨🟨🟨🟩\n🟩🟩🟩🟩🟩🟩' });
    expect(t).toContain('Arma do dia #');
    expect(t).toContain(`2/${MAX_PALPITES_ARMA}`);
    expect(t).toContain('#/arma');
    expect(t.toLowerCase()).not.toContain('vandal');
  });
});
