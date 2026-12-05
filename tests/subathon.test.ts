import { describe, expect, it } from 'vitest';
import { VoteCollector, collectorFor, extractAnswer } from '../src/game/subathon-chat';
import { cleanVote, MAX_VOTE_INPUT } from '../src/game/tally';
import { cleanChannel, fmtAgo, fmtMinutes, parseSubathonOverlayParams, subathonOverlayUrl, subathonWsUrl, type FeederView } from '../src/online/subathon';
import { subathonOverlayHtml } from '../src/ui/subathon-overlay';
import { poolSummary } from '../src/ui/subathon';

const T0 = 1_764_957_600_000;
const msg = (userId: string, text: string, ts: number | null = T0 + 1000, login = `user${userId}`, id = `m${userId}-${text}`) => ({
  id,
  userId,
  login,
  name: login,
  text,
  ts,
});
const collector = (o: Partial<ConstructorParameters<typeof VoteCollector>[0]> = {}) =>
  new VoteCollector({ round: 3, start: T0, end: T0 + 30_000, prefix: '!r', ignored: ['nightbot', 'meucanal'], max: 5_000, ...o });

describe('subathon: comando do chat', () => {
  it('só conta mensagem com o comando; "!rank" não é "!r"', () => {
    expect(extractAnswer('!r Jett', '!r')).toBe('Jett');
    expect(extractAnswer('  !R   sova ', '!r')).toBe('sova');
    expect(extractAnswer('!rank', '!r')).toBeNull();
    expect(extractAnswer('!r', '!r')).toBeNull();
    expect(extractAnswer('jett', '!r')).toBeNull();
    expect(extractAnswer('jett ', '')).toBe('jett');
  });
});

describe('subathon: votos no overlay', () => {
  it('1 voto por pessoa (o primeiro válido); inválido não queima o voto', () => {
    const c = collector();
    expect(c.offer(msg('1', 'oi chat'), T0)).toBe('not-command');
    expect(c.offer(msg('1', '!r porra'), T0)).toBe('invalid');
    expect(c.offer(msg('1', `!r ${'x'.repeat(MAX_VOTE_INPUT + 1)}`), T0)).toBe('invalid');
    expect(c.offer(msg('1', '!r jett', T0 + 2000), T0)).toBe('ok');
    expect(c.offer(msg('1', '!r sage', T0 + 3000), T0)).toBe('already');
    expect(c.batch()).toEqual([['1', 'user1', 'jett', T0 + 2000]]);
  });

  it('bots e o próprio canal não votam; fora da janela da pergunta não conta', () => {
    const c = collector();
    expect(c.offer(msg('9', '!r jett', T0 + 1, 'Nightbot'), T0)).toBe('ignored');
    expect(c.offer(msg('8', '!r jett', T0 + 1, 'meucanal'), T0)).toBe('ignored');
    expect(c.offer(msg('2', '!r jett', T0 - 1), T0)).toBe('outside');
    expect(c.offer(msg('3', '!r jett', T0 + 30_001), T0)).toBe('outside');
    // Sem tmi-sent-ts: usa o relógio do servidor.
    expect(c.offer(msg('4', '!r jett', null), T0 + 5)).toBe('ok');
    expect(c.size).toBe(1);
  });

  it('teto de votantes', () => {
    const c = collector({ max: 3 });
    for (let i = 0; i < 3; i++) expect(c.offer(msg(String(i), '!r jett'), T0)).toBe('ok');
    expect(c.offer(msg('99', '!r jett'), T0)).toBe('full');
  });

  it('lote na ordem do relógio da Twitch; ban e mensagem apagada tiram o voto', () => {
    const c = collector();
    c.offer(msg('1', '!r jett', T0 + 300), T0);
    c.offer(msg('2', '!r sova', T0 + 100, 'user2', 'apagar'), T0);
    c.offer(msg('3', '!r omen', T0 + 200), T0);
    expect(c.batch().map((x) => x[0])).toEqual(['2', '3', '1']);
    expect(c.removeMessage('apagar')).toBe(true);
    expect(c.removeUser('3')).toBe(true);
    expect(c.batch().map((x) => x[0])).toEqual(['1']);
    expect(c.lastAt).toBe(T0 + 300);
  });

  it('parcial local: agrupa pelo texto normalizado, só com 2+ votos, sem gabarito', () => {
    const c = collector();
    c.offer(msg('1', '!r Jett'), T0);
    c.offer(msg('2', '!r jett!'), T0);
    c.offer(msg('3', '!r sova'), T0);
    const t = c.tally(2);
    expect(t.total).toBe(3);
    expect(t.top.map((x) => [x.key, x.n])).toEqual([['jett', 2]]);
  });

  it('pausa com pergunta aberta → retoma (mesmo n, id e janela novos): coletor novo e votos da janela nova aceitos', () => {
    const opts = { prefix: '!r', ignored: ['nightbot'], max: 5_000 };
    const first = { id: 1, start: T0, end: T0 + 30_000 };
    const c1 = collectorFor(null, first, opts);
    expect(c1.offer(msg('1', '!r jett', T0 + 1_000), T0)).toBe('ok');
    // O mesmo estado de novo (sync/broadcast): mantém o coletor e os votos.
    expect(collectorFor(c1, { ...first }, opts)).toBe(c1);
    // Pausou com a pergunta aberta e retomou 1 min depois: id novo, janela nova.
    const again = { id: 2, start: T0 + 95_000, end: T0 + 125_000 };
    const c2 = collectorFor(c1, again, opts);
    expect(c2).not.toBe(c1);
    expect(c2.o).toEqual(expect.objectContaining({ round: 2, start: again.start, end: again.end }));
    expect(c2.size).toBe(0);
    // O coletor velho jogaria esses votos fora ("outside"); o novo aceita.
    expect(c1.offer(msg('2', '!r sage', again.start + 2_000), again.start)).toBe('outside');
    expect(c2.offer(msg('2', '!r sage', again.start + 2_000), again.start)).toBe('ok');
    expect(c2.offer(msg('1', '!r jett', again.start + 3_000), again.start)).toBe('ok');
    expect(c2.batch()).toEqual([
      ['2', 'user2', 'sage', again.start + 2_000],
      ['1', 'user1', 'jett', again.start + 3_000],
    ]);
    // Mesmo id com janela diferente (defensivo) também recria.
    expect(collectorFor(c2, { ...again, end: again.end + 1 }, opts)).not.toBe(c2);
  });

  it('cleanVote compartilhado: mesmas regras do servidor', () => {
    expect(cleanVote(' Jett ')).toEqual({ text: 'Jett', key: 'jett' });
    expect(cleanVote('p0rr4')).toBeNull();
    expect(cleanVote('!!!')).toBeNull();
  });
});

describe('subathon: links e textos', () => {
  it('a chave do overlay fica no fragmento (#), nunca na query string da URL', () => {
    const url = subathonOverlayUrl('ABC234', 'chaveSecreta_1', { pos: 'top' }, 'https://triviavlr.com.br/?utm=x#/stream');
    const u = new URL(url);
    expect(u.search).toBe('?utm=x');
    expect(u.searchParams.has('k')).toBe(false);
    expect(u.hash).toBe('#/subathon/overlay/ABC234?k=chaveSecreta_1&pos=top');
    expect(parseSubathonOverlayParams('?k=chaveSecreta_1&pos=top')).toEqual({ key: 'chaveSecreta_1', pos: 'top', tema: 'escuro' });
    expect(parseSubathonOverlayParams('?k=<script>&tema=claro')).toEqual({ key: 'script', pos: 'bottom', tema: 'claro' });
    // O WebSocket leva só o ingresso (nunca a chave).
    expect(subathonWsUrl('https://api.x', 'ABC234', 'f.1.abc.sig')).toBe('wss://api.x/api/subathon/rooms/ABC234/ws?ticket=f.1.abc.sig');
  });

  it('canal e formatação', () => {
    expect(cleanChannel('https://twitch.tv/Meu_Canal')).toBe('meu_canal');
    expect(cleanChannel('a b')).toBeNull();
    expect(fmtMinutes(45)).toBe('45 min');
    expect(fmtMinutes(125)).toBe('2 h 5 min');
    expect(fmtMinutes(120)).toBe('2 h');
    expect(fmtAgo(12_000)).toBe('há 12 s');
    expect(fmtAgo(180_000)).toBe('há 3 min');
  });

  it('minutos do banco escolhido', () => {
    const pool = { roundMs: 30_000, cycleMs: 42_000, categories: [{ id: 'a', name: 'A', emoji: '', available: 10 }, { id: 'b', name: 'B', emoji: '', available: 20 }] };
    expect(poolSummary(pool, ['a', 'b'], 30_000)).toEqual({ prompts: 30, minutes: 21 });
    expect(poolSummary(pool, ['a'], 45_000)).toEqual({ prompts: 10, minutes: 9 });
  });
});

describe('subathon: overlay (sem gabarito antes do fechamento)', () => {
  const SECRET = 'RespostaSecretaXYZ';
  function view(phase: FeederView['phase'], closed: boolean): FeederView {
    return {
      t: 'state',
      role: 'feeder',
      serverNow: T0,
      code: 'ABC234',
      channel: 'meucanal',
      prefix: '!r',
      ignored: [],
      maxVoters: 5000,
      phase,
      paused: null,
      questions: 4,
      round: {
        id: 5,
        n: 4,
        closed,
        board: closed,
        start: T0,
        end: T0 + 30_000,
        revealUntil: closed ? T0 + 50_000 : null,
        prompt: { id: 'p', question: 'Cite um agente', hint: '', categoryId: 'agentes', categoryName: 'Agentes', categoryEmoji: '🕵️', answerCount: 20 },
        answerCount: 20,
        ...(closed
          ? {
              rarest: [{ id: 'a', name: SECRET, rarity: 1 }],
              stats: { voters: 10, correctVoters: 4, topText: 'jett', topVotes: 5, topValid: true, firstRight: ['Ana'], leaders: [{ name: 'Ana', points: 900 }], distinct: 2 },
            }
          : {}),
      },
      board: closed ? [{ name: 'Beto', points: 4200, hits: 7 }] : null,
    };
  }

  it('aberta: enunciado, comando e parcial; nada de resposta', () => {
    const html = subathonOverlayHtml(view('open', false), { tally: null, chat: 'online', now: T0 + 1000 });
    expect(html).toContain('Cite um agente');
    expect(html).toContain('!r &lt;resposta&gt;');
    expect(html).not.toContain(SECRET);
    expect(html).not.toContain('Placar da sessão');
  });

  it('defesa extra: estado aberto vindo com resposta (bug do servidor) não é desenhado', () => {
    const v = view('open', false);
    (v.round as any).rarest = [{ id: 'a', name: SECRET, rarity: 1 }];
    expect(subathonOverlayHtml(v, { tally: null, chat: 'online', now: T0 + 1000 })).not.toContain(SECRET);
  });

  it('revelação: mais raras, primeiro a acertar e placar', () => {
    const html = subathonOverlayHtml(view('reveal', true), { tally: null, chat: 'reconectando', now: T0 });
    expect(html).toContain(SECRET);
    expect(html).toContain('Ana');
    expect(html).toContain('Placar da sessão');
    expect(html).toContain('Beto');
    expect(html).toContain('chat reconectando');
  });

  it('pausado / esperando o overlay', () => {
    const v = { ...view('paused', false), paused: 'feeder' as const };
    expect(subathonOverlayHtml(v, { tally: null, chat: 'online', now: T0 })).toContain('Reconectando o overlay');
  });
});
