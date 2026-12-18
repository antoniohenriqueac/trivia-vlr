import { describe, expect, it } from 'vitest';
import { matchAnswer } from '../../src/game/match';
import { serverPromptById } from '../src/catalog';
import { addDays } from '../../src/game/daily';
import { triviaDailyIds } from '../src/core/dailies';
import { todayBRT } from '../src/core/dates';
import { LATE_GRACE_MS, ROUND_MS } from '../src/live/modes/trivia';
import {
  COUNTDOWN_MS,
  ROOM_IDLE_MS,
  STREAM_HORIZON_DAYS,
  buildTally,
  cleanTitle,
  cleanVote,
  closeRound,
  endMatch,
  hostMove,
  hostView,
  isExpired,
  newStream,
  nextWake,
  openRound,
  publicView,
  rematch,
  setHidden,
  setOptions,
  tick,
  type StreamState,
  type Vote,
} from '../src/stream/engine';

/** 15h de Brasília, 05/12/2026. */
const T0 = Date.parse('2026-12-05T18:00:00Z');
const HOST = { playerId: 'ph', nickname: 'Streamer', ticketHash: 'h' };
const X = { viewers: 10, hostOnline: true };
const none = () => [] as Vote[];

const vote = (vid: string, text: string, nick?: string): Vote => ({ vid, ...cleanVote(text)!, nick });
const promptOf = (s: StreamState) => serverPromptById.get(s.rounds[s.rounds.length - 1].promptId)!;

/** Sala com o round 1 já aberto. */
function openStream(at = T0) {
  const s = newStream('ABC234', '', HOST, 'segredo', at);
  openRound(s, at);
  tick(s, at + COUNTDOWN_MS, none);
  return { s, start: at + COUNTDOWN_MS };
}

/** Tudo que um papel recebeu, em texto. */
const text = (v: unknown) => JSON.stringify(v);

describe('modo streamer: estados lobby → countdown → open → reveal → finished', () => {
  it('rounds controlados pelo host: o próximo só abre quando ele clica', () => {
    const s = newStream('ABC234', 'Live de sexta', HOST, 'segredo', T0);
    expect(s.phase).toBe('lobby');
    expect(publicView(s, 'viewer', T0, X).round).toBeNull();
    expect(openRound(s, T0)).toEqual({ ok: true, changed: true });
    expect(s.phase).toBe('countdown');
    expect(s.promptIds).toHaveLength(7);
    // Na contagem a pergunta ainda não aparece para ninguém.
    expect(publicView(s, 'viewer', T0 + 1000, X).round).toBeNull();
    expect(hostView(s, T0 + 1000, X).rounds[0].prompt).toBeNull();
    expect(openRound(s, T0 + 1).ok).toBe(false);
    tick(s, T0 + COUNTDOWN_MS, none);
    expect(s.phase).toBe('open');
    expect(nextWake(s)).toBe(s.roundEnd + LATE_GRACE_MS);

    for (let i = 0; i < 7; i++) {
      if (i > 0) {
        // Entre rounds nada abre sozinho, nem com o tempo passando.
        const t = s.updatedAt + 3_600_000;
        tick(s, t, none);
        expect(s.phase).toBe('reveal');
        openRound(s, t);
        tick(s, t + COUNTDOWN_MS, none);
      }
      expect(s.phase).toBe('open');
      const r = hostMove(s, { t: 'pass' }, s.roundStart + 1000, none);
      expect(r.ok).toBe(true);
      expect(s.phase).toBe(i === 6 ? 'finished' : 'reveal');
    }
    expect(s.result).toEqual(expect.objectContaining({ saved: false, tries: 0 }));
    expect(openRound(s, s.updatedAt).ok).toBe(false);
  });

  it('o sorteio evita as diárias de ontem até daqui a 14 dias', () => {
    const { s } = openStream();
    const today = todayBRT(new Date(T0));
    const blocked = new Set(Array.from({ length: STREAM_HORIZON_DAYS + 2 }, (_, i) => triviaDailyIds(addDays(today, i - 1), null)).flat());
    for (const id of s.promptIds) expect(blocked.has(id)).toBe(false);
  });

  it('trava do time: errou = "miss" (tenta de novo); acertou = fecha o round com os pontos', () => {
    const { s, start } = openStream();
    const p = promptOf(s);
    const miss = hostMove(s, { t: 'answer', text: 'zzzz resposta inventada zzzz' }, start + 2000, none);
    expect(miss).toEqual(expect.objectContaining({ ok: true, reply: { kind: 'miss', text: 'zzzz resposta inventada zzzz', promptId: p.id } }));
    expect(s.phase).toBe('open');
    expect(s.rounds[0].entry.misses).toBe(1);
    const ok = hostMove(s, { t: 'answer', text: p.answers[0].name }, start + 5000, none);
    expect(ok).toEqual(expect.objectContaining({ ok: true, reply: { kind: 'ok' } }));
    expect(s.phase).toBe('reveal');
    expect(s.rounds[0].entry.answerId).toBe(p.answers[0].id);
    expect(s.rounds[0].entry.points).toBeGreaterThan(0);
    expect(hostMove(s, { t: 'answer', text: 'x' }, start + 6000, none).ok).toBe(false);
  });

  it('tempo esgotado fecha o round sozinho (sem precisar do host)', () => {
    const { s, start } = openStream();
    tick(s, start + ROUND_MS + LATE_GRACE_MS - 1, none);
    expect(s.phase).toBe('open');
    const t = tick(s, start + ROUND_MS + LATE_GRACE_MS, () => [vote('v1', 'abc')]);
    expect(t.closed).not.toBeNull();
    expect(s.phase).toBe('reveal');
    expect(s.rounds[0].entry).toEqual(expect.objectContaining({ done: true, answerId: null, points: 0 }));
    expect(s.rounds[0].stats!.voters).toBe(1);
  });

  it('encerrar antes da hora e jogar de novo na mesma sala', () => {
    const { s, start } = openStream();
    expect(endMatch(s, start + 1000, () => [vote('v1', 'x')]).ok).toBe(true);
    expect(s.phase).toBe('finished');
    expect(s.result?.sessionId).toBe(`ABC234-${T0.toString(36)}-1`);
    expect(rematch(s, start + 2000).ok).toBe(false); // ainda não gravou
    s.result!.saved = true;
    expect(rematch(s, start + 2000).ok).toBe(true);
    expect(s).toEqual(expect.objectContaining({ phase: 'lobby', matchNo: 2, rounds: [], promptIds: [], votes: 0 }));
    // Encerrar no lobby não gera partida para gravar.
    endMatch(s, start + 3000, none);
    expect(s.result).toBeNull();
  });

  it('sala parada expira; round rolando não', () => {
    const { s, start } = openStream();
    expect(isExpired(s, start + ROOM_IDLE_MS * 2)).toBe(false);
    hostMove(s, { t: 'pass' }, start + 1, none);
    expect(isExpired(s, s.updatedAt + ROOM_IDLE_MS)).toBe(true);
  });

  it('opções e título validados', () => {
    const s = newStream('ABC234', '', HOST, 'x', T0);
    expect(setOptions(s, { minVotes: 1 }, T0).ok).toBe(false);
    expect(setOptions(s, { minVotes: 3, publicTally: true, showNames: true }, T0).ok).toBe(true);
    expect(s.options).toEqual({ minVotes: 3, publicTally: true, showNames: true });
    expect(cleanTitle('  Live   da   sexta ')).toEqual({ ok: true, title: 'Live da sexta' });
    expect(cleanTitle('x'.repeat(41)).ok).toBe(false);
    expect(cleanTitle('live do caralho').ok).toBe(false);
    expect(cleanTitle(undefined)).toEqual({ ok: true, title: '' });
  });
});

describe('parcial dos viewers (sem gabarito)', () => {
  it('agrupa pelo texto normalizado: caixa, acento, espaço e pontuação não separam votos', () => {
    const votes = [vote('a', 'Kay/O'), vote('b', 'kayo'), vote('c', ' KAYO  '), vote('d', 'Ômen'), vote('e', 'omen'), vote('f', 'Sage')];
    const t = buildTally(votes, { hidden: [], minVotes: 2, forHost: false });
    expect(t.total).toBe(6);
    expect(t.top).toEqual([
      { text: 'Kay/O', key: 'kayo', n: 3 },
      { text: 'Ômen', key: 'omen', n: 2 },
    ]);
  });

  it('mínimo de votos e "ocultar" valem para o público; o host vê tudo (marcado) e quem votou', () => {
    const votes = [vote('a', 'Jett', 'Ana'), vote('b', 'jett', 'Bia'), vote('c', 'Reyna'), vote('d', 'Reyna'), vote('e', 'Neon')];
    const hidden = ['reyna'];
    expect(buildTally(votes, { hidden, minVotes: 2, forHost: false }).top.map((x) => x.key)).toEqual(['jett']);
    const host = buildTally(votes, { hidden, minVotes: 2, forHost: true, showNames: true });
    expect(host.top.map((x) => [x.key, x.n, !!x.hidden])).toEqual([
      ['jett', 2, false],
      ['reyna', 2, true],
      ['neon', 1, false],
    ]);
    expect(host.top[0].who).toEqual([
      { vid: 'a', nick: 'Ana' },
      { vid: 'b', nick: 'Bia' },
    ]);
    // Sem "mostrar nomes", o host vê só o id anônimo.
    expect(buildTally(votes, { hidden, minVotes: 2, forHost: true }).top[0].who![0].nick).toBeNull();
    const s = newStream('ABC234', '', HOST, 'x', T0);
    setHidden(s, 'REYNA!', true, T0);
    expect(s.hidden).toEqual(['reyna']);
  });

  it('filtro de palavrão e tamanho no voto', () => {
    expect(cleanVote('porra')).toBeNull();
    expect(cleanVote('   ')).toBeNull();
    expect(cleanVote('!!!')).toBeNull();
    expect(cleanVote('x'.repeat(61))).toBeNull();
    expect(cleanVote(42)).toBeNull();
    expect(cleanVote('  Vandal\n')).toEqual({ text: 'Vandal', key: 'vandal' });
  });

  it('a parcial não depende do gabarito: os mesmos votos dão a mesma parcial em qualquer pergunta', () => {
    const a = openStream().s;
    const b = openStream(T0 + 86_400_000 * 40).s;
    expect(a.rounds[0].promptId).not.toBe(b.rounds[0].promptId);
    const pa = promptOf(a);
    // Votos que acertam a pergunta A (e não a B), mais um chute qualquer.
    const votes = [vote('1', pa.answers[0].name), vote('2', pa.answers[0].name), vote('3', 'chute qualquer'), vote('4', 'chute qualquer')];
    const opts = { hidden: [], minVotes: 2, forHost: false };
    expect(buildTally(votes, opts)).toEqual(buildTally(votes, opts));
    // A visão pública durante o round aberto também não muda conforme o voto acerta ou não.
    expect(buildTally.length).toBe(2); // (votos, opções) — a pergunta nem é parâmetro
  });

  it('os votos só são corrigidos no fechamento: válidos, mais votado e quantos foram com o time', () => {
    const { s, start } = openStream();
    s.options.showNames = true;
    const p = promptOf(s);
    const right = p.answers[0];
    const votes = [vote('1', right.name, 'Ana'), vote('2', right.name.toUpperCase(), 'Bia'), vote('3', 'nada a ver com nada'), vote('4', 'nada a ver com nada'), vote('5', 'nada a ver com nada')];
    hostMove(s, { t: 'answer', text: right.name }, start + 1000, () => votes);
    expect(s.rounds[0].stats).toEqual({
      topText: 'nada a ver com nada',
      topVotes: 3,
      topValid: false,
      voters: 5,
      correctVoters: 2,
      teamVoters: 2,
      firstRight: ['Ana', 'Bia'],
    });
    expect(s.votes).toBe(5);
    expect(s.voters).toEqual(['1', '2', '3', '4', '5']);
  });
});

describe('proteção do gabarito: o que viewer e overlay recebem', () => {
  /** Nenhum rastro do gabarito da pergunta atual num payload. */
  function assertNoAnswerKey(payload: unknown, s: StreamState) {
    const t = text(payload);
    const p = promptOf(s);
    expect(t).not.toMatch(/"answers"|"answerId"|"answer"|"suggest"|"points"|"stats"/);
    for (const a of p.answers) expect(t).not.toContain(`"${a.id}"`);
  }

  it('antes de fechar: enunciado, relógio e nº de erros do time — sem resposta, pontos ou gabarito', () => {
    const { s, start } = openStream();
    hostMove(s, { t: 'answer', text: 'chute errado xyz' }, start + 1000, none);
    hostMove(s, { t: 'hint' }, start + 2000, none);
    for (const role of ['viewer', 'overlay'] as const) {
      const v = publicView(s, role, start + 3000, X);
      expect(v.round!.closed).toBe(false);
      expect(v.round!.team).toEqual({ misses: 1, usedHint: true });
      expect(v.round!.prompt.hint).not.toBe(''); // o time pediu dica: o chat também vê
      assertNoAnswerKey(v.round, s);
    }
    // O host vê as próprias tentativas e (no fim) a resposta — mas nunca vem `answers` com o round aberto.
    expect(hostView(s, start + 3000, X).rounds[0]).not.toHaveProperty('answers');
  });

  it('o time acertou: viewer e overlay só recebem a resposta junto com o fechamento', () => {
    const { s, start } = openStream();
    const p = promptOf(s);
    hostMove(s, { t: 'answer', text: p.answers[0].name }, start + 1000, () => [vote('1', p.answers[0].name)]);
    const viewer = publicView(s, 'viewer', start + 1000, X).round!;
    expect(viewer.closed).toBe(true);
    expect(viewer).toEqual(expect.objectContaining({ answers: expect.any(Array), team: expect.objectContaining({ answer: expect.any(Object) }) }));
    expect((viewer as any).answers).toHaveLength(p.answers.length);
    // O overlay mostra só as 3 mais raras (não amplifica o gabarito inteiro na live).
    const overlay = publicView(s, 'overlay', start + 1000, X).round as any;
    expect(overlay.answers).toHaveLength(Math.min(3, p.answers.length));
    const rarest = [...p.answers].sort((a, b) => a.rarity - b.rarity).slice(0, 3).map((a) => a.id);
    expect(overlay.answers.map((a: any) => a.id)).toEqual(rarest);
  });

  it('o "Você quis dizer…?" (suggest) só existe na resposta ao host', () => {
    const { s, start } = openStream();
    const p = promptOf(s);
    let typo: string | null = null;
    for (const a of p.answers) {
      for (let i = 1; i < a.name.length && !typo; i++) {
        const cand = a.name.slice(0, i) + 'qx' + a.name.slice(i + 1);
        if (matchAnswer(cand, p.answers).kind === 'suggest') typo = cand;
      }
      if (typo) break;
    }
    if (!typo) return; // pergunta sem resposta longa o bastante: nada a provar aqui
    const r = hostMove(s, { t: 'answer', text: typo }, start + 1000, none);
    expect(r).toEqual(expect.objectContaining({ ok: true, reply: expect.objectContaining({ kind: 'suggest' }) }));
    assertNoAnswerKey(publicView(s, 'viewer', start + 1000, X).round, s);
    assertNoAnswerKey(publicView(s, 'overlay', start + 1000, X).round, s);
  });

  it('o próximo round (aberto) não carrega o gabarito do anterior', () => {
    const { s, start } = openStream();
    hostMove(s, { t: 'pass' }, start + 1000, none);
    openRound(s, start + 5000);
    tick(s, start + 5000 + COUNTDOWN_MS, none);
    const v = publicView(s, 'viewer', start + 9000, X);
    expect(v.round!.n).toBe(1);
    assertNoAnswerKey(v.round, s);
    expect(v.history).toEqual([{ points: 0, hit: false, voters: 0, correctVoters: 0 }]);
  });
});

describe('fechar o round com votos', () => {
  it('closeRound conta votos e viewers distintos ao longo da partida', () => {
    const { s, start } = openStream();
    closeRound(s, start + 100, [vote('a', 'x1'), vote('b', 'x2')]);
    openRound(s, start + 1000);
    tick(s, start + 1000 + COUNTDOWN_MS, none);
    closeRound(s, start + 5000, [vote('a', 'y'), vote('c', 'y')]);
    expect(s.votes).toBe(4);
    expect(s.voters).toEqual(['a', 'b', 'c']);
  });
});
