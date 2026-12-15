import { describe, expect, it } from 'vitest';
import { ROYALE_LARGADA_MS, ROYALE_REVELA_MS, ROYALE_RODADA_MS, type RoyaleView } from '../../src/game/royale';
import { RoyaleHost, type RoyaleAtt, type RoyaleState } from '../src/royale/host';
import { localDoItem } from '../src/live/modes/duelo';
import { LATE_GRACE_MS } from '../src/live/modes/trivia';

class Sock {
  sent: any[] = [];
  open = true;
  closeCode: number | null = null;
  constructor(public att: RoyaleAtt) {}
  send(d: string) {
    this.sent.push(JSON.parse(d));
  }
  close(code?: number) {
    this.open = false;
    this.closeCode = code ?? 1000;
  }
  last(t: string) {
    return [...this.sent].reverse().find((m) => m.t === t);
  }
  get v(): RoyaleView {
    return this.last('estado').v;
  }
}

function sala() {
  let clock = Date.parse('2026-12-05T18:00:00Z');
  let stored: RoyaleState | undefined;
  const socks: Sock[] = [];
  const f = {
    alarmAt: null as number | null,
    get now() {
      return clock;
    },
    get stored() {
      return stored!;
    },
    host: null as unknown as RoyaleHost,
    call: (path: string, body?: unknown) =>
      f.host.handle(new Request(`https://royale/${path}`, { method: body === undefined ? 'GET' : 'POST', body: body === undefined ? undefined : JSON.stringify(body) })),
    async entrar(pid: string, tela = false) {
      const r = await f.call('ticket', { pid, nick: pid.toUpperCase(), tela });
      if (r.status !== 200) return { status: r.status, sock: null as Sock | null };
      const { ticket } = (await r.json()) as { ticket: string };
      const att = await f.host.authorize(ticket);
      if (!att) return { status: 403, sock: null };
      const s = new Sock(att);
      socks.push(s);
      await f.host.connected(s as any, att);
      return { status: 200, sock: s };
    },
    send: (s: Sock, m: unknown) => f.host.message(s as any, s.att, JSON.stringify(m)),
    /** Passa o tempo e dispara o alarme, como a Cloudflare. */
    async passar(ms: number) {
      clock += ms;
      if (f.alarmAt !== null && f.alarmAt <= clock) await f.host.alarm();
    },
  };
  f.host = new RoyaleHost({
    load: async () => (stored ? structuredClone(stored) : undefined),
    save: async (s) => void (stored = structuredClone(s)),
    clear: async () => void (stored = undefined),
    setAlarm: async (at) => void (f.alarmAt = at),
    sockets: (role) => socks.filter((s) => s.open && (!role || s.att.role === role)).map((ws) => ({ ws: ws as any, att: ws.att })),
    calendar: async () => null,
    now: () => clock,
  });
  return f;
}

async function preparada(n = 3) {
  const f = sala();
  expect((await f.call('init', { code: 'ABC234', pid: 'dono', nick: 'Dono' })).status).toBe(201);
  const tela = (await f.entrar('dono', true)).sock!;
  const js: Sock[] = [];
  for (let i = 0; i < n; i++) js.push((await f.entrar(`j${i}`)).sock!);
  return { f, tela, js };
}

/** O lugar certo da rodada aberta (só o teste olha o storage). */
const certo = (f: ReturnType<typeof sala>) => localDoItem(f.stored.itens[f.stored.round]);
const longe = (f: ReturnType<typeof sala>) => {
  const l = certo(f);
  return [l.x > 0.5 ? 0 : 1, l.y > 0.5 ? 0 : 1];
};

describe('battle royale: sala', () => {
  it('só o dono abre a tela; quem entra no lobby joga, quem chega depois só assiste', async () => {
    const { f, tela, js } = await preparada(2);
    expect((await f.call('ticket', { pid: 'j0', nick: 'J0', tela: true })).status).toBe(403);
    expect(tela.last('entrou')).toMatchObject({ j: { nick: 'J1' }, n: 2 });
    await f.send(tela, { t: 'sync' });
    expect(tela.v.tela!.todos.map((x) => x.nick)).toEqual(['J0', 'J1']);
    expect(js[0].v.eu).toMatchObject({ jogando: true, vivo: true });
    await f.send(tela, { t: 'comecar' });
    const tarde = (await f.entrar('tarde')).sock!;
    expect(tarde.v.eu).toMatchObject({ jogando: false, vivo: false });
    expect(tarde.v.jogadores).toBe(2);
  });

  it('precisa de 2 pessoas para começar', async () => {
    const { f, tela } = await preparada(1);
    await f.send(tela, { t: 'comecar' });
    expect(tela.last('erro').error).toMatch(/pelo menos 2/);
    expect(f.stored.fase).toBe('lobby');
  });

  it('a foto só sai quando a rodada abre; os piores caem; sobra um campeão', async () => {
    const { f, tela, js } = await preparada(3);
    await f.send(tela, { t: 'comecar' });
    expect(js[0].v.fase).toBe('largada');
    expect(js[0].v.atual).toBeNull();
    await f.passar(ROYALE_LARGADA_MS);
    expect(js[0].v.fase).toBe('rodada');
    expect(js[0].v.atual?.foto ?? js[0].v.atual?.nome).toBeTruthy();
    expect(JSON.stringify(js[0].v)).not.toContain(String(certo(f).x));
    // Rodada 1: j0 na mosca, j1 longe, j2 parado. Cai um (de 3): o parado.
    const l = certo(f);
    const oculto = f.stored.itens[0].oculto;
    const pin = (xy: number[]) => (oculto ? [...xy, l.mapa] : xy);
    await f.send(js[0], { t: 'pin', round: 0, p: pin([l.x, l.y]) });
    expect(js[0].v.eu?.palpitei).toBe(true);
    expect(tela.last('palpitaram').n).toBe(1);
    await f.send(js[1], { t: 'pin', round: 0, p: pin(longe(f)) });
    await f.passar(ROYALE_RODADA_MS + LATE_GRACE_MS);
    expect(js[0].v.fase).toBe('revela');
    expect(js[0].v.fecho!.caiu).toEqual(['J2']);
    expect(js[0].v.fecho!.top[0].nick).toBe('J0');
    expect(js[2].v.eu).toMatchObject({ vivo: false, caiuNa: 0, posicao: 3, fecho: { caiu: true, pos: 3 } });
    expect(tela.v.tela!.pontos).toHaveLength(2);
    // Rodada 2: os dois palpitam, a rodada fecha na hora e o mais longe cai. Acabou.
    await f.passar(ROYALE_REVELA_MS);
    expect(js[0].v.round).toBe(1);
    const l2 = certo(f);
    const pin2 = (xy: number[]) => (f.stored.itens[1].oculto ? [...xy, l2.mapa] : xy);
    await f.send(js[1], { t: 'pin', round: 1, p: pin2(longe(f)) });
    await f.send(js[0], { t: 'pin', round: 1, p: pin2([l2.x, l2.y]) });
    // A última rodada também aparece revelada (a final na live) antes do pódio.
    expect(js[0].v).toMatchObject({ fase: 'revela', final: true });
    // O ponto marcado que chega atrasado é só ignorado (sem erro na tela).
    await f.send(js[1], { t: 'pin', round: 1, rascunho: true, p: pin2([l2.x, l2.y]) });
    expect(js[1].last('erro')).toBeUndefined();
    await f.passar(ROYALE_REVELA_MS);
    expect(js[0].v.fase).toBe('fim');
    expect(js[0].v.podio.map((x) => [x.pos, x.nick])).toEqual([
      [1, 'J0'],
      [2, 'J1'],
      [3, 'J2'],
    ]);
    expect(js[1].v.eu).toMatchObject({ posicao: 2, caiuNa: 1 });
    // Nova partida com quem ficou na sala.
    js[2].open = false;
    await f.send(tela, { t: 'lobby' });
    expect(tela.v.fase).toBe('lobby');
    expect(tela.v.jogadores).toBe(2);
  });

  it('o ponto marcado sem confirmar vale quando o tempo acaba', async () => {
    const { f, tela, js } = await preparada(2);
    await f.send(tela, { t: 'comecar' });
    await f.passar(ROYALE_LARGADA_MS);
    const l = certo(f);
    const pin = (xy: number[]) => (f.stored.itens[0].oculto ? [...xy, l.mapa] : xy);
    await f.send(js[1], { t: 'pin', round: 0, rascunho: true, p: pin([l.x, l.y]) });
    await f.send(js[0], { t: 'pin', round: 0, p: pin(longe(f)) });
    expect(f.stored.fase).toBe('rodada');
    await f.passar(ROYALE_RODADA_MS + LATE_GRACE_MS);
    await f.passar(ROYALE_REVELA_MS);
    expect(js[0].v.fase).toBe('fim');
    expect(js[0].v.podio[0].nick).toBe('J1');
  });

  it('o dono tira alguém da sala: cai na hora e não volta', async () => {
    const { f, tela, js } = await preparada(3);
    await f.send(tela, { t: 'comecar' });
    await f.passar(ROYALE_LARGADA_MS);
    await f.send(tela, { t: 'remover', nick: 'J1' });
    expect(js[1].closeCode).toBe(4403);
    expect(tela.v.vivos).toBe(2);
    expect((await f.call('ticket', { pid: 'j1', nick: 'J1' })).status).toBe(403);
    // Quem não é dono não manda na sala.
    await f.send(js[0], { t: 'encerrar' });
    expect(f.stored.fase).toBe('rodada');
    await f.send(tela, { t: 'encerrar' });
    expect(f.stored.fase).toBe('fim');
  });
});
