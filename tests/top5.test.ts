import { describe, expect, it } from 'vitest';
import { METRICAS } from '../src/data/top5';
import { top5ById, top5Rounds } from '../server/data/top5';
import { addDays, LAUNCH_DATE } from '../src/game/daily';
import { shareTop5Text } from '../src/game/share';
import { emptyJogador, emptyStore, loadStore } from '../src/game/storage';
import {
  MAX_TENTATIVAS,
  TAMANHO,
  avaliarOrdem,
  codificar,
  decodificar,
  gradeTop5,
  ordemCerta,
  ordemInicial,
  posicoesTravadas,
  top5Aleatorio,
  top5DoDia,
  trocar,
  vizinhoLivre,
} from '../src/game/top5';

describe('dados do Top 5', () => {
  it('tem pelo menos 60 rodadas com ids únicos', () => {
    expect(top5Rounds.length).toBeGreaterThanOrEqual(60);
    expect(top5ById.size).toBe(top5Rounds.length);
    for (const r of top5Rounds) expect(r.id, r.id).toMatch(/^[a-z0-9-]+$/);
  });

  it('cada rodada tem 5 itens em ordem estritamente decrescente, sem repetir jogador', () => {
    for (const r of top5Rounds) {
      expect(METRICAS[r.metrica], `métrica de ${r.id}`).toBeDefined();
      expect(r.evento.length, r.id).toBeGreaterThan(3);
      expect(r.itens.length, r.id).toBe(TAMANHO);
      const nomes = new Set<string>();
      r.itens.forEach(([nome, time, valor], i) => {
        expect(nome.trim().length, `${r.id} nome`).toBeGreaterThan(0);
        expect(time.trim().length, `${r.id} time`).toBeGreaterThan(0);
        expect(Number.isFinite(valor) && valor > 0, `${r.id} valor`).toBe(true);
        expect(nomes.has(nome), `${r.id}: ${nome} repetido`).toBe(false);
        nomes.add(nome);
        if (i > 0) expect(valor, `${r.id}: empate ou fora de ordem em ${nome}`).toBeLessThan(r.itens[i - 1][2]);
      });
    }
  });

  it('valores formatados também são todos diferentes (o que o jogador vê no fim)', () => {
    for (const r of top5Rounds) {
      const vistos = new Set(r.itens.map(([, , v]) => METRICAS[r.metrica].formata(v)));
      expect(vistos.size, r.id).toBe(TAMANHO);
    }
  });

  it('valores dentro de faixas plausíveis por métrica', () => {
    const faixa: Record<string, [number, number]> = {
      acs: [150, 350],
      rating: [0.9, 1.8],
      kd: [0.9, 2.2],
      adr: [100, 220],
      k: [50, 1500],
      a: [20, 900],
      fk: [10, 300],
    };
    for (const r of top5Rounds)
      for (const [nome, , v] of r.itens) {
        expect(v, `${r.id} ${nome}`).toBeGreaterThanOrEqual(faixa[r.metrica][0]);
        expect(v, `${r.id} ${nome}`).toBeLessThanOrEqual(faixa[r.metrica][1]);
      }
  });
});

describe('regras do Top 5', () => {
  it('avalia verde / amarelo / cinza por distância da posição certa', () => {
    expect(avaliarOrdem([0, 1, 2, 3, 4])).toEqual(['certo', 'certo', 'certo', 'certo', 'certo']);
    expect(avaliarOrdem([1, 0, 2, 4, 3])).toEqual(['parcial', 'parcial', 'certo', 'parcial', 'parcial']);
    expect(avaliarOrdem([4, 1, 0, 3, 2])).toEqual(['errado', 'certo', 'errado', 'certo', 'errado']);
    expect(ordemCerta([0, 1, 2, 3, 4])).toBe(true);
    expect(ordemCerta([0, 1, 2, 4, 3])).toBe(false);
  });

  it('codifica e decodifica ordens, recusando lixo', () => {
    expect(decodificar(codificar([3, 0, 1, 4, 2]))).toEqual([3, 0, 1, 4, 2]);
    for (const ruim of ['', '0123', '012345', '00123', '01239', 'abcde']) expect(decodificar(ruim), ruim).toBeNull();
  });

  it('ordem inicial é determinística, é uma permutação e nunca começa com verde', () => {
    for (const r of top5Rounds) {
      const o = ordemInicial(r.id, '2026-12-05');
      expect(o).toEqual(ordemInicial(r.id, '2026-12-05'));
      expect([...o].sort()).toEqual([0, 1, 2, 3, 4]);
      expect(avaliarOrdem(o)).not.toContain('certo');
    }
  });

  it('troca, travas e vizinho livre', () => {
    expect(trocar([4, 1, 0, 3, 2], 0, 2)).toEqual([0, 1, 4, 3, 2]);
    const travadas = posicoesTravadas([[4, 1, 0, 3, 2]]);
    expect([...travadas].sort()).toEqual([1, 3]);
    expect(vizinhoLivre(0, 1, travadas)).toBe(2);
    expect(vizinhoLivre(2, -1, travadas)).toBe(0);
    expect(vizinhoLivre(4, 1, travadas)).toBeNull();
    expect(vizinhoLivre(0, -1, travadas)).toBeNull();
    expect(vizinhoLivre(4, -1, travadas)).toBe(2);
  });

  it('são 3 tentativas', () => expect(MAX_TENTATIVAS).toBe(3));

  it('sempre dá para resolver em 4 tentativas seguindo as pistas', () => {
    // Estratégia simples: a cada tentativa, joga a primeira permutação ainda compatível com todas as pistas.
    const perms: number[][] = [];
    const gera = (pre: number[], resto: number[]) =>
      resto.length ? resto.forEach((x, i) => gera([...pre, x], [...resto.slice(0, i), ...resto.slice(i + 1)])) : perms.push(pre);
    gera([], [0, 1, 2, 3, 4]);
    // A resposta é sempre a identidade; o que varia é a ordem inicial (qualquer desarranjo).
    const iniciais = perms.filter((p) => p.every((v, i) => v !== i));
    let pior = 0;
    for (const ini of iniciais) {
      // Candidatos = arrumações dos mesmos itens; "pista" de um chute g se a verdade fosse a arrumação c.
      const pista = (g: number[], c: number[]) => g.map((item, pos) => Math.min(2, Math.abs(c.indexOf(item) - pos))).join('');
      const certa = [0, 1, 2, 3, 4];
      let cands = perms;
      let chute = ini;
      let n = 0;
      for (;;) {
        n++;
        if (chute.every((v, i) => v === i)) break;
        const p = pista(chute, certa);
        cands = cands.filter((c) => pista(chute, c) === p);
        chute = cands[0];
      }
      pior = Math.max(pior, n);
    }
    expect(pior).toBeLessThanOrEqual(4);
  });
});

describe('Top 5 do dia, compartilhamento e armazenamento', () => {
  it('é determinístico e não repete dentro de um ciclo', () => {
    expect(top5DoDia('2026-12-05', top5Rounds)).toBe(top5DoDia('2026-12-05', [...top5Rounds].reverse()));
    const vistos = new Set<string>();
    for (let i = 0; i < top5Rounds.length; i++) vistos.add(top5DoDia(addDays(LAUNCH_DATE, i), top5Rounds).id);
    expect(vistos.size).toBe(top5Rounds.length);
  });

  it('modo livre evita repetir a rodada anterior', () => {
    const a = top5Rounds[0];
    for (let i = 0; i < 30; i++) expect(top5Aleatorio(top5Rounds, a.id).id).not.toBe(a.id);
  });

  it('card sem spoiler', () => {
    const grid = gradeTop5([
      [1, 0, 2, 4, 3],
      [0, 1, 2, 3, 4],
    ]);
    expect(grid).toBe('🟨🟨🟩🟨🟨\n🟩🟩🟩🟩🟩');
    const txt = shareTop5Text({ mode: 'diaria', key: '2026-12-05', won: true, guesses: 2, max: MAX_TENTATIVAS, grid });
    expect(txt).toContain('Top 5 #5 · 05/12/2026');
    expect(txt).toContain(`🏆 2/${MAX_TENTATIVAS}`);
    expect(txt).toContain('#/top5');
    expect(shareTop5Text({ mode: 'livre', key: 'x', won: false, guesses: 4, max: 4, grid })).toContain('🏆 X/4');
  });

  it('store antigo (sem top5) carrega com estado vazio', () => {
    const antigo = JSON.stringify({ ...emptyStore(), top5: undefined });
    expect(loadStore({ getItem: () => antigo }).top5).toEqual(emptyJogador());
  });
});

describe('aviso das tentativas', () => {
  it('avisa que são 3 antes da 1ª e marca a última', async () => {
    const { avisoTentativasHtml } = await import('../src/ui/top5');
    expect(avisoTentativasHtml(0)).toContain('3 tentativas');
    expect(avisoTentativasHtml(1)).not.toContain('Última tentativa!');
    expect(avisoTentativasHtml(2)).toContain('Última tentativa!');
  });
});
