import type { Context, Hono } from 'hono';
import type { D1Database } from '@cloudflare/workers-types';
import { players } from '../../data/players';
import { trajJogadores } from '../../data/trajetoria';
import { serverCategories, serverPromptById, serverPrompts } from '../catalog';
import { checkSeed, loadCalendar, newSeed } from '../core/calendar';
import {
  jogadorDoDiaServer,
  conexoesDoDia,
  conexoesLivre,
  jogadorLivre,
  linhaDoDia,
  linhaLivre,
  mmLivre,
  mmSementeDoDia,
  mmTemaDoDia,
  top5DoDiaServer,
  top5Livre,
  trajetoriaDoDiaServer,
  trajetoriaLivre,
  agenteDoDiaServer,
  agenteLivre,
  habilidadeDoDiaServer,
  habilidadeLivre,
  armaDoDiaServer,
  armaLivre,
  fraseDoDiaServer,
  fraseLivre,
  rankingDoDiaServer,
  rankingLivre,
  triviaDailyIds,
} from '../core/dailies';
import { acceptsSubmissions, isDateKey, todayBRT } from '../core/dates';
import { agenteState, armaState, fraseState, rankingState, habilidadeState, conexoesState, jogadorState, linhaState, mmState, trajetoriaState, publicAnswers, publicPrompt, top5State, triviaAnswer } from '../core/play';
import { addDays, dailyNumber, LAUNCH_DATE } from '../../../src/game/daily';
import { learnedPrompt } from '../core/trivia';
import { registrarRecusa } from '../core/recusas';
import { insertResult, isUniqueViolation, learnedById, promptTallies, recordTally } from '../db';
import { agenteScore, armaScore, fraseScore, rankingDiaScore, conexoesScore, flashScore, habilidadeScore, maiorMenorScore, top5Score, trajetoriaScore } from '../core/puzzles';
import type { GameMode } from '../core/modes';
import { idDaRodada } from '../../../src/game/linha';
import { anotarAcerto } from '../core/passe';
import { RODADAS_DIARIA, sequencia } from '../../../src/game/maiormenor';
import { PROMPTS_PER_GAME } from '../../../src/game/scoring';
import { ordemInicial } from '../../../src/game/top5';
import { DIFICULDADES, PONTOS_MAX_PARTIDA, RODADAS_MAPAS, estadoMapas, isDificuldade, isVariante, lerPalpites, revelar, rodadaPublica, distancia, pontosPorDistancia, temFoto, type Local } from '../../../src/game/mapas';
import { dadosMapas, idsMapas, lerMapasFiltro, lerVistas, mapasDoDiaJogo, mapasLivre } from '../core/mapas';
import { ZOOM_COM_DETALHE, comDetalhe } from '../core/detalhes';
import { comStatsFlash, contarFlash, flashDoDia, flashState } from '../core/flash';
import { CARTAS_FLASH } from '../../../src/game/flash';

/**
 * Rotas dos jogos (`/api/play/*`): o conteúdo e o gabarito ficam aqui no Worker e o site
 * recebe só o que pode aparecer na tela naquele momento.
 *
 * - Diárias: só a de HOJE (data de Brasília). Data futura → 404. A Trivia aceita datas
 *   passadas porque o site já tem o Arquivo de diárias; os outros jogos não têm arquivo,
 *   então só hoje (e ontem durante a tolerância da meia-noite, para quem estava no meio).
 * - Trivia: uma pergunta por vez, sem respostas. O palpite é corrigido aqui; a lista de
 *   respostas só sai quando a rodada termina (acerto, desistência ou tempo).
 * - Jogador do dia / Top 5 / Maior ou menor: o cliente manda as jogadas, o servidor confere
 *   e devolve as pistas; o secreto / a ordem certa só aparecem no fim.
 * - Modos livres: a partida nasce de uma semente assinada pelo servidor (com limite por IP).
 * - Limites por IP: os do backend (memória por isolate + janela no D1). Revelar gabarito da
 *   Trivia consome um balde por pergunta, para ninguém baixar tudo pergunta por pergunta.
 */

export interface PlayDeps {
  now: () => Date;
  /** Limite em memória (por isolate). true = dentro do limite. */
  memoryLimit: (c: Context, route: string, limit: number, windowMs: number) => Promise<boolean>;
  /** Limite no D1 (janela fixa). true = dentro do limite. */
  writeLimit: (c: Context, route: string, limit: number, windowSec: number, cost?: number) => Promise<boolean>;
  /** Quem joga, para contar cada pessoa uma vez por pergunta: "p:<id>" com conta, senão "ip:<hash>". */
  who: (c: Context) => Promise<string>;
  /** Uma partida entrou no ranking das diárias (limpa o cache do ranking). */
  onRanking?: () => void;
}

/** Perguntas reveladas (com gabarito) por IP por hora. */
export const REVEAL_LIMIT = 150;
/** Partidas novas (ilimitado/categoria e modos livres) por IP por hora. */
export const NEW_GAME_LIMIT = 60;
/** Jogadas (palpites, tentativas) por IP por minuto, por isolate. */
export const MOVE_LIMIT = 90;

type Bindings = { DB: D1Database };
type Env = { Bindings: Bindings; Variables: any };
type AnyApp = Hono<Env>;

const error = (c: Context, status: 400 | 401 | 404 | 422 | 429, msg: string) => c.json({ error: msg }, status);

export type DateRule = { ok: true } | { ok: false; status: 400 | 404; error: string };

/** A data pode ser jogada? `archive` = o jogo tem arquivo público de diárias passadas (só a Trivia). */
export function playableDate(date: string, now: Date, archive: boolean): DateRule {
  if (!isDateKey(date)) return { ok: false, status: 400, error: 'data inválida' };
  const today = todayBRT(now);
  if (date > today) return { ok: false, status: 404, error: 'essa diária ainda não começou' };
  if (date < LAUNCH_DATE) return { ok: false, status: 404, error: 'não há diária nessa data' };
  if (archive || date === today || acceptsSubmissions(date, now).ok) return { ok: true };
  return { ok: false, status: 404, error: 'essa diária já passou (este jogo não tem arquivo)' };
}

/** Zoom da dificuldade que o cliente diz estar jogando (desconhecida = foto inteira). */
const zoomDaDificuldade = (dif: unknown) => (isDificuldade(dif) ? DIFICULDADES[dif].zoom : 1);
const readBody = async (c: Context) => ((await c.req.json().catch(() => null)) ?? {}) as Record<string, unknown>;

export function playRoutes(app: AnyApp, deps: PlayDeps) {
  const { now } = deps;
  const cal = (c: Context<Env>) => loadCalendar(c.env.DB, now());

  // Jogadas: limite em memória por IP (barato). Revelações e partidas novas usam o D1.
  app.use('/api/play/*', async (c, next) => {
    if (c.req.method !== 'POST') return next();
    if (!(await deps.memoryLimit(c, 'play', MOVE_LIMIT, 60_000))) return error(c, 429, 'muitas jogadas seguidas, espere um pouco');
    return next();
  });

  const charge = (c: Context, n: number) => deps.writeLimit(c, 'gabarito', REVEAL_LIMIT, 3600, n);

  // ---------------------------------------------------------------- Trivia

  /** Categorias (nome, emoji, descrição e quantas perguntas) — sem perguntas nem respostas. */
  app.get('/api/play/trivia/categories', (c) => {
    c.header('Cache-Control', 'public, max-age=3600');
    return c.json({
      total: serverPrompts.length,
      categories: serverCategories.map((x) => ({ id: x.id, name: x.name, description: x.description, emoji: x.emoji, count: x.prompts.length })),
    });
  });

  /** Uma pergunta da diária (sem respostas). */
  app.get('/api/play/trivia/daily/:date/:round{[0-9]+}', async (c) => {
    const date = c.req.param('date');
    const rule = playableDate(date, now(), true);
    if (!rule.ok) return error(c, rule.status, rule.error);
    const round = Number(c.req.param('round'));
    const ids = triviaDailyIds(date, await cal(c));
    if (round < 0 || round >= ids.length) return error(c, 404, 'rodada inexistente');
    c.header('Cache-Control', 'no-store');
    return c.json({ date, number: dailyNumber(date), round, total: ids.length, prompt: publicPrompt(serverPromptById.get(ids[round])!) });
  });

  /** Gabarito de uma diária PASSADA (a tela "Respostas" do Arquivo). A de hoje nunca. */
  app.get('/api/play/trivia/daily/:date/answers', async (c) => {
    const date = c.req.param('date');
    const rule = playableDate(date, now(), true);
    if (!rule.ok) return error(c, rule.status, rule.error);
    if (date >= todayBRT(now())) return error(c, 404, 'as respostas de hoje só aparecem depois de jogar');
    const ids = triviaDailyIds(date, await cal(c));
    if (!(await charge(c, ids.length))) return error(c, 429, 'muitas respostas reveladas deste IP, tente mais tarde');
    const learned = await learnedById(c.env.DB, ids);
    return c.json({
      date,
      number: dailyNumber(date),
      prompts: ids.map((id) => {
        const p = learned.get(id)!;
        return { ...publicPrompt(p), answers: publicAnswers(p) };
      }),
    });
  });

  /**
   * Partida nova do modo ilimitado / por categoria: 7 perguntas aleatórias (sem respostas),
   * preferindo categorias diferentes, fora das recentes do jogador e das diárias de ontem e hoje.
   */
  app.post('/api/play/trivia/deal', async (c) => {
    if (!(await deps.writeLimit(c, 'deal', NEW_GAME_LIMIT, 3600))) return error(c, 429, 'muitas partidas novas deste IP, tente mais tarde');
    const body = await readBody(c);
    const category = typeof body.category === 'string' ? body.category : null;
    if (category && !serverCategories.some((x) => x.id === category)) return error(c, 404, 'categoria não encontrada');
    const recent = new Set(Array.isArray(body.exclude) ? body.exclude.filter((x): x is string => typeof x === 'string').slice(0, 100) : []);
    const today = todayBRT(now());
    const k = await cal(c);
    const dailies = new Set([addDays(today, -1), today].flatMap((d) => triviaDailyIds(d, k)));
    const pool = serverPrompts.filter((p) => (!category || p.categoryId === category) && !dailies.has(p.id));
    const n = Math.min(PROMPTS_PER_GAME, pool.length);
    const fresh = pool.filter((p) => !recent.has(p.id));
    const base = fresh.length >= n ? fresh : pool;
    const shuffled = shuffle(base);
    const picked: typeof pool = [];
    const cats = new Set<string>();
    for (const p of shuffled) if (picked.length < n && !cats.has(p.categoryId)) (picked.push(p), cats.add(p.categoryId));
    for (const p of shuffled) if (picked.length < n && !picked.includes(p)) picked.push(p);
    return c.json({ prompts: picked.map(publicPrompt) });
  });

  /**
   * Perguntas por id (desafio por link e retomada de partida): só o enunciado.
   * `daily` diz se a lista é exatamente a diária de hoje (o desafio da diária vale como diária).
   */
  app.post('/api/play/trivia/prompts', async (c) => {
    const body = await readBody(c);
    const ids = body.ids;
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > PROMPTS_PER_GAME || !ids.every((x) => typeof x === 'string')) {
      return error(c, 400, `envie de 1 a ${PROMPTS_PER_GAME} ids`);
    }
    const prompts = ids.map((id) => serverPromptById.get(id));
    if (prompts.some((p) => !p)) return error(c, 404, 'pergunta não encontrada (o link pode ser de uma versão antiga)');
    const today = todayBRT(now());
    const daily = triviaDailyIds(today, await cal(c));
    const isDaily = daily.length === ids.length && daily.every((id, i) => id === ids[i]);
    return c.json({ prompts: prompts.map((p) => publicPrompt(p!)), daily: isDaily ? today : null });
  });

  /** Confere um palpite. Errou: "não vale" (ou "Você quis dizer…?"). Acertou: resposta + lista completa. */
  app.post('/api/play/trivia/answer', async (c) => {
    const body = await readBody(c);
    const p = typeof body.promptId === 'string' ? serverPromptById.get(body.promptId) : undefined;
    if (!p) return error(c, 404, 'pergunta não encontrada');
    const first = triviaAnswer(p, body.text, body.confirm);
    if (first.kind === 'invalid') return error(c, 400, first.error);
    if (first.kind !== 'match') {
      // Recusado (ou só sugerido): anota o texto, sem a conta de ninguém, para o dono ver o que falta no catálogo.
      if (typeof body.text === 'string') await registrarRecusa(c.env.DB as D1Database, p.id, body.text, first.kind === 'suggest' ? first.name : '', now().getTime());
      return c.json(first);
    }
    // Acertou: conta a resposta (uma vez por pessoa) e devolve o % aprendido com a galera.
    const db = c.env.DB as D1Database;
    await recordTally(db, p.id, first.answer.id, await deps.who(c));
    const r = triviaAnswer(learnedPrompt(p, (await promptTallies(db, [p.id])).get(p.id)), body.text, body.confirm) as typeof first;
    // A rodada acabou: a lista completa também conta no limite de gabarito revelado.
    if (!(await charge(c, 1))) return c.json({ kind: r.kind, answer: r.answer, limited: true });
    return c.json(r);
  });

  /** Fim de rodada sem acerto (desistiu ou tempo): devolve o gabarito. Conta 1 por pergunta no limite do IP. */
  app.post('/api/play/trivia/reveal', async (c) => {
    const body = await readBody(c);
    const ids = body.promptIds;
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > PROMPTS_PER_GAME || !ids.every((x) => typeof x === 'string')) {
      return error(c, 400, `envie de 1 a ${PROMPTS_PER_GAME} ids`);
    }
    const prompts = [...new Set(ids as string[])].map((id) => serverPromptById.get(id));
    if (prompts.some((p) => !p)) return error(c, 404, 'pergunta não encontrada');
    if (!(await charge(c, prompts.length))) return error(c, 429, 'muitas respostas reveladas deste IP, tente mais tarde');
    // Rodada que acabou agora sem acerto (`miss`): entra só no total de quem jogou a pergunta
    // (quem já tinha contado não conta de novo). Rever uma partida antiga não conta.
    const db = c.env.DB as D1Database;
    if (body.miss === true) {
      const who = await deps.who(c);
      for (const p of prompts) await recordTally(db, p!.id, null, who);
    }
    const tallies = await promptTallies(db, prompts.map((p) => p!.id));
    return c.json({ prompts: prompts.map((p) => ({ id: p!.id, answers: publicAnswers(learnedPrompt(p!, tallies.get(p!.id))) })) });
  });

  // ---------------------------------------------------------------- modos livres: semente

  for (const mode of ['jogador', 'top5', 'mm', 'lt', 'cx', 'traj', 'ag', 'hab', 'arma', 'fr', 'rk', 'mapas', 'mchat'] as const) {
    app.post(`/api/play/${mode}/livre`, async (c) => {
      if (!(await deps.writeLimit(c, 'livre', NEW_GAME_LIMIT, 3600))) return error(c, 429, 'muitas partidas novas deste IP, tente mais tarde');
      return c.json({ seed: await newSeed(await cal(c), mode, todayBRT(now())) }, 201);
    });
  }

  /** De qual partida é a jogada: diária (`date`) ou livre (`seed` assinada). */
  async function resolve(c: Context<Env>, mode: 'jogador' | 'top5' | 'mm' | 'lt' | 'cx' | 'traj' | 'ag' | 'hab' | 'arma' | 'fr' | 'rk' | 'mapas', body: Record<string, unknown>) {
    const k = await cal(c);
    if (typeof body.seed === 'string') {
      const issued = await checkSeed(k, body.seed, mode);
      if (!issued) return { ok: false as const, status: 400 as const, error: 'partida inválida, comece outra' };
      return { ok: true as const, cal: k, daily: null, seed: body.seed, issued };
    }
    const date = typeof body.date === 'string' ? body.date : '';
    // Mapas tem arquivo: qualquer diário desde o lançamento pode ser jogado (o ranking continua só no dia).
    const rule = playableDate(date, now(), mode === 'mapas');
    if (!rule.ok) return rule;
    return { ok: true as const, cal: k, daily: date, seed: null, issued: date };
  }

  // ---------------------------------------------------------------- Jogador do dia

  /** Lista do autocomplete: só nick e grafias alternativas (nenhum atributo). */
  app.get('/api/play/jogador/players', (c) => {
    c.header('Cache-Control', 'public, max-age=3600');
    return c.json({ players: players.map((p) => ({ id: p.id, nome: p.nome, ...(p.aliases?.length ? { aliases: p.aliases } : {}) })) });
  });

  app.post('/api/play/jogador', async (c) => {
    const body = await readBody(c);
    const r = await resolve(c, 'jogador', body);
    if (!r.ok) return error(c, r.status, r.error);
    const secret = r.daily ? jogadorDoDiaServer(r.daily, r.cal) : jogadorLivre(r.seed!, r.cal, r.issued);
    const v = jogadorState(secret, body.guesses, r.daily ?? todayBRT(now()));
    if (!v.ok) return error(c, 422, v.error);
    return c.json({ ...v.view, ...(r.daily ? { date: r.daily, number: dailyNumber(r.daily) } : {}) });
  });

  // ---------------------------------------------------------------- Top 5

  app.post('/api/play/top5', async (c) => {
    const body = await readBody(c);
    const r = await resolve(c, 'top5', body);
    if (!r.ok) return error(c, r.status, r.error);
    const round = r.daily ? top5DoDiaServer(r.daily, r.cal) : top5Livre(r.seed!, r.cal, r.issued);
    const v = top5State(round, ordemInicial(round.id, r.daily ?? r.seed!), body.attempts);
    if (!v.ok) return error(c, 422, v.error);
    return c.json({ ...v.view, ...(r.daily ? { date: r.daily, number: dailyNumber(r.daily) } : {}) });
  });

  // ---------------------------------------------------------------- Linha do tempo

  app.post('/api/play/lt', async (c) => {
    const body = await readBody(c);
    const r = await resolve(c, 'lt', body);
    if (!r.ok) return error(c, r.status, r.error);
    const rodada = r.daily ? linhaDoDia(r.daily, r.cal) : linhaLivre(r.seed!, r.cal);
    const v = linhaState(rodada, ordemInicial(idDaRodada(rodada), r.daily ?? r.seed!), body.attempts);
    if (!v.ok) return error(c, 422, v.error);
    return c.json({ ...v.view, ...(r.daily ? { date: r.daily, number: dailyNumber(r.daily) } : {}) });
  });

  // ---------------------------------------------------------------- Conexões

  app.post('/api/play/cx', async (c) => {
    const body = await readBody(c);
    const r = await resolve(c, 'cx', body);
    if (!r.ok) return error(c, r.status, r.error);
    const quadro = r.daily ? conexoesDoDia(r.daily, r.cal) : conexoesLivre(r.seed!, r.cal);
    const v = conexoesState(quadro, body.palpites);
    if (!v.ok) return error(c, 422, v.error);
    return c.json({ ...v.view, ...(r.daily ? { date: r.daily, number: dailyNumber(r.daily) } : {}) });
  });

  // ---------------------------------------------------------------- Trajetória

  /** Lista do autocomplete: só nick e grafias alternativas de quem tem trajetória. */
  app.get('/api/play/traj/players', (c) => {
    c.header('Cache-Control', 'public, max-age=3600');
    const ficha = new Map(players.map((p) => [p.id, p]));
    return c.json({ players: trajJogadores.map((j) => ({ id: j.id, nome: j.nome, ...(ficha.get(j.id)?.aliases?.length ? { aliases: ficha.get(j.id)!.aliases } : {}) })) });
  });

  app.post('/api/play/traj', async (c) => {
    const body = await readBody(c);
    const r = await resolve(c, 'traj', body);
    if (!r.ok) return error(c, r.status, r.error);
    const secret = r.daily ? trajetoriaDoDiaServer(r.daily, r.cal) : trajetoriaLivre(r.seed!, r.cal, r.issued);
    const v = trajetoriaState(secret, body.guesses);
    if (!v.ok) return error(c, 422, v.error);
    return c.json({ ...v.view, ...(r.daily ? { date: r.daily, number: dailyNumber(r.daily) } : {}) });
  });

  // ---------------------------------------------------------------- Agente do dia

  /** A lista de agentes é pública (src/data/agentes-dia.ts); o agente secreto sai daqui, só no fim. */
  app.post('/api/play/agente', async (c) => {
    const body = await readBody(c);
    const r = await resolve(c, 'ag', body);
    if (!r.ok) return error(c, r.status, r.error);
    const secret = r.daily ? agenteDoDiaServer(r.daily, r.cal) : agenteLivre(r.seed!, r.cal, r.issued);
    const v = agenteState(secret, body.guesses);
    if (!v.ok) return error(c, 422, v.error);
    return c.json({ ...v.view, ...(r.daily ? { date: r.daily, number: dailyNumber(r.daily) } : {}) });
  });

  // ---------------------------------------------------------------- Habilidade do dia

  /** A descrição chega com as palavras escondidas; o nome da habilidade só no fim (depois do bônus). */
  // ---------------------------------------------------------------- Arma do dia

  /** A lista de armas é pública (src/data/armas-dia.ts); a arma secreta sai daqui, só no fim. */
  app.post('/api/play/arma', async (c) => {
    const body = await readBody(c);
    const r = await resolve(c, 'arma', body);
    if (!r.ok) return error(c, r.status, r.error);
    const secret = r.daily ? armaDoDiaServer(r.daily, r.cal) : armaLivre(r.seed!, r.cal, r.issued);
    const v = armaState(secret, body.guesses);
    if (!v.ok) return error(c, 422, v.error);
    return c.json({ ...v.view, ...(r.daily ? { date: r.daily, number: dailyNumber(r.daily) } : {}) });
  });

  // ---------------------------------------------------------------- Frase do dia

  /** A fala do dia sai daqui (é o conteúdo do jogo); o agente e a situação, só no fim. */
  app.post('/api/play/frase', async (c) => {
    const body = await readBody(c);
    const r = await resolve(c, 'fr', body);
    if (!r.ok) return error(c, r.status, r.error);
    const secret = r.daily ? fraseDoDiaServer(r.daily, r.cal) : fraseLivre(r.seed!, r.cal, r.issued);
    const v = fraseState(secret, body.guesses, body.bonus);
    if (!v.ok) return error(c, 422, v.error);
    return c.json({ ...v.view, ...(r.daily ? { date: r.daily, number: dailyNumber(r.daily) } : {}) });
  });

  // ---------------------------------------------------------------- Ranking do dia

  /** As 12 opções e as cores de cada tentativa; o top 5 (e do 6º ao 12º), só no fim. */
  app.post('/api/play/rk', async (c) => {
    const body = await readBody(c);
    const r = await resolve(c, 'rk', body);
    if (!r.ok) return error(c, r.status, r.error);
    const rodada = r.daily ? rankingDoDiaServer(r.daily, r.cal) : rankingLivre(r.seed!, r.cal, r.issued);
    const v = rankingState(rodada, body.tentativas);
    if (!v.ok) return error(c, 422, v.error);
    return c.json({ ...v.view, ...(r.daily ? { date: r.daily, number: dailyNumber(r.daily) } : {}) });
  });

  app.post('/api/play/habilidade', async (c) => {
    const body = await readBody(c);
    const r = await resolve(c, 'hab', body);
    if (!r.ok) return error(c, r.status, r.error);
    const secret = r.daily ? habilidadeDoDiaServer(r.daily, r.cal) : habilidadeLivre(r.seed!, r.cal, r.issued);
    const v = habilidadeState(secret, body.guesses, body.bonus);
    if (!v.ok) return error(c, 422, v.error);
    return c.json({ ...v.view, ...(r.daily ? { date: r.daily, number: dailyNumber(r.daily) } : {}) });
  });

  // ---------------------------------------------------------------- Flash

  /**
   * Flash: só a diária de hoje (não tem arquivo nem modo livre). O cliente manda as jogadas de todas as
   * cartas; a foto da carta seguinte só vem quando a anterior acaba, e o mapa só quando a carta acaba.
   * `regioes` = respostas do bônus das duas últimas cartas (em que parte do mapa), uma tentativa por carta.
   * `contar: true` (na jogada que termina uma carta ou responde um bônus) entra nas estatísticas do dia, uma vez por pessoa.
   */
  app.post('/api/play/flash', async (c) => {
    const body = await readBody(c);
    const date = typeof body.date === 'string' ? body.date : '';
    const rule = playableDate(date, now(), false);
    if (!rule.ok) return error(c, rule.status, rule.error);
    const v = flashState(flashDoDia(date, await cal(c)), date, body.jogadas, body.regioes);
    if (!v.ok) return error(c, 422, v.error);
    const ultima = v.view.cartas.map((x) => x.done).lastIndexOf(true);
    if (body.contar === true && ultima !== -1) await contarFlash(c.env.DB, date, v.view, ultima, await deps.who(c));
    return c.json({ ...(await comStatsFlash(c.env.DB, date, v.view)), date, number: dailyNumber(date) });
  });

  // ---------------------------------------------------------------- acerto para as missões do passe

  /**
   * Fim de uma diária da Linha do tempo, do Conexões, da Trajetória, do Maior ou menor, do Flash, do Agente do dia, da
   * Habilidade do dia, da Arma do dia ou da Frase do dia com conta: o servidor refaz a partida
   * com as jogadas e anota se acertou (para as missões de acerto do passe). Só a diária de hoje (ou de
   * ontem, na janela de envio); a primeira partida anotada do dia é a que vale.
   */
  app.post('/api/play/acerto', async (c) => {
    const player = c.get('player') as { id: string } | null;
    if (!player) return error(c, 401, 'entre na sua conta');
    const body = await readBody(c);
    const jogo = body.jogo;
    if (jogo !== 'linha' && jogo !== 'conexoes' && jogo !== 'trajetoria' && jogo !== 'maiormenor' && jogo !== 'flash' && jogo !== 'agente' && jogo !== 'habilidade' && jogo !== 'arma' && jogo !== 'frase' && jogo !== 'rankingdia')
      return error(c, 400, 'jogo inválido');
    if (typeof body.seed === 'string') return error(c, 400, 'só a diária conta');
    // O modo só importa para a semente (recusada acima); a regra de data é a mesma para todos estes jogos.
    const modo = ({ linha: 'lt', conexoes: 'cx', maiormenor: 'mm', trajetoria: 'traj', flash: 'traj', agente: 'ag', habilidade: 'hab', arma: 'arma', frase: 'fr', rankingdia: 'rk' } as const)[jogo];
    const r = await resolve(c, modo, body);
    if (!r.ok) return error(c, r.status, r.error);
    const date = r.daily!;
    // Além do acerto (passe e foguinho), a partida entra no ranking das diárias com a pontuação de 0 a 1.000.
    let fim: { done: boolean; won: boolean };
    let ranking: { mode: GameMode; score: number; rawScore: number; attempts: number | null; data: unknown };
    if (jogo === 'linha') {
      const rodada = linhaDoDia(date, r.cal);
      const v = linhaState(rodada, ordemInicial(idDaRodada(rodada), date), body.attempts);
      if (!v.ok) return error(c, 422, v.error);
      fim = v.view;
      const tentativas = v.view.attempts.length;
      const verdes = v.view.won ? 5 : Math.max(0, ...v.view.attempts.map((a) => a.colors.filter((x) => x === 'certo').length));
      const score = top5Score(v.view.won, tentativas, verdes);
      ranking = { mode: 'linha_do_tempo', score, rawScore: score, attempts: tentativas, data: { attempts: v.view.attempts.map((a) => a.order) } };
    } else if (jogo === 'conexoes') {
      const v = conexoesState(conexoesDoDia(date, r.cal), body.palpites);
      if (!v.ok) return error(c, 422, v.error);
      fim = v.view;
      const score = conexoesScore(v.view.won, v.view.erros, v.view.resolvidos.length);
      ranking = { mode: 'conexoes', score, rawScore: score, attempts: v.view.erros, data: { palpites: body.palpites } };
    } else if (jogo === 'trajetoria') {
      const v = trajetoriaState(trajetoriaDoDiaServer(date, r.cal), body.guesses);
      if (!v.ok) return error(c, 422, v.error);
      fim = v.view;
      const palpites = (body.guesses as unknown[]).length;
      const score = trajetoriaScore(v.view.won, palpites);
      ranking = { mode: 'trajetoria', score, rawScore: score, attempts: palpites, data: { guesses: body.guesses } };
    } else if (jogo === 'agente') {
      const v = agenteState(agenteDoDiaServer(date, r.cal), body.guesses);
      if (!v.ok) return error(c, 422, v.error);
      fim = v.view;
      const palpites = v.view.rows.length;
      const score = agenteScore(v.view.won, palpites);
      ranking = { mode: 'agente_do_dia', score, rawScore: score, attempts: palpites, data: { guesses: body.guesses } };
    } else if (jogo === 'arma') {
      const v = armaState(armaDoDiaServer(date, r.cal), body.guesses);
      if (!v.ok) return error(c, 422, v.error);
      fim = v.view;
      const palpites = v.view.rows.length;
      const score = armaScore(v.view.won, palpites);
      ranking = { mode: 'arma_do_dia', score, rawScore: score, attempts: palpites, data: { guesses: body.guesses } };
    } else if (jogo === 'frase') {
      const v = fraseState(fraseDoDiaServer(date, r.cal), body.guesses, body.bonus);
      if (!v.ok) return error(c, 422, v.error);
      // A partida só acaba de vez depois do bônus (ou na derrota).
      fim = { done: v.view.fim, won: v.view.won };
      const palpites = v.view.guesses.length;
      const score = fraseScore(v.view.won, palpites, !!v.view.bonus?.certo);
      ranking = { mode: 'frase_do_dia', score, rawScore: score, attempts: palpites, data: { guesses: body.guesses, bonus: body.bonus ?? null } };
    } else if (jogo === 'rankingdia') {
      const v = rankingState(rankingDoDiaServer(date, r.cal), body.tentativas);
      if (!v.ok) return error(c, 422, v.error);
      fim = v.view;
      const tentativas = v.view.tentativas.length;
      const verdes = Math.max(0, ...v.view.tentativas.map((t) => t.cores.filter((x) => x === 'certo').length));
      const score = rankingDiaScore(v.view.won, tentativas, verdes);
      ranking = { mode: 'ranking_do_dia', score, rawScore: score, attempts: tentativas, data: { tentativas: body.tentativas } };
    } else if (jogo === 'habilidade') {
      const v = habilidadeState(habilidadeDoDiaServer(date, r.cal), body.guesses, body.bonus);
      if (!v.ok) return error(c, 422, v.error);
      // A partida só acaba de vez depois do bônus (ou na derrota).
      fim = { done: v.view.fim, won: v.view.won };
      const palpites = v.view.guesses.length;
      const score = habilidadeScore(v.view.won, palpites, !!v.view.bonus?.certo);
      ranking = { mode: 'habilidade_do_dia', score, rawScore: score, attempts: palpites, data: { guesses: body.guesses, bonus: body.bonus ?? null } };
    } else if (jogo === 'flash') {
      // Flash: "acertou" é acertar o mapa das 5 cartas (só o foguinho usa; não está nas missões de acerto).
      const v = flashState(flashDoDia(date, r.cal), date, body.jogadas);
      if (!v.ok) return error(c, 422, v.error);
      fim = { done: v.view.done, won: v.view.done && v.view.acertos === CARTAS_FLASH };
      // Nada vem depois do acerto: numa carta acertada, os erros são as jogadas antes da última.
      const score = flashScore(v.view.cartas.map((x) => ({ won: x.won, erros: x.won ? x.jogadas.length - 1 : x.jogadas.length })));
      ranking = { mode: 'flash', score, rawScore: score, attempts: v.view.acertos, data: { jogadas: v.jogadas } };
    } else {
      // Maior ou menor: "acertou" é chegar ao fim sem errar (só o foguinho usa; não está nas missões de acerto).
      const tema = mmTemaDoDia(date, r.cal);
      const v = mmState(tema, sequencia(tema, mmSementeDoDia(date, r.cal), RODADAS_DIARIA + 1), body.palpites, true);
      if (!v.ok) return error(c, 422, v.error);
      fim = { done: v.view.done, won: v.view.done && !v.view.errou };
      const score = maiorMenorScore(v.view.certos);
      ranking = { mode: 'maior_ou_menor', score, rawScore: v.view.certos, attempts: v.view.certos, data: { palpites: body.palpites } };
    }
    if (!fim.done) return error(c, 422, 'a partida ainda não acabou');
    const t = now().getTime();
    await anotarAcerto(c.env.DB, player.id, jogo, date, fim.won, t);
    try {
      await insertResult(c.env.DB, { playerId: player.id, date, won: fim.won, final: true, now: t, ...ranking });
      deps.onRanking?.();
    } catch (e) {
      // Já tinha a partida do dia: vale a primeira.
      if (!isUniqueViolation(e)) throw e;
    }
    return c.json({ ok: true, won: fim.won });
  });

  // ---------------------------------------------------------------- Maior ou menor

  app.post('/api/play/mm', async (c) => {
    const body = await readBody(c);
    const r = await resolve(c, 'mm', body);
    if (!r.ok) return error(c, r.status, r.error);
    const tema = r.daily ? mmTemaDoDia(r.daily, r.cal) : mmLivre(r.seed!, r.cal, r.issued);
    const seq = r.daily
      ? sequencia(tema, mmSementeDoDia(r.daily, r.cal), RODADAS_DIARIA + 1)
      : sequencia(tema, `${r.seed}|${r.cal.salt}`);
    const v = mmState(tema, seq, body.palpites, r.daily !== null);
    if (!v.ok) return error(c, 422, v.error);
    return c.json({ ...v.view, ...(r.daily ? { date: r.daily, number: dailyNumber(r.daily) } : {}) });
  });

  // ---------------------------------------------------------------- Mapas

  /**
   * Partida de Mapas (diária ou solo). O cliente manda os palpites ([x, y] normalizados ou null)
   * e recebe as rodadas já respondidas COM a posição certa e a próxima SEM posição.
   * A diária é sempre "com foto"; o solo escolhe a variante (o sorteio muda com ela).
   */
  app.post('/api/play/mapas', async (c) => {
    const body = await readBody(c);
    const r = await resolve(c, 'mapas', body);
    if (!r.ok) return error(c, r.status, r.error);
    const variante = r.daily ? 'foto' : isVariante(body.variante) ? body.variante : 'foto';
    // Extrema (só no solo de fotos): o mapa não é enviado e o palpite traz o mapa escolhido.
    const oculto = !r.daily && variante === 'foto' && body.oculto === true;
    const comZoom = !r.daily && variante === 'foto' && zoomDaDificuldade(oculto ? 'extrema' : body.dif) >= ZOOM_COM_DETALHE;
    const sorteadas: Local[] = r.daily ? mapasDoDiaJogo(r.daily, r.cal) : mapasLivre(r.seed!, r.cal, r.issued, variante, RODADAS_MAPAS, oculto, variante === 'foto' ? lerVistas(body.vistas) : [], [], comZoom);
    // Solo de fotos com zoom 3,5× (Difícil e Extrema): a foto com detalhe publicado vale pelo detalhe.
    // Vale o que está publicado agora (o dono publica e já vale).
    const locais = comZoom ? sorteadas.map((l) => (temFoto(l) ? comDetalhe(l, r.seed!, Infinity) : l)) : sorteadas;
    const v = estadoMapas(locais, variante, body.palpites, oculto ? idsMapas : undefined);
    if (!v.ok) return error(c, 422, v.error);
    return c.json({ ...v.view, ...(r.daily ? { date: r.daily, number: dailyNumber(r.daily) } : {}) });
  });

  /**
   * Estatísticas do diário de mapas (só de quem joga com apelido: é o que chega ao servidor).
   * Sempre: quantos jogaram, histograma da pontuação (10 faixas de 500) e, com `score`,
   * quantos fizeram menos. Só com o dia FECHADO (antes de hoje em Brasília): o lugar certo
   * de cada rodada e até 300 palpites, para o mapa de calor — no dia corrente nada de posição.
   */
  app.get('/api/play/mapas/diario/stats', async (c) => {
    const date = c.req.query('date') ?? '';
    const today = todayBRT(now());
    if (!isDateKey(date)) return error(c, 400, 'data inválida');
    if (date > today || date < LAUNCH_DATE) return error(c, 404, 'não há diário nessa data');
    const raw = Number(c.req.query('score'));
    const score = c.req.query('score') !== undefined && Number.isInteger(raw) && raw >= 0 && raw <= PONTOS_MAX_PARTIDA ? raw : null;
    const db = c.env.DB;
    const where = "mode = 'mapas_daily' AND date = ?";
    const faixas = await db
      .prepare(`SELECT MIN(raw_score / 500, 9) AS f, COUNT(*) AS n FROM results WHERE ${where} GROUP BY f`)
      .bind(date)
      .all<{ f: number; n: number }>();
    const histograma = Array.from({ length: 10 }, () => 0);
    for (const r of faixas.results ?? []) histograma[Math.max(0, Math.min(9, Number(r.f)))] += Number(r.n);
    const jogadores = histograma.reduce((a, b) => a + b, 0);
    const abaixo =
      score === null ? null : ((await db.prepare(`SELECT COUNT(*) AS n FROM results WHERE ${where} AND raw_score < ?`).bind(date, score).first<{ n: number }>())?.n ?? 0);
    const fechado = date < today;
    let rodadas: unknown = null;
    if (fechado) {
      const locais = mapasDoDiaJogo(date, await cal(c));
      const linhas = await db.prepare(`SELECT data FROM results WHERE ${where} ORDER BY id DESC LIMIT 300`).bind(date).all<{ data: string }>();
      const pal: [number, number][][] = locais.map(() => []);
      for (const l of linhas.results ?? []) {
        try {
          const d = JSON.parse(l.data) as { ids?: string[]; palpites?: unknown[] };
          if (!Array.isArray(d.palpites) || d.ids?.join() !== locais.map((x) => x.id).join()) continue;
          d.palpites.forEach((p, i) => {
            if (Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number' && pal[i]) pal[i].push([Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]);
          });
        } catch {
          /* linha antiga ou corrompida: ignora */
        }
      }
      rodadas = locais.map((l, i) => ({ ...revelar(l, null), palpite: undefined, dist: undefined, pontos: undefined, palpites: pal[i] }));
    }
    c.header('Cache-Control', `public, max-age=${fechado ? 3600 : 60}`);
    return c.json({ date, fechado, jogadores, histograma, abaixo, rodadas });
  });

  /**
   * Nomes oficiais dos callouts de cada mapa (públicos: aparecem na variante "só o nome"). Sem posições.
   * `callouts`: nomes em inglês (a chave usada no chat); `pt`: inglês → pt-BR, por mapa.
   */
  app.get('/api/play/mapas/callouts', (c) => {
    c.header('Cache-Control', 'public, max-age=3600');
    const out: Record<string, string[]> = {};
    const pt: Record<string, Record<string, string>> = {};
    for (const m of dadosMapas.mapas) {
      const doMapa = dadosMapas.callouts.filter((x) => x.mapa === m.id);
      out[m.id] = doMapa.map((x) => x.nome);
      pt[m.id] = Object.fromEntries(doMapa.filter((x) => x.nomePt && x.nomePt !== x.nome).map((x) => [x.nome, x.nomePt!]));
    }
    return c.json({ callouts: out, pt });
  });

  /**
   * Mapas no chat da live (o streamer mostra a foto, o chat responde `!r <callout>`).
   * Sem `nomes`: a rodada (foto + mapa). Com `nomes` (callouts oficiais que o chat mandou):
   * a resposta e os pontos de cada nome pela distância entre o callout citado e o lugar certo.
   */
  app.post('/api/play/mapas/chat', async (c) => {
    const body = await readBody(c);
    const k = await cal(c);
    const issued = await checkSeed(k, body.seed, 'mchat');
    if (!issued) return error(c, 400, 'partida inválida, comece outra');
    const mapas = lerMapasFiltro(body.mapas);
    if (!mapas) return error(c, 400, 'lista de mapas inválida');
    const comZoom = zoomDaDificuldade(body.dif) >= ZOOM_COM_DETALHE;
    const locais = mapasLivre(body.seed as string, k, issued, 'foto', CHAT_RODADAS, false, [], mapas, comZoom).map((l) => (comZoom && temFoto(l) ? comDetalhe(l, body.seed as string, Infinity) : l));
    const i = typeof body.rodada === 'number' && Number.isInteger(body.rodada) ? body.rodada : -1;
    if (i < 0 || i >= locais.length) return error(c, 404, 'rodada inexistente');
    const loc = locais[i];
    if (body.nomes === undefined) return c.json({ total: locais.length, rodada: i, atual: rodadaPublica(loc) });
    if (!Array.isArray(body.nomes) || body.nomes.length > 60 || !body.nomes.every((x) => typeof x === 'string')) {
      return error(c, 400, 'nomes inválidos');
    }
    const doMapa = dadosMapas.callouts.filter((x) => x.mapa === loc.mapa);
    const nomes = (body.nomes as string[]).map((nome) => {
      const co = doMapa.find((x) => x.nome === nome);
      if (!co) return { nome, pontos: 0, x: null, y: null };
      const d = distancia(co, loc);
      return { nome, pontos: pontosPorDistancia(d), x: co.x, y: co.y };
    });
    // Streamer contra o chat: o palpite do streamer ([x,y] no minimapa) é pontuado aqui, como o do chat.
    let streamer: { pontos: number; dist: number | null } | undefined;
    if (body.palpite !== undefined && body.palpite !== null) {
      const lido = lerPalpites([body.palpite], 1);
      if (typeof lido === 'string') return error(c, 400, 'palpite do streamer inválido');
      const r = revelar(loc, lido[0]);
      streamer = { pontos: r.pontos, dist: r.dist };
    }
    return c.json({ total: locais.length, rodada: i, revelada: revelar(loc, null), nomes, ...(streamer ? { streamer } : {}) });
  });
}

/** Rodadas de uma partida de Mapas no chat. */
export const CHAT_RODADAS = 10;

function shuffle<T>(items: T[]): T[] {
  const arr = [...items];
  const rnd = crypto.getRandomValues(new Uint32Array(arr.length));
  for (let i = arr.length - 1; i > 0; i--) {
    const j = rnd[i] % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

