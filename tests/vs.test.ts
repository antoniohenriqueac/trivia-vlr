import { describe, expect, it } from 'vitest';
import { parseVsOverlayParams, vsOverlayUrl, vsPanelUrl, vsWsUrl, winnerLabel, type VsFeederView, type VsHostView } from '../src/online/vs';
import { streamModesHtml } from '../src/ui/stream-modes';
import { vsOverlayHtml } from '../src/ui/vs-overlay';
import { vsActionsHtml, vsHistoryHtml, vsPanelHtml } from '../src/ui/vs';

const T0 = 1_764_957_600_000;
const SECRET = 'RespostaSecretaXYZ';
const MINE = 'MinhaRespostaABC';

function feeder(phase: VsFeederView['phase'], closed: boolean, over: Partial<VsFeederView> = {}): VsFeederView {
  return {
    t: 'state',
    role: 'feeder',
    serverNow: T0,
    code: 'ABC234',
    channel: 'meucanal',
    prefix: '!r',
    ignored: [],
    maxVoters: 5000,
    streamer: 'Streamer',
    rounds: 5,
    chatRule: 'first',
    phase,
    paused: null,
    matchNo: 1,
    score: { streamer: 2, chat: 1, streamerPts: 1500, chatPts: 900 },
    history: [],
    winner: null,
    round: {
      id: 7,
      n: 3,
      closed,
      start: T0,
      end: T0 + 30_000,
      revealUntil: closed ? T0 + 40_000 : null,
      prompt: { id: 'p', question: 'Cite um agente', hint: '', categoryId: 'agentes', categoryName: 'Agentes', categoryEmoji: '🕵️', answerCount: 20 },
      answerCount: 20,
      streamerAnswered: true,
      ...(closed
        ? {
            rarest: [{ id: 'a', name: SECRET, rarity: 1 }],
            result: {
              streamer: { text: MINE, answer: { id: 'b', name: 'Sova', rarity: 10 }, points: 600, echo: false },
              chat: { name: 'Ana', text: 'jett', answer: { id: 'c', name: 'Jett', rarity: 40 }, points: 100, echo: true },
              winner: 'streamer',
              voters: 12,
              correctVoters: 5,
              distinct: 2,
              chatRarest: { id: 'a', name: SECRET, rarity: 1 },
            },
          }
        : {}),
    },
    ...over,
  };
}

function host(phase: VsFeederView['phase'], closed: boolean, over: Partial<VsHostView> = {}): VsHostView {
  return {
    ...feeder(phase, closed),
    role: 'host',
    host: 'Streamer',
    settings: { channel: 'meucanal', roundMs: 30_000, prefix: '!r', categories: [], ignored: [], rounds: 5, chatRule: 'first' },
    myAnswer: closed ? null : MINE,
    feederOnline: true,
    feederSeen: T0,
    lastBatchAt: null,
    lastVoteAt: null,
    votes: 0,
    pool: 100,
    ...over,
  };
}

describe('x1 vs chat: links', () => {
  it('a chave do overlay fica no fragmento (#), nunca na query string da URL', () => {
    const url = vsOverlayUrl('ABC234', 'chave_secreta-1', { pos: 'top', tema: 'claro' }, 'https://triviavlr.com.br/?x=1#/algo');
    expect(url).toBe('https://triviavlr.com.br/?x=1#/streamer-vs-chat/overlay/ABC234?k=chave_secreta-1&pos=top&tema=claro');
    expect(new URL(url).search).not.toContain('chave');
    expect(parseVsOverlayParams('?k=chave_secreta-1&pos=top&tema=claro')).toEqual({ key: 'chave_secreta-1', pos: 'top', tema: 'claro' });
    expect(parseVsOverlayParams('k=<script>&pos=x').key).toBe('script');
    expect(vsPanelUrl('ABC234', 'https://triviavlr.com.br/#/x')).toBe('https://triviavlr.com.br/#/streamer-vs-chat/ABC234');
    expect(vsWsUrl('https://api.test', 'ABC234', 'a b')).toBe('wss://api.test/api/vs/rooms/ABC234/ws?ticket=a%20b');
  });

  it('textos do vencedor', () => {
    expect(winnerLabel('streamer', 'Gaules')).toBe('Gaules venceu o chat!');
    expect(winnerLabel('chat', 'X')).toBe('O chat venceu!');
    expect(winnerLabel('draw', 'X')).toBe('Empate!');
  });
});

describe('x1 vs chat: overlay (nada de gabarito nem resposta do streamer antes de fechar)', () => {
  it('aberta: enunciado, placar, comando e só a contagem do chat', () => {
    const html = vsOverlayHtml(feeder('open', false), { count: 42, chat: 'online', now: T0 + 1000 });
    expect(html).toContain('Cite um agente');
    expect(html).toContain('!r &lt;resposta&gt;');
    expect(html).toContain('42');
    expect(html).toContain('respondeu ✅');
    expect(html).toMatch(/Streamer.*2.*x.*1.*Chat/s);
    expect(html).not.toContain(SECRET);
    expect(html).not.toContain(MINE);
  });

  it('defesa extra: estado aberto vindo com resultado (bug do servidor) não é desenhado', () => {
    const v = feeder('open', false);
    (v.round as any).result = feeder('reveal', true).round!.result;
    (v.round as any).rarest = [{ id: 'a', name: SECRET, rarity: 1 }];
    const html = vsOverlayHtml(v, { count: 0, chat: 'online', now: T0 + 1000 });
    expect(html).not.toContain(SECRET);
    expect(html).not.toContain(MINE);
  });

  it('revelação: resposta do streamer, a que valeu do chat (com o ½ do eco) e as mais raras', () => {
    const html = vsOverlayHtml(feeder('reveal', true), { count: 0, chat: 'reconectando', now: T0 });
    expect(html).toContain(MINE);
    expect(html).toContain('Ana');
    expect(html).toContain('copiou');
    expect(html).toContain(SECRET);
    expect(html).toContain('Round de Streamer');
    expect(html).toContain('chat reconectando');
  });

  it('fim de jogo: vencedor e placar final', () => {
    const html = vsOverlayHtml(feeder('finished', true, { winner: 'chat', score: { streamer: 1, chat: 3, streamerPts: 700, chatPts: 2100 } }), { count: 0, chat: 'online', now: T0 });
    expect(html).toContain('O chat venceu!');
    expect(html).toContain('1 x 3');
  });

  it('pausado / esperando o overlay; nada de nome do streamer sem escapar', () => {
    expect(vsOverlayHtml({ ...feeder('paused', false), paused: 'feeder' }, { count: 0, chat: 'online', now: T0 })).toContain('Reconectando o overlay');
    expect(vsOverlayHtml(feeder('idle', false, { streamer: '<b>x</b>' }), { count: 0, chat: 'online', now: T0 })).not.toContain('<b>x</b>');
  });
});

describe('x1 vs chat: painel do streamer', () => {
  it('aberta, já respondeu: a própria resposta fica escondida até pedir; nada do chat', () => {
    const html = vsPanelHtml(host('open', false), T0 + 1000);
    expect(html).toContain('Resposta enviada');
    expect(html).not.toContain(MINE);
    expect(vsPanelHtml(host('open', false), T0 + 1000, { showMine: true })).toContain(MINE);
    expect(html).not.toContain(SECRET);
  });

  it('aberta, sem resposta: campo de resposta (desabilitado enquanto envia)', () => {
    const html = vsPanelHtml(host('open', false, { myAnswer: null }), T0 + 1000);
    expect(html).toContain('data-answer');
    expect(vsPanelHtml(host('open', false, { myAnswer: null }), T0 + 1000, { pending: true })).toContain('disabled');
  });

  it('"prepare-se": ainda sem enunciado', () => {
    expect(vsPanelHtml(host('open', false, { myAnswer: null }), T0 - 2000)).not.toContain('Cite um agente');
  });

  it('botões por fase e histórico', () => {
    expect(vsActionsHtml(host('idle', false))).toContain('data-cmd="start"');
    expect(vsActionsHtml(host('idle', false))).not.toContain('data-cmd="end"');
    expect(vsActionsHtml(host('open', false))).toContain('data-cmd="pause"');
    expect(vsActionsHtml(host('open', false))).toContain('data-cmd="end"');
    expect(vsActionsHtml({ ...host('paused', false), paused: 'host' })).toContain('data-cmd="start"');
    expect(vsActionsHtml(host('finished', true))).toContain('data-cmd="rematch"');
    const h = vsHistoryHtml({ ...host('reveal', true), history: [{ n: 0, question: 'Q1', streamerPts: 600, chatPts: 100, winner: 'streamer' }] });
    expect(h).toContain('Q1');
    expect(h).toContain('win');
  });
});

describe('modo streamer: seletor Coop / x1 / Subathon', () => {
  it('marca o atual e leva às três rotas', () => {
    const html = streamModesHtml('vs');
    expect(html).toContain('href="#/stream"');
    expect(html).toContain('href="#/streamer-vs-chat" aria-current="page"');
    expect(html).toContain('href="#/subathon"');
    expect(html).toContain('Coop com o chat');
    expect(html).toContain('x1 contra o chat');
    expect(html).toContain('href="#/torneio"');
    expect(streamModesHtml('campeonato')).toContain('href="#/torneio" aria-current="page"');
    expect(html).toContain('href="#/royale"');
    expect(streamModesHtml('royale')).toContain('href="#/royale" aria-current="page"');
  });

  it('o Campeonato é a primeira aba (página padrão do modo streamer)', () => {
    expect(streamModesHtml('coop').match(/href="([^"]+)"/)?.[1]).toBe('#/torneio');
  });
});
