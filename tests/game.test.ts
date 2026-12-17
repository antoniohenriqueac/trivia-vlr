import { describe, expect, it } from 'vitest';
import { editDistance, matchAnswer, normalize } from '../src/game/match';
import { pointsForRarity, scoreAnswer, tierFor, formatRarity } from '../src/game/scoring';
import {
  archiveDates,
  dailyNumber,
  dateKeyInSaoPaulo,
  pickDaily,
  addDays,
} from '../src/game/daily';
import { computeStats, emptyStore, type GameRecord } from '../src/game/storage';
import { shareText } from '../src/game/share';
import type { Answer } from '../src/data/types';

const answers: Answer[] = [
  { id: 'killjoy', name: 'Killjoy', aliases: ['KJ'], rarity: 35 },
  { id: 'cypher', name: 'Cypher', aliases: ['Saifer'], rarity: 25 },
  { id: 'sage', name: 'Sage', rarity: 20 },
  { id: 'deadlock', name: 'Deadlock', aliases: ['DL'], rarity: 6 },
  { id: 'kayo', name: 'KAY/O', aliases: ['Kayo'], rarity: 1 },
];

describe('normalize', () => {
  it('remove acentos, caixa e pontuação', () => {
    expect(normalize('Fúria do Caçador')).toBe('furiadocacador');
    expect(normalize('  KAY/O ')).toBe('kayo');
    expect(normalize('Ômen')).toBe('omen');
  });
});

describe('editDistance', () => {
  it('conta transposição como 1', () => {
    expect(editDistance('sage', 'saeg')).toBe(1);
    expect(editDistance('killjoy', 'kiljoy')).toBe(1);
    expect(editDistance('abc', 'xyz')).toBe(3);
  });
});

describe('matchAnswer', () => {
  it('casa exato e por alias', () => {
    expect(matchAnswer('killjoy', answers)).toMatchObject({ kind: 'match', exact: true });
    const r = matchAnswer('kj', answers);
    expect(r.kind === 'match' && r.answer.id).toBe('killjoy');
    expect(matchAnswer('kay o', answers)).toMatchObject({ kind: 'match' });
  });

  it('tolera typo leve', () => {
    const r = matchAnswer('Kiljoy', answers);
    expect(r).toMatchObject({ kind: 'match', exact: false });
    expect(r.kind === 'match' && r.answer.id).toBe('killjoy');
    expect(matchAnswer('Deadlok', answers)).toMatchObject({ kind: 'match' });
  });

  it('aceita quem escreve de ouvido (mesmo som, outra grafia) e erro de acento', () => {
    const r = (texto: string, nome: string) => matchAnswer(texto, [{ id: 'a', name: nome, rarity: 10 }]).kind;
    for (const [texto, nome] of [['fenix', 'Phoenix'], ['reina', 'Reyna'], ['quiljoi', 'Killjoy'], ['xamber', 'Chamber'], ['fantom', 'Phantom'], ['reiquiavik', 'Reykjavík'], ['faire', 'fire'], ['placa tectonica', 'placa tectônica']])
      expect(r(texto, nome), texto).toBe('match');
    // Sigla continua exata, e som parecido (não igual) de outra resposta não passa.
    expect(r('ce', 'KJ')).not.toBe('match');
    expect(r('Vaiper', 'Saifer')).not.toBe('match');
  });

  it('não aceita typo em abreviação curta', () => {
    expect(matchAnswer('kk', answers).kind).not.toBe('match');
  });

  it('sugere "Você quis dizer" quando está perto mas não casa', () => {
    const r = matchAnswer('Dedloc', answers);
    expect(r.kind).toBe('suggest');
    expect(r.kind === 'suggest' && r.answer.id).toBe('deadlock');
  });

  it('não casa nada para respostas erradas', () => {
    expect(matchAnswer('Jett', answers).kind).toBe('none');
    expect(matchAnswer('', answers).kind).toBe('none');
  });
});

describe('pontuação', () => {
  it('respeita as faixas', () => {
    expect(pointsForRarity(0)).toBe(1000);
    expect(pointsForRarity(2)).toBe(900);
    expect(pointsForRarity(8)).toBe(700);
    expect(pointsForRarity(20)).toBe(400);
    expect(pointsForRarity(50)).toBe(100);
    expect(pointsForRarity(90)).toBe(100);
    expect(tierFor(1).id).toBe('lendaria');
    expect(tierFor(5).id).toBe('rara');
    expect(tierFor(15).id).toBe('incomum');
    expect(tierFor(40).id).toBe('comum');
  });

  it('mais raro nunca vale menos', () => {
    let prev = Infinity;
    for (let r = 0; r <= 60; r += 0.5) {
      const p = pointsForRarity(r);
      expect(p).toBeLessThanOrEqual(prev);
      expect(p).toBeLessThanOrEqual(1000);
      prev = p;
    }
  });

  it('dica tira 20%', () => {
    expect(scoreAnswer(0, true)).toBe(800);
    expect(scoreAnswer(20, true)).toBe(320);
  });

  it('formata em pt-BR', () => {
    expect(formatRarity(3.5)).toBe('3,5%');
    expect(formatRarity(40)).toBe('40%');
  });
});

describe('daily', () => {
  it('usa o fuso de São Paulo', () => {
    // 02:30 UTC de 5/12 ainda é 4/12 em Brasília (UTC-3)
    expect(dateKeyInSaoPaulo(new Date('2026-12-05T02:30:00Z'))).toBe('2026-12-04');
    expect(dateKeyInSaoPaulo(new Date('2026-12-05T03:00:00Z'))).toBe('2026-12-05');
  });

  const pool = Array.from({ length: 90 }, (_, i) => ({ id: `c${i % 9}-${i}`, categoryId: `c${i % 9}` }));

  it('é determinística e tem 7 prompts de categorias diferentes', () => {
    const a = pickDaily('2026-12-10', pool);
    const b = pickDaily('2026-12-10', [...pool].reverse());
    expect(a.map((p) => p.id)).toEqual(b.map((p) => p.id));
    expect(a).toHaveLength(7);
    expect(new Set(a.map((p) => p.categoryId)).size).toBe(7);
  });

  it('muda de um dia para o outro', () => {
    expect(pickDaily('2026-12-10', pool).map((p) => p.id)).not.toEqual(
      pickDaily('2026-12-11', pool).map((p) => p.id),
    );
  });

  it('adicionar uma pergunta muda poucos dias', () => {
    const bigger = [...pool, { id: 'c0-novo', categoryId: 'c0' }];
    let changed = 0;
    for (let i = 0; i < 100; i++) {
      const k = addDays('2026-12-04', i);
      if (pickDaily(k, pool).map((p) => p.id).join() !== pickDaily(k, bigger).map((p) => p.id).join()) changed++;
    }
    expect(changed).toBeLessThan(25);
  });

  it('numera e lista o arquivo', () => {
    expect(dailyNumber('2026-12-01')).toBe(1);
    expect(dailyNumber('2027-01-01')).toBe(32);
    expect(archiveDates('2026-12-04')).toEqual(['2026-12-03', '2026-12-02', '2026-12-01']);
    expect(archiveDates('2026-12-01')).toEqual([]);
  });
});

function rec(key: string, score: number): GameRecord {
  return {
    mode: 'diaria',
    key,
    promptIds: ['a'],
    results: [{ promptId: 'a', answerId: 'x', rarity: 1, points: score, usedHint: false, wrongGuesses: 0 }],
    score,
    finishedAt: 0,
  };
}

describe('estatísticas', () => {
  it('calcula sequência atual e recorde', () => {
    const s = emptyStore();
    for (const k of ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-05', '2026-12-06']) s.dailies[k] = rec(k, 3000);
    const st = computeStats(s, '2026-12-07');
    expect(st.currentStreak).toBe(2);
    expect(st.bestStreak).toBe(3);
    expect(st.dailyPlayed).toBe(5);
    expect(computeStats(s, '2026-12-08').currentStreak).toBe(0);
    expect(st.legendaries).toBe(5);
  });
});

describe('compartilhar', () => {
  it('não revela respostas', () => {
    const r: GameRecord = {
      mode: 'diaria',
      key: '2026-12-04',
      promptIds: ['agentes-01', 'mapas-02'],
      results: [
        { promptId: 'agentes-01', answerId: 'killjoy', rarity: 35, points: 250, usedHint: false, wrongGuesses: 0 },
        { promptId: 'mapas-02', answerId: null, rarity: null, points: 0, usedHint: true, wrongGuesses: 3 },
      ],
      score: 250,
      finishedAt: 0,
    };
    const t = shareText(r);
    expect(t).toContain('#4');
    expect(t).toContain('04/12/2026');
    expect(t).toContain('🟩⬛');
    expect(t).toContain('1/2 acertos');
    expect(t.toLowerCase()).not.toContain('killjoy');
    expect(t).not.toContain('agentes-01');
  });
});

import { challengeResults, decodeChallenge, duelText, encodeChallenge, inviteText } from '../src/game/challenge';

describe('desafio 1x1', () => {
  const lookup = new Map([
    ['agentes-01', { answers }],
    ['armas-02', { answers: [{ id: 'vandal', rarity: 40 }] }],
  ]);
  const rec = {
    results: [
      { promptId: 'agentes-01', answerId: 'kayo', rarity: 1, points: 9999, usedHint: true, wrongGuesses: 2 },
      { promptId: 'armas-02', answerId: null, rarity: null, points: 0, usedHint: false, wrongGuesses: 0 },
    ],
  };

  it('codifica e decodifica (com acento no apelido)', () => {
    const code = encodeChallenge('  João | Sacy  ', rec);
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/);
    const ch = decodeChallenge(code)!;
    expect(ch.name).toBe('João Sacy');
    expect(ch.rounds).toEqual([
      { promptId: 'agentes-01', answerId: 'kayo', usedHint: true },
      { promptId: 'armas-02', answerId: null, usedHint: false },
    ]);
  });

  it('recalcula os pontos pelos dados do jogo, ignorando o que vier de fora', () => {
    const ch = decodeChallenge(encodeChallenge('x', rec))!;
    const res = challengeResults(ch, lookup)!;
    expect(res[0].points).toBe(scoreAnswer(1, true));
    expect(res[1].points).toBe(0);
  });

  it('resposta inexistente vale 0 e pergunta inexistente invalida o desafio', () => {
    const fake = { results: [{ ...rec.results[0], answerId: 'inventada' }] };
    expect(challengeResults(decodeChallenge(encodeChallenge('x', fake))!, lookup)![0].points).toBe(0);
    const gone = { results: [{ ...rec.results[0], promptId: 'nao-existe' }] };
    expect(challengeResults(decodeChallenge(encodeChallenge('x', gone))!, lookup)).toBeNull();
  });

  it('rejeita códigos corrompidos', () => {
    expect(decodeChallenge('')).toBeNull();
    expect(decodeChallenge('%%%')).toBeNull();
    expect(decodeChallenge(btoa('2|x|agentes-01:kayo:0'))).toBeNull();
    expect(decodeChallenge(btoa('1|x|agentes-01:kayo:0|agentes-01:sage:0'))).toBeNull();
  });

  it('convite e resultado não dão spoiler', () => {
    const invite = inviteText('Sacy', 'https://x/#/desafio/abc');
    expect(invite).toContain('Sacy');
    expect(invite).not.toMatch(/\d{3}/);
    const res = challengeResults(decodeChallenge(encodeChallenge('x', rec))!, lookup)!;
    const t = duelText({ name: 'Eu', results: res }, { name: 'Sacy', results: [res[1], res[1]] }, 'https://x');
    expect(t).toContain('Eu venceu!');
    expect(t.toLowerCase()).not.toContain('kayo');
  });
});
