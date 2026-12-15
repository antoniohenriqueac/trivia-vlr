/**
 * Campeonato (mata-mata de Duelo de Mapas). Lógica pura, usada pelo servidor (que guarda o estado
 * inteiro numa linha do D1) e pelos testes. Cada confronto vira uma sala de duelo que larga sozinha;
 * a sala avisa o campeonato quando acaba (`aplicarResultado`). Não vale liga nem pontos.
 */

export const TORNEIO_VAGAS = [4, 8, 16, 32] as const;
export const TORNEIO_MIN_JOGADORES = 2;
export const TORNEIO_NOME_MAX = 40;
/** Tempo para os dois entrarem na sala de um confronto; quem faltar perde por W.O. */
export const TORNEIO_ENTRADA_MS = 3 * 60_000;
/** Campeonato parado nas inscrições por mais que isto some das listas e não aceita mais ninguém. */
export const TORNEIO_INSCRICOES_MS = 24 * 3_600_000;
/** Campeonatos abertos (inscrições ou em andamento) por organizador. */
export const TORNEIO_ABERTOS_MAX = 2;
/** Atrasos da tela de transmissão (segundos), para o chat não soprar a resposta. */
export const TORNEIO_ATRASOS = [0, 10, 15, 30] as const;

export const RE_CODIGO_TORNEIO = /^[A-HJKMNP-Z2-9]{6}$/;

export type TorneioStatus = 'inscricoes' | 'andamento' | 'encerrado' | 'cancelado';

export interface TorneioJogador {
  id: string;
  nick: string;
  avatar?: string | null;
  pixel?: string | null;
}

/** Lado de um confronto: índice em `jogadores`, `null` (ainda a definir) ou VAZIO (ninguém vem). */
export type Lado = number | null;
export const VAZIO = -1;

export interface Confronto {
  a: Lado;
  b: Lado;
  /** Vitórias de cada lado na série. */
  vit: [number, number];
  /** Melhor de quantas partidas (1 ou 3). */
  md: number;
  /** Sala aberta agora (a partida em curso), ou null. */
  sala: string | null;
  /** Quando a sala aberta foi criada. */
  salaEm?: number;
  /** A última sala que acabou e quando (a tela das partidas ainda mostra o fim dela por alguns segundos). */
  ultima?: { sala: string; em: number };
  /** Largada manual: o organizador já deu o GO para a próxima partida deste confronto. */
  go?: boolean;
  /** Partidas já jogadas da série. */
  jogadas: number;
  fim: boolean;
  /** Quem passou: índice em `jogadores`, ou VAZIO se os dois ficaram fora. Só com `fim`. */
  vencedor: Lado;
  /** Passou sem jogar (chave com vaga sobrando) ou porque o outro não apareceu. */
  wo?: boolean;
}

export interface Torneio {
  v: 1;
  code: string;
  nome: string;
  dono: { id: string; nick: string };
  vagas: number;
  /** Final em melhor de 3. */
  finalMd3: boolean;
  /** Largada manual: a sala de cada partida só abre quando o organizador dá o GO. Sem isto, abre sozinha. */
  manual?: boolean;
  status: TorneioStatus;
  jogadores: TorneioJogador[];
  /** rodadas[0] = primeira fase; a última tem um confronto só (a final). Vazio antes de começar. */
  rodadas: Confronto[][];
  /** Índice do campeão em `jogadores` (VAZIO = ninguém). */
  campeao: Lado;
  criadoEm: number;
  iniciadoEm?: number;
  encerradoEm?: number;
}

export function novoTorneio(o: { code: string; nome: string; dono: { id: string; nick: string }; vagas: number; finalMd3: boolean; manual?: boolean; now: number }): Torneio {
  return { v: 1, code: o.code, nome: o.nome, dono: o.dono, vagas: o.vagas, finalMd3: o.finalMd3, ...(o.manual ? { manual: true } : {}), status: 'inscricoes', jogadores: [], rodadas: [], campeao: null, criadoEm: o.now };
}

/** Nome do campeonato como vai para a tela: sem espaços sobrando, no limite. '' = inválido. */
export function lerNomeTorneio(x: unknown): string {
  if (typeof x !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const s = x.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return s.length >= 3 && s.length <= TORNEIO_NOME_MAX ? s : '';
}

export const inscricoesVencidas = (t: Torneio, now: number) => t.status === 'inscricoes' && now - t.criadoEm > TORNEIO_INSCRICOES_MS;

export type Op = { ok: true } | { ok: false; erro: string };
const erro = (e: string): Op => ({ ok: false, erro: e });

export function inscrever(t: Torneio, j: TorneioJogador, now: number): Op {
  if (t.status !== 'inscricoes' || inscricoesVencidas(t, now)) return erro('as inscrições deste campeonato já fecharam');
  if (t.jogadores.some((x) => x.id === j.id)) return { ok: true };
  if (t.jogadores.length >= t.vagas) return erro('o campeonato está cheio');
  t.jogadores.push(j);
  return { ok: true };
}

export function desinscrever(t: Torneio, id: string): Op {
  if (t.status !== 'inscricoes') return erro('o campeonato já começou');
  t.jogadores = t.jogadores.filter((x) => x.id !== id);
  return { ok: true };
}

const confronto = (a: Lado, b: Lado, md: number): Confronto => ({ a, b, vit: [0, 0], md, sala: null, jogadas: 0, fim: false, vencedor: null });

/** Menor potência de 2 que cabe `n` jogadores. */
export const tamanhoDaChave = (n: number) => {
  let t = 2;
  while (t < n) t *= 2;
  return t;
};

/**
 * Fecha as inscrições e monta a chave. `ordem` = os índices dos jogadores já embaralhados (o servidor
 * sorteia). Sobrando vaga, os primeiros da ordem passam direto da primeira fase.
 */
export function iniciar(t: Torneio, ordem: number[], now: number): Op {
  if (t.status !== 'inscricoes') return erro('o campeonato já começou');
  const n = t.jogadores.length;
  if (n < TORNEIO_MIN_JOGADORES) return erro(`precisa de pelo menos ${TORNEIO_MIN_JOGADORES} inscritos`);
  if (ordem.length !== n || new Set(ordem).size !== n || ordem.some((i) => !Number.isInteger(i) || i < 0 || i >= n)) return erro('sorteio inválido');
  const tam = tamanhoDaChave(n);
  const fases = Math.log2(tam);
  t.rodadas = [];
  for (let f = 0; f < fases; f++) {
    const jogos = tam >> (f + 1);
    const md = f === fases - 1 && t.finalMd3 ? 3 : 1;
    t.rodadas.push(
      Array.from({ length: jogos }, (_, k) => {
        if (f > 0) return confronto(null, null, md);
        // Primeira fase: o k-ésimo da ordem contra o (tam-1-k)-ésimo; sem ele, passa direto.
        const outro = tam - 1 - k;
        return confronto(ordem[k], outro < n ? ordem[outro] : VAZIO, md);
      }),
    );
  }
  t.status = 'andamento';
  t.iniciadoEm = now;
  propagar(t, now);
  return { ok: true };
}

/** Fecha confrontos decididos sem jogo, leva os vencedores para a fase seguinte e encerra o campeonato na final. */
export function propagar(t: Torneio, now: number) {
  if (t.status !== 'andamento') return;
  for (let f = 0; f < t.rodadas.length; f++) {
    t.rodadas[f].forEach((c, k) => {
      if (!c.fim && c.a !== null && c.b !== null && (c.a === VAZIO || c.b === VAZIO)) {
        // Um lado sem ninguém: o outro passa sem jogar (os dois vazios: ninguém passa).
        c.fim = true;
        c.vencedor = c.a === VAZIO ? c.b : c.a;
        c.wo = true;
      }
      if (!c.fim) return;
      const prox = t.rodadas[f + 1]?.[k >> 1];
      if (!prox) return;
      if (k % 2 === 0) prox.a = c.vencedor;
      else prox.b = c.vencedor;
    });
  }
  const final = t.rodadas[t.rodadas.length - 1]?.[0];
  if (final?.fim) {
    t.status = 'encerrado';
    t.campeao = final.vencedor;
    t.encerradoEm = now;
  }
}

/** Confrontos com os dois jogadores definidos e sem sala aberta (prontos para a próxima partida). */
function prontos<C extends Pick<Confronto, 'a' | 'b' | 'fim' | 'sala'>>(rodadas: C[][]): { fase: number; jogo: number; c: C }[] {
  return rodadas.flatMap((r, fase) => r.flatMap((c, jogo) => (!c.fim && c.sala === null && c.a !== null && c.b !== null && c.a >= 0 && c.b >= 0 ? [{ fase, jogo, c }] : [])));
}

/** Confrontos que precisam de uma sala nova agora (na largada manual, só os que já têm o GO). */
export function semSala(t: Torneio): { fase: number; jogo: number; c: Confronto }[] {
  if (t.status !== 'andamento') return [];
  return prontos(t.rodadas).filter(({ c }) => !t.manual || c.go);
}

/** Largada manual: confrontos prontos, esperando o GO do organizador. */
export function esperandoGo<C extends Pick<Confronto, 'a' | 'b' | 'fim' | 'sala' | 'go'>>(t: { status: TorneioStatus; manual?: boolean; rodadas: C[][] }): { fase: number; jogo: number; c: C }[] {
  if (t.status !== 'andamento' || !t.manual) return [];
  return prontos(t.rodadas).filter(({ c }) => !c.go);
}

/** O organizador dá o GO: em um confronto (`fase` e `jogo`) ou em todos os que estão esperando. */
export function darGo(t: Torneio, fase?: number, jogo?: number): Op {
  if (t.status !== 'andamento') return erro('o campeonato não está em andamento');
  const alvo = esperandoGo(t).filter((x) => fase === undefined || (x.fase === fase && x.jogo === jogo));
  if (!alvo.length) return erro('não há partida esperando o GO');
  for (const { c } of alvo) c.go = true;
  return { ok: true };
}

/** Troca entre largada manual e automática (vale para as próximas partidas). */
export function mudarLargada(t: Torneio, manual: boolean): Op {
  if (t.status === 'encerrado' || t.status === 'cancelado') return erro('o campeonato já acabou');
  if (manual) t.manual = true;
  else delete t.manual;
  return { ok: true };
}

/** Por quanto tempo uma partida acabada continua na tela das partidas. */
export const TORNEIO_FIM_NA_TELA_MS = 15_000;

/** Salas que acabaram há pouco (o fim da partida ainda aparece na tela das partidas). */
export function acabouAgora(t: Torneio, now: number): { fase: number; jogo: number; sala: string }[] {
  return t.rodadas.flatMap((r, fase) => r.flatMap((c, jogo) => (c.ultima && now - c.ultima.em <= TORNEIO_FIM_NA_TELA_MS ? [{ fase, jogo, sala: c.ultima.sala }] : [])));
}

/** Confrontos com sala aberta (partidas em curso). */
export function comSala(t: Torneio): { fase: number; jogo: number; c: Confronto }[] {
  if (t.status !== 'andamento') return [];
  return t.rodadas.flatMap((r, fase) => r.flatMap((c, jogo) => (!c.fim && c.sala !== null ? [{ fase, jogo, c }] : [])));
}

export function abrirSala(t: Torneio, fase: number, jogo: number, sala: string, now: number): boolean {
  const c = t.rodadas[fase]?.[jogo];
  if (t.status !== 'andamento' || !c || c.fim || c.sala !== null || c.a === null || c.b === null || c.a < 0 || c.b < 0) return false;
  c.sala = sala;
  c.salaEm = now;
  return true;
}

/**
 * Resultado de uma sala: `vencedor` = assento (0 = lado a, 1 = lado b) ou null. Sem vencedor porque os
 * dois sumiram (`ambosFora`): os dois ficam fora. Empate jogado: a partida não conta e é jogada de novo.
 * Devolve false se a sala não é a sala aberta de nenhum confronto (resultado repetido ou sala órfã).
 */
export function aplicarResultado(t: Torneio, sala: string, vencedor: number | null, ambosFora: boolean, wo: boolean, now: number): boolean {
  if (t.status !== 'andamento') return false;
  const c = t.rodadas.flat().find((x) => !x.fim && x.sala === sala);
  if (!c) return false;
  c.sala = null;
  delete c.salaEm;
  c.ultima = { sala, em: now };
  // Largada manual: a próxima partida da série espera um GO novo.
  delete c.go;
  c.jogadas++;
  if (vencedor === 0 || vencedor === 1) {
    c.vit[vencedor]++;
    if (c.vit[vencedor] > c.md / 2) {
      c.fim = true;
      c.vencedor = vencedor === 0 ? c.a : c.b;
      // Só marca W.O. quando a série inteira foi decidida sem jogo.
      if (wo && c.jogadas === c.vit[vencedor] && c.md === 1) c.wo = true;
    }
  } else if (ambosFora) {
    c.fim = true;
    c.vencedor = VAZIO;
    c.wo = true;
  }
  propagar(t, now);
  return true;
}

export function cancelar(t: Torneio, now: number): Op {
  if (t.status === 'encerrado' || t.status === 'cancelado') return erro('o campeonato já acabou');
  t.status = 'cancelado';
  t.encerradoEm = now;
  for (const c of t.rodadas.flat()) c.sala = null;
  return { ok: true };
}

/** Nome da fase pela distância até a final. */
export function nomeDaFase(fase: number, fases: number): string {
  const falta = fases - 1 - fase;
  return falta === 0 ? 'Final' : falta === 1 ? 'Semifinal' : falta === 2 ? 'Quartas' : falta === 3 ? 'Oitavas' : `Fase ${fase + 1}`;
}

// ------------------------------------------------------------------ o que vai para o site

export interface ConfrontoPublico extends Omit<Confronto, 'salaEm'> {
  /** Até quando os dois precisam entrar na sala aberta. */
  prazo?: number;
}
export interface TorneioPublico {
  code: string;
  nome: string;
  organizador: string;
  vagas: number;
  finalMd3: boolean;
  /** Largada manual (o organizador dá o GO em cada partida). */
  manual: boolean;
  status: TorneioStatus;
  jogadores: { nick: string; avatar: string | null; pixel: string | null }[];
  rodadas: ConfrontoPublico[][];
  campeao: Lado;
  criadoEm: number;
  /** O pedido veio do organizador. */
  dono: boolean;
  /** Índice de quem pediu em `jogadores` (null = não inscrito ou sem conta). */
  voce: number | null;
  serverNow: number;
}

/** O campeonato sem os ids das contas, com quem está olhando marcado. */
export function torneioPublico(t: Torneio, playerId: string | null, now: number): TorneioPublico {
  const voce = playerId ? t.jogadores.findIndex((j) => j.id === playerId) : -1;
  return {
    code: t.code,
    nome: t.nome,
    organizador: t.dono.nick,
    vagas: t.vagas,
    finalMd3: t.finalMd3,
    manual: !!t.manual,
    status: inscricoesVencidas(t, now) ? 'cancelado' : t.status,
    jogadores: t.jogadores.map((j) => ({ nick: j.nick, avatar: j.avatar ?? null, pixel: j.pixel ?? null })),
    rodadas: t.rodadas.map((r) => r.map(({ salaEm, ...c }) => ({ ...c, ...(c.sala && salaEm ? { prazo: salaEm + TORNEIO_ENTRADA_MS } : {}) }))),
    campeao: t.campeao,
    criadoEm: t.criadoEm,
    dono: !!playerId && t.dono.id === playerId,
    voce: voce >= 0 ? voce : null,
    serverNow: now,
  };
}

/** O confronto aberto (com sala) de um jogador, se houver. */
export function partidaDe(t: Pick<TorneioPublico, 'rodadas'>, jogador: number | null): ConfrontoPublico | null {
  if (jogador === null) return null;
  return t.rodadas.flat().find((c) => !c.fim && c.sala !== null && (c.a === jogador || c.b === jogador)) ?? null;
}
