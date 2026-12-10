import { describe, expect, it } from 'vitest';
import { destaquesHtml } from '../src/ui/ranked-teaser';
import { selosHtml } from '../src/ui/ranked-perfil';
import { temporadaHtml } from '../src/ui/ranked-ligas';
import { FIM_TEMPORADA, FUNDADOR_ATE, diaMesBR, faltaTemporada } from '../src/game/temporada';
import type { RankedDestaques } from '../src/online/ranked';

const AGORA = Date.parse('2026-12-10T15:00:00Z');
const vazio: RankedDestaques = {
  season: { number: 1, endsAt: FIM_TEMPORADA, ended: false },
  founderUntil: FUNDADOR_ATE,
  top: [],
  promoted: { week: null, rows: [] },
  firsts: [],
};

describe('temporada', () => {
  it('datas e contagem', () => {
    expect(diaMesBR(FIM_TEMPORADA)).toBe('01/03');
    expect(diaMesBR(FUNDADOR_ATE)).toBe('11/01');
    expect(faltaTemporada(AGORA)).toBe('80 dias');
    expect(faltaTemporada(FIM_TEMPORADA - 2 * 3_600_000)).toBe('2 h');
    expect(faltaTemporada(FIM_TEMPORADA)).toBe('acabou');
    expect(temporadaHtml(AGORA)).toContain('Temporada 1');
    expect(temporadaHtml(FIM_TEMPORADA)).toContain('encerrada');
  });
});

describe('selos no perfil', () => {
  it('fundador, 1º a chegar e o elo da temporada', () => {
    const html = selosHtml({ badges: { fundador: true, primeiros: [4, 6], temporadas: [{ season: 1, league: 5, division: 2 }] } });
    expect(html).toContain('Fundador');
    expect(html.indexOf('1º Ascendente do Trivia VLR')).toBeLessThan(html.indexOf('1º Platina do Trivia VLR'));
    expect(html).toContain('Temporada 1: Diamante II');
  });
  it('sem selo (ou servidor antigo): nada', () => {
    expect(selosHtml({ badges: { fundador: false, primeiros: [], temporadas: [] } })).toBe('');
    expect(selosHtml({})).toBe('');
  });
});

describe('destaques do início', () => {
  it('sem nada ainda: os convites (Fundador e o 1º Platina)', () => {
    const html = destaquesHtml(vazio, AGORA);
    expect(html).toContain('selo <b>Fundador</b>');
    expect(html).toContain('<b>Platina</b> ganha selo permanente');
    expect(html).not.toContain('Top da semana');
  });
  it('top da semana, quem subiu e os primeiros; o convite vai para a próxima liga livre', () => {
    const html = destaquesHtml(
      {
        ...vazio,
        top: [{ nickname: 'Ana', avatar: null, league: 4, division: 2, points: 120, wins: 5, games: 6 }],
        promoted: { week: '2026-11-30', rows: [{ nickname: 'Beto', avatar: null, de: 3, para: 4, division: 1 }] },
        firsts: [{ league: 4, nickname: 'Ana', avatar: null, at: AGORA }],
      },
      FUNDADOR_ATE,
    );
    expect(html).toContain('Top da semana');
    expect(html).toContain('120 pts');
    expect(html).toContain('Platina I');
    expect(html).toContain('1º Platina');
    expect(html).toContain('<b>Diamante</b> ganha selo permanente');
    expect(html).not.toContain('Fundador'); // o prazo acabou
  });
});
