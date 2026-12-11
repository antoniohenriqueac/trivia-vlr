import { describe, expect, it } from 'vitest';
import { mensagensNovas, type Friend, type FriendsList } from '../src/online/friends';
import { barraHtml, pilulaHtml } from '../src/ui/amigos-barra';
import { conversaHtml, msgsHtml, rotuloDia } from '../src/ui/amigos-conversa';

const f = (nickname: string, over: Partial<Friend> = {}): Friend => ({ nickname, avatar: null, league: 3, division: 1, rating: null, games: 0, wins: 0, weekPoints: 0, online: false, state: null, lastSeen: null, ...over });
const lista = (over: Partial<FriendsList> = {}): FriendsList => ({ max: 100, friends: [], incoming: [], outgoing: [], invites: [], ...over });
const AGORA = new Date(2026, 11, 10, 18, 0).getTime();

describe('chat de amigos', () => {
  it('todo amigo tem o botão de conversa, online ou não; mensagem nova vira número nele e na pílula', () => {
    const l = lista({ friends: [f('On', { online: true, state: 'online', unread: 3 }), f('Off')] });
    const h = barraHtml(l, { meuNick: 'Eu' });
    expect(h).toContain('data-ab-papo="On"');
    expect(h).toContain('data-ab-papo="Off"');
    expect(h).toMatch(/Conversar com On \(3 mensagens novas\)/);
    expect(h).toMatch(/data-ab-papo="On"[^]*?<i class="ab-pil-aviso">3<\/i>/);
    expect(mensagensNovas(l)).toBe(3);
    expect(pilulaHtml(l)).toContain('>3</i>');
    expect(pilulaHtml(lista({ friends: [f('Off')] }))).not.toContain('ab-pil-aviso');
  });
  it('as mensagens: as minhas marcadas, divisória quando o dia muda, texto escapado', () => {
    const h = msgsHtml(
      [
        { id: 1, eu: false, text: '<b>oi</b>', at: AGORA - 86_400_000 },
        { id: 2, eu: true, text: 'fala', at: AGORA - 60_000 },
        { id: 3, eu: false, text: 'bora', at: AGORA },
      ],
      'Ana',
      AGORA,
    );
    expect(h).not.toContain('<b>oi</b>');
    expect(h).toContain('&lt;b&gt;oi');
    expect(h.match(/abc-dia/g)).toHaveLength(2);
    expect(h).toMatch(/Ontem[^]*Hoje/);
    expect(h.match(/abc-msg abc-eu/g)).toHaveLength(1);
    expect(msgsHtml([], '<x>', AGORA)).toContain('Diga oi para &lt;x&gt;');
    expect(rotuloDia(AGORA - 5 * 86_400_000, AGORA)).toBe('05/12');
  });
  it('o topo da conversa mostra o amigo e avisa das mensagens dos outros', () => {
    const h = conversaHtml(f('A&B', { online: true }), 'online', 2);
    expect(h).toContain('A&amp;B');
    expect(h).toContain('data-ab-sair-papo');
    expect(h).toContain('>2</i>');
    expect(conversaHtml(f('Ana'), 'offline')).not.toContain('ab-pil-aviso');
  });
});
