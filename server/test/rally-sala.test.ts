import { describe, expect, it } from 'vitest';
import { RALLY_TETO_MS } from '../src/core/rally';
import { RS_ANTECEDENCIA_MS, RS_TTL_MS, RallySalaHost, type RsAtt, type RsCorrida, type RsState } from '../src/rally/host';

class Sock {
  sent: any[] = [];
  open = true;
  closeCode: number | null = null;
  constructor(public att: RsAtt) {}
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
}

function sala() {
  let clock = Date.parse('2026-12-21T18:00:00Z');
  let stored: RsState | undefined;
  const socks: Sock[] = [];
  const f = {
    alarmAt: null as number | null,
    gravadas: [] as RsCorrida[],
    get now() {
      return clock;
    },
    tick: (ms: number) => (clock += ms),
    get stored() {
      return stored;
    },
    host: null as unknown as RallySalaHost,
    call: (path: string, body?: unknown) =>
      f.host.handle(new Request(`https://rally/${path}`, { method: body === undefined ? 'GET' : 'POST', body: body === undefined ? undefined : JSON.stringify(body) })),
    async connect(id: string, nick = id) {
      const r = await f.call('ticket', { id, nick });
      if (r.status !== 200) return null;
      const { ticket } = (await r.json()) as { ticket: string };
      const att = await f.host.authorize(ticket);
      if (!att) return null;
      const s = new Sock(att);
      socks.push(s);
      await f.host.connected(s as any, att);
      return s;
    },
    send: (s: Sock, m: unknown) => f.host.message(s as any, s.att, JSON.stringify(m)),
    async fechar(s: Sock) {
      s.open = false;
      await f.host.closed(s as any, s.att);
    },
  };
  f.host = new RallySalaHost({
    load: async () => (stored ? structuredClone(stored) : undefined),
    save: async (s) => void (stored = structuredClone(s)),
    clear: async () => void (stored = undefined),
    setAlarm: async (at) => void (f.alarmAt = at),
    sockets: (role) => socks.filter((s) => s.open && (!role || s.att.role === role)).map((ws) => ({ ws: ws as any, att: ws.att })),
    now: () => clock,
    registrar: async (c) => void f.gravadas.push(c),
  });
  return f;
}

async function criar(f: ReturnType<typeof sala>, etapa = 'fi1', carro = 'kestrel') {
  const r = await f.call('init', { code: 'ABC234', id: 'p1', nick: 'Ana', etapa, carro });
  expect(r.status).toBe(201);
}

/** Sala com os dois conectados e a corrida marcada. */
async function largar(f: ReturnType<typeof sala>) {
  await criar(f);
  const a = (await f.connect('p1', 'Ana'))!;
  const b = (await f.connect('p2', 'Bia'))!;
  await f.send(a, { t: 'pronto' });
  await f.send(b, { t: 'pronto' });
  return { a, b };
}

describe('RallySalaHost', () => {
  it('cria a sala só com especial e carro válidos; código repetido = 409', async () => {
    const f = sala();
    expect((await f.call('init', { code: 'ABC234', id: 'p1', etapa: 'xx9', carro: 'kestrel' })).status).toBe(400);
    expect((await f.call('init', { code: 'ABC234', id: 'p1', etapa: 'fi1', carro: 'fusca' })).status).toBe(400);
    await criar(f);
    expect((await f.call('init', { code: 'ABC234', id: 'p9', etapa: 'fi1', carro: 'kestrel' })).status).toBe(409);
    const info = (await (await f.call('info')).json()) as any;
    expect(info).toMatchObject({ code: 'ABC234', etapa: 'fi1', carro: 'kestrel', fase: 'espera', jogadores: [{ nick: 'Ana', on: false }] });
  });

  it('dois pilotos no máximo; ingresso adulterado, vencido ou de outra conta não conecta', async () => {
    const f = sala();
    await criar(f);
    expect(await f.connect('p1')).not.toBeNull();
    expect(await f.connect('p2')).not.toBeNull();
    const r = await f.call('ticket', { id: 'p3', nick: 'Caio' });
    expect(r.status).toBe(409);
    const { ticket } = (await (await f.call('ticket', { id: 'p2' })).json()) as { ticket: string };
    const [, exp, sig] = ticket.split('.');
    const outro = btoa('p1').replace(/=+$/, '');
    expect(await f.host.authorize(`${outro}.${exp}.${sig}`)).toBeNull();
    expect(await f.host.authorize(ticket)).toMatchObject({ role: 'jogador', id: 'p2' });
    f.tick(61_000);
    expect(await f.host.authorize(ticket)).toBeNull();
  });

  it('marca a largada quando os dois estão prontos e online', async () => {
    const f = sala();
    await criar(f);
    const a = (await f.connect('p1', 'Ana'))!;
    expect(a.last('sala').voce).toBeUndefined(); // o "voce" vem só na primeira mensagem
    expect(a.sent[0].voce).toBe('p1');
    await f.send(a, { t: 'pronto' });
    expect(f.stored!.fase).toBe('espera'); // sozinho não larga
    const b = (await f.connect('p2', 'Bia'))!;
    expect(b.last('sala').jogadores.map((j: any) => [j.nick, j.on, j.pronto])).toEqual([
      ['Ana', true, true],
      ['Bia', true, false],
    ]);
    await f.send(b, { t: 'pronto' });
    const m = a.last('sala');
    expect(m.fase).toBe('corrida');
    expect(m.largada).toBe(f.now + RS_ANTECEDENCIA_MS);
    expect(m.agora).toBe(f.now);
    expect(m.rodada).toBe(1);
    expect(f.alarmAt).toBe(f.now + RS_ANTECEDENCIA_MS + RALLY_TETO_MS);
  });

  it('repassa a posição só ao adversário e só durante a corrida', async () => {
    const f = sala();
    const { a, b } = await largar(f);
    await f.send(a, { t: 'pos', k: 3, a: [10, 20, 30, 11, 21, 31] });
    expect(b.last('pos')).toEqual({ t: 'pos', id: 'p1', k: 3, a: [10, 20, 30, 11, 21, 31] });
    expect(a.last('pos')).toBeUndefined();
    const antes = b.sent.length;
    await f.send(a, { t: 'pos', k: 4, a: [1, 2] }); // não é múltiplo de 3
    await f.send(a, { t: 'pos', k: 4, a: [1.5, 2, 3] }); // não é inteiro
    await f.send(a, { t: 'pos', k: 4, a: Array(33).fill(1) }); // amostras demais
    expect(b.sent.length).toBe(antes);
  });

  it('junta os tempos, aponta quem venceu e conta as vitórias', async () => {
    const f = sala();
    const { a, b } = await largar(f);
    f.tick(RS_ANTECEDENCIA_MS + 60_000);
    await f.send(a, { t: 'fim', tempo: 58_000 });
    expect(f.stored!.fase).toBe('corrida');
    expect(b.last('sala').jogadores[0].tempo).toBe(58_000);
    await f.send(b, { t: 'fim', tempo: 61_000 });
    const m = b.last('sala');
    expect(m.fase).toBe('fim');
    expect(m.jogadores.map((j: any) => [j.tempo, j.vitorias])).toEqual([
      [58_000, 1],
      [61_000, 0],
    ]);
    expect(f.gravadas).toEqual([
      {
        code: 'ABC234',
        rodada: 1,
        etapa: 'fi1',
        carro: 'kestrel',
        jogadores: [
          { id: 'p1', nick: 'Ana', tempo: 58_000 },
          { id: 'p2', nick: 'Bia', tempo: 61_000 },
        ],
        vencedor: 'p1',
        terminouEm: f.now,
      },
    ]);
    // revanche: os dois de novo prontos, outra rodada
    await f.send(b, { t: 'pronto' });
    expect(f.stored!.fase).toBe('espera');
    expect(f.stored!.resultados).toEqual({});
    await f.send(a, { t: 'pronto' });
    expect(f.stored!.fase).toBe('corrida');
    expect(f.stored!.rodada).toBe(2);
  });

  it('tempo impossível ou antes da luz verde vale como abandono', async () => {
    const f = sala();
    const { a, b } = await largar(f);
    await f.send(a, { t: 'fim', tempo: 50_000 }); // antes da largada
    f.tick(RS_ANTECEDENCIA_MS + 5_000);
    await f.send(b, { t: 'fim', tempo: 5_000 }); // rápido demais para o especial
    expect(f.stored!.resultados).toEqual({ p1: null, p2: null });
    expect(f.stored!.fase).toBe('fim');
    expect(f.stored!.vitorias).toEqual({});
  });

  it('quem fecha a página no meio da corrida abandona; na espera só deixa de estar pronto', async () => {
    const f = sala();
    await criar(f);
    const a = (await f.connect('p1'))!;
    const b = (await f.connect('p2'))!;
    await f.send(b, { t: 'pronto' });
    await f.fechar(b);
    expect(f.stored!.prontos).toEqual([]);
    expect(f.stored!.jogadores.map((j) => j.id)).toEqual(['p1', 'p2']); // a vaga continua dele
    const b2 = (await f.connect('p2'))!;
    await f.send(a, { t: 'pronto' });
    await f.send(b2, { t: 'pronto' });
    f.tick(RS_ANTECEDENCIA_MS + 70_000);
    await f.fechar(b2);
    expect(f.stored!.resultados).toEqual({ p2: null });
    await f.send(a, { t: 'fim', tempo: 70_000 });
    expect(f.gravadas.map((c) => [c.vencedor, c.jogadores.map((j) => j.tempo)])).toEqual([['p1', [70_000, null]]]);
    expect(f.stored!.fase).toBe('fim');
    expect(f.stored!.vitorias).toEqual({ p1: 1 });
  });

  it('"sair" na espera libera a vaga para outro piloto', async () => {
    const f = sala();
    await criar(f);
    await f.connect('p1');
    const b = (await f.connect('p2'))!;
    await f.send(b, { t: 'sair' });
    expect(b.closeCode).toBe(1000);
    expect(await f.connect('p3')).not.toBeNull();
    expect(f.stored!.jogadores.map((j) => j.id)).toEqual(['p1', 'p3']);
  });

  it('só quem criou troca o especial, e não durante a corrida', async () => {
    const f = sala();
    await criar(f);
    const a = (await f.connect('p1'))!;
    const b = (await f.connect('p2'))!;
    await f.send(b, { t: 'pronto' });
    await f.send(b, { t: 'config', etapa: 'jp3', carro: 'sabre' });
    expect(f.stored!.etapa).toBe('fi1');
    await f.send(a, { t: 'config', etapa: 'jp3', carro: 'sabre' });
    expect(f.stored).toMatchObject({ etapa: 'jp3', carro: 'sabre', prontos: [] });
    await f.send(a, { t: 'pronto' });
    await f.send(b, { t: 'pronto' });
    await f.send(a, { t: 'config', etapa: 'fi1', carro: 'pikku' });
    expect(f.stored!.etapa).toBe('jp3');
  });

  it('o alarme encerra a corrida que passou do teto e apaga a sala parada', async () => {
    const f = sala();
    const { a } = await largar(f);
    f.tick(RS_ANTECEDENCIA_MS + RALLY_TETO_MS);
    await f.host.alarm();
    expect(f.stored!.fase).toBe('fim');
    expect(a.last('sala').fase).toBe('fim');
    f.tick(RS_TTL_MS);
    await f.host.alarm();
    expect(f.stored).toBeUndefined();
    expect(a.closeCode).toBe(4410);
    expect((await f.call('info')).status).toBe(404);
  });
});
