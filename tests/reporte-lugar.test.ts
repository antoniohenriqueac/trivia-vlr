import { describe, expect, it } from 'vitest';
import { botaoReporteHtml, chamadaReporteHtml, pistaHtml } from '../src/ui/mapas';
import { reporteHtml } from '../src/ui/reporte-lugar';

describe('reporte de lugar errado', () => {
  it('a revelação com o lugar certo traz o botão com os dados do detalhe', () => {
    const html = pistaHtml({ mapa: 'ascent', foto: 'mapas/f/x.webp', det: [0.25, 0.5], certo: [0.5246, 0.5472] });
    expect(html).toContain('data-reporte-lugar');
    expect(html).toContain('data-fx="0.25" data-fy="0.5" data-cx="0.5246" data-cy="0.5472"');
    // Sem o lugar certo (ou sem detalhe), não há botão.
    expect(pistaHtml({ mapa: 'ascent', foto: 'mapas/f/x.webp', det: [0.25, 0.5] })).not.toContain('data-reporte-lugar');
    expect(pistaHtml({ mapa: 'ascent', foto: 'mapas/f/x.webp', certo: [0.5, 0.5] })).not.toContain('data-reporte-lugar');
  });

  it('a janela pede conta; com conta, mostra a foto com o ponto e o minimapa', () => {
    const r = { foto: 'mapas/f/x.webp', mapa: 'ascent', det: [0.25, 0.5] as [number, number], certo: [0.5, 0.5] as [number, number] };
    expect(reporteHtml(r, false)).toContain('Entre com o seu apelido');
    const ok = reporteHtml(r, true);
    expect(ok).toContain('left:25%;top:50%');
    expect(ok).toContain('data-minimapa');
    expect(ok).toContain('data-rl-enviar disabled');
  });

  it('no fim da partida: o convite e o botão de cada rodada', () => {
    expect(chamadaReporteHtml()).toContain('Algum lugar estava errado?');
    expect(botaoReporteHtml({ foto: 'mapas/f/x.webp', mapa: 'haven', det: [0.4, 0.2], certo: [0.3, 0.9] })).toContain('data-mapa="haven" data-fx="0.4" data-fy="0.2" data-cx="0.3" data-cy="0.9"');
  });
});
