import { describe, expect, it } from 'vitest';
import { estadoAmizade, type Friend, type FriendsList } from '../src/online/friends';
import { amigosHtml, classificacaoAmigos } from '../src/ui/ranked-amigos';
import type { RankedMe } from '../src/online/ranked';

const f = (nickname: string, league: number | null, division: number | null, weekPoints = 0): Friend => ({ nickname, avatar: null, league, division, rating: null, games: 0, wins: 0, weekPoints });
const lista = (over: Partial<FriendsList> = {}): FriendsList => ({ max: 100, friends: [], incoming: [], outgoing: [], ...over });

describe('amigos do competitivo', () => {
  it('classificação: você entra no meio dos amigos, por nível e depois por pontos da semana', () => {
    const l = lista({ friends: [f('Platina', 4, 1, 10), f('OuroDois', 3, 2, 50), f('OuroUm', 3, 1, 90), f('Novato', null, null)] });
    const c = classificacaoAmigos(l, { nickname: 'Eu', league: 3, division: 2, weekPoints: 80 });
    expect(c.map((x) => x.nickname)).toEqual(['Platina', 'Eu', 'OuroDois', 'OuroUm', 'Novato']);
    expect(c.filter((x) => x.me).map((x) => x.nickname)).toEqual(['Eu']);
  });
  it('estado da amizade com alguém', () => {
    const l = lista({ friends: [f('A', 1, 1)], incoming: [f('B', 1, 1)], outgoing: [f('C', 1, 1)] });
    expect(['A', 'B', 'C', 'D'].map((n) => estadoAmizade(l, n))).toEqual(['amigo', 'recebido', 'enviado', null]);
  });
  it('a aba escapa os apelidos e mostra os pedidos recebidos', () => {
    const me = { league: 3, division: 1, avatar: null, entry: { points: 10, games: 1, wins: 1 } } as unknown as RankedMe;
    const h = amigosHtml(lista({ friends: [f('<b>x', 2, 1)], incoming: [f('Pedinte', 1, 2)] }), me, 'Eu');
    expect(h).not.toContain('<b>x');
    expect(h).toContain('&lt;b&gt;x');
    expect(h).toContain('data-amigo-aceitar="Pedinte"');
    expect(amigosHtml(null, me, 'Eu')).toContain('Carregando');
    expect(amigosHtml('erro', me, 'Eu')).toContain('Tentar de novo');
    expect(amigosHtml(lista(), me, 'Eu')).toContain('ainda não tem amigos');
  });
});
