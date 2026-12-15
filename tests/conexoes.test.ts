import { describe, expect, it } from 'vitest';
import { cxFontes, tituloDoGrupo } from '../server/data/conexoes';
import { conexoesState } from '../server/src/core/play';
import { GRUPOS, LETRAS_CX, MAX_ERROS, PECAS, POR_GRUPO, gerarQuadro, gradeCX, jogarCX, lerPalpiteCX, montarGrupos, type CXQuadro } from '../src/game/conexoes';
import { normalize } from '../src/game/match';
import { shareCXText } from '../src/game/share';

const fontePorId = new Map(cxFontes.map((f) => [f.id, f]));
/** As letras das 4 peças do grupo g. */
const letrasDe = (q: CXQuadro, g: number) => [...LETRAS_CX].filter((_, i) => q.pecas[i][0] === g).join('');

describe('grupos do Conexões', () => {
  it('todo grupo vem de uma pergunta que existe, com título e pelo menos 4 respostas', () => {
    expect(cxFontes.length).toBeGreaterThanOrEqual(150);
    expect(fontePorId.size).toBe(cxFontes.length);
    for (const f of cxFontes) {
      expect(f.titulo.length, f.id).toBeGreaterThan(3);
      expect(f.titulo, f.id).not.toMatch(/^Cite/i);
      expect(f.itens.length, f.id).toBeGreaterThanOrEqual(POR_GRUPO);
    }
  });

  it('o título sai do enunciado da Trivia', () => {
    expect(tituloDoGrupo('Cite um agente Sentinela')).toBe('Agente Sentinela');
    expect(tituloDoGrupo('Cite uma habilidade da Jett')).toBe('Habilidade da Jett');
    expect(tituloDoGrupo('Cite um jogador turco que já disputou um Masters (Masters até 2025, Champions até 2026)')).toBe('Jogador turco que já disputou um Masters');
  });
});

describe('quadro do Conexões', () => {
  it('em 800 sementes: 4 grupos de 4, 16 nomes diferentes e NENHUM nome que caiba em outro grupo do quadro', () => {
    for (let n = 0; n < 800; n++) {
      const q = gerarQuadro(cxFontes, `semente-${n}`);
      expect(q.grupos).toHaveLength(GRUPOS);
      expect(new Set(q.grupos.map((g) => g.id)).size).toBe(GRUPOS);
      const nomes = q.grupos.flatMap((g) => g.itens);
      expect(nomes).toHaveLength(PECAS);
      expect(new Set(nomes.map(normalize)).size).toBe(PECAS);
      for (const [gi, g] of q.grupos.entries()) {
        expect(g.itens).toHaveLength(POR_GRUPO);
        const propria = new Set(fontePorId.get(g.id)!.itens.map(normalize));
        for (const nome of g.itens) {
          expect(propria.has(normalize(nome)), `${nome} é de ${g.id}`).toBe(true);
          for (const [oi, o] of q.grupos.entries()) {
            if (oi === gi) continue;
            const outra = fontePorId.get(o.id)!.itens.map(normalize);
            expect(outra.includes(normalize(nome)), `semente ${n}: "${nome}" (${g.id}) também caberia em ${o.id}`).toBe(false);
          }
        }
      }
      // Cada peça aparece uma vez.
      expect(new Set(q.pecas.map(([g, i]) => `${g}.${i}`)).size).toBe(PECAS);
    }
  });

  it('mesma semente, mesmo quadro; sementes diferentes, quadros diferentes', () => {
    expect(gerarQuadro(cxFontes, '2026-12-15')).toEqual(gerarQuadro(cxFontes, '2026-12-15'));
    const ids = new Set(Array.from({ length: 30 }, (_, n) => gerarQuadro(cxFontes, `d${n}`).grupos.map((g) => g.id).join()));
    expect(ids.size).toBeGreaterThan(25);
  });

  it('recusa fontes sem 4 itens exclusivos', () => {
    const f = (id: string, itens: string[]) => ({ id, titulo: id, familia: 'x', itens });
    expect(montarGrupos([f('a', ['1', '2', '3', '4']), f('b', ['4', '5', '6', '7'])], 1)).toBeNull();
    const ok = montarGrupos([f('a', ['1', '2', '3', '4', '9']), f('b', ['4', '5', '6', '7', '8'])], 1)!;
    expect(ok[0].itens.sort()).toEqual(['1', '2', '3', '9']);
    expect(ok[1].itens.sort()).toEqual(['5', '6', '7', '8']);
  });
});

describe('partida do Conexões', () => {
  const q = gerarQuadro(cxFontes, 'partida');
  const certos = [0, 1, 2, 3].map((g) => letrasDe(q, g));
  /** Um palpite errado com 3 do grupo `a` e 1 do grupo `b`. */
  const quase = (a: number, b: number) => lerPalpiteCX(certos[a].slice(0, 3) + certos[b][0])!;

  it('lê só palpites de 4 letras diferentes', () => {
    expect(lerPalpiteCX('dcba')).toBe('abcd');
    for (const ruim of ['abc', 'aabc', 'abcq', 'abcde', 7, null]) expect(lerPalpiteCX(ruim)).toBeNull();
  });

  it('acertar os 4 grupos vence; erros contam e "quase" é 3 de 4', () => {
    const r = jogarCX(q, [quase(0, 1), certos[2], certos[0], certos[1], certos[3]]);
    expect(typeof r).toBe('object');
    if (typeof r === 'string') return;
    expect(r.won && r.done).toBe(true);
    expect(r.erros).toBe(1);
    expect(r.jogadas[0]).toMatchObject({ grupo: null, quase: true });
    expect(r.resolvidos).toEqual([2, 0, 1, 3]);
  });

  it('4 erros encerram; depois do fim, repetido ou com peça de grupo resolvido é recusado', () => {
    const erros = [quase(0, 1), quase(0, 2), quase(0, 3), quase(1, 0)];
    const r = jogarCX(q, erros);
    expect(typeof r !== 'string' && r.done && !r.won && r.erros === MAX_ERROS).toBe(true);
    expect(jogarCX(q, [...erros, certos[0]])).toBe('palpites depois do fim');
    expect(jogarCX(q, [erros[0], erros[0]])).toBe('palpite repetido');
    expect(jogarCX(q, [certos[0], quase(0, 1)])).toBe('peça de um grupo já resolvido');
  });

  it('o servidor não diz de que grupo é uma peça antes de o grupo sair ou de a partida acabar', () => {
    const v0 = conexoesState(q, []);
    expect(v0.ok).toBe(true);
    if (!v0.ok) return;
    expect(v0.view.pecas).toHaveLength(PECAS);
    const txt0 = JSON.stringify(v0.view);
    for (const g of q.grupos) expect(txt0).not.toContain(g.titulo);
    expect(v0.view.resto).toBeUndefined();
    expect(v0.view.cores).toBeUndefined();

    const v1 = conexoesState(q, [quase(0, 1), certos[2]]);
    if (!v1.ok) throw new Error(v1.error);
    expect(v1.view.erros).toBe(1);
    expect(v1.view.resolvidos.map((g) => g.titulo)).toEqual([q.grupos[2].titulo]);
    expect(v1.view.pecas).toHaveLength(PECAS - POR_GRUPO);
    expect(JSON.stringify(v1.view)).not.toContain(q.grupos[0].titulo);
    expect(v1.view.cores).toBeUndefined();

    const fim = conexoesState(q, [quase(0, 1), quase(0, 2), quase(0, 3), quase(1, 0)]);
    if (!fim.ok) throw new Error(fim.error);
    expect(fim.view.done && !fim.view.won).toBe(true);
    expect(fim.view.resto).toHaveLength(GRUPOS);
    expect(fim.view.cores).toHaveLength(4);
    expect(conexoesState(q, ['abcz']).ok).toBe(false);
    expect(conexoesState(q, 'x').ok).toBe(false);
  });

  it('card de compartilhar: só as cores', () => {
    expect(gradeCX([[0, 0, 0, 1], [2, 2, 2, 2]])).toBe('🟨🟨🟨🟩\n🟦🟦🟦🟦');
    const t = shareCXText({ mode: 'diaria', key: '2026-12-15', won: true, erros: 1, max: 4, grid: '🟨🟨🟨🟩' });
    expect(t).toContain('Conexões #');
    expect(t).toContain('1 erro');
    for (const g of q.grupos) expect(t).not.toContain(g.titulo);
  });
});
