import { describe, expect, it } from 'vitest';
import { handshake, parseIrc, parseIrcLine, toChatEvent, unescapeTag, chatBackoff } from '../src/online/twitch-irc';

const PRIVMSG =
  '@badge-info=;badges=;color=#FF0000;display-name=Fã\\sDo\\sCanal;emotes=;id=b34ccfc7-4977-403a-8a94-33c6bac34fb8;mod=0;room-id=1337;subscriber=0;tmi-sent-ts=1764957600123;turbo=0;user-id=123456;user-type= :fa_do_canal!fa_do_canal@fa_do_canal.tmi.twitch.tv PRIVMSG #meucanal :!r Jett  ';

describe('parser IRC da Twitch', () => {
  it('lê tags (com escapes), prefixo, comando e o texto da mensagem', () => {
    const m = parseIrcLine(PRIVMSG)!;
    expect(m.command).toBe('PRIVMSG');
    expect(m.prefix).toBe('fa_do_canal!fa_do_canal@fa_do_canal.tmi.twitch.tv');
    expect(m.params).toEqual(['#meucanal', '!r Jett  ']);
    expect(m.tags['display-name']).toBe('Fã Do Canal');
    expect(m.tags['user-type']).toBe('');
  });

  it('PRIVMSG vira evento com user-id, nome, texto e tmi-sent-ts', () => {
    expect(toChatEvent(parseIrcLine(PRIVMSG)!)).toEqual({
      kind: 'message',
      id: 'b34ccfc7-4977-403a-8a94-33c6bac34fb8',
      userId: '123456',
      login: 'fa_do_canal',
      name: 'Fã Do Canal',
      text: '!r Jett  ',
      ts: 1764957600123,
      channel: 'meucanal',
      mod: false,
    });
  });

  it('moderador: tag mod=1, selo de dono do canal ou o próprio canal escrevendo', () => {
    const ev = (tags: string, login = 'zezinho') => toChatEvent(parseIrcLine(`@user-id=9;${tags} :${login}!${login}@x PRIVMSG #meucanal :!pausar`)!) as any;
    expect(ev('mod=1;badges=moderator/1').mod).toBe(true);
    expect(ev('mod=0;badges=broadcaster/1,subscriber/12').mod).toBe(true);
    expect(ev('mod=0;badges=', 'meucanal').mod).toBe(true);
    expect(ev('mod=0;badges=subscriber/3,vip/1').mod).toBe(false);
    expect(ev('mod=0;badges=notbroadcaster/1').mod).toBe(false);
  });

  it('/me, sem display-name e sem tmi-sent-ts', () => {
    const e = toChatEvent(parseIrcLine('@user-id=9;display-name= :zezinho!z@z PRIVMSG #c :\u0001ACTION !r sova\u0001')!) as any;
    expect(e.text).toBe('!r sova');
    expect(e.name).toBe('zezinho');
    expect(e.ts).toBeNull();
    // Sem tags (CAP não aceito): ignora — não dá para saber quem é.
    expect(toChatEvent(parseIrcLine(':z!z@z PRIVMSG #c :!r sova')!)).toBeNull();
  });

  it('PING, RECONNECT, CLEARCHAT, CLEARMSG, JOIN', () => {
    expect(toChatEvent(parseIrcLine('PING :tmi.twitch.tv')!)).toEqual({ kind: 'ping', arg: 'tmi.twitch.tv' });
    expect(toChatEvent(parseIrcLine(':tmi.twitch.tv RECONNECT')!)).toEqual({ kind: 'reconnect' });
    expect(toChatEvent(parseIrcLine('@ban-duration=600;room-id=1;target-user-id=777;tmi-sent-ts=1 :tmi.twitch.tv CLEARCHAT #c :troll')!)).toEqual({
      kind: 'clearchat',
      userId: '777',
      login: 'troll',
    });
    expect(toChatEvent(parseIrcLine('@room-id=1;tmi-sent-ts=1 :tmi.twitch.tv CLEARCHAT #c')!)).toEqual({ kind: 'clearchat', userId: null, login: null });
    expect(toChatEvent(parseIrcLine('@login=x;target-msg-id=abc-1 :tmi.twitch.tv CLEARMSG #c :msg')!)).toEqual({ kind: 'clearmsg', msgId: 'abc-1' });
    expect(toChatEvent(parseIrcLine(':justinfan123!justinfan123@justinfan123.tmi.twitch.tv JOIN #meucanal')!)).toEqual({ kind: 'joined', channel: 'meucanal' });
    expect(toChatEvent(parseIrcLine(':tmi.twitch.tv 001 justinfan123 :Welcome, GLHF!')!)).toBeNull();
  });

  it('vários comandos no mesmo frame; linhas vazias e lixo não quebram', () => {
    const msgs = parseIrc(`PING :tmi.twitch.tv\r\n${PRIVMSG}\r\n\r\n@semfim\r\n:soprefixo\r\n`);
    expect(msgs.map((m) => m.command)).toEqual(['PING', 'PRIVMSG']);
    expect(parseIrcLine('')).toBeNull();
  });

  it('escapes de tag', () => {
    expect(unescapeTag('a\\sb\\:c\\\\d\\')).toBe('a b;c\\d');
  });

  it('login anônimo (justinfan), com tags/commands e o canal em minúsculas', () => {
    expect(handshake('MeuCanal', 4242)).toEqual(['CAP REQ :twitch.tv/tags twitch.tv/commands', 'PASS SCHMOOPIIE', 'NICK justinfan4242', 'JOIN #meucanal']);
    expect(handshake('x')[2]).toMatch(/^NICK justinfan\d{5}$/);
  });

  it('reconexão com espera crescente (até 30 s)', () => {
    expect([0, 1, 2, 3, 10].map(chatBackoff)).toEqual([1_000, 2_000, 4_000, 8_000, 30_000]);
  });
});
