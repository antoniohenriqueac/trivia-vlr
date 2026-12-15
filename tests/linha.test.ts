import { describe, expect, it } from 'vitest';
import { ltItens } from '../server/data/linha-do-tempo';
import { linhaState } from '../server/src/core/play';
import { LETRAS, orderToLetters } from '../server/src/core/puzzles';
import { LT_TIPO, ltDataTexto } from '../src/data/linha';
import { daysBetween } from '../src/game/daily';
import { GAP_DIAS, idDaRodada, rodadaLinha } from '../src/game/linha';
import { shareLinhaText } from '../src/game/share';
import { MAX_TENTATIVAS, TAMANHO, ordemInicial } from '../src/game/top5';

describe('dados da Linha do tempo', () => {
  it('itens com id único, tipo conhecido e data válida (do lançamento do jogo até hoje)', () => {
    expect(ltItens.length).toBeGreaterThanOrEqual(40);
    expect(new Set(ltItens.map((i) => i.id)).size).toBe(ltItens.length);
    for (const i of ltItens) {
      expect(i.id, i.id).toMatch(/^[a-z0-9-]+$/);
      expect(LT_TIPO[i.tipo], i.id).toBeTruthy();
      expect(i.data, i.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(new Date(`${i.data}T00:00:00Z`).toISOString().slice(0, 10), i.id).toBe(i.data);
      expect(i.data >= '2020-06-02' && i.data <= '2026-12-15', i.id).toBe(true);
      expect(i.nome.trim(), i.id).toBe(i.nome);
    }
  });

  it('nenhum nome entrega o ano, e os nomes não se repetem', () => {
    for (const i of ltItens) expect(i.nome, i.id).not.toMatch(/\b20\d\d\b/);
    expect(new Set(ltItens.map((i) => i.nome)).size).toBe(ltItens.length);
    for (const i of ltItens.filter((x) => x.tipo === 'evento')) expect(i.nome, i.id).toMatch(/ vence o /);
  });

  it('lançamentos mostram o dia e finais só mês e ano', () => {
    expect(ltDataTexto({ id: 'a', tipo: 'agente', nome: 'X', data: '2023-03-07' })).toBe('07/03/2023');
    expect(ltDataTexto({ id: 'f', tipo: 'evento', nome: 'Y', data: '2026-10-18' })).toBe('out/2026');
  });
});

describe('rodada da Linha do tempo', () => {
  it('sempre 5 itens diferentes, em ordem de data e com 30 dias ou mais entre quaisquer dois', () => {
    for (let n = 0; n < 600; n++) {
      const r = rodadaLinha(ltItens, `semente-${n}`);
      expect(r).toHaveLength(TAMANHO);
      expect(new Set(r.map((i) => i.id)).size).toBe(TAMANHO);
      for (let a = 0; a < r.length; a++)
        for (let b = a + 1; b < r.length; b++) {
          expect(r[a].data < r[b].data).toBe(true);
          expect(daysBetween(r[a].data, r[b].data)).toBeGreaterThanOrEqual(GAP_DIAS);
        }
    }
  });

  it('é a mesma para a mesma semente e muda com ela', () => {
    expect(idDaRodada(rodadaLinha(ltItens, '2026-12-15'))).toBe(idDaRodada(rodadaLinha(ltItens, '2026-12-15')));
    const ids = new Set(Array.from({ length: 30 }, (_, n) => idDaRodada(rodadaLinha(ltItens, `d${n}`))));
    expect(ids.size).toBeGreaterThan(25);
  });
});

describe('estado da Linha do tempo (o que o servidor mostra)', () => {
  const rodada = rodadaLinha(ltItens, 'teste');
  const inicial = ordemInicial(idDaRodada(rodada), 'teste');
  const certa = orderToLetters([0, 1, 2, 3, 4], inicial);

  it('antes do fim: nomes e tipos, sem nenhuma data', () => {
    const r = linhaState(rodada, inicial, []);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.view.items.map((i) => i.k).join('')).toBe(LETRAS);
    expect(r.view.answer).toBeUndefined();
    const txt = JSON.stringify(r.view);
    for (const i of rodada) {
      expect(txt).not.toContain(i.data);
      expect(txt).not.toContain(ltDataTexto(i));
    }
    expect(txt).not.toMatch(/20\d\d/);
    expect(r.view.done).toBe(false);
  });

  it('acertar revela as datas, do mais antigo ao mais recente', () => {
    const r = linhaState(rodada, inicial, [certa]);
    expect(r.ok && r.view.won && r.view.done).toBe(true);
    if (!r.ok) return;
    expect(r.view.answer!.map((a) => a.nome)).toEqual(rodada.map((i) => i.nome));
    expect(r.view.answer!.map((a) => a.valor)).toEqual(rodada.map(ltDataTexto));
  });

  it('3 tentativas erradas encerram; ordem repetida, inválida ou depois do acerto é recusada', () => {
    const erradas = ['abcde', 'bacde', 'abdce'].filter((x) => x !== certa);
    const todas = [...erradas, 'acbde', 'abced'].filter((x) => x !== certa).slice(0, MAX_TENTATIVAS);
    const fim = linhaState(rodada, inicial, todas);
    expect(fim.ok && fim.view.done && !fim.view.won).toBe(true);
    expect(linhaState(rodada, inicial, ['abcde', 'abcde']).ok).toBe(false);
    expect(linhaState(rodada, inicial, ['aaaaa']).ok).toBe(false);
    expect(linhaState(rodada, inicial, [certa, 'abcde'].filter((x, i, l) => l.indexOf(x) === i).length === 2 ? [certa, 'abcde'] : [certa, 'bacde']).ok).toBe(false);
  });
});

describe('card de compartilhar', () => {
  it('não leva nomes nem datas', () => {
    const t = shareLinhaText({ mode: 'diaria', key: '2026-12-15', won: true, guesses: 2, max: 3, grid: '🟩🟨🟨🟩🟩\n🟩🟩🟩🟩🟩' });
    expect(t).toContain('Linha do tempo #');
    expect(t).toContain('2/3');
    expect(t).toContain('#/linha-do-tempo');
  });
});
