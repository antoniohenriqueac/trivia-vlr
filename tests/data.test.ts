import { describe, expect, it } from 'vitest';
import { serverCategories as categories, serverPrompts as allPrompts } from '../server/src/catalog';
import { answerKeys, matchAnswer } from '../src/game/match';

/**
 * Validação do conteúdo. Rode `npm run validate` depois de editar os JSON.
 */
describe('dados das categorias', () => {
  it('tem categorias e prompts', () => {
    expect(categories.length).toBeGreaterThan(0);
    expect(allPrompts.length).toBeGreaterThan(0);
  });

  it('IDs de prompt são únicos e prefixados pela categoria', () => {
    const seen = new Set<string>();
    for (const c of categories) {
      expect(c.id, 'categoria sem id').toBeTruthy();
      expect(c.name, `${c.id}: sem nome`).toBeTruthy();
      expect(c.emoji, `${c.id}: sem emoji`).toBeTruthy();
      for (const p of c.prompts) {
        expect(seen.has(p.id), `ID duplicado: ${p.id}`).toBe(false);
        seen.add(p.id);
        expect(p.id.startsWith(`${c.id}-`), `${p.id} deveria começar com "${c.id}-"`).toBe(true);
      }
    }
  });

  for (const p of allPrompts) {
    describe(p.id, () => {
      it('campos obrigatórios e raridade estimada', () => {
        expect(p.question.trim().length).toBeGreaterThan(5);
        expect(p.hint.trim().length).toBeGreaterThan(3);
        expect(p.rarity_estimated).toBe(true);
        expect(p.answers.length, 'mínimo de 4 respostas').toBeGreaterThanOrEqual(4);
      });

      it('raridades entre 0 e 100 com soma plausível', () => {
        let sum = 0;
        for (const a of p.answers) {
          expect(a.rarity, `${a.id}`).toBeGreaterThan(0);
          expect(a.rarity, `${a.id}`).toBeLessThanOrEqual(100);
          sum += a.rarity;
        }
        expect(sum, 'soma das raridades').toBeGreaterThanOrEqual(60);
        expect(sum, 'soma das raridades').toBeLessThanOrEqual(140);
      });

      it('as respostas não têm todas a mesma raridade', () => {
        // Lista "chapada" (todo mundo 14%) tira a graça da pontuação por raridade: tem que ranquear.
        expect(new Set(p.answers.map((x) => x.rarity)).size).toBeGreaterThan(1);
      });

      it('respostas e aliases não colidem entre si', () => {
        const ids = new Set<string>();
        const owner = new Map<string, string>();
        for (const a of p.answers) {
          expect(ids.has(a.id), `id de resposta duplicado: ${a.id}`).toBe(false);
          ids.add(a.id);
          for (const k of answerKeys(a)) {
            const prev = owner.get(k);
            expect(prev === undefined || prev === a.id, `"${k}" pertence a ${prev} e ${a.id}`).toBe(true);
            owner.set(k, a.id);
          }
        }
      });

      it('cada nome/alias casa com a própria resposta', () => {
        for (const a of p.answers) {
          for (const form of [a.name, ...(a.aliases ?? [])]) {
            const r = matchAnswer(form, p.answers);
            expect(r.kind === 'match' && r.answer.id, `"${form}"`).toBe(a.id);
          }
        }
      });
    });
  }
});
