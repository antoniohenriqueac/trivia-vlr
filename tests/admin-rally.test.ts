import { describe, expect, it } from 'vitest';
import { adminRallyHtml, fmtTempo, nomeEspecial } from '../src/ui/admin-rally';
import { ABAS_ADMIN } from '../src/ui/admin';

describe('#/admin/rally', () => {
  it('é uma aba do admin', () => {
    expect(ABAS_ADMIN).toContain('rally');
  });

  it('tempo e especial como no jogo', () => {
    expect(fmtTempo(83_450)).toBe('1:23.45');
    expect(fmtTempo(9_050)).toBe('0:09.05');
    expect(fmtTempo(null)).toBe('abandonou');
    expect(nomeEspecial('jp3')).toBe('Japão · SS3 Midnight Touge');
  });

  it('mostra o resumo, as corridas ao vivo e os desafios', () => {
    const now = Date.parse('2026-12-21T18:00:00Z');
    const html = adminRallyHtml(
      {
        resumo: { desafios: 3, desafiosSemana: 2, aceites: 4, tentativas: 9, corridas: 5, corridasSemana: 5, abandonos: 1, pilotos: 6 },
        porEtapa: [{ etapa: 'fi1', desafios: 3, corridas: 5 }],
        desafios: [{ code: 'ABC234', nick: 'Ana', etapa: 'fi1', carro: 'kestrel', tempo: 50_000, criadoEm: now - 60_000, expiraEm: now + 1e9, aceites: 1, tentativas: 3, melhor: { nick: 'Bia', tempo: 49_000 } }],
        corridas: [{ code: 'SALA22', rodada: 2, etapa: 'fi1', carro: 'sabre', pilotos: [{ nick: 'Ana', tempo: 40_140, venceu: true }, { nick: '<b>x', tempo: null, venceu: false }], quando: now - 60_000 }],
      },
      '',
      now,
    );
    expect(html).toContain('Corridas ao vivo');
    expect(html).toContain('0:40.14');
    expect(html).toContain('abandonou');
    expect(html).toContain('rodada 2');
    expect(html).toContain('(3 voltas)');
    expect(html).toContain('&lt;b&gt;x');
    expect(adminRallyHtml(null, 'Sem conexão')).toContain('Sem conexão');
  });
});
