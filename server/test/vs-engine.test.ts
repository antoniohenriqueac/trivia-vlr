import { describe, expect, it } from 'vitest';
import { serverPromptById, serverPrompts } from '../src/catalog';
import { pointsForRarity } from '../../src/game/scoring';
import { cleanVote } from '../../src/game/tally';
import { cleanBatch, type ChatVote } from '../src/subathon/engine';
import {
  BATCH_EARLY_MS,
  BATCH_GRACE_MS,
  STREAMER_GRACE_MS,
  VS_REVEAL_MS,
  VS_ROOM_IDLE_MS,
  batchWindow,
  cleanVsSettings,
  closeRound,
  endMatch,
  feederView,
  gradeVs,
  hostView,
  isDecided,
  isExpired,
  matchWinner,
  newVs,
  nextWake,
  openNext,
  pause,
  rematch,
  streamerAnswer,
  tickAction,
  type VsState,
} from '../src/vs/engine';
import { seeded } from './subathon-fakes';

const T0 = Date.parse('2026-12-05T18:00:00Z');

function room(over: Record<string, unknown> = {}): VsState {
  const set = cleanVsSettings({ channel: 'MeuCanal', ...over });
  if (!set.ok) throw new Error(set.error);
  return newVs('ABC234', set.settings, { playerId: 'p', nickname: 'Streamer', ticketHash: 'h' }, 'segredo', 'fk', T0);
}

const vote = (uid: string, text: string, ts: number, name = `user_${uid}`): ChatVote => ({ uid, name, ts, ...cleanVote(text)! });

/** Pergunta com 3+ respostas de raridades bem diferentes (pontos diferentes). */
const P = serverPrompts.find((p) => {
  const pts = new Set(p.answers.map((a) => pointsForRarity(a.rarity)));
  return p.answers.length >= 3 && pts.size >= 3;
})!;
const byRarity = [...P.answers].sort((a, b) => a.rarity - b.rarity);
const RARE = byRarity[0];
const COMMON = byRarity[byRarity.length - 1];
const pts = (a: { rarity: number }) => pointsForRarity(a.rarity);
const half = (n: number) => Math.round(n / 2 / 10) * 10;

/** Sala com a pergunta P aberta, já depois do "prepare-se". */
function openWith(s = room()) {
  openNext(s, T0, null, seeded(1), 0);
  s.round!.promptId = P.id;
  return s;
}

describe('x1 vs chat: configuração', () => {
  it('padrões e validação (canal, tempo, rodadas, regra do chat)', () => {
    const r = cleanVsSettings({ channel: '#MeuCanal' });
    expect(r.ok && r.settings).toEqual(expect.objectContaining({ channel: 'meucanal', roundMs: 30_000, rounds: 5, chatRule: 'first', prefix: '!r' }));
    expect(r.ok && r.settings.ignored).toContain('meucanal');
    expect(cleanVsSettings({ channel: 'canal', roundMs: 60_000, rounds: 10, chatRule: 'best' }).ok).toBe(true);
    expect(cleanVsSettings({ channel: 'canal', roundMs: 15_000 })).toEqual({ ok: false, error: 'tempo por pergunta: 20, 30, 45 ou 60 segundos' });
    expect(cleanVsSettings({ channel: 'canal', rounds: 4 }).ok).toBe(false);
    expect(cleanVsSettings({ channel: 'canal', chatRule: 'soma' }).ok).toBe(false);
    expect(cleanVsSettings({ channel: 'x' }).ok).toBe(false);
  });
});

describe('x1 vs chat: correção (gradeVs)', () => {
  it('streamer raro x chat comum: streamer leva o round', () => {
    const g = gradeVs(P.id, { text: RARE.name, at: T0 + 5_000 }, [vote('1', COMMON.name, T0 + 1_000)], 'first');
    expect(g.streamer).toEqual(expect.objectContaining({ points: pts(RARE), echo: false }));
    expect(g.streamer.answer?.id).toBe(RARE.id);
    expect(g.chat).toEqual(expect.objectContaining({ name: 'user_1', points: pts(COMMON), echo: false }));
    expect(g.winner).toBe('streamer');
  });

  it("chat 'first': vale o PRIMEIRO voto certo pelo relógio da Twitch (volume não ganha)", () => {
    const votes = [vote('3', RARE.name, T0 + 9_000), vote('2', 'chute errado', T0 + 500), vote('1', COMMON.name, T0 + 2_000)];
    const g = gradeVs(P.id, null, votes, 'first');
    expect(g.chat.name).toBe('user_1');
    expect(g.chat.points).toBe(pts(COMMON));
    expect(g.chatRarest?.id).toBe(RARE.id);
    expect(g.correctVoters).toBe(2);
    expect(g.distinct).toBe(2);
    expect(g.voters).toBe(3);
    // Mil pessoas com a comum não mudam nada.
    const many = Array.from({ length: 1000 }, (_, i) => vote(`u${i}`, COMMON.name, T0 + 1_000 + i));
    expect(gradeVs(P.id, null, many, 'first').chat.points).toBe(pts(COMMON));
  });

  it("chat 'best': vale o voto certo que mais pontua", () => {
    const votes = [vote('1', COMMON.name, T0 + 1_000), vote('3', RARE.name, T0 + 9_000)];
    const g = gradeVs(P.id, null, votes, 'best');
    expect(g.chat.name).toBe('user_3');
    expect(g.chat.points).toBe(pts(RARE));
  });

  it('eco: o chat repete a resposta que o streamer mandou antes → 50% para o chat', () => {
    const g = gradeVs(P.id, { text: COMMON.name, at: T0 + 1_000 }, [vote('1', COMMON.name, T0 + 3_000)], 'first');
    expect(g.streamer).toEqual(expect.objectContaining({ points: pts(COMMON), echo: false }));
    expect(g.chat).toEqual(expect.objectContaining({ points: half(pts(COMMON)), echo: true }));
    expect(g.winner).toBe('streamer');
  });

  it('eco: o streamer repete o que alguém do chat mandou antes → 50% para o streamer', () => {
    // Até um voto que NÃO valeu (não é o primeiro certo) conta: o streamer pode ter lido no chat.
    const votes = [vote('1', COMMON.name, T0 + 1_000), vote('2', RARE.name, T0 + 2_000)];
    const g = gradeVs(P.id, { text: RARE.name, at: T0 + 4_000 }, votes, 'first');
    expect(g.streamer).toEqual(expect.objectContaining({ points: half(pts(RARE)), echo: true }));
    expect(g.chat).toEqual(expect.objectContaining({ points: pts(COMMON), echo: false }));
  });

  it('empate na pergunta (mesmos pontos, inclusive 0 x 0) = ninguém leva o round', () => {
    // Uma pergunta com duas respostas diferentes que valem os mesmos pontos.
    const T = serverPrompts.find((p) => p.answers.some((a, i) => p.answers.some((b, j) => j > i && pts(a) === pts(b))))!;
    const [a, b] = (() => {
      for (const x of T.answers) for (const y of T.answers) if (x.id !== y.id && pts(x) === pts(y)) return [x, y];
      throw new Error('sem par');
    })();
    const g = gradeVs(T.id, { text: a.name, at: T0 + 1_000 }, [vote('1', b.name, T0 + 500)], 'first');
    expect(g.streamer.points).toBe(g.chat.points);
    expect(g.winner).toBeNull();
    const zero = gradeVs(P.id, { text: 'nada a ver', at: T0 + 1_000 }, [], 'first');
    expect(zero).toEqual(expect.objectContaining({ winner: null, voters: 0, correctVoters: 0 }));
    expect(zero.streamer).toEqual(expect.objectContaining({ points: 0, answer: null, text: 'nada a ver' }));
    expect(zero.chat).toEqual(expect.objectContaining({ points: 0, name: null }));
  });

  it('só resposta que bate pontua (nada de "você quis dizer" para nenhum lado)', () => {
    const g = gradeVs(P.id, { text: 'zzzz qwerty', at: T0 }, [vote('1', 'xyzw qwerty', T0 + 1)], 'first');
    expect(g.streamer.points).toBe(0);
    expect(g.chat.points).toBe(0);
  });
});

describe('x1 vs chat: resposta do streamer', () => {
  it('1 tentativa; antes do "prepare-se", depois do tempo, rodada errada ou já fechada = recusada', () => {
    const s = room();
    openNext(s, T0, null, seeded(1), 3_000);
    const id = s.round!.id;
    expect(streamerAnswer(s, id, 'jett', T0 + 1_000)).toEqual({ ok: false, error: 'a pergunta ainda vai aparecer' });
    expect(streamerAnswer(s, id + 1, 'jett', T0 + 4_000).ok).toBe(false);
    expect(streamerAnswer(s, id, '   ', T0 + 4_000).ok).toBe(false);
    expect(streamerAnswer(s, id, 'x'.repeat(61), T0 + 4_000).ok).toBe(false);
    expect(streamerAnswer(s, id, ' Jett ', T0 + 4_000)).toEqual({ ok: true, changed: true });
    expect(s.round!.streamer).toEqual({ text: 'Jett', at: T0 + 4_000 });
    expect(streamerAnswer(s, id, 'sage', T0 + 5_000)).toEqual({ ok: false, error: 'você já respondeu esta pergunta' });
    const t = room();
    openNext(t, T0, null, seeded(1), 0);
    const end = t.round!.end;
    expect(streamerAnswer(t, t.round!.id, 'jett', end + STREAMER_GRACE_MS + 1)).toEqual({ ok: false, error: 'o tempo acabou' });
    // No último instante (latência): vale, com o tempo limitado ao fim.
    expect(streamerAnswer(t, t.round!.id, 'jett', end + 500).ok).toBe(true);
    expect(t.round!.streamer!.at).toBe(end);
    closeRound(t, end + 600, []);
    expect(streamerAnswer(t, t.round!.id, 'sova', end + 700).ok).toBe(false);
  });
});

describe('x1 vs chat: partida', () => {
  it('melhor de N: decidida quando não dá mais para alcançar; vencedor por rounds, depois pontos', () => {
    expect(isDecided({ streamer: 3, chat: 0, streamerPts: 0, chatPts: 0 }, 3, 5)).toBe(true);
    expect(isDecided({ streamer: 2, chat: 0, streamerPts: 0, chatPts: 0 }, 2, 5)).toBe(false);
    expect(isDecided({ streamer: 1, chat: 1, streamerPts: 0, chatPts: 0 }, 5, 5)).toBe(true);
    expect(matchWinner({ streamer: 2, chat: 1, streamerPts: 100, chatPts: 900 })).toBe('streamer');
    expect(matchWinner({ streamer: 1, chat: 1, streamerPts: 100, chatPts: 900 })).toBe('chat');
    expect(matchWinner({ streamer: 1, chat: 1, streamerPts: 500, chatPts: 500 })).toBe('draw');
  });

  it('round a round até o fim: placar, histórico, revelação e finished', () => {
    const s = room({ rounds: 3 });
    for (let i = 0; i < 2; i++) {
      openWith(s);
      const r = s.round!;
      expect(r.n).toBe(i);
      streamerAnswer(s, r.id, RARE.name, r.start + 1_000);
      const res = closeRound(s, r.end + 1_000, [vote('1', COMMON.name, r.start + 500)]);
      expect(res!.winner).toBe('streamer');
      if (i === 0) {
        expect(s.phase).toBe('reveal');
        expect(r.revealUntil).toBe(r.end + 1_000 + VS_REVEAL_MS);
        // Fechar de novo não soma nada.
        expect(closeRound(s, r.end + 2_000, [vote('1', RARE.name, r.start)])).toBeNull();
      }
    }
    // 2 x 0 em melhor de 3: decidida.
    expect(s.phase).toBe('finished');
    expect(s.winner).toBe('streamer');
    expect(s.score).toEqual({ streamer: 2, chat: 0, streamerPts: 2 * pts(RARE), chatPts: 2 * pts(COMMON) });
    expect(s.history.map((h) => h.winner)).toEqual(['streamer', 'streamer']);
    expect(openNext(s, T0, null, seeded(1)).ok).toBe(false);
  });

  it('empate no round não dá ponto de round para ninguém; partida empatada = draw', () => {
    const s = room({ rounds: 3 });
    for (let i = 0; i < 3; i++) {
      openWith(s);
      closeRound(s, s.round!.end, []);
    }
    expect(s.score).toEqual({ streamer: 0, chat: 0, streamerPts: 0, chatPts: 0 });
    expect(s.phase).toBe('finished');
    expect(s.winner).toBe('draw');
  });

  it('revanche: placar zerado, partida nova na mesma sala; só com a partida terminada', () => {
    const s = room({ rounds: 3 });
    expect(rematch(s, T0).ok).toBe(false);
    openWith(s);
    expect(endMatch(s, T0 + 1).ok).toBe(true);
    expect(s.round).toBeNull();
    expect(s.winner).toBe('draw');
    expect(rematch(s, T0 + 2)).toEqual({ ok: true, changed: true });
    expect(s).toEqual(expect.objectContaining({ phase: 'idle', matchNo: 2, winner: null, history: [], score: { streamer: 0, chat: 0, streamerPts: 0, chatPts: 0 } }));
    const seq = s.seq;
    openNext(s, T0 + 3, null, seeded(1));
    expect(s.round!.id).toBe(seq + 1);
    expect(s.round!.n).toBe(0);
  });

  it('pausa com pergunta aberta: cancelada, ninguém pontua, a pergunta NÃO volta para a fila', () => {
    const s = openWith();
    const r = s.round!;
    streamerAnswer(s, r.id, RARE.name, r.start + 1);
    expect(pause(s, 'host', T0 + 2)).toEqual({ ok: true, changed: true });
    expect(s.round).toBeNull();
    expect(s.score.streamerPts).toBe(0);
    expect(s.queue).not.toContain(P.id);
    // Pausa do streamer vence a do overlay.
    expect(pause(s, 'feeder', T0 + 3)).toEqual({ ok: true, changed: false });
    openNext(s, T0 + 10, null, seeded(1));
    expect(s.round!.n).toBe(0);
    expect(s.round!.id).toBe(r.id + 1);
    expect(s.round!.streamer).toBeNull();
    expect(pause(room(), 'host', T0).ok).toBe(false);
    expect(pause(room(), 'feeder', T0)).toEqual({ ok: true, changed: false });
  });
});

describe('x1 vs chat: janela do lote e relógio', () => {
  it('lote só da rodada aberta e depois do fim; cedo = tenta de novo; muito cedo = strike', () => {
    const s = openWith();
    const r = s.round!;
    expect(batchWindow(s, r.id, r.end + STREAMER_GRACE_MS)).toBe('ok');
    // Até o fim + folga do streamer: ainda não (a resposta de último instante dele vale).
    expect(batchWindow(s, r.id, r.end + STREAMER_GRACE_MS - 1)).toBe('early');
    expect(batchWindow(s, r.id, r.end - 1)).toBe('early');
    expect(batchWindow(s, r.id, r.end - BATCH_EARLY_MS - 1)).toBe('too-early');
    expect(batchWindow(s, r.id - 1, r.end + 5_000)).toBe('stale');
    expect(batchWindow(s, String(r.id), r.end + 5_000)).toBe('stale');
    closeRound(s, r.end, []);
    expect(batchWindow(s, r.id, r.end + 1)).toBe('stale');
  });

  it('cleanBatch (o mesmo do subathon): fora da janela e bots ficam de fora', () => {
    const s = openWith();
    const r = s.round!;
    const votes = cleanBatch(
      [
        ['1', 'ana', COMMON.name, r.start - 1],
        ['2', 'nightbot', COMMON.name, r.start + 1],
        ['3', 'meucanal', COMMON.name, r.start + 1],
        ['4', 'beto', RARE.name, r.start + 5],
      ],
      s.settings.ignored,
      { start: r.start, end: r.end },
    );
    expect(votes.map((v) => v.uid)).toEqual(['4']);
  });

  it('alarme: lote ausente até o fim da folga = pausa por feeder MESMO com overlay vivo; revelação → próxima', () => {
    const s = openWith();
    const r = s.round!;
    expect(nextWake(s)).toBe(r.end + BATCH_GRACE_MS);
    expect(tickAction(s, r.end + BATCH_GRACE_MS - 1, true)).toBe('none');
    expect(tickAction(s, r.end + BATCH_GRACE_MS, true)).toBe('pause-feeder');
    expect(tickAction(s, r.end + BATCH_GRACE_MS, false)).toBe('pause-feeder');
    closeRound(s, r.end + 1_200, []);
    expect(nextWake(s)).toBe(r.revealUntil);
    expect(tickAction(s, r.revealUntil!, true)).toBe('open-next');
    expect(tickAction(s, r.revealUntil!, false)).toBe('pause-feeder');
  });

  it('lote ausente: a pausa por feeder cancela a pergunta (ninguém pontua) e o lote atrasado é stale', () => {
    const s = openWith();
    const r = s.round!;
    expect(streamerAnswer(s, r.id, RARE.name, r.start + 10).ok).toBe(true);
    const at = r.end + BATCH_GRACE_MS;
    expect(tickAction(s, at, true)).toBe('pause-feeder');
    expect(pause(s, 'feeder', at)).toEqual({ ok: true, changed: true });
    expect(s.phase).toBe('paused');
    expect(s.paused).toBe('feeder');
    expect(s.round).toBeNull();
    expect(s.history).toHaveLength(0);
    expect(s.score).toEqual({ streamer: 0, chat: 0, streamerPts: 0, chatPts: 0 });
    expect(batchWindow(s, r.id, at + 1)).toBe('stale');
    expect(streamerAnswer(s, r.id, RARE.name, at + 1).ok).toBe(false);
  });

  it('expira parada (idle/pausa/terminada) depois de VS_ROOM_IDLE_MS', () => {
    const s = room();
    expect(isExpired(s, T0 + VS_ROOM_IDLE_MS - 1)).toBe(false);
    expect(isExpired(s, T0 + VS_ROOM_IDLE_MS)).toBe(true);
    openWith(s);
    expect(isExpired(s, T0 + VS_ROOM_IDLE_MS * 2)).toBe(false);
  });
});

describe('x1 vs chat: o que cada papel vê', () => {
  it('pergunta aberta: nem gabarito, nem resposta do streamer no overlay; o painel só vê a PRÓPRIA resposta', () => {
    const s = openWith();
    const r = s.round!;
    streamerAnswer(s, r.id, RARE.name, r.start + 1);
    const f = JSON.stringify(feederView(s, T0));
    const h = hostView(s, T0, { feederOnline: true, feederSeen: T0 });
    expect(f).not.toContain(RARE.name);
    expect(f).not.toContain(COMMON.name);
    expect(f).not.toMatch(/"answers"|rarest|result/);
    expect(feederView(s, T0).round!.streamerAnswered).toBe(true);
    expect(h.myAnswer).toBe(RARE.name);
    const hostJson = JSON.stringify({ ...h, myAnswer: null });
    for (const a of P.answers) if (a.name.length > 3) expect(hostJson).not.toContain(`"${a.name}"`);
    expect(hostJson).not.toMatch(/"answers"|rarest|"result"/);
    expect(serverPromptById.get(P.id)!.question).toBe(feederView(s, T0).round!.prompt.question);
  });

  it('fechada: resultado, 3 mais raras; nunca o gabarito inteiro', () => {
    const s = openWith();
    const r = s.round!;
    closeRound(s, r.end, [vote('1', COMMON.name, r.start + 1)]);
    const v = feederView(s, r.end).round!;
    expect(v.result!.chat.name).toBe('user_1');
    expect(v.rarest!.length).toBeLessThanOrEqual(3);
    expect(v.rarest![0].id).toBe(RARE.id);
    expect(JSON.stringify(v)).not.toContain('"answers"');
    expect(hostView(s, r.end, { feederOnline: true, feederSeen: null }).myAnswer).toBeNull();
  });
});
