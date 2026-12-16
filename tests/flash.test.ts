import { describe, expect, it } from 'vitest';
import {
  CARTAS_FLASH,
  GRADE_DETALHE,
  CARTAS_COM_BONUS,
  MAX_OLHADAS,
  NIVEIS_FLASH,
  OLHADAS_FLASH,
  PULAR,
  detalheDoRecorte,
  emptyFlash,
  fimDaCarta,
  gradeFlash,
  lerJogadasFlash,
  lerRegioesFlash,
  nomeRegiao,
  regiaoDoNome,
  recorteFlash,
  statsFlash,
  textoOlhada,
  totalFlash,
} from '../src/game/flash';
import { shareFlashText } from '../src/game/share';
import { emptyStore, loadStore } from '../src/game/storage';

const MAPAS = ['ascent', 'bind', 'haven', 'split', 'lotus', 'pearl'];
const CERTOS = ['ascent', 'bind', 'haven', 'split', 'lotus'];

describe('regras', () => {
  it('5 cartas, 5 olhadas cada vez mais longas e zoom crescente', () => {
    expect(NIVEIS_FLASH).toHaveLength(CARTAS_FLASH);
    expect(OLHADAS_FLASH).toHaveLength(MAX_OLHADAS);
    expect(OLHADAS_FLASH[0]).toBe(100);
    for (let i = 1; i < OLHADAS_FLASH.length; i++) expect(OLHADAS_FLASH[i]).toBeGreaterThan(OLHADAS_FLASH[i - 1]);
    expect(NIVEIS_FLASH[0].zoom).toBe(1);
    for (let i = 1; i < NIVEIS_FLASH.length; i++) expect(NIVEIS_FLASH[i].zoom).toBeGreaterThan(NIVEIS_FLASH[i - 1].zoom);
    expect(textoOlhada(100)).toBe('0,1 s');
    expect(textoOlhada(2000)).toBe('2 s');
  });

  it('fim da carta: acerto encerra; errar ou pular gasta a olhada; 5 sem acertar fecham', () => {
    expect(fimDaCarta([], 'ascent')).toEqual({ done: false, won: false, erros: 0 });
    expect(fimDaCarta(['ascent'], 'ascent')).toEqual({ done: true, won: true, erros: 0 });
    expect(fimDaCarta(['bind', PULAR], 'ascent')).toEqual({ done: false, won: false, erros: 2 });
    expect(fimDaCarta(['bind', PULAR, 'ascent'], 'ascent')).toEqual({ done: true, won: true, erros: 2 });
    expect(fimDaCarta([PULAR, PULAR, PULAR, PULAR, PULAR], 'ascent')).toEqual({ done: true, won: false, erros: 5 });
    expect(fimDaCarta([PULAR, PULAR, PULAR, PULAR, 'ascent'], 'ascent')).toEqual({ done: true, won: true, erros: 4 });
  });

  it('lê as jogadas e recusa o que não pode', () => {
    const ler = (raw: unknown) => lerJogadasFlash(raw, CERTOS, MAPAS);
    expect(ler(undefined)).toEqual([]);
    expect(ler([['bind', PULAR, PULAR, 'ascent'], [], []])).toEqual([['bind', PULAR, PULAR, 'ascent'], [], []]);
    expect(ler([['ascent'], ['haven']])).toEqual([['ascent'], ['haven']]);
    for (const ruim of [
      'x',
      [['nada']],
      [[1]],
      ['ascent'],
      [['bind', 'bind']],
      [['ascent', PULAR]],
      [[PULAR], ['bind']],
      [[PULAR, PULAR, PULAR, PULAR, PULAR, PULAR]],
      [[], [], [], [], [], []],
    ]) {
      expect(typeof ler(ruim), JSON.stringify(ruim)).toBe('string');
    }
  });

  it('total do dia e quadradinhos', () => {
    const cartas = [
      { won: true, erros: 0 },
      { won: true, erros: 2 },
      { won: false, erros: 5 },
    ];
    expect(totalFlash(cartas)).toEqual({ acertos: 2, erros: 7 });
    expect(gradeFlash(cartas)).toBe('🟩\n🟥🟥🟩\n🟥🟥🟥🟥🟥');
  });
});

describe('bônus da região', () => {
  it('região pelo começo do nome oficial do lugar', () => {
    expect(regiaoDoNome('A Main')).toBe('a');
    expect(regiaoDoNome('B Tower')).toBe('b');
    expect(regiaoDoNome('C Long')).toBe('c');
    expect(regiaoDoNome('Mid Courtyard')).toBe('mid');
    expect(regiaoDoNome('Mid')).toBe('mid');
    expect(regiaoDoNome('Attacker Side Spawn')).toBe('atk');
    expect(regiaoDoNome('Defender Side Spawn')).toBe('def');
    expect(regiaoDoNome('Ascender')).toBeNull();
    expect(regiaoDoNome('Arcade')).toBeNull();
    expect(regiaoDoNome(undefined)).toBeNull();
    expect(nomeRegiao('mid')).toBe('Meio');
  });

  it('é das duas últimas cartas; lê as respostas e recusa lixo', () => {
    expect(CARTAS_COM_BONUS).toEqual([3, 4]);
    expect(lerRegioesFlash(undefined)).toEqual([]);
    expect(lerRegioesFlash(['', '', '', 'a', 'mid'])).toEqual(['', '', '', 'a', 'mid']);
    for (const ruim of ['a', [1], ['z'], ['', '', '', '', '', 'a']]) expect(typeof lerRegioesFlash(ruim), JSON.stringify(ruim)).toBe('string');
  });

  it('a estrela entra nos quadradinhos e no card', () => {
    expect(gradeFlash([{ won: true, erros: 1, estrela: true }, { won: true, erros: 0 }])).toBe('🟥🟩⭐\n🟩');
    expect(shareFlashText({ key: '2026-12-18', acertos: 5, cartas: 5, erros: 1, estrelas: 2, grid: '' })).toContain('1 olhada a mais · ⭐ 2');
    expect(shareFlashText({ key: '2026-12-18', acertos: 5, cartas: 5, erros: 1, estrelas: 0, grid: '' })).not.toContain('⭐');
  });
});

describe('recorte da foto', () => {
  const lisa = '0'.repeat(GRADE_DETALHE.colunas * GRADE_DETALHE.linhas);
  /** Só o quarto de baixo à direita tem o que ver. */
  const canto = Array.from({ length: GRADE_DETALHE.linhas }, (_, y) =>
    Array.from({ length: GRADE_DETALHE.colunas }, (_, x) => (x >= 8 && y >= 5 ? 'f' : '0')).join(''),
  ).join('');

  it('zoom 1 é a foto inteira; com zoom, cabe na foto e é sempre o mesmo para a mesma carta', () => {
    expect(recorteFlash('mapas/f/abc.webp', 1, '2026-12-16|0')).toEqual({ zoom: 1, x: 0, y: 0 });
    for (const zoom of [1.5, 2, 2.75, 3.5]) {
      for (let i = 0; i < 40; i++) {
        const r = recorteFlash(`mapas/f/${i}.webp`, zoom, '2026-12-16|3', i % 2 ? canto : undefined);
        expect(r.zoom).toBe(zoom);
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.y).toBeGreaterThanOrEqual(0);
        expect(r.x + 1 / zoom).toBeLessThanOrEqual(1 + 1e-9);
        expect(r.y + 1 / zoom).toBeLessThanOrEqual(1 + 1e-9);
        expect(recorteFlash(`mapas/f/${i}.webp`, zoom, '2026-12-16|3', i % 2 ? canto : undefined)).toEqual(r);
      }
    }
    expect(recorteFlash('a.webp', 3.5, 'dia|1')).not.toEqual(recorteFlash('a.webp', 3.5, 'dia|2'));
  });

  it('nota do recorte: média das células dentro dele', () => {
    expect(detalheDoRecorte({ zoom: 1, x: 0, y: 0 }, lisa)).toBe(0);
    expect(detalheDoRecorte({ zoom: 2, x: 0.5, y: 0.5 }, canto)).toBeGreaterThanOrEqual(12);
    expect(detalheDoRecorte({ zoom: 2, x: 0, y: 0 }, canto)).toBe(0);
    expect(detalheDoRecorte({ zoom: 2, x: 0, y: 0 }, 'curto')).toBeNull();
    expect(detalheDoRecorte({ zoom: 2, x: 0, y: 0 }, undefined)).toBeNull();
  });

  it('com o mapa de detalhe, foge do pedaço liso quando dá', () => {
    let lisos = 0;
    let lisosSemMapa = 0;
    for (let i = 0; i < 300; i++) {
      if ((detalheDoRecorte(recorteFlash(`f${i}.webp`, 3.5, 'k', canto), canto) ?? 0) === 0) lisos++;
      if ((detalheDoRecorte(recorteFlash(`f${i}.webp`, 3.5, 'k'), canto) ?? 0) === 0) lisosSemMapa++;
    }
    // Sem o mapa de detalhe a maioria cai no liso; com ele, bem menos.
    expect(lisosSemMapa).toBeGreaterThan(150);
    expect(lisos).toBeLessThan(lisosSemMapa / 2);
  });
});

describe('estado salvo e card', () => {
  it('store antigo (sem flash) ganha o estado vazio', () => {
    expect(emptyStore().flash).toEqual(emptyFlash());
    const antigo = { getItem: () => JSON.stringify({ version: 1, nick: 'x' }) };
    expect(loadStore(antigo).flash).toEqual({ dailies: {}, daily: null });
  });

  it('estatísticas locais', () => {
    const st = emptyFlash();
    expect(statsFlash(st, '2026-12-16')).toEqual({ jogados: 0, perfeitos: 0, mediaErros: 0, melhor: null });
    st.dailies['2026-12-15'] = { key: '2026-12-15', jogadas: [], acertos: 5, erros: 0, finishedAt: 1 };
    st.dailies['2026-12-16'] = { key: '2026-12-16', jogadas: [], acertos: 3, erros: 13, finishedAt: 2 };
    expect(statsFlash(st, '2026-12-16')).toEqual({ jogados: 2, perfeitos: 1, mediaErros: 6.5, melhor: 0 });
  });

  it('card de compartilhar: placar e quadradinhos, sem nome de mapa', () => {
    const txt = shareFlashText({ key: '2026-12-16', acertos: 4, cartas: 5, erros: 7, grid: '🟩\n🟥🟩' });
    expect(txt).toContain('Flash #16');
    expect(txt).toContain('⚡ 4/5 · 7 olhadas a mais');
    expect(txt).toContain('#/flash');
    for (const m of MAPAS) expect(txt.toLowerCase()).not.toContain(m);
    expect(shareFlashText({ key: '2026-12-16', acertos: 5, cartas: 5, erros: 0, grid: '' })).toContain('tudo de primeira');
    expect(shareFlashText({ key: '2026-12-16', acertos: 5, cartas: 5, erros: 1, grid: '' })).toContain('1 olhada a mais');
  });
});
