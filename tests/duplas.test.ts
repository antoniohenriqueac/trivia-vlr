import { describe, expect, it } from 'vitest';
import type { DuplasRodada, DuplasView } from '../src/game/duplas';
import { duplaDe, parceiroDe } from '../src/game/duplas';
import type { RoomView } from '../src/online/live';
import type { Friend } from '../src/online/friends';
import { barraHtml, chamarHtml } from '../src/ui/amigos-barra';
import { fimHtml, placarDuplasHtml, resultadoDuplasHtml, revelaDuplasHtml, salaHtml } from '../src/ui/duplas';

type Vista = RoomView<DuplasView> & { teams?: true; out?: number[] };
const jog = (nickname: string, ready = false, connected = true) => ({ nickname, ready, connected });
const jogo = (over: Partial<DuplasView> = {}): DuplasView => ({
  total: 15, round: 0, roundStart: 1000, roundEnd: 41000, revealUntil: null, vidaMax: 6000, vida: [6000, 4000], sequencia: [2, 0], mult: [1.5, 1], sal: 's', fora: [],
  atual: { mapa: 'abyss', foto: 'mapas/fotos/f1.webp', zoom: 1, oculto: false, palpitou: [true, false, false, true], parceiro: null } as DuplasView['atual'],
  rodadas: [], ...over,
});
const sala = (over: Partial<Vista> = {}): Vista => ({
  t: 'state', serverNow: 2000, code: 'ABC234', mode: 'duelo', phase: 'playing', matchNo: 1, you: 1,
  players: [jog('<b>Ana'), jog('Beto'), jog('Caio'), jog('Duda')], startsAt: 1000, endsAt: 900000, game: jogo(), result: null, rematch: [], kind: 'live', teams: true, out: [], ...over,
});
const p = (pontos: number, dist: number | null = 30) => ({ palpite: dist === null ? null : ([0.1, 0.2] as [number, number]), dist, pontos });
const fechada: DuplasRodada = { id: 'f1', mapa: 'abyss', nome: 'A Site', foto: 'mapas/fotos/f1.webp', x: 0.5, y: 0.5, zoom: 1, oculto: false, palpites: [p(200), p(900), p(500), p(0, null)], melhor: [1, 2], pontos: [900, 500], alvo: 1, dano: 400, mult: 1 } as DuplasRodada;

describe('duplas: assentos', () => {
  it('0 e 1 são a dupla A; 2 e 3, a dupla B', () => {
    expect([0, 1, 2, 3].map(duplaDe)).toEqual([0, 0, 1, 1]);
    expect([0, 1, 2, 3].map(parceiroDe)).toEqual([1, 0, 3, 2]);
  });
});

describe('duplas: telas', () => {
  it('sala: vagas abertas, link de convite e amigos online para chamar', () => {
    const amigos = [{ nickname: 'Amigo On', avatar: null, online: true }, { nickname: 'Amigo Off', avatar: null, online: false }, { nickname: 'Beto', avatar: null, online: true }] as Friend[];
    const h = salaHtml(sala({ phase: 'created', game: null, you: 0, players: [jog('<b>Ana'), jog('Beto')] }), { amigos, convidados: [], url: 'https://x/#/duplas/ABC234' });
    expect(h).not.toContain('<b>Ana');
    expect(h.match(/Vaga aberta/g)).toHaveLength(2);
    expect(h).toContain('Faltam <b>2</b> jogadores');
    expect(h).toContain('data-dp-convidar="Amigo On"');
    // Quem já está na sala ou está offline não aparece para convidar.
    expect(h).not.toContain('data-dp-convidar="Beto"');
    expect(h).not.toContain('Amigo Off');
    expect(h).not.toContain('data-dp-pronto');
  });
  it('sala cheia: botão de pronto; todos prontos: contagem', () => {
    const cheia = salaHtml(sala({ phase: 'waiting', game: null }), { amigos: [], convidados: [], url: 'u' });
    expect(cheia).toContain('data-dp-pronto="1"');
    expect(cheia).not.toContain('Vaga aberta');
    expect(salaHtml(sala({ phase: 'ready', game: null }), { amigos: [], convidados: [], url: 'u' })).toContain('data-dp-larga');
  });
  it('placar: vida por dupla, quem já palpitou e quem saiu', () => {
    const v = sala({ game: jogo({ fora: [2] }), out: [2] });
    const h = placarDuplasHtml(v, v.game!, null);
    expect(h).toContain('Dupla A <small class="sb-sua">(a sua)</small>');
    expect(h).toContain('(2 rodadas seguidas vencidas)');
    expect(h.match(/✓ palpitou/g)).toHaveLength(2);
    expect(h).toContain('saiu');
    const r = placarDuplasHtml(v, v.game!, fechada);
    expect(h).not.toContain('★');
    expect(r).toContain('900 pts ★');
    expect(r).toContain('−400');
  });
  it('rodada fechada: o resultado abaixo do placar e a caixa com a conta do dano', () => {
    // Do lado de quem venceu (dupla A) e de quem levou o dano (dupla B).
    expect(resultadoDuplasHtml(fechada, 0)).toContain('sb-res-me" role="status"><b>Vocês venceram a rodada</b> · <span class="sb-res-dano">−400</span> na vida da Dupla B');
    expect(resultadoDuplasHtml(fechada, 1)).toContain('<b>A Dupla A venceu a rodada</b> · <span class="sb-res-dano">−400</span> na vida de vocês');
    expect(resultadoDuplasHtml({ ...fechada, alvo: null, dano: 0 }, 0)).toContain('Empate na rodada');
    const nomes = ['Ana', 'Beto', 'Caio', 'Duda'];
    const h = revelaDuplasHtml('A Site', 'Abyss', fechada, nomes, 3);
    // A dupla de quem olha vem primeiro; só o melhor de cada dupla leva a etiqueta.
    expect(h.indexOf('Dupla B')).toBeLessThan(h.indexOf('Dupla A'));
    expect(h).toContain('Dupla B <small>(a sua)</small>');
    expect(h).toContain('Dupla A<small class="du-rv-tag">venceu</small>');
    expect(h.match(/du-rv-tag">melhor/g)).toHaveLength(2);
    expect(h).toContain('<span>Duda (você)</span>');
    expect(h).toContain('sem palpite');
    expect(h).toContain('900 − 500 = <b>400</b>');
    expect(h).toContain('<b>−400</b> da vida de vocês');
    expect(revelaDuplasHtml('A Site', 'Abyss', fechada, nomes, 0)).toContain('<b>−400</b> de vida da Dupla B');
  });
  it('fim: vitória ou derrota da SUA dupla, com o resumo', () => {
    const base = { phase: 'finished' as const, game: jogo({ atual: null, rodadas: [fechada], vida: [6000, 0] }) };
    const ganhou = fimHtml(sala({ ...base, result: { startedAt: 1, endedAt: 2, winner: 0, reason: 'vida', outcomes: [] } }), base.game, false);
    expect(ganhou).toContain('Vitória da sua dupla');
    expect(ganhou).toContain('A outra dupla ficou sem vida.');
    expect(ganhou).toContain('Rodada a rodada');
    const perdeu = fimHtml(sala({ ...base, you: 3, rematch: [0], result: { startedAt: 1, endedAt: 2, winner: 0, reason: 'vida', outcomes: [] } }), base.game, false);
    expect(perdeu).toContain('Derrota');
    expect(perdeu).toContain('A sua dupla ficou sem vida.');
    expect(perdeu).toContain('Revanche (1/4)');
  });
});

describe('barra de amigos: duo', () => {
  const l = (over: object) => ({ max: 100, friends: [{ nickname: 'Ana', avatar: null, league: 3, division: 1, rating: null, games: 0, wins: 0, weekPoints: 0, online: true, state: 'online', lastSeen: null } as Friend], incoming: [], outgoing: [], invites: [], ...over });
  it('o menu de chamar tem a opção de duplas, e o convite de duplas abre a sala de duplas', () => {
    expect(chamarHtml({ nickname: 'Ana', avatar: null })).toContain('data-ab-jogo="duplas"');
    const h = barraHtml(l({ invites: [{ nickname: 'Ana', avatar: null, code: 'ABC234', mode: 'duplas', at: 1, expiresAt: 2 }] }), { meuNick: 'Eu' });
    expect(h).toContain('chamou você para Duo (2v2)');
    expect(h).toContain('data-ab-modo="duplas"');
  });
});
