import { describe, expect, it } from 'vitest';
import { prenderRecorte, recorteCentral } from '../src/ui/foto-recorte';

/** Recorte quadrado da foto enviada (a parte de conta: o desenho em si é do navegador). */
describe('recorte da foto de perfil', () => {
  it('começa no meio, com o maior quadrado que cabe', () => {
    expect(recorteCentral(800, 600, 1)).toEqual({ x: 100, y: 0, lado: 600 });
    expect(recorteCentral(600, 800, 1)).toEqual({ x: 0, y: 100, lado: 600 });
    expect(recorteCentral(800, 600, 2)).toEqual({ x: 250, y: 150, lado: 300 });
  });

  it('o zoom menor que 1 não passa do tamanho da imagem', () => {
    expect(recorteCentral(400, 400, 0.5).lado).toBe(400);
  });

  it('não deixa o quadrado sair da imagem', () => {
    expect(prenderRecorte({ x: -50, y: -10, lado: 300 }, 800, 600)).toEqual({ x: 0, y: 0, lado: 300 });
    expect(prenderRecorte({ x: 700, y: 500, lado: 300 }, 800, 600)).toEqual({ x: 500, y: 300, lado: 300 });
    expect(prenderRecorte({ x: 0, y: 0, lado: 900 }, 800, 600)).toEqual({ x: 0, y: 0, lado: 600 });
  });
});
