import { describe, expect, it } from 'vitest';
import { sugerirLugar, type MarcaRef } from '../src/game/detalhe-sugestao';

/** Marcações reais (fotos de Abyss): câmera, callout da wiki e os detalhes confirmados. */
const FOTOS = [
  { camera: { x: 0.2625, y: 0.2148 }, callout: { x: 0.2988, y: 0.2832 }, marcas: [{ fx: 0.5895, fy: 0.8787, x: 0.2622, y: 0.2721 }, { fx: 0.2123, fy: 0.3485, x: 0.3512, y: 0.2429 }, { fx: 0.5, fy: 0.5, x: 0.3174, y: 0.2868 }, { fx: 0.7474, fy: 0.6083, x: 0.2631, y: 0.3212 }, { fx: 0.2834, fy: 0.8541, x: 0.2931, y: 0.2238 }] },
  { camera: { x: 0.8674, y: 0.182 }, callout: { x: 0.7983, y: 0.2535 }, marcas: [{ fx: 0.2834, fy: 0.5744, x: 0.8631, y: 0.2917 }, { fx: 0.5, fy: 0.5, x: 0.8144, y: 0.2365 }, { fx: 0.5164, fy: 0.8342, x: 0.8552, y: 0.1957 }, { fx: 0.702, fy: 0.5077, x: 0.756, y: 0.1887 }, { fx: 0.4611, fy: 0.1953, x: 0.7764, y: 0.2939 }] },
  { camera: { x: 0.6052, y: 0.0241 }, callout: { x: 0.6318, y: 0.1211 }, marcas: [{ fx: 0.2577, fy: 0.6131, x: 0.6699, y: 0.0712 }, { fx: 0.5974, fy: 0.5534, x: 0.61, y: 0.1154 }, { fx: 0.4907, fy: 0.3252, x: 0.6676, y: 0.1785 }, { fx: 0.6645, fy: 0.1321, x: 0.6276, y: 0.2551 }, { fx: 0.4038, fy: 0.0829, x: 0.6914, y: 0.1774 }] },
];
const px = (a: { x: number; y: number }, b: { x: number; y: number }) => 1024 * Math.hypot(a.x - b.x, a.y - b.y);
const ang = (c: { x: number; y: number }, p: { x: number; y: number }) => Math.atan2(p.y - c.y, p.x - c.x);
const difAng = (a: number, b: number) => Math.abs(((a - b + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * (180 / Math.PI);

describe('sugestão do lugar do detalhe (beta)', () => {
  it('sem câmera, ou sem marcas e sem callout, não sugere', () => {
    expect(sugerirLugar({ camera: null, callout: { x: 0.5, y: 0.5 }, marcas: [], mira: { x: 0.5, y: 0.5 } })).toBeNull();
    expect(sugerirLugar({ camera: { x: 0.5, y: 0.5 }, callout: null, marcas: [], mira: { x: 0.5, y: 0.5 } })).toBeNull();
  });
  it('sem marcas: mira no centro cai no callout', () => {
    const f = FOTOS[0];
    const s = sugerirLugar({ camera: f.camera, callout: f.callout, marcas: [], mira: { x: 0.5, y: 0.5 } })!;
    expect(s.base).toBe('callout');
    expect(px(s.p, f.callout)).toBeLessThan(2);
  });
  it('com as outras marcas da foto, acerta a direção de cada detalhe escondido', () => {
    const erros: number[] = [];
    for (const f of FOTOS)
      f.marcas.forEach((m: MarcaRef, i) => {
        const s = sugerirLugar({ camera: f.camera, callout: f.callout, marcas: f.marcas.filter((_, j) => j !== i), mira: { x: m.fx, y: m.fy } })!;
        expect(s.base).toBe('marcas');
        erros.push(difAng(ang(f.camera, s.p), ang(f.camera, m)));
      });
    erros.sort((a, b) => a - b);
    expect(erros[erros.length >> 1]).toBeLessThan(12);
  });
  it('não passa da parede', () => {
    const f = FOTOS[0];
    const livre = sugerirLugar({ camera: f.camera, callout: f.callout, marcas: f.marcas, mira: { x: 0.5, y: 0.22 } })!;
    const preso = sugerirLugar({ camera: f.camera, callout: f.callout, marcas: f.marcas, mira: { x: 0.5, y: 0.22 }, chao: (x, y) => Math.hypot(x - f.camera.x * 1024, y - f.camera.y * 1024) < 40 })!;
    expect(px(livre.p, f.camera)).toBeGreaterThan(100);
    expect(px(preso.p, f.camera)).toBeLessThan(45);
  });
  it('câmera fora da área jogável: a sugestão não fica em cima da câmera', () => {
    const f = FOTOS[0];
    const [cx, cy] = [f.camera.x * 1024, f.camera.y * 1024];
    // O chão começa a 30 px da câmera e vai até 120 px: a parede só conta depois de o raio entrar nele.
    const chao = (x: number, y: number) => {
      const d = Math.hypot(x - cx, y - cy);
      return d >= 30 && d < 120;
    };
    const s = sugerirLugar({ camera: f.camera, callout: f.callout, marcas: f.marcas, mira: { x: 0.5, y: 0.22 }, chao })!;
    expect(px(s.p, f.camera)).toBeGreaterThan(100);
    expect(px(s.p, f.camera)).toBeLessThan(125);
    // Raio que nunca entra no chão: sem limite de parede.
    const semChao = sugerirLugar({ camera: f.camera, callout: f.callout, marcas: f.marcas, mira: { x: 0.5, y: 0.22 }, chao: () => false })!;
    expect(px(semChao.p, f.camera)).toBeGreaterThan(100);
  });
});
