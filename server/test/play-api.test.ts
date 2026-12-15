import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { serverPromptById } from '../src/catalog';
import { checkSeed, loadCalendar, newSeed } from '../src/core/calendar';
import { conexoesDoDia, jogadorDoDiaServer, mmTemaDoDia, top5DoDiaServer, trajetoriaDoDiaServer, triviaDailyIds } from '../src/core/dailies';
import { trajJogadores } from '../data/trajetoria';
import { PRIOR_WEIGHT, dailyPromptIds, learnedRarity } from '../src/core/trivia';
import { serverPrompts } from '../src/catalog';
import { REVEAL_LIMIT, playableDate } from '../src/routes/play';
import { LETRAS } from '../src/core/puzzles';
import { players } from '../data/players';
import { top5Rounds } from '../data/top5';
import { addDays } from '../../src/game/daily';
import { jogadorDoDia, MAX_PALPITES } from '../../src/game/jogador';
import { ordemInicial, top5DoDia } from '../../src/game/top5';
import { createTestDb } from './d1-sqlite';

/**
 * Jogos com o conteúdo só no servidor: entrega só a diária de hoje, recusa o futuro,
 * corrige palpite a palpite sem vazar a resposta antes, revela o secreto só no fim,
 * semente assinada nos modos livres e limite de gabarito revelado por IP.
 */

const TODAY = '2026-12-05';
/** 15h de Brasília (UTC−3). */
let clock = new Date('2026-12-05T18:00:00Z');
let env: { DB: ReturnType<typeof createTestDb>['db']; EXTRA_ORIGINS: string };
let ipSeq = 0;
const app = createApp({ now: () => clock });

beforeEach(() => {
  clock = new Date('2026-12-05T18:00:00Z');
  env = { DB: createTestDb().db, EXTRA_ORIGINS: '' };
});

async function call(method: string, path: string, opts: { body?: unknown; ip?: string } = {}) {
  const headers: Record<string, string> = { 'CF-Connecting-IP': opts.ip ?? `10.1.0.${++ipSeq % 250}` };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await app.request(path, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }, env);
  return { status: res.status, json: (await res.json().catch(() => null)) as any, text: '' };
}

/** Nenhum texto de resposta (nome ou apelido aceito) da pergunta aparece no JSON. */
function leaksAnswers(json: unknown, promptId: string): string[] {
  const txt = JSON.stringify(json).toLowerCase();
  const p = serverPromptById.get(promptId)!;
  const keys = p.answers.flatMap((a) => [a.name, ...(a.aliases ?? [])]).filter((k) => k.length >= 4);
  // Só conta o que NÃO está no próprio enunciado/dica (ex.: "Cite um agente de Ascent" cita o mapa).
  const own = `${p.question} ${p.hint}`.toLowerCase();
  return keys.filter((k) => txt.includes(`"${k.toLowerCase()}"`) && !own.includes(k.toLowerCase()));
}

describe('calendário secreto', () => {
  it('é criado no D1 na primeira vez e vale a partir de amanhã (hoje e o passado não mudam)', async () => {
    const cal = await loadCalendar(env.DB, clock);
    expect(cal.since).toBe('2026-12-06');
    expect(cal.salt).toMatch(/^[0-9a-f]{64}$/);
    expect(await loadCalendar(env.DB, new Date('2027-01-01T12:00:00Z'))).toEqual(cal); // não muda depois
    for (const d of ['2026-12-01', '2026-12-04', TODAY]) {
      expect(triviaDailyIds(d, cal)).toEqual(dailyPromptIds(d, serverPrompts));
      expect(jogadorDoDiaServer(d, cal).id).toBe(jogadorDoDia(d, players).id);
      expect(top5DoDiaServer(d, cal).id).toBe(top5DoDia(d, top5Rounds).id);
    }
  });

  it('a partir de `since`, o sorteio público (só com o código) não acerta as diárias', async () => {
    const cal = await loadCalendar(env.DB, clock);
    let triviaIguais = 0;
    let jogadorIguais = 0;
    for (let i = 0; i < 60; i++) {
      const d = addDays(cal.since, i);
      if (triviaDailyIds(d, cal).join() === dailyPromptIds(d, serverPrompts).join()) triviaIguais++;
      if (jogadorDoDiaServer(d, cal).id === jogadorDoDia(d, players).id) jogadorIguais++;
    }
    expect(triviaIguais).toBe(0);
    expect(jogadorIguais).toBeLessThan(5); // coincidências raras (1 em ~160)
  });

  it('sementes dos modos livres: só as assinadas valem, e cada uma é de um modo', async () => {
    const cal = await loadCalendar(env.DB, clock);
    const seed = await newSeed(cal, 'jogador', TODAY);
    expect(await checkSeed(cal, seed, 'jogador')).toBe(TODAY);
    expect(await checkSeed(cal, seed, 'top5')).toBeNull();
    expect(await checkSeed(cal, seed.replace(/.$/, (c) => (c === '0' ? '1' : '0')), 'jogador')).toBeNull();
    expect(await checkSeed(cal, 'jogador.20261205.0123456789abcdef.000000000000000000000000', 'jogador')).toBeNull();
  });
});

describe('datas', () => {
  it('só hoje; futuro recusado; passado só onde há arquivo (Trivia)', () => {
    expect(playableDate(TODAY, clock, false).ok).toBe(true);
    expect(playableDate('2026-12-06', clock, true)).toMatchObject({ ok: false, status: 404 });
    expect(playableDate('2026-12-03', clock, true).ok).toBe(true);
    expect(playableDate('2026-12-03', clock, false)).toMatchObject({ ok: false, status: 404 });
    expect(playableDate('2026-11-30', clock, true)).toMatchObject({ ok: false, status: 404 }); // antes do lançamento
    expect(playableDate('2026-13-01', clock, true)).toMatchObject({ ok: false, status: 400 });
    // Ontem só durante a tolerância da meia-noite (quem estava no meio da partida).
    const madrugada = new Date('2026-12-06T04:00:00Z'); // 01h de Brasília do dia 06
    expect(playableDate(TODAY, madrugada, false).ok).toBe(true);
    expect(playableDate(TODAY, new Date('2026-12-06T06:00:00Z'), false).ok).toBe(false);
  });
});

describe('Trivia: uma pergunta por vez, sem gabarito', () => {
  it('a rodada de hoje vem sem respostas, raridade ou apelidos', async () => {
    const ids = triviaDailyIds(TODAY, await loadCalendar(env.DB, clock));
    for (let i = 0; i < ids.length; i++) {
      const r = await call('GET', `/api/play/trivia/daily/${TODAY}/${i}`);
      expect(r.status).toBe(200);
      expect(r.json.prompt.id).toBe(ids[i]);
      expect(r.json.total).toBe(7);
      expect(r.json.prompt.answerCount).toBe(serverPromptById.get(ids[i])!.answers.length);
      expect(Object.keys(r.json.prompt).sort()).toEqual(['answerCount', 'categoryEmoji', 'categoryId', 'categoryName', 'hint', 'id', 'question']);
      const txt = JSON.stringify(r.json);
      expect(txt).not.toMatch(/rarity|aliases|"answers"/);
      expect(leaksAnswers(r.json, ids[i])).toEqual([]);
    }
    expect((await call('GET', `/api/play/trivia/daily/${TODAY}/7`)).status).toBe(404);
  });

  it('recusa diária do futuro (amanhã e qualquer data depois)', async () => {
    for (const d of ['2026-12-06', '2027-03-01']) {
      const r = await call('GET', `/api/play/trivia/daily/${d}/0`);
      expect(r.status).toBe(404);
      expect(r.json.error).toMatch(/ainda não começou/);
      expect((await call('GET', `/api/play/trivia/daily/${d}/answers`)).status).toBe(404);
    }
  });

  it('gabarito do dia inteiro: só de diárias passadas (Arquivo), nunca a de hoje', async () => {
    expect((await call('GET', `/api/play/trivia/daily/${TODAY}/answers`)).status).toBe(404);
    const r = await call('GET', '/api/play/trivia/daily/2026-12-03/answers');
    expect(r.status).toBe(200);
    expect(r.json.prompts.map((p: any) => p.id)).toEqual(dailyPromptIds('2026-12-03', serverPrompts));
    expect(r.json.prompts[0].answers.length).toBeGreaterThan(0);
  });

  it('palpite errado não revela nada; certo revela a resposta e a lista completa', async () => {
    const id = triviaDailyIds(TODAY, await loadCalendar(env.DB, clock))[0];
    const p = serverPromptById.get(id)!;
    const miss = await call('POST', '/api/play/trivia/answer', { body: { promptId: id, text: 'zzzz qqqq xxxx' } });
    expect(miss.json).toEqual({ kind: 'none' });
    const hit = await call('POST', '/api/play/trivia/answer', { body: { promptId: id, text: p.answers[0].name } });
    expect(hit.json.kind).toBe('match');
    // O % já é o aprendido: a estimativa do JSON misturada com quem respondeu (aqui, só este jogador).
    expect(hit.json.answer).toEqual({ id: p.answers[0].id, name: p.answers[0].name, rarity: learnedRarity(p.answers[0].rarity, 1, 1) });
    expect(hit.json.answers).toHaveLength(p.answers.length);
    expect(hit.json.answers[0]).not.toHaveProperty('aliases');
  });

  it('"Você quis dizer…?" só aceita quando o jogador confirma', async () => {
    const p = serverPromptById.get('agentes-01')!;
    const kj = p.answers.find((a) => a.id === 'killjoy')!;
    const typo = 'Kiljoi';
    const first = await call('POST', '/api/play/trivia/answer', { body: { promptId: p.id, text: typo } });
    if (first.json.kind === 'suggest') {
      expect(first.json).toEqual({ kind: 'suggest', name: kj.name });
      const ok = await call('POST', '/api/play/trivia/answer', { body: { promptId: p.id, text: typo, confirm: true } });
      expect(ok.json.answer.id).toBe('killjoy');
    } else expect(first.json.kind).toBe('match'); // tolerância de typo já aceitou
  });

  it('desistir/tempo: revela a rodada e conta no limite por IP (ninguém baixa tudo pergunta por pergunta)', async () => {
    const ids = serverPrompts.map((p) => p.id);
    const ip = '203.0.113.9';
    let revealed = 0;
    let blocked = false;
    for (let i = 0; i < ids.length; i += 7) {
      const r = await call('POST', '/api/play/trivia/reveal', { body: { promptIds: ids.slice(i, i + 7) }, ip });
      if (r.status === 429) {
        blocked = true;
        break;
      }
      expect(r.status).toBe(200);
      revealed += r.json.prompts.length;
    }
    expect(blocked).toBe(true);
    expect(revealed).toBeLessThanOrEqual(REVEAL_LIMIT);
    expect(revealed).toBeLessThan(ids.length);
    // Outro IP segue normal.
    expect((await call('POST', '/api/play/trivia/reveal', { body: { promptIds: [ids[0]] }, ip: '203.0.113.10' })).status).toBe(200);
  });

  it('partida nova (ilimitado/categoria): 7 perguntas sem gabarito e fora das diárias de ontem e hoje', async () => {
    const cal = await loadCalendar(env.DB, clock);
    const daily = new Set([...triviaDailyIds(TODAY, cal), ...triviaDailyIds('2026-12-04', cal)]);
    for (let i = 0; i < 10; i++) {
      const r = await call('POST', '/api/play/trivia/deal', { body: {} });
      expect(r.status).toBe(200);
      expect(r.json.prompts).toHaveLength(7);
      expect(JSON.stringify(r.json)).not.toMatch(/rarity|"answers"/);
      for (const p of r.json.prompts) expect(daily.has(p.id)).toBe(false);
    }
    const cat = await call('POST', '/api/play/trivia/deal', { body: { category: 'mapas' } });
    expect(cat.json.prompts.every((p: any) => p.categoryId === 'mapas')).toBe(true);
    expect((await call('POST', '/api/play/trivia/deal', { body: { category: 'nao-existe' } })).status).toBe(404);
  });

  it('perguntas por id (desafio por link): só o enunciado, e diz se é a diária de hoje', async () => {
    const ids = triviaDailyIds(TODAY, await loadCalendar(env.DB, clock));
    const r = await call('POST', '/api/play/trivia/prompts', { body: { ids } });
    expect(r.json.daily).toBe(TODAY);
    expect(JSON.stringify(r.json)).not.toMatch(/rarity|"answers"/);
    const other = await call('POST', '/api/play/trivia/prompts', { body: { ids: ['agentes-01', 'mapas-01'] } });
    expect(other.json.daily).toBeNull();
    expect((await call('POST', '/api/play/trivia/prompts', { body: { ids: ['nao-existe-99'] } })).status).toBe(404);
  });

  it('categorias: nomes e contagens, sem perguntas', async () => {
    const r = await call('GET', '/api/play/trivia/categories');
    expect(r.json.total).toBe(serverPrompts.length);
    expect(r.json.categories[0]).toEqual(expect.objectContaining({ id: 'agentes', count: expect.any(Number) }));
    expect(JSON.stringify(r.json)).not.toMatch(/question|answers/);
  });
});

describe('Jogador do dia: o secreto só aparece no fim', () => {
  it('autocomplete: só nick (nenhum atributo que entregue a resposta)', async () => {
    const r = await call('GET', '/api/play/jogador/players');
    expect(r.json.players).toHaveLength(players.length);
    for (const p of r.json.players) expect(Object.keys(p).every((k) => ['id', 'nome', 'aliases'].includes(k))).toBe(true);
  });

  it('palpites errados dão as pistas sem o secreto; acerto ou 8 palpites revelam', async () => {
    const secret = jogadorDoDiaServer(TODAY, await loadCalendar(env.DB, clock));
    const wrong = players.filter((p) => p.id !== secret.id).slice(0, MAX_PALPITES);
    const empty = await call('POST', '/api/play/jogador', { body: { date: TODAY, guesses: [] } });
    expect(empty.json).toMatchObject({ done: false, won: false, rows: [] });
    expect(empty.json).not.toHaveProperty('secret');

    const some = await call('POST', '/api/play/jogador', { body: { date: TODAY, guesses: wrong.slice(0, 3).map((p) => p.id) } });
    expect(some.json.rows).toHaveLength(3);
    expect(some.json.rows[0].player).not.toHaveProperty('nascimento');
    expect(some.json.rows[0].cells).toHaveLength(7);
    expect(some.json).not.toHaveProperty('secret');
    expect(JSON.stringify(some.json)).not.toContain(`"${secret.id}"`);

    const lost = await call('POST', '/api/play/jogador', { body: { date: TODAY, guesses: wrong.map((p) => p.id) } });
    expect(lost.json).toMatchObject({ done: true, won: false, secret: { id: secret.id, nome: secret.nome } });

    const won = await call('POST', '/api/play/jogador', { body: { date: TODAY, guesses: [wrong[0].id, secret.id] } });
    expect(won.json).toMatchObject({ done: true, won: true, secret: { id: secret.id } });
    // Nada de palpite depois do acerto, nem palpite repetido ou desconhecido.
    expect((await call('POST', '/api/play/jogador', { body: { date: TODAY, guesses: [secret.id, wrong[0].id] } })).status).toBe(422);
    expect((await call('POST', '/api/play/jogador', { body: { date: TODAY, guesses: [wrong[0].id, wrong[0].id] } })).status).toBe(422);
    expect((await call('POST', '/api/play/jogador', { body: { date: TODAY, guesses: ['ninguem'] } })).status).toBe(422);
  });

  it('recusa o futuro e dias passados (o Jogador do dia não tem arquivo)', async () => {
    expect((await call('POST', '/api/play/jogador', { body: { date: '2026-12-06', guesses: [] } })).status).toBe(404);
    expect((await call('POST', '/api/play/jogador', { body: { date: '2026-12-03', guesses: [] } })).status).toBe(404);
  });

  it('modo livre: precisa de semente emitida pelo servidor', async () => {
    const s = await call('POST', '/api/play/jogador/livre');
    expect(s.status).toBe(201);
    const ok = await call('POST', '/api/play/jogador', { body: { seed: s.json.seed, guesses: [players[0].id] } });
    expect(ok.status).toBe(200);
    expect((await call('POST', '/api/play/jogador', { body: { seed: 'jogador.20261205.0000000000000000.000000000000000000000000', guesses: [] } })).status).toBe(400);
    // A mesma semente dá sempre o mesmo secreto (e muda de uma partida para outra).
    const all = players.map((p) => p.id);
    const reveal = async (seed: string) => (await call('POST', '/api/play/jogador', { body: { seed, guesses: all.slice(0, 8) } })).json;
    const a = await reveal(s.json.seed);
    const b = await reveal(s.json.seed);
    expect(a.secret?.id ?? 'acertou').toBe(b.secret?.id ?? 'acertou');
  });
});

describe('Top 5: a ordem certa só aparece no fim', () => {
  async function solution(date: string) {
    const round = top5DoDiaServer(date, await loadCalendar(env.DB, clock));
    const initial = ordemInicial(round.id, date);
    return [0, 1, 2, 3, 4].map((real) => LETRAS[initial.indexOf(real)]).join('');
  }

  it('os itens vêm embaralhados, sem valores nem colocação; acertar revela', async () => {
    const start = await call('POST', '/api/play/top5', { body: { date: TODAY, attempts: [] } });
    expect(start.status).toBe(200);
    expect(start.json.items).toHaveLength(5);
    expect(start.json.items.map((i: any) => i.k).join('')).toBe('abcde');
    expect(start.json).not.toHaveProperty('answer');
    for (const it of start.json.items) expect(Object.keys(it).sort()).toEqual(['k', 'nome', 'time']);

    const sol = await solution(TODAY);
    const wrong = [...sol].reverse().join('');
    const one = await call('POST', '/api/play/top5', { body: { date: TODAY, attempts: [wrong] } });
    expect(one.json.attempts[0].colors).toHaveLength(5);
    expect(one.json.done).toBe(false);
    expect(one.json).not.toHaveProperty('answer');

    const win = await call('POST', '/api/play/top5', { body: { date: TODAY, attempts: [wrong, sol] } });
    expect(win.json).toMatchObject({ done: true, won: true });
    expect(win.json.answer.map((a: any) => a.k).join('')).toBe(sol);
  });

  it('ranking: o formato antigo ("01234" = sempre a ordem certa) não vale mais', async () => {
    const p = (await call('POST', '/api/players', { body: { nickname: 'Antigo' } })).json;
    const r = await app.request(`/api/daily/${TODAY}/submit`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${p.token}`, 'Content-Type': 'application/json', 'CF-Connecting-IP': '10.9.9.9' },
      body: JSON.stringify({ mode: 'top5', guesses: ['01234'] }),
    }, env);
    expect(r.status).toBe(422);
  });

  it('recusa o futuro', async () => {
    expect((await call('POST', '/api/play/top5', { body: { date: '2026-12-06', attempts: [] } })).status).toBe(404);
  });
});

describe('Maior ou menor: um valor por vez', () => {
  it('mostra a referência e o próximo sem valor; cada palpite revela só um', async () => {
    const tema = mmTemaDoDia(TODAY, await loadCalendar(env.DB, clock));
    const r0 = await call('POST', '/api/play/mm', { body: { date: TODAY, palpites: [] } });
    expect(r0.status).toBe(200);
    expect(r0.json.temaId).toBe(tema.id);
    expect(r0.json.shown).toHaveLength(1);
    expect(r0.json.next).toEqual({ nome: expect.any(String), time: expect.any(String) });
    expect(r0.json.total).toBe(10);
    // Palpite: o valor do próximo aparece; acertou → vem outro escondido; errou → acabou.
    const [ref] = r0.json.shown;
    const hidden = tema.jogadores.find((j) => j[0] === r0.json.next.nome)!;
    const certo = hidden[2] > ref.valor ? 'maior' : 'menor';
    const errado = certo === 'maior' ? 'menor' : 'maior';
    const ok = await call('POST', '/api/play/mm', { body: { date: TODAY, palpites: [certo] } });
    expect(ok.json).toMatchObject({ certos: 1, done: false, errou: false });
    expect(ok.json.shown[1].valor).toBe(hidden[2]);
    const bad = await call('POST', '/api/play/mm', { body: { date: TODAY, palpites: [errado] } });
    expect(bad.json).toMatchObject({ certos: 0, done: true, errou: true, next: null });
    expect((await call('POST', '/api/play/mm', { body: { date: TODAY, palpites: [errado, 'maior'] } })).status).toBe(422);
    expect((await call('POST', '/api/play/mm', { body: { date: '2026-12-06', palpites: [] } })).status).toBe(404);
  });

  it('modo livre com semente', async () => {
    const s = await call('POST', '/api/play/mm/livre');
    const r = await call('POST', '/api/play/mm', { body: { seed: s.json.seed, palpites: [] } });
    expect(r.status).toBe(200);
    expect(r.json.total).toBeGreaterThan(10);
    expect((await call('POST', '/api/play/mm', { body: { seed: 'mm.x', palpites: [] } })).status).toBe(400);
  });
});

describe('Linha do tempo, Conexões e Trajetória', () => {
  it('Linha do tempo: 5 itens sem data; a diária é só a de hoje; modo livre com semente', async () => {
    const r = await call('POST', '/api/play/lt', { body: { date: TODAY, attempts: [] } });
    expect(r.status).toBe(200);
    expect(r.json.items).toHaveLength(5);
    expect(r.json.answer).toBeUndefined();
    expect(JSON.stringify(r.json.items)).not.toMatch(/20\d\d/);
    expect((await call('POST', '/api/play/lt', { body: { date: '2026-12-06', attempts: [] } })).status).toBe(404);
    expect((await call('POST', '/api/play/lt', { body: { date: TODAY, attempts: ['zzzzz'] } })).status).toBe(422);
    const s = await call('POST', '/api/play/lt/livre');
    expect(s.status).toBe(201);
    expect((await call('POST', '/api/play/lt', { body: { seed: s.json.seed, attempts: [] } })).json.items).toHaveLength(5);
    expect((await call('POST', '/api/play/lt', { body: { seed: 'lt.x', attempts: [] } })).status).toBe(400);
    // Semente de outro jogo não vale.
    const t5 = await call('POST', '/api/play/top5/livre');
    expect((await call('POST', '/api/play/lt', { body: { seed: t5.json.seed, attempts: [] } })).status).toBe(400);
  });

  it('Conexões: 16 peças sem os títulos; palpite errado não revela grupo nenhum', async () => {
    const quadro = conexoesDoDia(TODAY, await loadCalendar(env.DB, clock));
    const r = await call('POST', '/api/play/cx', { body: { date: TODAY, palpites: [] } });
    expect(r.status).toBe(200);
    expect(r.json.pecas).toHaveLength(16);
    for (const g of quadro.grupos) expect(JSON.stringify(r.json)).not.toContain(g.titulo);
    // 3 peças do grupo 0 + 1 do grupo 1: erro "quase".
    const de = (g: number) => [...'abcdefghijklmnop'].filter((_, i) => quadro.pecas[i][0] === g);
    const quase = [...de(0).slice(0, 3), de(1)[0]].sort().join('');
    const e = await call('POST', '/api/play/cx', { body: { date: TODAY, palpites: [quase] } });
    expect(e.json.erros).toBe(1);
    expect(e.json.jogadas).toEqual([{ letras: quase, ok: false, quase: true }]);
    expect(e.json.resolvidos).toEqual([]);
    for (const g of quadro.grupos) expect(JSON.stringify(e.json)).not.toContain(g.titulo);
    const ok = await call('POST', '/api/play/cx', { body: { date: TODAY, palpites: [quase, de(2).join('')] } });
    expect(ok.json.resolvidos).toEqual([{ cor: 2, titulo: quadro.grupos[2].titulo, itens: quadro.grupos[2].itens }]);
    expect(ok.json.pecas).toHaveLength(12);
    expect((await call('POST', '/api/play/cx', { body: { date: TODAY, palpites: ['abcz'] } })).status).toBe(422);
    expect((await call('POST', '/api/play/cx', { body: { date: '2026-12-06', palpites: [] } })).status).toBe(404);
    const s = await call('POST', '/api/play/cx/livre');
    expect((await call('POST', '/api/play/cx', { body: { seed: s.json.seed, palpites: [] } })).json.pecas).toHaveLength(16);
  });

  it('Trajetória: autocomplete só com nicks; o nome e os times seguintes só saem com os erros', async () => {
    const lista = await call('GET', '/api/play/traj/players');
    expect(lista.json.players.length).toBe(trajJogadores.length);
    for (const p of lista.json.players) expect(Object.keys(p).filter((k) => !['id', 'nome', 'aliases'].includes(k))).toEqual([]);
    const secreto = trajetoriaDoDiaServer(TODAY, await loadCalendar(env.DB, clock));
    const r = await call('POST', '/api/play/traj', { body: { date: TODAY, guesses: [] } });
    expect(r.status).toBe(200);
    expect(r.json.total).toBe(secreto.times.length);
    expect(r.json.passagens.length).toBeLessThan(secreto.times.length);
    expect(r.json.secret).toBeUndefined();
    expect(JSON.stringify(r.json)).not.toContain(`"${secreto.nome}"`);
    const outro = trajJogadores.find((j) => j.id !== secreto.id)!;
    const e = await call('POST', '/api/play/traj', { body: { date: TODAY, guesses: [outro.id] } });
    expect(e.json.passagens.length).toBe(Math.min(secreto.times.length, r.json.passagens.length + 1));
    expect(e.json.done).toBe(false);
    const ok = await call('POST', '/api/play/traj', { body: { date: TODAY, guesses: [outro.id, secreto.id] } });
    expect(ok.json.won).toBe(true);
    expect(ok.json.secret.nome).toBe(secreto.nome);
    expect((await call('POST', '/api/play/traj', { body: { date: TODAY, guesses: ['ninguem'] } })).status).toBe(422);
    expect((await call('POST', '/api/play/traj', { body: { date: '2026-12-04', guesses: [] } })).status).toBe(404);
    const s = await call('POST', '/api/play/traj/livre');
    expect((await call('POST', '/api/play/traj', { body: { seed: s.json.seed, guesses: [] } })).status).toBe(200);
  });
});

describe('limites', () => {
  it('partidas novas dos modos livres têm limite por IP', async () => {
    const ip = '198.51.100.7';
    let last = 0;
    for (let i = 0; i < 61; i++) last = (await call('POST', '/api/play/top5/livre', { ip })).status;
    expect(last).toBe(429);
  });

  it('CORS só para o site e localhost', async () => {
    const res = await app.request('/api/play/trivia/categories', { headers: { Origin: 'https://evil.example' } }, env);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
    const ok = await app.request('/api/play/trivia/categories', { headers: { Origin: 'https://triviavlr.com.br' } }, env);
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe('https://triviavlr.com.br');
  });
});

describe('raridade aprendida com as respostas da galera', () => {
  const p = serverPromptById.get('agentes-01')!;
  const [a, b] = p.answers;
  const answer = (text: string, ip: string) => call('POST', '/api/play/trivia/answer', { body: { promptId: p.id, text }, ip });
  const rarityOf = (json: any, id: string) => json.answers.find((x: any) => x.id === id).rarity;

  it('cada pessoa conta uma vez por pergunta; o % sai da mistura estimativa + respostas', async () => {
    const r1 = await answer(a.name, '198.51.100.1');
    expect(r1.json.answer.rarity).toBe(learnedRarity(a.rarity, 1, 1));
    // Mesmo IP de novo: não conta.
    const again = await answer(a.name, '198.51.100.1');
    expect(again.json.answer.rarity).toBe(learnedRarity(a.rarity, 1, 1));
    // Outra pessoa dá a resposta B: A cai, B sobe.
    const r2 = await answer(b.name, '198.51.100.2');
    expect(rarityOf(r2.json, a.id)).toBe(learnedRarity(a.rarity, 1, 2));
    expect(r2.json.answer.rarity).toBe(learnedRarity(b.rarity, 1, 2));
  });

  it('errou/desistiu conta só no total; rever o gabarito depois não conta', async () => {
    await call('POST', '/api/play/trivia/reveal', { body: { promptIds: [p.id] }, ip: '198.51.100.3' }); // só revendo
    const r = await call('POST', '/api/play/trivia/reveal', { body: { promptIds: [p.id], miss: true }, ip: '198.51.100.4' });
    expect(rarityOf(r.json.prompts[0], a.id)).toBe(learnedRarity(a.rarity, 0, 1));
    const hit = await answer(a.name, '198.51.100.5');
    expect(hit.json.answer.rarity).toBe(learnedRarity(a.rarity, 1, 2));
  });

  it('com muita gente, o % converge para o que a galera respondeu', async () => {
    for (let i = 0; i < 90; i++) await answer(i % 3 === 0 ? a.name : b.name, `192.0.2.${i}`);
    const r = await answer(b.name, '192.0.2.200');
    // 30 de 91 deram A; o chute pesa como PRIOR_WEIGHT jogadores.
    expect(rarityOf(r.json, a.id)).toBe(learnedRarity(a.rarity, 30, 91));
    expect(Math.abs(rarityOf(r.json, a.id) - (100 * 30) / 91)).toBeLessThan(Math.abs(a.rarity - (100 * 30) / 91));
    expect(PRIOR_WEIGHT).toBe(30);
  });
});
