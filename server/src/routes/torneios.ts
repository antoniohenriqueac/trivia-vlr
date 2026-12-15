import type { Context, Hono } from 'hono';
import type { D1Database, DurableObjectNamespace } from '@cloudflare/workers-types';
import {
  RE_CODIGO_TORNEIO,
  TORNEIO_ABERTOS_MAX,
  TORNEIO_INSCRICOES_MS,
  TORNEIO_VAGAS,
  abrirSala,
  acabouAgora,
  cancelar,
  comSala,
  darGo,
  mudarLargada,
  desinscrever,
  iniciar,
  inscrever,
  lerNomeTorneio,
  novoTorneio,
  semSala,
  torneioPublico,
  type Torneio,
} from '../../../src/game/torneio';
import { criarTorneio, lerTorneio, mudarTorneio, torneiosDe } from '../core/torneio';
import type { PlayerRow } from '../db';

/**
 * Campeonatos (#/torneio): mata-mata de Duelo de Mapas criado por qualquer conta. Não vale liga.
 *
 *   POST /api/torneios                    cria (quem cria é o organizador)
 *   GET  /api/torneios/meus               os campeonatos que a conta organiza
 *   GET  /api/torneios/:code              a chave (pública); também abre as salas dos confrontos prontos
 *   POST /api/torneios/:code/inscrever    entra · /sair · /remover (organizador) · /iniciar · /cancelar
 *   POST /api/torneios/:code/go           largada manual: o organizador libera uma partida (ou todas) · /largada troca manual/automática
 *   GET  /api/torneios/:code/telas        as partidas em curso, como no "assistir" (organizador e inscritos)
 *
 * A sala de cada confronto é uma sala do duelo que larga sozinha (rota interna /init-ranked com
 * `torneio`); ela mesma avisa o campeonato quando acaba (server/src/core/torneio.ts).
 */

export interface TorneiosEnv {
  DB: D1Database;
  ROOMS?: DurableObjectNamespace;
}
type Vars = { player: PlayerRow | null };
type C = Context<{ Bindings: TorneiosEnv; Variables: Vars }>;

export interface TorneiosDeps {
  now: () => Date;
  isOwner: (nickname: string) => boolean;
  writeLimit: (c: C, route: string, limit: number, windowSec: number) => Promise<boolean>;
  fotoDe: (db: D1Database, playerId: string) => Promise<string | null>;
  pixelDe: (db: D1Database, playerId: string) => Promise<string | null>;
  /** Sorteia a ordem da chave (índices 0..n-1). Nos testes, fixa. */
  embaralhar?: (n: number) => number[];
}

const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const novoCodigo = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => ALFABETO[b % ALFABETO.length]).join('');
function embaralharPadrao(n: number): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  const r = crypto.getRandomValues(new Uint32Array(n));
  for (let i = n - 1; i > 0; i--) {
    const j = r[i] % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
/** Depois deste tempo, a sala aberta de quem está olhando é conferida (ela pode não ter sido criada). */
const CONFERIR_SALA_MS = 10_000;

const erro = (c: C, status: number, error: string) => c.json({ error }, status as 400);
const aberto = (x: { status: string; criadoEm: number }, now: number) => x.status === 'andamento' || (x.status === 'inscricoes' && now - x.criadoEm <= TORNEIO_INSCRICOES_MS);

/** Quem pode ver as partidas de um campeonato: o organizador e os inscritos. */
export async function podeAssistirTorneio(db: D1Database, code: string, playerId: string): Promise<boolean> {
  const lido = await lerTorneio(db, code).catch(() => null);
  return !!lido && (lido.t.dono.id === playerId || lido.t.jogadores.some((j) => j.id === playerId));
}

async function sala(rooms: DurableObjectNamespace, code: string, path: string, body?: unknown) {
  const res = await rooms.get(rooms.idFromName(code)).fetch(`https://sala/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}

/**
 * Abre a sala de cada confronto pronto. Primeiro reserva o código no campeonato (só um pedido ganha),
 * depois cria a sala; se a criação falhar, devolve a reserva. Devolve o estado mais novo.
 */
async function avancar(env: TorneiosEnv, t: Torneio, now: number): Promise<Torneio> {
  if (!env.ROOMS || !semSala(t).length) return t;
  const reservadas: { fase: number; jogo: number; code: string }[] = [];
  const r = await mudarTorneio(env.DB, t.code, now, (x) => {
    reservadas.length = 0;
    for (const { fase, jogo } of semSala(x)) {
      const code = novoCodigo();
      if (abrirSala(x, fase, jogo, code, now)) reservadas.push({ fase, jogo, code });
    }
    return { ok: true, valor: null, gravar: reservadas.length > 0 };
  });
  if (!r.ok) return t;
  const falhas: string[] = [];
  await Promise.all(
    reservadas.map(async ({ fase, jogo, code }) => {
      const c = r.t.rodadas[fase][jogo];
      const players = [c.a, c.b].map((i) => {
        const j = r.t.jogadores[i as number];
        return { playerId: j.id, nickname: j.nick };
      });
      const dois = [c.a, c.b].map((i) => r.t.jogadores[i as number]);
      const res = await sala(env.ROOMS!, code, 'init-ranked', { code, mode: 'duelo', players, evitar: [], avatars: dois.map((j) => j.avatar ?? null), pixels: dois.map((j) => j.pixel ?? null), torneio: t.code }).catch(() => ({ status: 0 }));
      if (res.status !== 201) falhas.push(code);
    }),
  );
  if (!falhas.length) return r.t;
  const d = await soltarSalas(env.DB, t.code, falhas, now);
  return d ?? r.t;
}

/** Tira do campeonato salas que não existem (a criação falhou): o confronto volta a esperar uma sala. */
async function soltarSalas(db: D1Database, code: string, salas: string[], now: number): Promise<Torneio | null> {
  const r = await mudarTorneio(db, code, now, (x) => {
    let mudou = false;
    for (const c of x.rodadas.flat()) {
      if (!c.fim && c.sala && salas.includes(c.sala)) {
        c.sala = null;
        delete c.salaEm;
        mudou = true;
      }
    }
    return { ok: true, valor: null, gravar: mudou };
  });
  return r.ok ? r.t : null;
}

export function torneiosRoutes(app: Hono<{ Bindings: TorneiosEnv; Variables: Vars }>, deps: TorneiosDeps) {
  const agora = () => deps.now().getTime();
  const codigo = (c: C) => {
    const code = (c.req.param('code') ?? '').toUpperCase();
    return RE_CODIGO_TORNEIO.test(code) ? code : null;
  };
  const jogadorDe = async (c: C, p: PlayerRow) => {
    const [avatar, pixel] = await Promise.all([deps.fotoDe(c.env.DB, p.id), deps.pixelDe(c.env.DB, p.id)]);
    return { id: p.id, nick: p.nickname, avatar, pixel };
  };

  app.post('/api/torneios', async (c) => {
    const player = c.get('player');
    if (!player) return erro(c, 401, 'entre na sua conta para criar um campeonato');
    const body = (await c.req.json().catch(() => null)) as { nome?: unknown; vagas?: unknown; finalMd3?: unknown; participar?: unknown; manual?: unknown } | null;
    const nome = lerNomeTorneio(body?.nome);
    if (!nome) return erro(c, 400, 'o nome precisa ter de 3 a 40 letras');
    const vagas = (TORNEIO_VAGAS as readonly number[]).includes(body?.vagas as number) ? (body!.vagas as number) : null;
    if (!vagas) return erro(c, 400, 'vagas inválidas (4, 8, 16 ou 32)');
    if (!(await deps.writeLimit(c, 'torneio', 10, 3600))) return erro(c, 429, 'muitos campeonatos criados, tente mais tarde');
    const now = agora();
    const meus = await torneiosDe(c.env.DB, player.id, 20);
    if (!deps.isOwner(player.nickname) && meus.filter((x) => aberto(x, now)).length >= TORNEIO_ABERTOS_MAX) return erro(c, 409, `você já tem ${TORNEIO_ABERTOS_MAX} campeonatos abertos: termine ou cancele um antes`);
    for (let i = 0; i < 5; i++) {
      const t = novoTorneio({ code: novoCodigo(), nome, dono: { id: player.id, nick: player.nickname }, vagas, finalMd3: body?.finalMd3 === true, manual: body?.manual === true, now });
      if (body?.participar === true) inscrever(t, await jogadorDe(c, player), now);
      if (await criarTorneio(c.env.DB, t, now)) return c.json(torneioPublico(t, player.id, now), 201);
    }
    return erro(c, 409, 'não deu para criar o campeonato, tente de novo');
  });

  app.get('/api/torneios/meus', async (c) => {
    const player = c.get('player');
    if (!player) return erro(c, 401, 'entre na sua conta');
    const now = agora();
    c.header('Cache-Control', 'no-store');
    return c.json({ torneios: (await torneiosDe(c.env.DB, player.id)).map((x) => ({ code: x.code, nome: x.nome, status: x.status === 'inscricoes' && !aberto(x, now) ? 'cancelado' : x.status, inscritos: x.inscritos, criadoEm: x.criadoEm })) });
  });

  app.get('/api/torneios/:code', async (c) => {
    const code = codigo(c);
    if (!code) return erro(c, 404, 'campeonato não encontrado');
    const lido = await lerTorneio(c.env.DB, code);
    if (!lido) return erro(c, 404, 'campeonato não encontrado');
    const player = c.get('player');
    const now = agora();
    let t = lido.t;
    // A sala de quem está olhando pode não ter sido criada (o pedido que a reservou caiu no meio).
    const eu = player ? t.jogadores.findIndex((j) => j.id === player.id) : -1;
    const minha = eu >= 0 ? comSala(t).find(({ c: x }) => (x.a === eu || x.b === eu) && now - (x.salaEm ?? now) > CONFERIR_SALA_MS) : undefined;
    if (minha && c.env.ROOMS && (await sala(c.env.ROOMS, minha.c.sala!, 'info').catch(() => ({ status: 0 }))).status === 404) t = (await soltarSalas(c.env.DB, code, [minha.c.sala!], now)) ?? t;
    t = await avancar(c.env, t, now);
    c.header('Cache-Control', 'no-store');
    return c.json(torneioPublico(t, player?.id ?? null, now));
  });

  /** Uma mudança simples no campeonato, feita por quem tem conta. */
  const acao = (rota: string, fn: (t: Torneio, c: C, player: PlayerRow, now: number) => Promise<{ ok: true } | { ok: false; erro: string; status?: number }> | { ok: true } | { ok: false; erro: string; status?: number }) =>
    app.post(`/api/torneios/:code/${rota}`, async (c) => {
      const player = c.get('player');
      if (!player) return erro(c, 401, 'entre na sua conta');
      const code = codigo(c);
      if (!code) return erro(c, 404, 'campeonato não encontrado');
      const now = agora();
      const r = await mudarTorneio(c.env.DB, code, now, async (t) => {
        const x = await fn(t, c, player, now);
        return x.ok ? { ok: true, valor: null } : x;
      });
      if (!r.ok) return erro(c, r.status, r.erro);
      const t = await avancar(c.env, r.t, now);
      return c.json(torneioPublico(t, player.id, now));
    });
  const soDono = (t: Torneio, player: PlayerRow) => (t.dono.id === player.id ? null : ({ ok: false, erro: 'só o organizador pode fazer isso', status: 403 } as const));

  acao('inscrever', async (t, c, player, now) => inscrever(t, await jogadorDe(c, player), now));
  acao('sair', (t, _c, player) => desinscrever(t, player.id));
  acao('iniciar', (t, _c, player, now) => soDono(t, player) ?? iniciar(t, (deps.embaralhar ?? embaralharPadrao)(t.jogadores.length), now));
  acao('cancelar', (t, _c, player, now) => soDono(t, player) ?? cancelar(t, now));
  acao('go', async (t, c, player) => {
    const nao = soDono(t, player);
    if (nao) return nao;
    const body = (await c.req.json().catch(() => null)) as { fase?: unknown; jogo?: unknown } | null;
    const um = Number.isInteger(body?.fase) && Number.isInteger(body?.jogo);
    return um ? darGo(t, body!.fase as number, body!.jogo as number) : darGo(t);
  });
  acao('largada', async (t, c, player) => {
    const nao = soDono(t, player);
    if (nao) return nao;
    const body = (await c.req.json().catch(() => null)) as { manual?: unknown } | null;
    if (typeof body?.manual !== 'boolean') return { ok: false, erro: 'pedido inválido', status: 400 };
    return mudarLargada(t, body.manual);
  });
  acao('remover', async (t, c, player) => {
    const nao = soDono(t, player);
    if (nao) return nao;
    const body = (await c.req.json().catch(() => null)) as { nickname?: unknown } | null;
    const alvo = t.jogadores.find((j) => typeof body?.nickname === 'string' && j.nick.toLowerCase() === body.nickname.toLowerCase());
    if (!alvo) return { ok: false, erro: 'esse jogador não está inscrito', status: 404 };
    return desinscrever(t, alvo.id);
  });

  app.get('/api/torneios/:code/telas', async (c) => {
    const player = c.get('player');
    if (!player) return erro(c, 401, 'entre na sua conta para assistir');
    const code = codigo(c);
    if (!code) return erro(c, 404, 'campeonato não encontrado');
    const lido = await lerTorneio(c.env.DB, code);
    if (!lido) return erro(c, 404, 'campeonato não encontrado');
    let t = lido.t;
    if (t.dono.id !== player.id && !t.jogadores.some((j) => j.id === player.id) && !deps.isOwner(player.nickname)) return erro(c, 403, 'só o organizador e os inscritos assistem às partidas');
    const now = agora();
    const rooms = c.env.ROOMS;
    const telas: { sala: string; fase: number; jogo: number; view: unknown }[] = [];
    const sumidas: string[] = [];
    if (rooms) {
      await Promise.all(
        comSala(t).map(async ({ fase, jogo, c: x }) => {
          const r = await sala(rooms, x.sala!, 'watch').catch(() => ({ status: 0, data: {} as Record<string, unknown> }));
          if (r.status === 200) telas.push({ sala: x.sala!, fase, jogo, view: r.data.view });
          else if (r.status === 404 && now - (x.salaEm ?? now) > CONFERIR_SALA_MS) sumidas.push(x.sala!);
        }),
      );
      // O fim de uma partida fica mais alguns segundos na tela (o último golpe e quem venceu).
      await Promise.all(
        acabouAgora(t, now).map(async (x) => {
          const r = await sala(rooms, x.sala, 'watch').catch(() => ({ status: 0, data: {} as Record<string, unknown> }));
          if (r.status === 200) telas.push({ sala: x.sala, fase: x.fase, jogo: x.jogo, view: r.data.view });
        }),
      );
    }
    if (sumidas.length) t = (await soltarSalas(c.env.DB, code, sumidas, now)) ?? t;
    t = await avancar(c.env, t, now);
    telas.sort((x, y) => x.fase - y.fase || x.jogo - y.jogo);
    c.header('Cache-Control', 'no-store');
    return c.json({ torneio: torneioPublico(t, player.id, now), telas });
  });
}
