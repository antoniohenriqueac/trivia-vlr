import { describe, expect, it } from 'vitest';
import { ordemDaBarra, type Friend, type FriendsList } from '../src/online/friends';
import { barraHtml, chamarHtml, chegouMensagem, chegouPedido, pilulaHtml, statusAmigo } from '../src/ui/amigos-barra';

const f = (nickname: string, over: Partial<Friend> = {}): Friend => ({ nickname, avatar: null, league: 3, division: 1, rating: null, games: 0, wins: 0, weekPoints: 0, online: false, state: null, lastSeen: null, ...over });
const lista = (over: Partial<FriendsList> = {}): FriendsList => ({ max: 100, friends: [], incoming: [], outgoing: [], invites: [], ...over });
const AGORA = 1_800_000_000_000;

describe('barra de amigos', () => {
  it('ordem: online primeiro por apelido, depois quem foi visto há menos tempo', () => {
    const o = ordemDaBarra([f('Sumido'), f('Ontem', { lastSeen: AGORA - 86_400_000 }), f('Zeca', { online: true, state: 'online' }), f('Agorinha', { lastSeen: AGORA - 60_000 }), f('Ana', { online: true, state: 'fila' })]);
    expect(o.map((x) => x.nickname)).toEqual(['Ana', 'Zeca', 'Agorinha', 'Ontem', 'Sumido']);
  });
  it('status: o que o amigo faz agora, ou quando foi visto', () => {
    expect(statusAmigo(f('a', { online: true, state: 'online' }), AGORA)).toBe('online');
    expect(statusAmigo(f('a', { online: true, state: 'fila' }), AGORA)).toBe('na fila do competitivo');
    expect(statusAmigo(f('a', { online: true, state: 'partida' }), AGORA)).toBe('em partida');
    expect(statusAmigo(f('a', { lastSeen: AGORA - 3_600_000 }), AGORA)).toMatch(/^visto /);
    expect(statusAmigo(f('a'), AGORA)).toBe('offline');
  });
  it('só amigo online tem o botão de chamar, e o menu de jogos abre só para quem foi escolhido', () => {
    const l = lista({ friends: [f('On', { online: true, state: 'online' }), f('Off')] });
    const fechado = barraHtml(l, { meuNick: 'Eu' });
    expect(fechado).toContain('data-ab-chamar="On"');
    expect(fechado).not.toContain('data-ab-chamar="Off"');
    expect(fechado).not.toContain('data-ab-jogo=');
    // Online e offline em seções separadas, cada uma com o seu contador.
    expect(fechado).toMatch(/ab-tem"[^>]*>.*?Online <span>1<\/span>[\s\S]*Offline <span>1<\/span>/);
    // Cada seção recolhe sozinha; recolhida, mostra só o título (e as mensagens novas escondidas ali).
    const rec = barraHtml(lista({ friends: [f('On', { online: true, state: 'online', unread: 2 }), f('Off')] }), { meuNick: 'Eu', fechadas: ['online'] });
    expect(rec).not.toContain('data-ab-chamar="On"');
    expect(rec).toContain('data-ab-papo="Off"');
    expect(rec).toMatch(/data-ab-sec="online" aria-expanded="false"[^]*?ab-pil-aviso[^>]*>2</);
    expect(rec).toMatch(/data-ab-sec="offline" aria-expanded="true"/);
    expect(fechado.indexOf('data-ab-chamar="On"')).toBeLessThan(fechado.indexOf('Offline <span>'));
    expect(fechado).toContain('data-ab-gerir');
    // Os jogos ficam no cartão ao lado, não dentro da lista: a linha do amigo só fica marcada.
    const marcado = barraHtml(l, { meuNick: 'Eu', chamando: 'On' });
    expect(marcado).not.toContain('data-ab-jogo=');
    expect(marcado).toContain('data-ab-linha-chamando');
    const aberto = chamarHtml(f('On'));
    expect(aberto).toContain('data-ab-jogo="mapas"');
    expect(aberto).toContain('data-ab-para="On"');
    // O competitivo (a fila Duo) vem antes dos amistosos.
    expect(aberto.indexOf('data-ab-fila="On"')).toBeLessThan(aberto.indexOf('data-ab-jogo='));
    expect(aberto).toMatch(/Competitivo[^]*vale rating[^]*Amistoso[^]*não vale rating/);
    expect(chamarHtml(f('<i>x'))).not.toContain('<i>x');
  });
  it('mostra convites e pedidos, e escapa os apelidos', () => {
    const l = lista({ friends: [f('<i>x', { online: true })], incoming: [f('Pedinte')], invites: [{ nickname: '"><b>y', avatar: null, code: 'ABCD', mode: 'mapas', at: AGORA, expiresAt: AGORA + 1000 }] });
    const h = barraHtml(l, { meuNick: 'Eu' });
    expect(h).not.toContain('<i>x');
    expect(h).not.toContain('"><b>y');
    expect(h).toContain('data-ab-entrar="ABCD"');
    expect(h).toContain('data-ab-aceitar="Pedinte"');
  });
  it('sem amigos, convida a adicionar', () => {
    expect(barraHtml(lista(), { meuNick: 'Eu' })).toContain('ainda não tem amigos');
    expect(barraHtml(null, { meuNick: 'Eu' })).toContain('Carregando');
  });
  it('botão recolhido conta os online e os avisos', () => {
    const p = pilulaHtml(lista({ friends: [f('a', { online: true }), f('b', { online: true }), f('c')], incoming: [f('d')], invites: [{ nickname: 'e', avatar: null, code: 'ABCD', mode: 'mapas', at: AGORA, expiresAt: AGORA + 1 }] }));
    expect(p).toContain('title="2 amigos online"');
    expect(p).toMatch(/<b class="ab-pil-on"[^>]*><i aria-hidden="true"><\/i>2</);
    expect(p).toContain('2 avisos');
    expect(pilulaHtml(lista())).not.toContain('ab-pil');
  });
  it('tem o botão de convidar amigo', () => {
    expect(barraHtml(lista(), { meuNick: 'Eu' })).toContain('Convidar amigo');
  });
  it('chamar para o Duelo abre a escolha: igual ao competitivo, sem poderes ou só nomes dos lugares', () => {
    const h = chamarHtml(f('On'), { duelo: true });
    for (const t of ['compra', 'misto', 'nome']) expect(h).toContain(`data-ab-jogo="duelo" data-ab-tipo="${t}"`);
    for (const t of ['detalhe', 'foto']) expect(h).not.toContain(`data-ab-tipo="${t}"`);
  });
  it('chamar para Mapas abre a escolha de fotos ou callouts e do nível', () => {
    const h = chamarHtml(f('On'), { mapas: true });
    expect(h).toContain('data-ab-var="foto" data-ab-dif="extrema"');
    expect(h).toContain('data-ab-var="nome" data-ab-dif="dificil"');
    // A Extrema (mapa escondido) só existe com fotos.
    expect(h).not.toContain('data-ab-var="nome" data-ab-dif="extrema"');
    expect(h).not.toContain('data-ab-jogo="duelo"');
    expect(h).toContain('data-ab-voltar');
  });
});

describe('som de mensagem privada nova', () => {
  const lista = (unread: Record<string, number>) => ({ friends: Object.entries(unread).map(([nickname, n]) => ({ nickname, unread: n }) as Friend) });

  it('toca quando um amigo tem mais mensagens não lidas que antes', () => {
    expect(chegouMensagem(lista({ ana: 0, bia: 1 }), lista({ ana: 1, bia: 1 }), null)).toBe(true);
    expect(chegouMensagem(lista({ ana: 2 }), lista({ ana: 3 }), null)).toBe(true);
    // Amigo novo na lista já com mensagem.
    expect(chegouMensagem(lista({ ana: 0 }), lista({ ana: 0, bia: 1 }), null)).toBe(true);
  });

  it('não toca na primeira carga, quando nada aumentou, nem pela conversa que já está aberta', () => {
    expect(chegouMensagem(null, lista({ ana: 3 }), null)).toBe(false);
    expect(chegouMensagem(lista({ ana: 2 }), lista({ ana: 2 }), null)).toBe(false);
    expect(chegouMensagem(lista({ ana: 2 }), lista({ ana: 0 }), null)).toBe(false);
    expect(chegouMensagem(lista({ ana: 0 }), lista({ ana: 1 }), 'ana')).toBe(false);
  });
});

describe('chegouPedido', () => {
  const com = (...nicks: string[]) => lista({ incoming: nicks.map((n) => f(n)) });
  it('toca quando aparece pedido de amizade novo', () => {
    expect(chegouPedido(com('ana'), com('ana', 'bia'))).toBe(true);
    expect(chegouPedido(com(), com('bia'))).toBe(true);
  });
  it('não toca na primeira carga nem quando nada novo chegou', () => {
    expect(chegouPedido(null, com('ana'))).toBe(false);
    expect(chegouPedido(com('ana', 'bia'), com('ana'))).toBe(false);
    expect(chegouPedido(com('ana'), com('ana'))).toBe(false);
  });
});

describe('sons dos avisos na barra', () => {
  it('a barra mostra as chaves de som de mensagem e de convite, ligadas por padrão', () => {
    const html = barraHtml(lista(), { meuNick: 'eu' });
    expect(html).toContain('data-ab-som="mensagem" checked');
    expect(html).toContain('data-ab-som="convite" checked');
  });
});
