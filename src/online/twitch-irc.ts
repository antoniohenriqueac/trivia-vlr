/**
 * Leitura ANÔNIMA do chat da Twitch (IRC sobre WebSocket), no navegador do overlay do
 * modo subathon. Sem conta, sem token: entra como `justinfan<n>`, só lê.
 *
 *   wss://irc-ws.chat.twitch.tv:443
 *   CAP REQ :twitch.tv/tags twitch.tv/commands   → tags (user-id, display-name, tmi-sent-ts…)
 *   PASS SCHMOOPIIE / NICK justinfan12345 / JOIN #canal
 *
 * O parser é PURO e testado (tests/twitch-irc.test.ts). A conexão (`TwitchChat`) responde
 * PING, segue RECONNECT, reconecta com espera crescente e tem um vigia: sem tráfego nem
 * PING por WATCHDOG_MS, derruba e reconecta.
 *
 * Fica atrás da interface `ChatSource` para a fase 2 trocar por EventSub (OAuth) sem
 * mexer no resto.
 */

export const TWITCH_IRC_URL = 'wss://irc-ws.chat.twitch.tv:443';
export const WATCHDOG_MS = 6 * 60_000;

export interface IrcMessage {
  tags: Record<string, string>;
  /** `nick!user@host` (ou `tmi.twitch.tv`), sem o ':' */
  prefix: string;
  command: string;
  params: string[];
}

const TAG_ESCAPES: Record<string, string> = { ':': ';', s: ' ', '\\': '\\', r: '\r', n: '\n' };

/** Valor de tag IRCv3 sem os escapes (\s = espaço, \: = ;, \\ = \). */
export function unescapeTag(v: string): string {
  return v.replace(/\\(.?)/g, (_, c: string) => (c ? TAG_ESCAPES[c] ?? c : ''));
}

/** Uma linha IRC (sem \r\n). Linha vazia/inválida = null. */
export function parseIrcLine(line: string): IrcMessage | null {
  let rest = line.replace(/[\r\n]+$/, '');
  if (!rest) return null;
  const tags: Record<string, string> = {};
  if (rest.startsWith('@')) {
    const sp = rest.indexOf(' ');
    if (sp < 0) return null;
    for (const kv of rest.slice(1, sp).split(';')) {
      if (!kv) continue;
      const eq = kv.indexOf('=');
      if (eq < 0) tags[kv] = '';
      else tags[kv.slice(0, eq)] = unescapeTag(kv.slice(eq + 1));
    }
    rest = rest.slice(sp + 1).trimStart();
  }
  let prefix = '';
  if (rest.startsWith(':')) {
    const sp = rest.indexOf(' ');
    if (sp < 0) return null;
    prefix = rest.slice(1, sp);
    rest = rest.slice(sp + 1).trimStart();
  }
  const params: string[] = [];
  let command = '';
  while (rest) {
    if (rest.startsWith(':') && command) {
      params.push(rest.slice(1));
      break;
    }
    const sp = rest.indexOf(' ');
    const word = sp < 0 ? rest : rest.slice(0, sp);
    if (!command) command = word.toUpperCase();
    else params.push(word);
    rest = sp < 0 ? '' : rest.slice(sp + 1).trimStart();
  }
  if (!command) return null;
  return { tags, prefix, command, params };
}

/** Um frame do WebSocket pode trazer várias linhas. */
export const parseIrc = (data: string): IrcMessage[] =>
  data
    .split('\r\n')
    .map(parseIrcLine)
    .filter((m): m is IrcMessage => m !== null);

/** O que interessa ao subathon, já interpretado. */
export type ChatEvent =
  | {
      kind: 'message';
      id: string;
      userId: string;
      login: string;
      name: string;
      text: string;
      ts: number | null;
      channel: string;
      /** Moderador ou o próprio dono do canal (tag `mod=1`, selo `broadcaster` ou login = canal). */
      mod: boolean;
    }
  | { kind: 'ping'; arg: string }
  | { kind: 'reconnect' }
  /** Ban/timeout de uma pessoa (userId) ou do chat inteiro (null). */
  | { kind: 'clearchat'; userId: string | null; login: string | null }
  /** Mensagem apagada por moderador. */
  | { kind: 'clearmsg'; msgId: string }
  | { kind: 'joined'; channel: string }
  | { kind: 'notice'; text: string };

/** Interpreta uma mensagem IRC. Mensagens sem `user-id` (sem tags) são ignoradas. */
export function toChatEvent(m: IrcMessage): ChatEvent | null {
  switch (m.command) {
    case 'PING':
      return { kind: 'ping', arg: m.params[0] ?? 'tmi.twitch.tv' };
    case 'RECONNECT':
      return { kind: 'reconnect' };
    case 'PRIVMSG': {
      const userId = m.tags['user-id'];
      if (!userId || m.params.length < 2) return null;
      const login = m.prefix.split('!')[0].toLowerCase();
      const ts = Number(m.tags['tmi-sent-ts']);
      let text = m.params[1];
      // /me: "\u0001ACTION texto\u0001"
      const me = /^\u0001ACTION (.*)\u0001$/.exec(text);
      if (me) text = me[1];
      return {
        kind: 'message',
        id: m.tags.id ?? '',
        userId,
        login,
        name: (m.tags['display-name'] || login).trim() || login,
        text,
        ts: Number.isFinite(ts) && ts > 0 ? ts : null,
        channel: (m.params[0] ?? '').replace(/^#/, ''),
        mod:
          m.tags.mod === '1' ||
          /(^|,)broadcaster\//.test(m.tags.badges ?? '') ||
          login === (m.params[0] ?? '').replace(/^#/, '').toLowerCase(),
      };
    }
    case 'CLEARCHAT':
      return { kind: 'clearchat', userId: m.tags['target-user-id'] ?? null, login: m.params[1]?.toLowerCase() ?? null };
    case 'CLEARMSG':
      return m.tags['target-msg-id'] ? { kind: 'clearmsg', msgId: m.tags['target-msg-id'] } : null;
    case 'JOIN':
      return { kind: 'joined', channel: (m.params[0] ?? '').replace(/^#/, '') };
    case 'NOTICE':
      return { kind: 'notice', text: m.params[1] ?? '' };
    default:
      return null;
  }
}

/** Linhas do login anônimo. */
export function handshake(channel: string, n = Math.floor(10_000 + Math.random() * 89_999)): string[] {
  return ['CAP REQ :twitch.tv/tags twitch.tv/commands', 'PASS SCHMOOPIIE', `NICK justinfan${n}`, `JOIN #${channel.toLowerCase()}`];
}

// ------------------------------------------------------------------ conexão

export type ChatStatus = 'conectando' | 'online' | 'reconectando' | 'parado';

export interface ChatSource {
  close(): void;
}

export interface ChatHandlers {
  onEvent(e: ChatEvent): void;
  onStatus?(s: ChatStatus): void;
}

/** Espera antes da n-ésima reconexão: 1 s, 2 s, 4 s… até 30 s. */
export const chatBackoff = (attempt: number) => Math.min(30_000, 1_000 * 2 ** Math.max(0, attempt));

/** Conexão anônima com o chat de UM canal. */
export class TwitchChat implements ChatSource {
  private ws: WebSocket | null = null;
  private closed = false;
  private attempt = 0;
  private retryTimer: number | undefined;
  private watchdog: number | undefined;

  constructor(
    private channel: string,
    private h: ChatHandlers,
    private url = TWITCH_IRC_URL,
  ) {
    this.open();
  }

  private open() {
    if (this.closed) return;
    this.h.onStatus?.(this.attempt ? 'reconectando' : 'conectando');
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url);
    } catch {
      return this.retry();
    }
    this.ws = ws;
    ws.onopen = () => {
      for (const line of handshake(this.channel)) ws.send(line);
      this.kick();
    };
    ws.onmessage = (e) => {
      if (typeof e.data !== 'string') return;
      this.kick();
      for (const m of parseIrc(e.data)) {
        const ev = toChatEvent(m);
        if (!ev) continue;
        if (ev.kind === 'ping') {
          ws.send(`PONG :${ev.arg}`);
          continue;
        }
        if (ev.kind === 'reconnect') {
          // A Twitch vai reiniciar o servidor: reconecta já.
          this.drop(ws);
          return;
        }
        if (ev.kind === 'joined') {
          this.attempt = 0;
          this.h.onStatus?.('online');
        }
        this.h.onEvent(ev);
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.retry();
    };
  }

  /** Vigia: sem nada da Twitch (nem PING, que vem a cada ~5 min) por WATCHDOG_MS, reconecta. */
  private kick() {
    window.clearTimeout(this.watchdog);
    const ws = this.ws;
    this.watchdog = window.setTimeout(() => ws && this.drop(ws), WATCHDOG_MS);
  }

  private drop(ws: WebSocket) {
    if (this.ws === ws) this.ws = null;
    try {
      ws.close();
    } catch {
      /* ignore */
    }
    this.retry();
  }

  private retry() {
    if (this.closed) return;
    window.clearTimeout(this.watchdog);
    this.h.onStatus?.('reconectando');
    window.clearTimeout(this.retryTimer);
    this.retryTimer = window.setTimeout(() => this.open(), chatBackoff(this.attempt++));
  }

  close() {
    this.closed = true;
    window.clearTimeout(this.retryTimer);
    window.clearTimeout(this.watchdog);
    this.h.onStatus?.('parado');
    try {
      this.ws?.close();
    } catch {
      /* ignore */
    }
    this.ws = null;
  }
}
