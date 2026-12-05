import { describe, expect, it } from 'vitest';
import { serverPromptById, serverPrompts } from '../src/catalog';
import { scoreAnswer } from '../../src/game/scoring';
import { addDays } from '../../src/game/daily';
import { triviaDailyIds } from '../src/core/dailies';
import { todayBRT } from '../src/core/dates';
import {
  BATCH_GRACE_MS,
  BOARD_EVERY,
  BOARD_EXTRA_MS,
  DEFAULT_PREFIX,
  HORIZON_DAYS,
  MAX_BOARD,
  MAX_VOTERS,
  RECENT_AVOID,
  REVEAL_MS,
  START_DELAY_MS,
  VOTE_TS_SLACK_MS,
  addToBoard,
  batchWindow,
  blockedIds,
  cleanBatch,
  cleanChannel,
  cleanSettings,
  closeQuestion,
  feederView,
  gradeChat,
  hostView,
  isExpired,
  newSubathon,
  nextWake,
  openNext,
  pause,
  poolMinutes,
  refillQueue,
  subathonPool,
  takeNext,
  tickAction,
  topOfBoard,
  type Board,
  type ChatVote,
  type SubathonState,
} from '../src/subathon/engine';
import { cleanVote } from '../../src/game/tally';
import { seeded } from './subathon-fakes';

const T0 = Date.parse('2026-12-05T18:00:00Z');
const ALL = [...new Set(serverPrompts.map((p) => p.categoryId))];

function room(over: Partial<SubathonState['settings']> = {}): SubathonState {
  const set = cleanSettings({ channel: 'MeuCanal', ...over });
  if (!set.ok) throw new Error(set.error);
  return newSubathon('ABC234', set.settings, { playerId: 'p', nickname: 'Streamer', ticketHash: 'h' }, 'segredo', 'fk', T0);
}

const vote = (uid: string, text: string, ts: number, name = `user_${uid}`): ChatVote => ({ uid, name, ts, ...cleanVote(text)! });

/** Pergunta com pelo menos 3 respostas de raridades diferentes. */
const P = serverPrompts.find((p) => p.answers.length >= 3 && new Set(p.answers.map((a) => a.rarity)).size >= 3)!;

describe('subathon: configuração', () => {
  it('canal da Twitch aceita #, @ e link; recusa o resto', () => {
    expect(cleanChannel('#Gaules')).toBe('gaules');
    expect(cleanChannel('https://www.twitch.tv/loud_coringa?x=1')).toBe('loud_coringa');
    expect(cleanChannel('ab')).toBeNull();
    expect(cleanChannel('canal com espaço')).toBeNull();
    expect(cleanChannel(42)).toBeNull();
  });

  it('padrões: 30 s, "!r", todas as categorias, bots e o próprio canal ignorados', () => {
    const s = room();
    expect(s.settings.roundMs).toBe(30_000);
    expect(s.settings.prefix).toBe(DEFAULT_PREFIX);
    expect(s.settings.categories.sort()).toEqual([...ALL].sort());
    expect(s.settings.ignored).toEqual(expect.arrayContaining(['nightbot', 'streamelements', 'moobot', 'fossabot', 'meucanal']));
  });

  it('valida tempo, prefixo e categorias', () => {
    expect(cleanSettings({ channel: 'abc', roundMs: 10_000 }).ok).toBe(false);
    expect(cleanSettings({ channel: 'abc', prefix: '! r' }).ok).toBe(false);
    expect(cleanSettings({ channel: 'abc', prefix: 'x'.repeat(11) }).ok).toBe(false);
    expect(cleanSettings({ channel: 'abc', categories: [] }).ok).toBe(false);
    expect(cleanSettings({ channel: 'abc', categories: ['nao-existe'] }).ok).toBe(false);
    const ok = cleanSettings({ channel: 'abc', roundMs: 45_000, prefix: '', categories: ['agentes'] });
    expect(ok.ok && ok.settings).toEqual(expect.objectContaining({ roundMs: 45_000, prefix: '', categories: ['agentes'] }));
  });
});

describe('subathon: fila de perguntas', () => {
  it('o pool respeita as categorias e deixa de fora as diárias de ontem até o horizonte', () => {
    const pool = subathonPool(T0, null, ['agentes', 'mapas']);
    const today = todayBRT(new Date(T0));
    const daily = new Set<string>();
    for (let d = -1; d <= HORIZON_DAYS; d++) triviaDailyIds(addDays(today, d), null).forEach((id) => daily.add(id));
    expect(pool.length).toBeGreaterThan(0);
    for (const id of pool) {
      expect(['agentes', 'mapas']).toContain(serverPromptById.get(id)!.categoryId);
      expect(daily.has(id)).toBe(false);
    }
    expect(blockedIds(T0, null)).toEqual(daily);
  });

  it('sem reposição: o pool inteiro sai antes de qualquer repetição', () => {
    const s = room();
    const rand = seeded(3);
    const pool = subathonPool(T0, null, s.settings.categories);
    const seen = pool.map(() => takeNext(s, T0, null, rand)!);
    expect(new Set(seen).size).toBe(pool.length);
    expect([...seen].sort()).toEqual([...pool].sort());
  });

  it('ao esgotar, reembaralha deixando as últimas ~30 para o fim', () => {
    const pool = Array.from({ length: 80 }, (_, i) => `p${i}`);
    const recent = pool.slice(50); // 30 mais recentes, mais antiga primeiro
    const q = refillQueue(pool, recent, seeded(9));
    expect(q).toHaveLength(80);
    expect(q.slice(0, 50).every((id) => !recent.includes(id))).toBe(true);
    expect(q.slice(50)).toEqual(recent);
  });

  it('pelo loop (openNext), a mesma pergunta não volta nas ~30 seguintes, mesmo com o pool reembaralhado', () => {
    const s = room({ categories: ['agentes', 'mapas', 'armas'] } as never);
    const rand = seeded(5);
    const shown: string[] = [];
    const pool = subathonPool(T0, null, s.settings.categories);
    for (let i = 0; i < pool.length * 3; i++) {
      expect(openNext(s, T0, null, rand).ok).toBe(true);
      shown.push(s.round!.promptId);
      s.round!.closed = true;
    }
    const gap = Math.min(RECENT_AVOID, pool.length - 1);
    for (let i = 0; i < shown.length; i++) expect(shown.slice(Math.max(0, i - gap), i)).not.toContain(shown[i]);
  });

  it('pergunta que virou diária próxima (o horizonte andou) é pulada', () => {
    const s = room();
    const blocked = [...blockedIds(T0, null)][0];
    s.queue = [blocked, 'nao-existe'];
    const id = takeNext(s, T0, null, seeded(1))!;
    expect(id).not.toBe(blocked);
    expect(blockedIds(T0, null).has(id)).toBe(false);
  });

  it('minutos que o banco dura', () => {
    expect(poolMinutes(90, 30_000)).toBe(Math.floor((90 * (30_000 + REVEAL_MS + BOARD_EXTRA_MS / BOARD_EVERY)) / 60_000));
    expect(poolMinutes(0, 30_000)).toBe(0);
  });
});

describe('subathon: votos do chat (regras)', () => {
  it('1 voto por pessoa (o primeiro pelo relógio da Twitch), sem bots, sem palavrão nem texto inválido', () => {
    const raw = [
      ['1', 'Ana', 'jett', T0 + 500],
      ['1', 'Ana', 'sage', T0 + 100], // mais cedo: este vale
      ['2', 'Nightbot', 'jett', T0 + 50],
      ['3', 'Beto', 'porra', T0 + 60],
      ['4', 'Caio', 'x'.repeat(61), T0 + 70],
      ['5', 'Duda', '   ', T0 + 80],
      ['bad id!', 'Eva', 'jett', T0 + 90],
      ['6', 'Fê', 'reyna', 'ontem'],
      'lixo',
      ['7', 'Gil', 'omen', T0 + 10],
    ];
    const votes = cleanBatch(raw, ['nightbot']);
    expect(votes.map((v) => [v.uid, v.text])).toEqual([
      ['7', 'omen'],
      ['1', 'sage'],
    ]);
  });

  it(`teto de ${MAX_VOTERS} votantes por pergunta`, () => {
    const raw = Array.from({ length: MAX_VOTERS + 500 }, (_, i) => [`u${i}`, `n${i}`, 'jett', T0 + i]);
    expect(cleanBatch(raw, [])).toHaveLength(MAX_VOTERS);
    expect(cleanBatch('nada', [])).toEqual([]);
  });

  it('regra do eco: primeiro acerto 100%, quem repete a mesma resposta 50%; erro = 0', () => {
    const [a, b] = P.answers;
    const votes = [vote('1', a.name, T0 + 100, 'primeiro'), vote('2', a.name.toUpperCase(), T0 + 200, 'copiao'), vote('3', b.name, T0 + 300, 'outro'), vote('4', 'zzzz nada a ver', T0 + 50, 'errou')];
    const g = gradeChat(P.id, votes);
    const full = scoreAnswer(a.rarity, false);
    expect(g.points.get('1')!.points).toBe(full);
    expect(g.points.get('2')!.points).toBe(Math.round((full * 0.5) / 10) * 10);
    expect(g.points.get('3')!.points).toBe(scoreAnswer(b.rarity, false));
    expect(g.points.has('4')).toBe(false);
    expect(g.stats).toEqual(
      expect.objectContaining({ voters: 4, correctVoters: 3, distinct: 2, firstRight: ['primeiro', 'outro'] }),
    );
  });

  it('firstRight: só quem acertou com 100% (quem copiou não entra), até 3, pelo relógio', () => {
    const P4 = serverPrompts.find((p) => p.answers.length >= 4)!;
    const [a, b, c, d] = P4.answers;
    const g = gradeChat(P4.id, [
      vote('1', a.name, T0 + 1, 'A1'),
      vote('2', a.name, T0 + 2, 'copia1'),
      vote('3', a.name, T0 + 3, 'copia2'),
      vote('4', b.name, T0 + 4, 'B1'),
      vote('5', b.name, T0 + 5, 'copia3'),
      vote('6', c.name, T0 + 6, 'C1'),
      vote('7', d.name, T0 + 7, 'D1'),
    ]);
    expect(g.stats.firstRight).toEqual(['A1', 'B1', 'C1']);
    const full = (uid: string) => g.points.get(uid)!.points;
    expect(full('1')).toBe(scoreAnswer(a.rarity, false));
    expect(full('4')).toBe(scoreAnswer(b.rarity, false));
    expect(full('6')).toBe(scoreAnswer(c.rarity, false));
    const onlyCopies = gradeChat(P4.id, [vote('1', 'zzzz nada', T0 + 1, 'errou'), vote('2', a.name, T0 + 2, 'certo'), vote('3', a.name, T0 + 3, 'copia')]);
    expect(onlyCopies.stats.firstRight).toEqual(['certo']);
  });

  it('cleanBatch com a janela da rodada: descarta ts antes do início ou depois do fim + folga', () => {
    const win = { start: T0, end: T0 + 30_000 };
    const raw = [
      ['1', 'Cedo', 'jett', T0 - 1],
      ['2', 'Inicio', 'jett', T0],
      ['3', 'Fim', 'jett', T0 + 30_000],
      ['4', 'Folga', 'jett', T0 + 30_000 + VOTE_TS_SLACK_MS],
      ['5', 'Tarde', 'jett', T0 + 30_000 + VOTE_TS_SLACK_MS + 1],
      ['6', 'Futuro', 'jett', T0 + 10 * 60_000],
    ];
    expect(cleanBatch(raw, [], win).map((v) => v.uid)).toEqual(['2', '3', '4']);
    // Voto fora da janela não "ocupa" a pessoa: o voto dela dentro da janela vale.
    expect(cleanBatch([['1', 'Ana', 'sage', T0 - 500], ['1', 'Ana', 'jett', T0 + 10]], [], win).map((v) => v.text)).toEqual(['jett']);
  });

  it('o eco é pela resposta do gabarito, não pelo texto (apelido/typo da mesma resposta conta como cópia)', () => {
    const a = P.answers[0];
    const g = gradeChat(P.id, [vote('1', a.name, T0 + 1), vote('2', `${a.name}.`, T0 + 2)]);
    expect(g.points.get('2')!.points).toBeLessThan(g.points.get('1')!.points);
  });

  it('placar da sessão: soma, top 10 e corta a cauda acima do teto', () => {
    const board: Board = {};
    addToBoard(board, new Map([['1', { name: 'Ana', points: 500 }]]));
    addToBoard(board, new Map([['1', { name: 'Ana', points: 300 }], ['2', { name: 'Beto', points: 900 }]]));
    expect(topOfBoard(board)).toEqual([
      { name: 'Beto', points: 900, hits: 1 },
      { name: 'Ana', points: 800, hits: 2 },
    ]);
    const big: Board = {};
    for (let i = 0; i < MAX_BOARD + 50; i++) big[`u${i}`] = { n: `n${i}`, p: i, h: 1 };
    addToBoard(big, new Map());
    expect(Object.keys(big)).toHaveLength(MAX_BOARD);
    expect(big.u0).toBeUndefined();
    expect(topOfBoard(big, 10)).toHaveLength(10);
  });
});

describe('subathon: loop (idle → open → reveal → open, paused)', () => {
  it('abre, aceita o lote perto do fim, revela e marca a revelação de placar a cada 5', () => {
    const s = room();
    const rand = seeded(2);
    expect(s.phase).toBe('idle');
    for (let q = 0; q < BOARD_EVERY; q++) {
      const now = T0 + q * 100_000;
      openNext(s, now, null, rand);
      expect(s.phase).toBe('open');
      const r = s.round!;
      expect(r.n).toBe(q);
      expect(r.id).toBe(q + 1);
      expect(batchWindow(s, r.id, r.end - 5_000)).toBe('early');
      expect(batchWindow(s, r.id + 1, r.end)).toBe('stale');
      expect(batchWindow(s, r.n, r.end)).toBe('stale');
      expect(batchWindow(s, r.id, r.end)).toBe('ok');
      closeQuestion(s, r.end, [], {});
      expect(s.phase).toBe('reveal');
      expect(batchWindow(s, r.id, r.end)).toBe('stale');
      expect(r.board).toBe(q === BOARD_EVERY - 1);
      expect(r.revealUntil).toBe(r.end + REVEAL_MS + (r.board ? BOARD_EXTRA_MS : 0));
      expect(nextWake(s)).toBe(r.revealUntil);
    }
    expect(s.questions).toBe(BOARD_EVERY);
  });

  it('pausar com a pergunta aberta e retomar: mesma pergunta e mesmo n, mas id novo (o lote antigo fica stale, nunca early)', () => {
    const s = room();
    const rand = seeded(3);
    openNext(s, T0, null, rand);
    const old = { ...s.round! };
    pause(s, 'host', T0 + 5_000);
    expect(s.questions).toBe(0);
    openNext(s, T0 + 60_000, null, rand, START_DELAY_MS);
    const r = s.round!;
    expect(r.promptId).toBe(old.promptId);
    expect(r.n).toBe(old.n);
    expect(r.id).toBeGreaterThan(old.id);
    expect(feederView(s, T0 + 60_000, null).round!.id).toBe(r.id);
    expect(batchWindow(s, old.id, r.start)).toBe('stale');
    expect(batchWindow(s, old.id, r.end)).toBe('stale');
    expect(batchWindow(s, r.id, r.end)).toBe('ok');
    // Pausa do overlay (alarme) também gera id novo ao retomar.
    pause(s, 'feeder', r.end + BATCH_GRACE_MS);
    openNext(s, r.end + 70_000, null, rand, START_DELAY_MS);
    expect(s.round!.id).toBeGreaterThan(r.id);
  });

  it('id da rodada: sala salva sem `seq` continua crescente a partir do nº de perguntas', () => {
    const s = room();
    s.questions = 7;
    delete (s as Partial<typeof s>).seq;
    openNext(s, T0, null, seeded(1));
    expect(s.round!.id).toBe(8);
  });

  it('alarme: lote não veio — overlay vivo fecha sem votos, overlay sumido pausa e devolve a pergunta para a fila', () => {
    const s = room();
    openNext(s, T0, null, seeded(1));
    const r = s.round!;
    expect(nextWake(s)).toBe(r.end + BATCH_GRACE_MS);
    expect(tickAction(s, r.end + BATCH_GRACE_MS - 1, true)).toBe('none');
    expect(tickAction(s, r.end + BATCH_GRACE_MS, true)).toBe('close-empty');
    expect(tickAction(s, r.end + BATCH_GRACE_MS, false)).toBe('pause-feeder');
    pause(s, 'feeder', r.end + BATCH_GRACE_MS);
    expect(s.phase).toBe('paused');
    expect(s.paused).toBe('feeder');
    expect(s.round).toBeNull();
    expect(s.queue[0]).toBe(r.promptId);
    expect(s.questions).toBe(0);
  });

  it('fim da revelação: overlay vivo = próxima; sumido = pausa. Pausa do streamer vence a do overlay', () => {
    const s = room();
    openNext(s, T0, null, seeded(1));
    closeQuestion(s, s.round!.end, [], {});
    const until = s.round!.revealUntil!;
    expect(tickAction(s, until, true)).toBe('open-next');
    expect(tickAction(s, until, false)).toBe('pause-feeder');
    pause(s, 'feeder', until);
    expect(pause(s, 'host', until + 1)).toEqual({ ok: true, changed: true });
    expect(s.paused).toBe('host');
    expect(pause(s, 'feeder', until + 2)).toEqual({ ok: true, changed: false });
    expect(s.paused).toBe('host');
  });

  it('sala parada expira; rodando nunca', () => {
    const s = room();
    expect(isExpired(s, T0 + 24 * 3_600_000)).toBe(true);
    openNext(s, T0, null, seeded(1));
    expect(isExpired(s, T0 + 48 * 3_600_000)).toBe(false);
  });
});

describe('subathon: o que o overlay vê (sem gabarito antes do fechamento)', () => {
  it('pergunta aberta: só o enunciado; fechada: só as 3 mais raras e o resumo', () => {
    const s = room();
    openNext(s, T0, null, seeded(4));
    s.round!.promptId = P.id;
    const names = P.answers.map((a) => a.name);
    const open = JSON.stringify(feederView(s, T0, {}));
    for (const n of names) expect(open).not.toContain(`"${n}"`);
    expect(JSON.parse(open).round.rarest).toBeUndefined();
    expect(JSON.parse(open).round.prompt.hint).toBe('');
    closeQuestion(s, s.round!.end, [vote('1', P.answers[0].name, T0 + 10, 'Ana')], {});
    const closed = feederView(s, T0, {}) as any;
    expect(closed.round.rarest).toHaveLength(3);
    const rarities = [...P.answers].sort((a, b) => a.rarity - b.rarity).slice(0, 3).map((a) => a.id);
    expect(closed.round.rarest.map((a: { id: string }) => a.id)).toEqual(rarities);
    expect(closed.round.stats.firstRight).toEqual(['Ana']);
    // O painel do host também não ganha o gabarito inteiro.
    const host = JSON.stringify(hostView(s, T0, {}, { feederOnline: true, feederSeen: T0 }));
    const others = P.answers.filter((a) => !rarities.includes(a.id) && a.name !== P.answers[0].name);
    for (const a of others) expect(host).not.toContain(`"${a.name}"`);
  });
});
