import { describe, expect, it } from 'vitest';
import type { DueloRodada, DueloView } from '../src/game/duelo';
import type { RoomView } from '../src/online/live';
import type { Friend } from '../src/online/friends';
import { barraHtml } from '../src/ui/amigos-barra';
import { assistirHtml, chaveAssistir } from '../src/ui/assistir';

const foto = { id: 'f1', mapa: 'abyss', nome: 'A Site', foto: 'mapas/fotos/f1.webp', x: 0.5, y: 0.5 };
const jogo = (over: Partial<DueloView> = {}): DueloView => ({
  total: 12, round: 0, roundStart: 1000, roundEnd: 61000, revealUntil: null, vidaMax: 6000, vida: { me: 6000, opp: 5000 }, sequencia: { me: 0, opp: 0 }, mult: { me: 1, opp: 1 }, sal: 's',
  atual: { mapa: foto.mapa, foto: foto.foto, zoom: 1, oculto: false, euPalpitei: true, oppPalpitou: false } as DueloView['atual'],
  rodadas: [],
  ...over,
});
const sala = (over: Partial<RoomView<DueloView>> = {}): RoomView<DueloView> => ({
  t: 'state', serverNow: 2000, code: 'ABC234', mode: 'duelo', phase: 'playing', matchNo: 1, you: 0,
  players: [{ nickname: '<b>Ana', ready: true, connected: true }, { nickname: 'Beto', ready: true, connected: true }],
  startsAt: 1000, endsAt: 900000, game: jogo(), result: null, rematch: [], kind: 'live', ...over,
});
const fechada: DueloRodada = { ...foto, palpite: [0.1, 0.2], dist: 40, pontos: 900, zoom: 1, oculto: false, opp: { palpite: null, dist: null, pontos: 0 }, alvo: 'opp', dano: 900, mult: 1 } as DueloRodada;

describe('assistir partida', () => {
  it('rodada aberta: mostra a pista e quem já palpitou, sem minimapa nem palpites', () => {
    const h = assistirHtml(sala());
    expect(h).toContain('● Ao vivo');
    expect(h).not.toContain('<b>Ana');
    expect(h).toContain('&lt;b&gt;Ana');
    expect(h).toContain('✓ já palpitou');
    expect(h).toContain('pensando…');
    expect(h).not.toContain('data-minimapa');
    expect(h).toContain('Os palpites e o lugar certo aparecem quando a rodada fechar');
  });
  it('rodada fechada: revela o lugar, os dois palpites e o dano', () => {
    const h = assistirHtml(sala({ game: jogo({ revealUntil: 9000, atual: null, rodadas: [fechada], vida: { me: 6000, opp: 4100 } }) }));
    expect(h).toContain('data-minimapa');
    expect(h).toContain('a 40 px');
    expect(h).toContain('sem palpite');
    // O resultado aparece abaixo do placar e a conta do dano fecha a caixa.
    expect(h).toContain('&lt;b&gt;Ana venceu a rodada</b> · <span class="sb-res-dano">−900</span> na vida de Beto');
    expect(h).toContain('<small class="du-rv-tag">venceu</small>');
    expect(h).toContain('<b>−900</b> de vida de Beto');
  });
  it('antes de começar e depois de acabar', () => {
    expect(assistirHtml(sala({ phase: 'ready', game: null }))).toContain('ainda vai começar');
    const fim = assistirHtml(sala({ phase: 'finished', game: jogo({ atual: null, rodadas: [fechada] }), result: { startedAt: 1, endedAt: 2, winner: 1, reason: 'vida', outcomes: [] } }));
    expect(fim).toContain('<b>Beto</b> venceu');
    expect(fim).toContain('Encerrada');
    expect(fim).toContain('Rodada a rodada');
  });
  it('a chave só muda quando a tela precisa ser redesenhada', () => {
    const a = sala();
    const b = sala({ serverNow: 5000, game: jogo({ atual: { ...jogo().atual!, oppPalpitou: true } }) });
    expect(chaveAssistir(a)).toBe(chaveAssistir(b));
    expect(chaveAssistir(a)).not.toBe(chaveAssistir(sala({ game: jogo({ revealUntil: 9000 }) })));
    expect(chaveAssistir(a)).not.toBe(chaveAssistir(sala({ game: jogo({ round: 1 }) })));
  });
});

describe('barra de amigos: assistir', () => {
  const f = (over: Partial<Friend>): Friend => ({ nickname: 'Ana', avatar: null, league: 3, division: 1, rating: null, games: 0, wins: 0, weekPoints: 0, online: true, state: 'partida', lastSeen: null, ...over });
  const l = (x: Friend) => ({ max: 100, friends: [x], incoming: [], outgoing: [], invites: [] });
  it('amigo em partida de duelo ganha o botão de assistir; sem sala, o de chamar', () => {
    const com = barraHtml(l(f({ room: 'ABC234' })), { meuNick: 'Eu' });
    expect(com).toContain('href="#/assistir/ABC234"');
    expect(com).not.toContain('data-ab-chamar');
    expect(barraHtml(l(f({})), { meuNick: 'Eu' })).toContain('data-ab-chamar="Ana"');
    // Código estranho não vira link.
    expect(barraHtml(l(f({ room: '"><x' })), { meuNick: 'Eu' })).not.toContain('assistir');
  });
});
