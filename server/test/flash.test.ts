import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadCalendar } from '../src/core/calendar';
import { flashDoDia, recorteDaCarta } from '../src/core/flash';
import { idsMapas, mapasDaSemana, mapasDoDiaServer } from '../src/core/mapas';
import { addDays } from '../../src/game/daily';
import { CARTAS_FLASH, MAX_OLHADAS, NIVEIS_FLASH, PULAR } from '../../src/game/flash';
import { semanaDe } from '../../src/game/mapas';
import { createTestDb } from './d1-sqlite';

/**
 * Flash: 5 fotos por dia de mapas diferentes, sem repetir foto no bloco; o site só recebe a foto da
 * carta em jogo e o mapa só quando a carta acaba; as estatísticas contam cada pessoa uma vez.
 */

const HOJE = '2026-12-16';
let clock = new Date('2026-12-16T18:00:00Z');
let env: { DB: ReturnType<typeof createTestDb>['db']; EXTRA_ORIGINS: string };
let ipSeq = 0;
const app = createApp({ now: () => clock });

beforeEach(() => {
  clock = new Date('2026-12-16T18:00:00Z');
  env = { DB: createTestDb().db, EXTRA_ORIGINS: '' };
});

async function call(path: string, body: unknown, opts: { ip?: string; token?: string } = {}) {
  const headers: Record<string, string> = { 'CF-Connecting-IP': opts.ip ?? `10.9.0.${++ipSeq % 250}`, 'Content-Type': 'application/json' };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const res = await app.request(path, { method: 'POST', headers, body: JSON.stringify(body) }, env);
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
const jogar = (jogadas: string[][], extra: object = {}, opts: { ip?: string; token?: string } = {}) => call('/api/play/flash', { date: HOJE, jogadas, ...extra }, opts);
const cal = () => loadCalendar(env.DB, clock);
const errado = (mapa: string, n = 0) => idsMapas.filter((m) => m !== mapa)[n];

describe('sorteio do dia', () => {
  it('5 fotos de 5 mapas diferentes, as mesmas a cada chamada', async () => {
    const k = await cal();
    const fotos = flashDoDia(HOJE, k);
    expect(fotos).toHaveLength(CARTAS_FLASH);
    expect(new Set(fotos.map((f) => f.mapa)).size).toBe(CARTAS_FLASH);
    expect(flashDoDia(HOJE, k).map((f) => f.id)).toEqual(fotos.map((f) => f.id));
  });

  it('não repete foto dentro do bloco de 14 dias', async () => {
    const k = await cal();
    // 2026-12-15 abre um bloco (14 dias depois do lançamento, em 01/12).
    const ids: string[] = [];
    for (let d = 0; d < 14; d++) ids.push(...flashDoDia(addDays('2026-12-15', d), k).map((f) => f.id));
    expect(ids).toHaveLength(14 * CARTAS_FLASH);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('fica fora das fotos do diário de mapas (ontem e hoje) e do desafio semanal', async () => {
    const k = await cal();
    for (let d = 0; d < 10; d++) {
      const dia = addDays(HOJE, d);
      const fora = new Set([...mapasDoDiaServer(dia, k), ...mapasDoDiaServer(addDays(dia, -1), k), ...mapasDaSemana(semanaDe(dia), k)].map((f) => f.id));
      expect(flashDoDia(dia, k).filter((f) => fora.has(f.id))).toEqual([]);
    }
  });

  it('o recorte cresce com a carta e sempre cabe na foto', async () => {
    const fotos = flashDoDia(HOJE, await cal());
    fotos.forEach((f, i) => {
      const r = recorteDaCarta(f, i, HOJE);
      expect(r.zoom).toBe(NIVEIS_FLASH[i].zoom);
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + 1 / r.zoom).toBeLessThanOrEqual(1 + 1e-9);
      expect(r.y + 1 / r.zoom).toBeLessThanOrEqual(1 + 1e-9);
      expect(recorteDaCarta(f, i, HOJE)).toEqual(r);
    });
  });
});

describe('POST /api/play/flash', () => {
  it('começo: só a foto da primeira carta, nenhum mapa', async () => {
    const r = await jogar([]);
    expect(r.status).toBe(200);
    expect(r.json.atual).toBe(0);
    expect(r.json.done).toBe(false);
    expect(r.json.cartas).toHaveLength(CARTAS_FLASH);
    expect(r.json.cartas[0].foto).toMatch(/\.webp$/);
    expect(r.json.cartas[0].recorte.zoom).toBe(1);
    for (const c of r.json.cartas.slice(1)) expect(c.foto).toBeUndefined();
    for (const c of r.json.cartas) {
      expect(c.mapa).toBeUndefined();
      expect(c.nome).toBeUndefined();
      expect(c.stats).toBeUndefined();
    }
  });

  it('errar e pular gastam a olhada sem revelar o mapa; o acerto revela e abre a carta seguinte', async () => {
    const [f0, f1] = flashDoDia(HOJE, await cal());
    const erro = await jogar([[errado(f0.mapa), PULAR]]);
    expect(erro.json.cartas[0]).toMatchObject({ done: false, won: false });
    expect(JSON.stringify(erro.json)).not.toContain(`"mapa":"${f0.mapa}"`);
    expect(erro.json.cartas[1].foto).toBeUndefined();

    const ok = await jogar([[errado(f0.mapa), PULAR, f0.mapa]]);
    expect(ok.json.cartas[0]).toMatchObject({ done: true, won: true, mapa: f0.mapa });
    expect(ok.json).toMatchObject({ atual: 1, acertos: 1, erros: 2, done: false });
    expect(ok.json.cartas[1].foto).toBe(f1.foto);
    expect(ok.json.cartas[1].mapa).toBeUndefined();
  });

  it('5 olhadas sem acertar encerram a carta com o mapa revelado', async () => {
    const [f0] = flashDoDia(HOJE, await cal());
    const r = await jogar([Array.from({ length: MAX_OLHADAS }, () => PULAR)]);
    expect(r.json.cartas[0]).toMatchObject({ done: true, won: false, mapa: f0.mapa });
    expect(r.json).toMatchObject({ atual: 1, acertos: 0, erros: MAX_OLHADAS });
  });

  it('recusa jogadas malformadas', async () => {
    const [f0] = flashDoDia(HOJE, await cal());
    const e = errado(f0.mapa);
    for (const jogadas of [
      [['nao-e-mapa']],
      [[e, e]], // mapa repetido
      [[f0.mapa, PULAR]], // depois do acerto
      [[PULAR], [PULAR]], // carta 2 sem acabar a 1
      [Array.from({ length: MAX_OLHADAS + 1 }, () => PULAR)],
      'x',
    ]) {
      expect((await jogar(jogadas as never)).status, JSON.stringify(jogadas)).toBe(422);
    }
  });

  it('só a diária de hoje', async () => {
    expect((await call('/api/play/flash', { date: addDays(HOJE, 1), jogadas: [] })).status).toBe(404);
    expect((await call('/api/play/flash', { date: addDays(HOJE, -3), jogadas: [] })).status).toBe(404);
    expect((await call('/api/play/flash', { date: 'ontem', jogadas: [] })).status).toBe(400);
  });
});

describe('estatísticas do dia', () => {
  it('conta cada pessoa uma vez por carta e mostra o engano mais comum', async () => {
    const [f0] = flashDoDia(HOJE, await cal());
    const e = errado(f0.mapa);
    // A: acerta na 2ª olhada depois de chutar `e`. Mandar de novo não conta de novo.
    await jogar([[e, f0.mapa]], { contar: true }, { ip: '10.8.0.1' });
    await jogar([[e, f0.mapa]], { contar: true }, { ip: '10.8.0.1' });
    // B: acerta de primeira. C: não acerta, chutando `e` no caminho.
    await jogar([[f0.mapa]], { contar: true }, { ip: '10.8.0.2' });
    const c = await jogar([[e, PULAR, PULAR, PULAR, PULAR]], { contar: true }, { ip: '10.8.0.3' });
    expect(c.json.cartas[0].stats).toEqual({ n: 3, olhadas: [1, 1, 0, 0, 0], x: 1, enganos: [[e, 2]] });
    // Sem `contar` (recarregar a página) nada muda.
    const d = await jogar([[f0.mapa]], {}, { ip: '10.8.0.4' });
    expect(d.json.cartas[0].stats.n).toBe(3);
  });

  it('no fim do dia: quantos terminaram e quantos gastaram mais olhadas', async () => {
    const fotos = flashDoDia(HOJE, await cal());
    const perfeito = fotos.map((f) => [f.mapa]);
    const ruim = fotos.map((f, i) => (i === 0 ? [PULAR, PULAR, f.mapa] : [f.mapa]));
    const a = await jogar(ruim, { contar: true }, { ip: '10.8.1.1' });
    expect(a.json).toMatchObject({ done: true, atual: -1, acertos: 5, erros: 2, dia: { n: 1, piores: 0 } });
    const b = await jogar(perfeito, { contar: true }, { ip: '10.8.1.2' });
    expect(b.json.dia).toEqual({ n: 2, piores: 1 });
  });
});

describe('foguinho: fim do Flash com conta', () => {
  it('o servidor refaz a partida e anota o dia uma vez', async () => {
    const reg = await call('/api/players', { nickname: 'Flash Teste' });
    const token = reg.json?.token as string | undefined;
    if (!token) throw new Error(`cadastro falhou: ${JSON.stringify(reg.json)}`);
    const fotos = flashDoDia(HOJE, await cal());
    const anotar = (jogadas: string[][]) => call('/api/play/acerto', { jogo: 'flash', date: HOJE, jogadas }, { token });
    expect((await anotar([[fotos[0].mapa]])).status).toBe(422); // não acabou
    const fim = await anotar(fotos.map((f, i) => (i === 4 ? Array.from({ length: MAX_OLHADAS }, () => PULAR) : [f.mapa])));
    expect(fim.json).toEqual({ ok: true, won: false });
    const linhas = (await env.DB.prepare('SELECT jogo, date, won FROM acertos_diarios').all()).results;
    expect(linhas).toEqual([{ jogo: 'flash', date: HOJE, won: 0 }]);
  });
});
