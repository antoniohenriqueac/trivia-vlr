import { describe, expect, it } from 'vitest';
import { serverPromptById, serverPrompts } from '../src/catalog';
import { dailyPromptIds } from '../src/core/trivia';
import {
  ABANDON_MS,
  ABANDON_DUELO_MS,
  abandonMs,
  COUNTDOWN_MS,
  ROOM_IDLE_MS,
  compareKeys,
  forfeit,
  isExpired,
  join,
  move,
  newRoom,
  nextWake,
  requestRematch,
  setConnected,
  setReady,
  tick,
  view,
  type LiveMode,
  type RoomState,
  newRankedRoom,
} from '../src/live/engine';
import { RULES } from '../src/live/modes';
import { LATE_GRACE_MS, REVEAL_MS, ROUND_MS, livePromptIds, type TriviaGame } from '../src/live/modes/trivia';
import { liveSecretPlayer, type JogadorGame } from '../src/live/modes/jogador';
import { LETRAS, lettersToOrder, liveTop5Round, type Top5Game } from '../src/live/modes/top5';
import { addDays } from '../../src/game/daily';
import { jogadorDoDia, MAX_PALPITES } from '../../src/game/jogador';
import { players } from '../data/players';
import { top5DoDia, MAX_TENTATIVAS } from '../../src/game/top5';
import { top5Rounds } from '../data/top5';

/** 15h de Brasília, 05/12/2026. */
const T0 = Date.parse('2026-12-05T18:00:00Z');
const A = { playerId: 'pa', nickname: 'Ana', ticketHash: 'ha' };
const B = { playerId: 'pb', nickname: 'Beto', ticketHash: 'hb' };

/** Sala com os dois conectados e prontos; devolve o instante da largada. */
function startRoom(mode: LiveMode, at = T0): { s: RoomState; start: number } {
  const s = newRoom('ABC234', mode, A, at);
  join(s, B, at);
  setConnected(s, 0, true, at);
  setConnected(s, 1, true, at);
  setReady(s, 0, true, at, RULES);
  setReady(s, 1, true, at, RULES);
  const start = s.startsAt!;
  tick(s, start, RULES);
  return { s, start };
}

describe('sala: estados created → waiting → ready → playing → finished', () => {
  it('percorre o fluxo com largada sincronizada', () => {
    const s = newRoom('ABC234', 'top5', A, T0);
    expect(s.phase).toBe('created');
    expect(setReady(s, 0, true, T0, RULES)).toEqual({ ok: false, error: 'espere o oponente entrar na sala' });

    expect(join(s, B, T0 + 1000)).toEqual({ ok: true, seat: 1, rejoined: false });
    expect(s.phase).toBe('waiting');
    // Terceiro não entra; quem já está volta para o mesmo assento.
    expect(join(s, { playerId: 'pc', nickname: 'Caio', ticketHash: 'hc' }, T0).ok).toBe(false);
    expect(join(s, { ...A, ticketHash: 'novo' }, T0)).toEqual({ ok: true, seat: 0, rejoined: true });
    expect(s.seats[0].ticketHash).toBe('novo');

    setReady(s, 0, true, T0 + 2000, RULES);
    expect(s.phase).toBe('waiting');
    setReady(s, 1, true, T0 + 3000, RULES);
    expect(s.phase).toBe('ready');
    expect(s.startsAt).toBe(T0 + 3000 + COUNTDOWN_MS);
    // Na contagem regressiva o desafio ainda não aparece, e jogada é recusada.
    expect(view(s, 0, T0 + 3500, RULES).game).toBeNull();
    expect(move(s, 0, { t: 'order', order: 'abcde' }, T0 + 3500, RULES).ok).toBe(false);

    expect(tick(s, s.startsAt!, RULES)).toBe(true);
    expect(s.phase).toBe('playing');
    expect(view(s, 0, s.startsAt!, RULES).game).not.toBeNull();
    expect(nextWake(s, RULES)).toBe(s.startsAt! + RULES.top5.maxMs);
  });

  it('quem cai antes da largada perde o "pronto"', () => {
    const s = newRoom('ABC234', 'trivia', A, T0);
    join(s, B, T0);
    setConnected(s, 0, true, T0);
    setReady(s, 0, true, T0, RULES);
    setConnected(s, 0, false, T0 + 10);
    expect(s.seats[0].ready).toBe(false);
    setReady(s, 1, true, T0 + 20, RULES);
    expect(s.phase).toBe('waiting');
  });

  it('desconectar por mais de ABANDON_MS durante a partida = derrota por abandono', () => {
    const { s, start } = startRoom('jogador');
    setConnected(s, 1, false, start + 1000);
    expect(nextWake(s, RULES)).toBe(start + 1000 + ABANDON_MS);
    tick(s, start + ABANDON_MS, RULES);
    expect(s.phase).toBe('playing'); // ainda dentro da tolerância
    tick(s, start + 1000 + ABANDON_MS, RULES);
    expect(s.phase).toBe('finished');
    expect(s.result!.winner).toBe(0);
    expect(s.result!.reason).toBe('abandono');
    expect(s.result!.outcomes.map((o) => [o.result, o.status])).toEqual([
      ['win', 'ok'],
      ['loss', 'abandono'],
    ]);
  });

  it('reconectar dentro da tolerância não perde a partida', () => {
    const { s, start } = startRoom('jogador');
    setConnected(s, 1, false, start + 1000);
    setConnected(s, 1, true, start + 30_000);
    tick(s, start + 1000 + ABANDON_MS + 1, RULES);
    expect(s.phase).toBe('playing');
  });

  it('os dois somem = os dois perdem', () => {
    const { s, start } = startRoom('top5');
    setConnected(s, 0, false, start);
    setConnected(s, 1, false, start);
    tick(s, start + ABANDON_MS, RULES);
    expect(s.result!.winner).toBeNull();
    expect(s.result!.reason).toBe('abandono_duplo');
    expect(s.result!.outcomes.map((o) => o.result)).toEqual(['loss', 'loss']);
  });

  it('desistir = derrota na hora', () => {
    const { s, start } = startRoom('trivia');
    expect(forfeit(s, 0, start + 5000, RULES).ok).toBe(true);
    expect(s.result!.winner).toBe(1);
    expect(s.result!.reason).toBe('desistencia');
    expect(forfeit(s, 0, start + 6000, RULES).ok).toBe(false);
  });

  it('tempo esgotado: quem não terminou perde para quem terminou', () => {
    const { s, start } = startRoom('jogador');
    const g = s.game as JogadorGame;
    const wrong = players.filter((p) => p.id !== g.secretId).slice(0, MAX_PALPITES);
    for (const p of wrong) move(s, 0, { t: 'guess', id: p.id }, start + 1000, RULES);
    move(s, 1, { t: 'guess', id: wrong[0].id }, start + 1000, RULES);
    tick(s, start + RULES.jogador.maxMs, RULES);
    expect(s.phase).toBe('finished');
    expect(s.result!.winner).toBe(0);
    expect(s.result!.reason).toBe('tempo_esgotado');
    expect(s.result!.outcomes[1].status).toBe('tempo');
  });

  it('revanche: só quando os dois pedem, e os dois confirmam "pronto" de novo', () => {
    const { s, start } = startRoom('top5');
    expect(requestRematch(s, 0, start).ok).toBe(false); // ainda jogando
    forfeit(s, 1, start + 100, RULES);
    const firstGame = s.result!;
    requestRematch(s, 0, start + 200);
    expect(s.phase).toBe('finished');
    expect(s.rematch).toEqual([0]);
    requestRematch(s, 0, start + 250); // repetir não conta duas vezes
    expect(s.phase).toBe('finished');
    requestRematch(s, 1, start + 300);
    expect(s.phase).toBe('waiting');
    expect(s.matchNo).toBe(2);
    expect(s.result).toBeNull();
    expect(s.seats.every((p) => !p.ready)).toBe(true);
    setReady(s, 0, true, start + 400, RULES);
    setReady(s, 1, true, start + 500, RULES);
    expect(s.phase).toBe('ready');
    // Partida nova com semente nova (id diferente).
    tick(s, s.startsAt!, RULES);
    forfeit(s, 0, s.startsAt! + 10, RULES);
    expect(s.result!.matchId).not.toBe(firstGame.matchId);
  });

  it('sala parada expira; partida rolando não', () => {
    const s = newRoom('ABC234', 'trivia', A, T0);
    expect(isExpired(s, T0 + ROOM_IDLE_MS - 1)).toBe(false);
    expect(isExpired(s, T0 + ROOM_IDLE_MS)).toBe(true);
    expect(nextWake(s, RULES)).toBe(T0 + ROOM_IDLE_MS);
    const { s: p } = startRoom('trivia');
    expect(isExpired(p, T0 + ROOM_IDLE_MS * 2)).toBe(false);
  });

  it('desempate genérico: comparação lexicográfica das chaves', () => {
    expect(compareKeys([1, 0, -3], [1, 0, -4])).toEqual({ cmp: 1, index: 2 });
    expect(compareKeys([500, -10_000], [500, -9_000])).toEqual({ cmp: -1, index: 1 });
    expect(compareKeys([2, 1], [2, 1])).toEqual({ cmp: 0, index: -1 });
  });

  it('a visão de cada um não mostra o id dos jogadores nem o ingresso', () => {
    const { s, start } = startRoom('trivia');
    const txt = JSON.stringify(view(s, 0, start, RULES));
    expect(txt).not.toContain('"pa"');
    expect(txt).not.toContain('"hb"');
    expect(txt).not.toContain('playerId');
    expect(view(s, 1, start, RULES).you).toBe(1);
  });

  it('a foto de cada um vai na visão de qualquer sala (não só do ranked) e acompanha quem volta', () => {
    const s = newRoom('ABC234', 'duelo', { playerId: 'pa', nickname: 'Ana', ticketHash: 'ha', avatar: 'av:1-2-3' }, T0);
    join(s, { playerId: 'pb', nickname: 'Beto', ticketHash: 'hb' }, T0);
    expect(view(s, 0, T0, RULES).avatars).toEqual(['av:1-2-3', null]);
    // Voltou com outra foto (ou de outro aparelho): a sala passa a mostrar a nova.
    join(s, { playerId: 'pb', nickname: 'Beto', ticketHash: 'hb2', avatar: 'https://cdn.exemplo/b.png' }, T0);
    expect(view(s, 1, T0, RULES).avatars).toEqual(['av:1-2-3', 'https://cdn.exemplo/b.png']);
  });

  it('o avatar pixel salvo de cada um vai na visão (o boneco do placar e da vitória, mesmo com foto)', () => {
    const s = newRoom('ABC234', 'duelo', { playerId: 'pa', nickname: 'Ana', ticketHash: 'ha', pixel: 'av:x:4.7.10.8.1.2.4.0~28' }, T0);
    join(s, { playerId: 'pb', nickname: 'Beto', ticketHash: 'hb' }, T0);
    expect(view(s, 1, T0, RULES).pixels).toEqual(['av:x:4.7.10.8.1.2.4.0~28', null]);
    join(s, { playerId: 'pb', nickname: 'Beto', ticketHash: 'hb2', pixel: 'av:x:1.0.0.0.0.0.0.0' }, T0);
    expect(view(s, 0, T0, RULES).pixels).toEqual(['av:x:4.7.10.8.1.2.4.0~28', 'av:x:1.0.0.0.0.0.0.0']);
    // Do ranked: a fila manda; o que não é um código pixel fica de fora.
    const r = newRankedRoom('ABC235', 'duelo', [{ playerId: 'pa', nickname: 'Ana', ticketHash: 'ha' }, { playerId: 'pb', nickname: 'Beto', ticketHash: 'hb' }], [], T0, [], [], ['av:x:2.0.0.0.0.0.0.0', '<script>']);
    expect(view(r, 0, T0, RULES).pixels).toEqual(['av:x:2.0.0.0.0.0.0.0', null]);
  });
});

// ------------------------------------------------------------------ Trivia

describe('Trivia 1x1', () => {
  const answerOf = (g: TriviaGame, i = 0) => serverPromptById.get(g.promptIds[g.round])!.answers[i];

  it('mesmas perguntas para os dois e nunca as da diária (ontem, hoje, amanhã)', () => {
    for (let d = 0; d < 40; d++) {
      const at = T0 + d * 86_400_000;
      const ids = livePromptIds(`seed-${d}`, at);
      expect(ids).toHaveLength(7);
      expect(new Set(ids).size).toBe(7);
      const today = new Date(at - 3 * 3_600_000).toISOString().slice(0, 10);
      for (const k of [-1, 0, 1]) for (const id of dailyPromptIds(addDays(today, k), serverPrompts)) expect(ids).not.toContain(id);
    }
    const { s } = startRoom('trivia');
    expect(view(s, 0, T0, RULES).game).toEqual(expect.objectContaining({ total: 7 }));
    expect((view(s, 0, T0 + COUNTDOWN_MS, RULES).game as any).rounds[0].promptId).toBe((view(s, 1, T0 + COUNTDOWN_MS, RULES).game as any).rounds[0].promptId);
  });

  it('confere a resposta no servidor; "Você quis dizer" só vale confirmado', () => {
    const { s, start } = startRoom('trivia');
    const g = s.game as TriviaGame;
    const a = answerOf(g);
    expect(move(s, 0, { t: 'answer', text: 'zzzz nada a ver' }, start + 2000, RULES)).toEqual({ ok: true, changed: true, reply: { kind: 'miss', text: 'zzzz nada a ver', promptId: g.promptIds[0] } });
    const long = serverPromptById.get(g.promptIds[0])!.answers.find((x) => x.name.length >= 9);
    if (long) {
      // Erro grande demais para valer direto, mas perto o bastante para sugerir.
      const typo = long.name.slice(0, -3) + 'xyz';
      const r = move(s, 1, { t: 'answer', text: typo }, start + 2500, RULES) as any;
      if (r.reply?.kind === 'suggest') {
        expect(g.entries[0][1].done).toBe(false);
        move(s, 1, { t: 'answer', text: typo, confirm: true }, start + 3000, RULES);
        expect(g.entries[0][1].answerId).toBe(r.reply.answerId);
      }
    }
    move(s, 0, { t: 'answer', text: a.name.toUpperCase() }, start + 4000, RULES);
    expect(g.entries[0][0].answerId).toBe(a.id);
    expect(g.entries[0][0].elapsedMs).toBe(4000);
    expect(move(s, 0, { t: 'answer', text: a.name }, start + 4100, RULES).ok).toBe(false);
  });

  it('oponente ao vivo: vê se já respondeu e os pontos, mas não a resposta antes de o round fechar', () => {
    const { s, start } = startRoom('trivia');
    const g = s.game as TriviaGame;
    move(s, 0, { t: 'answer', text: answerOf(g).name }, start + 3000, RULES);
    const forB = view(s, 1, start + 3000, RULES).game as any;
    expect(forB.rounds[0].opp.done).toBe(true);
    expect(forB.rounds[0].opp.points).toBeGreaterThan(0);
    expect(forB.rounds[0].opp.answerId).toBeNull();
    expect(forB.scores[0]).toBe(forB.rounds[0].opp.points);
    // Perguntas futuras não aparecem.
    expect(forB.rounds).toHaveLength(1);
  });

  it('round fecha quando os dois respondem ou no fim do relógio; a pausa é igual para os dois', () => {
    const { s, start } = startRoom('trivia');
    const g = s.game as TriviaGame;
    move(s, 0, { t: 'answer', text: answerOf(g).name }, start + 3000, RULES);
    move(s, 1, { t: 'pass' }, start + 5000, RULES);
    expect(g.revealUntil).toBe(start + 5000 + REVEAL_MS);
    tick(s, start + 5000 + REVEAL_MS, RULES);
    expect(g.round).toBe(1);
    expect(g.roundStart).toBe(start + 5000 + REVEAL_MS);
    // Round 2: ninguém responde; fecha no relógio (com a folga de latência).
    const r2 = g.roundStart;
    tick(s, r2 + ROUND_MS, RULES);
    expect(g.revealUntil).toBeNull();
    tick(s, r2 + ROUND_MS + LATE_GRACE_MS, RULES);
    expect(g.revealUntil).not.toBeNull();
    expect(g.entries[1].every((e) => e.done && e.answerId === null)).toBe(true);
  });

  it('dica custa 20%; ganha quem fizer mais pontos; empate desempata no tempo', () => {
    const { s, start } = startRoom('trivia');
    const g = s.game as TriviaGame;
    let t = start;
    for (let r = 0; r < 7; r++) {
      t = g.roundStart;
      const a = answerOf(g);
      move(s, 0, { t: 'answer', text: a.name }, t + 2000, RULES);
      move(s, 1, { t: 'answer', text: a.name }, t + 3000, RULES); // mesma resposta, mais devagar
      if (s.phase === 'playing') tick(s, g.revealUntil!, RULES);
    }
    expect(s.phase).toBe('finished');
    const [o0, o1] = s.result!.outcomes;
    expect(o0.score).toBe(o1.score);
    expect(s.result!.winner).toBe(0);
    expect(s.result!.reason).toBe('tempo');

    const { s: s2, start: st2 } = startRoom('trivia');
    const g2 = s2.game as TriviaGame;
    move(s2, 0, { t: 'hint' }, st2 + 500, RULES);
    move(s2, 0, { t: 'answer', text: answerOf(g2).name }, st2 + 1000, RULES);
    move(s2, 1, { t: 'answer', text: answerOf(g2).name }, st2 + 9000, RULES);
    expect(g2.entries[0][0].points).toBeLessThan(g2.entries[0][1].points);
  });
});

// ------------------------------------------------------------------ Jogador do dia

describe('Jogador do dia 1x1', () => {
  it('o servidor sorteia um jogador que NÃO é o da diária (ontem, hoje, amanhã)', () => {
    for (let d = 0; d < 120; d++) {
      const at = T0 + d * 86_400_000;
      const today = new Date(at - 3 * 3_600_000).toISOString().slice(0, 10);
      const secret = liveSecretPlayer(`seed-${d}`, at);
      for (const k of [-1, 0, 1]) expect(secret).not.toBe(jogadorDoDia(addDays(today, k), players).id);
    }
  });

  function play(s: RoomState, seat: number, ids: string[], at: number) {
    for (const id of ids) expect(move(s, seat, { t: 'guess', id }, at, RULES).ok).toBe(true);
  }

  it('ganha quem acerta com menos palpites; o oponente só vê quantos você usou', () => {
    const { s, start } = startRoom('jogador');
    const g = s.game as JogadorGame;
    const wrong = players.filter((p) => p.id !== g.secretId).map((p) => p.id);
    play(s, 0, [wrong[0], wrong[1], g.secretId], start + 5000);
    const forB = view(s, 1, start + 5000, RULES).game as any;
    expect(forB.opp).toEqual({ count: 3, done: true, solved: true });
    expect(JSON.stringify(forB)).not.toContain(g.secretId);
    play(s, 1, [wrong[2], g.secretId], start + 60_000);
    expect(s.phase).toBe('finished');
    expect(s.result!.winner).toBe(1);
    expect(s.result!.reason).toBe('tentativas');
    expect((view(s, 0, start + 60_000, RULES).game as any).secretId).toBe(g.secretId);
  });

  it('mesmo número de palpites: desempata no tempo', () => {
    const { s, start } = startRoom('jogador');
    const g = s.game as JogadorGame;
    const wrong = players.filter((p) => p.id !== g.secretId).map((p) => p.id);
    play(s, 1, [wrong[0], g.secretId], start + 20_000);
    play(s, 0, [wrong[1], g.secretId], start + 30_000);
    expect(s.result!.winner).toBe(1);
    expect(s.result!.reason).toBe('tempo');
  });

  it('recusa jogador desconhecido, repetido e palpite depois de terminar', () => {
    const { s, start } = startRoom('jogador');
    const g = s.game as JogadorGame;
    expect(move(s, 0, { t: 'guess', id: 'nao-existe' }, start, RULES).ok).toBe(false);
    const other = players.find((p) => p.id !== g.secretId)!.id;
    move(s, 0, { t: 'guess', id: other }, start, RULES);
    expect(move(s, 0, { t: 'guess', id: other }, start, RULES)).toEqual({ ok: false, error: 'você já chutou esse jogador' });
    move(s, 0, { t: 'guess', id: g.secretId }, start, RULES);
    expect(move(s, 0, { t: 'guess', id: players[5].id }, start, RULES).ok).toBe(false);
  });

  it('ninguém acerta e os dois gastam os palpites = empate', () => {
    const { s, start } = startRoom('jogador');
    const g = s.game as JogadorGame;
    const wrong = players.filter((p) => p.id !== g.secretId).map((p) => p.id);
    play(s, 0, wrong.slice(0, MAX_PALPITES), start + 1000);
    play(s, 1, wrong.slice(10, 10 + MAX_PALPITES), start + 2000);
    expect(s.result!.winner).toBeNull();
    expect(s.result!.reason).toBe('empate');
    expect(s.result!.outcomes.map((o) => o.result)).toEqual(['draw', 'draw']);
  });
});

// ------------------------------------------------------------------ Top 5

describe('Top 5 1x1', () => {
  it('a rodada nunca é a do Top 5 diário (ontem, hoje, amanhã)', () => {
    for (let d = 0; d < 120; d++) {
      const at = T0 + d * 86_400_000;
      const today = new Date(at - 3 * 3_600_000).toISOString().slice(0, 10);
      const id = liveTop5Round(`seed-${d}`, at);
      for (const k of [-1, 0, 1]) expect(id).not.toBe(top5DoDia(addDays(today, k), top5Rounds).id);
    }
  });

  /** Letras na ordem certa (1º → 5º) para a partida. */
  const solution = (g: Top5Game) => [0, 1, 2, 3, 4].map((real) => LETRAS[g.initial.indexOf(real)]).join('');

  it('as letras escondem a colocação real e o servidor traduz', () => {
    const { s, start } = startRoom('top5');
    const g = s.game as Top5Game;
    expect(lettersToOrder(solution(g), g.initial)).toEqual([0, 1, 2, 3, 4]);
    expect(lettersToOrder('aabcd', g.initial)).toBeNull();
    expect(lettersToOrder('abcdf', g.initial)).toBeNull();
    const v = view(s, 0, start, RULES).game as any;
    expect(v.items.map((i: any) => i.k).join('')).toBe('abcde');
    expect(v.answer).toBeUndefined();
    expect(JSON.stringify(v)).not.toMatch(/valor/);
  });

  it('ganha quem acerta com menos tentativas; empate em tentativas desempata no tempo', () => {
    const { s, start } = startRoom('top5');
    const g = s.game as Top5Game;
    move(s, 0, { t: 'order', order: 'abcde' }, start + 1000, RULES);
    move(s, 0, { t: 'order', order: solution(g) }, start + 2000, RULES);
    move(s, 1, { t: 'order', order: 'abcde' }, start + 1500, RULES);
    expect((view(s, 1, start + 2000, RULES).game as any).opp).toEqual(expect.objectContaining({ count: 2, done: true, solved: true }));
    move(s, 1, { t: 'order', order: solution(g) }, start + 9000, RULES);
    expect(s.result!.winner).toBe(0);
    expect(s.result!.reason).toBe('tempo');
    const v = view(s, 1, start + 9000, RULES).game as any;
    expect(v.answer).toHaveLength(5);

    const { s: s2, start: t2 } = startRoom('top5');
    const g2 = s2.game as Top5Game;
    move(s2, 1, { t: 'order', order: solution(g2) }, t2 + 30_000, RULES);
    move(s2, 0, { t: 'order', order: 'abcde' }, t2 + 1000, RULES);
    move(s2, 0, { t: 'order', order: solution(g2) }, t2 + 2000, RULES);
    expect(s2.result!.winner).toBe(1);
    expect(s2.result!.reason).toBe('tentativas');
  });

  it('ninguém acerta: vence quem teve mais posições certas', () => {
    const { s, start } = startRoom('top5');
    const g = s.game as Top5Game;
    const sol = solution(g);
    // Ordens erradas: troca vizinhos da solução (3 certas) ou rotaciona (0 certas).
    const swap = (str: string, i: number, j: number) => {
      const a = [...str];
      [a[i], a[j]] = [a[j], a[i]];
      return a.join('');
    };
    const near = [swap(sol, 0, 1), swap(sol, 1, 2), swap(sol, 2, 3), swap(sol, 3, 4)].slice(0, MAX_TENTATIVAS);
    const far = [1, 2, 3, 4].map((k) => sol.slice(k) + sol.slice(0, k)).slice(0, MAX_TENTATIVAS);
    expect(near).toHaveLength(MAX_TENTATIVAS);
    for (const o of near) move(s, 0, { t: 'order', order: o }, start + 1000, RULES);
    for (const o of far) move(s, 1, { t: 'order', order: o }, start + 500, RULES);
    expect(s.result!.winner).toBe(0);
    expect(s.result!.reason).toBe('posicoes');
    expect(s.result!.outcomes[0].score).toBe(3);
  });
});

describe('tempo de abandono por modo', () => {
  it('2 min nos duelos de mapas (as rodadas seguem e tiram vida), 45 s nos outros', () => {
    expect(abandonMs('duelo')).toBe(ABANDON_DUELO_MS);
    expect(abandonMs('duplas')).toBe(ABANDON_DUELO_MS);
    expect(ABANDON_DUELO_MS).toBe(120_000);
    for (const m of ['trivia', 'jogador', 'top5', 'mapas'] as const) expect(abandonMs(m)).toBe(ABANDON_MS);
  });
});
