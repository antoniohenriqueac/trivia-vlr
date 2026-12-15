import { describe, expect, it } from 'vitest';
import { playerById } from '../server/data/players';
import { trajById, trajJogadores } from '../server/data/trajetoria';
import { trajetoriaState } from '../server/src/core/play';
import { normalize } from '../src/game/match';
import { shareTrajText } from '../src/game/share';
import { EXTRAS_TRAJ, MAX_PALPITES_TRAJ, extrasVisiveis, gradeTraj, passagensVisiveis, periodo, trajetoriaDoDia } from '../src/game/trajetoria';

describe('dados da Trajetória', () => {
  it('jogadores com id único, todos também no Jogador do dia', () => {
    expect(trajJogadores.length).toBeGreaterThanOrEqual(120);
    expect(trajById.size).toBe(trajJogadores.length);
    for (const j of trajJogadores) {
      expect(playerById.has(j.id), j.id).toBe(true);
      expect(playerById.get(j.id)!.nome, j.id).toBe(j.nome);
    }
  });

  it('cada carreira tem 3 times ou mais, em ordem de tempo, sem o mesmo time duas vezes seguidas', () => {
    for (const j of trajJogadores) {
      expect(j.times.length, j.id).toBeGreaterThanOrEqual(3);
      j.times.forEach((p, i) => {
        expect(p.time.trim(), j.id).toBe(p.time);
        expect(p.time.length, j.id).toBeGreaterThan(0);
        expect(p.de >= 2020 && p.ate <= 2026 && p.de <= p.ate, `${j.id}: ${p.time}`).toBe(true);
        if (i > 0) {
          expect(j.times[i - 1].ate <= p.de, `${j.id}: ${p.time} começa antes de acabar o anterior`).toBe(true);
          expect(normalize(j.times[i - 1].time), `${j.id}: ${p.time} repetido`).not.toBe(normalize(p.time));
        }
        // Só o último time pode ser o atual.
        if (p.atual) expect(i, j.id).toBe(j.times.length - 1);
      });
    }
  });

  it('não há dois jogadores com a mesma sequência de times (a carreira inteira decide)', () => {
    const chave = (j: (typeof trajJogadores)[number]) => j.times.map((t) => normalize(t.time)).join('>');
    expect(new Set(trajJogadores.map(chave)).size).toBe(trajJogadores.length);
  });
});

describe('pistas da Trajetória', () => {
  it('um time a mais por erro; o último palpite sempre vê a carreira inteira', () => {
    expect([0, 1, 2, 3, 4, 5].map((e) => passagensVisiveis(3, e))).toEqual([1, 2, 3, 3, 3, 3]);
    expect([0, 1, 2, 3, 4, 5].map((e) => passagensVisiveis(6, e))).toEqual([1, 2, 3, 4, 5, 6]);
    expect([0, 1, 2, 3, 4, 5].map((e) => passagensVisiveis(9, e))).toEqual([4, 5, 6, 7, 8, 9]);
    for (let n = 3; n <= 14; n++) expect(passagensVisiveis(n, MAX_PALPITES_TRAJ - 1)).toBe(n);
  });

  it('país e função só depois que os times acabam', () => {
    expect([0, 1, 2, 3, 4, 5].map((e) => extrasVisiveis(3, e))).toEqual([0, 0, 0, 1, 2, 2]);
    expect([0, 1, 2, 3, 4, 5].map((e) => extrasVisiveis(5, e))).toEqual([0, 0, 0, 0, 0, 1]);
    expect(extrasVisiveis(9, 5)).toBe(0);
    expect(EXTRAS_TRAJ).toEqual(['pais', 'funcao']);
  });

  it('período', () => {
    expect(periodo({ time: 'X', de: 2022, ate: 2023 })).toBe('2022–2023');
    expect(periodo({ time: 'X', de: 2024, ate: 2024 })).toBe('2024');
    expect(periodo({ time: 'X', de: 2026, ate: 2026, atual: true })).toBe('2026–hoje');
  });

  it('o jogador do dia não se repete antes de todos saírem', () => {
    const ids = new Set(Array.from({ length: trajJogadores.length }, (_, n) => trajetoriaDoDia(`2026-12-${String(1).padStart(2, '0')}`, trajJogadores, `s${n}`).id));
    expect(ids.size).toBeGreaterThan(10);
  });
});

describe('estado da Trajetória (o que o servidor mostra)', () => {
  const secreto = trajJogadores.find((j) => j.times.length === 4)!;
  const outros = trajJogadores.filter((j) => j.id !== secreto.id).map((j) => j.id);

  it('começa com o primeiro time, sem o nome nem os times seguintes', () => {
    const r = trajetoriaState(secreto, []);
    if (!r.ok) throw new Error(r.error);
    expect(r.view.total).toBe(4);
    expect(r.view.passagens).toEqual([secreto.times[0]]);
    expect(r.view.secret).toBeUndefined();
    expect(r.view.pais).toBeUndefined();
    const txt = JSON.stringify(r.view);
    expect(txt).not.toContain(`"${secreto.nome}"`);
    expect(txt).not.toContain(`"${secreto.times[3].time}"`);
  });

  it('cada erro revela o time seguinte; depois, país e função', () => {
    const v = (n: number) => {
      const r = trajetoriaState(secreto, outros.slice(0, n));
      if (!r.ok) throw new Error(r.error);
      return r.view;
    };
    expect(v(2).passagens).toHaveLength(3);
    expect(v(3).passagens).toHaveLength(4);
    expect(v(3).pais).toBeUndefined();
    expect(v(4).pais).toBe(playerById.get(secreto.id)!.pais);
    expect(v(4).funcao).toBeUndefined();
    expect(v(5).funcao).toBe(playerById.get(secreto.id)!.funcao);
    expect(v(5).done).toBe(false);
    const fim = v(6);
    expect(fim.done && !fim.won).toBe(true);
    expect(fim.secret?.nome).toBe(secreto.nome);
  });

  it('acertar encerra e revela tudo; palpites inválidos são recusados', () => {
    const r = trajetoriaState(secreto, [outros[0], secreto.id]);
    if (!r.ok) throw new Error(r.error);
    expect(r.view.won && r.view.done).toBe(true);
    expect(r.view.passagens).toEqual(secreto.times);
    expect(trajetoriaState(secreto, [secreto.id, outros[0]]).ok).toBe(false);
    expect(trajetoriaState(secreto, [outros[0], outros[0]]).ok).toBe(false);
    expect(trajetoriaState(secreto, ['ninguem']).ok).toBe(false);
    expect(trajetoriaState(secreto, outros.slice(0, 7)).ok).toBe(false);
  });

  it('card de compartilhar: sem nome nem times', () => {
    expect(gradeTraj(3, true)).toBe('🟥🟥🟩');
    expect(gradeTraj(6, false)).toBe('🟥🟥🟥🟥🟥🟥');
    const t = shareTrajText({ mode: 'diaria', key: '2026-12-15', won: true, guesses: 3, max: 6, grid: gradeTraj(3, true) });
    expect(t).toContain('Trajetória #');
    expect(t).toContain('3/6');
    expect(t).not.toContain(secreto.nome);
  });
});
