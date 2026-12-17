import { codigoPixel, lerPixel, type BonecoPixel } from '../game/avatar-pixel';
import { pixelHtml } from '../ui/avatar-pixel';
import { avatarSvg, codigoPessoa, lerAvatar, lerPessoa, lerSkin, pessoaDoNick, bonecoDe, pixelParaMostrar, type Pessoa } from '../game/avatar';
import type { Skin } from '../game/skins';
import { ACCOUNT_EVENT, api, getAccount, onlineEnabled, setAccount } from './api';
import { saveTicket } from './live';
import type { DueloRodada } from '../game/duelo';

/**
 * Cliente do ranked (Duelo de Mapas com elo por rating e um grupo por semana). A conta é a de sempre; o ranked
 * exige vinculá-la ao Discord. A fila é por batidas: POST /api/ranked/queue a cada ~2 s até
 * vir a sala (código + ingresso), que é uma sala 1x1 comum — o jogo acontece em #/1x1/<código>.
 */

export const LIGAS = ['Ferro', 'Bronze', 'Prata', 'Ouro', 'Platina', 'Diamante', 'Ascendente', 'Imortal', 'Radiante'] as const;
/** Divisões de cada liga (1 = a mais baixa). O Radiante, no topo, não tem divisões. */
export const DIVISOES = 3;
const temDivisao = (i: number, div: number | null | undefined): div is number => i < LIGAS.length - 1 && !!div && div >= 1 && div <= DIVISOES;
/** A divisão em algarismo romano, como no jogo (1 → "I"). */
export const romanoDivisao = (div: number) => ['I', 'II', 'III'][div - 1] ?? String(div);
/** "Ouro" ou, com a divisão, "Ouro II". */
export const nomeLiga = (i: number | null | undefined, div?: number | null) =>
  i === null || i === undefined || !LIGAS[i] ? 'Sem liga' : temDivisao(i, div) ? `${LIGAS[i]} ${romanoDivisao(div)}` : LIGAS[i];
/** Classe do chip da liga (as cores vêm do cartaz: .liga-ferro … .liga-radiante). */
export const classeLiga = (i: number) => `liga-${(LIGAS[i] ?? 'Ferro').toLowerCase()}`;

/**
 * Emblema da liga (os do Valorant, copiados da valorant-api.com para `public/ranked/ligas/`).
 * null = sem liga (ainda nas partidas de colocação).
 */
export const slugLiga = (i: number) => SLUG_LIGA[i] ?? 'ferro';
const SLUG_LIGA = ['ferro', 'bronze', 'prata', 'ouro', 'platina', 'diamante', 'ascendente', 'imortal', 'radiante'] as const;
export function urlEmblema(i: number | null | undefined, div?: number | null, grande = false): string {
  const slug = i === null || i === undefined ? undefined : SLUG_LIGA[i];
  // Tema pixel (prévia, só no hub): os emblemas próprios em pixel art (public/pixel/ligas/). Com a divisão, o brasão
  // da liga com 1, 2 ou 3 estrelas embaixo (ouro-1, ouro-2, ouro-3; gerados por scripts/pixel-divisoes.py).
  if (slug && typeof document !== 'undefined' && document.body?.classList.contains('px'))
    return `${import.meta.env.BASE_URL}pixel/ligas/${temDivisao(i!, div) ? `${slug}-${div}` : slug}.png`;
  // Com a divisão, o emblema daquele nível (ouro-1, ouro-2, ouro-3); sem ela, o da liga.
  // `grande`: a versão de 256 px (pasta g/), para as telas em que o emblema aparece bem grande.
  return `${import.meta.env.BASE_URL}ranked/ligas/${slug && grande ? 'g/' : ''}${slug ? (temDivisao(i!, div) ? `${slug}-${div}` : slug) : 'sem-liga'}.webp`;
}
export const emblemaHtml = (i: number | null | undefined, cls = '', div?: number | null, grande = false) =>
  `<img class="liga-emblema${i == null ? '' : ` liga-brilho-${i}`}${i === LIGAS.length - 1 ? ' liga-emblema-rad' : i != null && i >= 5 ? ' liga-emblema-brilho' : ''}${cls ? ` ${cls}` : ''}" src="${urlEmblema(i, div, grande)}" alt="${nomeLiga(i, div)}" title="${nomeLiga(i, div)}" width="128" height="128" loading="lazy" decoding="async" />`;

/** Última liga vista deste aparelho (o topo do site mostra o emblema sem chamar a API). */
const LIGA_KEY = 'triviavlr:liga';
export function ligaGuardada(): number | null | undefined {
  try {
    const v = JSON.parse(localStorage.getItem(LIGA_KEY) ?? 'null') as { playerId: string; league: number | null } | null;
    return v && v.playerId === getAccount()?.playerId ? v.league : undefined;
  } catch {
    return undefined;
  }
}
/** A foto de perfil deste aparelho (o botão do apelido, no topo, mostra sem chamar a API). undefined = nunca buscada. */
const FOTO_KEY = 'triviavlr:foto';
const FOTO_VALE_MS = 12 * 60 * 60 * 1000;
export function fotoGuardada(): string | null | undefined {
  try {
    const v = JSON.parse(localStorage.getItem(FOTO_KEY) ?? 'null') as { playerId: string; url: string | null; at: number } | null;
    return v && v.playerId === getAccount()?.playerId ? v.url : undefined;
  } catch {
    return undefined;
  }
}
/** A foto guardada está velha (ou nunca foi buscada) para esta conta? */
export function fotoVelha(): boolean {
  try {
    const v = JSON.parse(localStorage.getItem(FOTO_KEY) ?? 'null') as { playerId: string; at: number } | null;
    // Guardada antes de o pixel vir junto: busca de novo, para a tela inicial mostrar o boneco certo.
    return !v || v.playerId !== getAccount()?.playerId || Date.now() - v.at > FOTO_VALE_MS || !('pixel' in v);
  } catch {
    return true;
  }
}
/** O último avatar pixel montado pela conta (guardado com a foto); null = nenhum ou ainda não buscado. */
export function pixelGuardado(): string | null {
  try {
    const v = JSON.parse(localStorage.getItem(FOTO_KEY) ?? 'null') as { playerId: string; pixel?: string | null } | null;
    return v && v.playerId === getAccount()?.playerId ? (v.pixel ?? null) : null;
  } catch {
    return null;
  }
}
/** O boneco inteiro da conta: o avatar atual, se é pixel (o mesmo do perfil e do chip); senão o último pixel montado, ou o da foto/apelido. */
export function meuBoneco(nick: string): BonecoPixel {
  return lerPixel(fotoGuardada()) ?? lerPixel(pixelGuardado()) ?? bonecoDe(fotoGuardada(), nick);
}
/** Guarda a foto; `pixel` (o último avatar pixel) fica como estava quando não vem. */
export function guardarFoto(url: string | null | undefined, pixel?: string | null) {
  const acc = getAccount();
  if (!acc || url === undefined) return;
  try {
    const antes = JSON.parse(localStorage.getItem(FOTO_KEY) ?? 'null') as { playerId: string; pixel?: string | null } | null;
    const velho = antes && antes.playerId === acc.playerId && 'pixel' in antes ? { pixel: antes.pixel ?? null } : {};
    const px = pixel !== undefined ? { pixel } : velho;
    const mudou = fotoGuardada() !== url || ('pixel' in px && px.pixel !== pixelGuardado());
    localStorage.setItem(FOTO_KEY, JSON.stringify({ playerId: acc.playerId, url, ...px, at: Date.now() }));
    if (mudou) window.dispatchEvent(new Event(ACCOUNT_EVENT));
  } catch {
    /* ignore */
  }
}
function guardarLiga(m: RankedMe) {
  const acc = getAccount();
  if (!acc) return;
  // Só quem já joga ranked ganha emblema no topo.
  const league = m.league ?? (m.placement.played > 0 ? null : undefined);
  try {
    const antes = localStorage.getItem(LIGA_KEY);
    const agora = league === undefined ? null : JSON.stringify({ playerId: acc.playerId, league });
    if (agora === antes) return;
    if (agora === null) localStorage.removeItem(LIGA_KEY);
    else localStorage.setItem(LIGA_KEY, agora);
    window.dispatchEvent(new Event(ACCOUNT_EVENT));
  } catch {
    /* modo privado */
  }
}

/** A medalha da semana (pódio do grupo). */
export type Medalha = 'ouro' | 'prata' | 'bronze';
export const EMOJI_MEDALHA: Record<Medalha, string> = { ouro: '🥇', prata: '🥈', bronze: '🥉' };
export const NOME_MEDALHA: Record<Medalha, string> = { ouro: 'ouro', prata: 'prata', bronze: 'bronze' };

const escAttr = (t: string) => t.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/**
 * Foto de perfil redonda (a do Discord ou do Google de quem vinculou o login). Sem foto, um disco com a
 * inicial do apelido. Só endereços https entram no `src`.
 */
/** O desenho das pessoas, depois de baixado (é um pedaço à parte do site). */
let desenhoPessoa: ((p: Pessoa, cls: string, semFundo?: boolean, skin?: Skin) => string) | null = null;
let desenhoFoto: ((url: string, borda: number, cls: string) => string) | null = null;
let desenhoPixelBorda: ((b: BonecoPixel, cls: string) => string) | null = null;
/** Foto com borda: o endereço da foto termina em "#borda=<posição da borda>". */
const RE_FOTO_BORDA = /^(https:\/\/[^#]+)#borda=(\d{1,2})$/;
let baixandoPessoa: Promise<void> | null = null;
/** Baixa o desenho das pessoas (uma vez) e troca os marcadores que ficaram esperando na página. */
export function carregarPessoas(): Promise<void> {
  baixandoPessoa ??= import('../ui/avatar-pessoa').then((m) => {
    desenhoPessoa = m.pessoaHtml;
    desenhoFoto = m.fotoComBordaHtml;
    desenhoPixelBorda = m.pixelComBordaHtml;
    if (typeof document === 'undefined') return;
    // Avatares em pixel art com borda (até aqui, sem a borda).
    document.querySelectorAll<HTMLElement>('[data-av-px]').forEach((el) => {
      const b = lerPixel(el.dataset.avPx);
      const html = b && m.pixelComBordaHtml(b, el.dataset.avCls ?? 'rk-avatar');
      if (html) el.outerHTML = html;
    });
    // Fotos com borda que foram desenhadas antes de o desenho das bordas chegar.
    document.querySelectorAll<HTMLImageElement>('img[data-av-borda]').forEach((el) => {
      const html = m.fotoComBordaHtml(el.dataset.avFoto ?? '', Number(el.dataset.avBorda), el.dataset.avCls ?? 'rk-avatar');
      if (html) el.outerHTML = html;
    });
    document.querySelectorAll<HTMLElement>('[data-av-pessoa]').forEach((el) => {
      const p = lerPessoa(el.dataset.avPessoa);
      if (p) el.outerHTML = m.pessoaHtml(p, el.dataset.avCls ?? 'rk-avatar', false, lerSkin(el.dataset.avPessoa) ?? undefined);
    });
  });
  return baixandoPessoa;
}

export function avatarHtml(url: string | null | undefined, nick: string, cls = ''): string {
  const c = `rk-avatar${cls ? ` ${cls}` : ''}`;
  // Avatar de pessoa ("av:p:…"): desenhado na hora se o desenho já foi baixado; senão, a inicial até ele chegar.
  // Sem foto nenhuma: o boneco sorteado pelo apelido (quem quiser, edita na conta).
  // Avatar em pixel art ("av:x:…"): as camadas PNG, só o rosto.
  // Um boneco antigo (ou nenhum avatar) aparece como o avatar pixel sorteado pelo apelido, com a borda que tinha.
  const px = pixelParaMostrar(url, nick);
  if (px) {
    // Com borda: a borda vem no pedaço das pessoas; até ele chegar, aparece o avatar sem ela.
    if (px.borda) {
      const feito = desenhoPixelBorda?.(px, `${c} rk-avatar-feito`);
      if (feito) return feito;
      void carregarPessoas();
      return pixelHtml(px, `${c} rk-avatar-feito`, { attrs: `data-av-px="${escAttr(codigoPixel(px))}" data-av-cls="${escAttr(`${c} rk-avatar-feito`)}"` });
    }
    return pixelHtml(px, `${c} rk-avatar-feito`);
  }
  const semFoto = !url && !!nick.trim() && nick.trim() !== '?';
  const pessoa = lerPessoa(url) ?? (semFoto ? pessoaDoNick(nick) : null);
  if (pessoa) {
    if (semFoto) url = codigoPessoa(pessoa);
    if (desenhoPessoa) return desenhoPessoa(pessoa, `${c} rk-avatar-feito`, false, lerSkin(url) ?? undefined);
    void carregarPessoas();
    return `<span class="${c} rk-avatar-vazio" aria-hidden="true" data-av-pessoa="${escAttr(url!)}" data-av-cls="${escAttr(`${c} rk-avatar-feito`)}">${escAttr((nick.trim()[0] ?? '?').toUpperCase())}</span>`;
  }
  // Avatar montado no site (código "av:…"): desenhado aqui, sem imagem de fora.
  const feito = lerAvatar(url);
  if (feito) return avatarSvg(feito, `${c} rk-avatar-feito`);
  // Foto com borda: a borda é desenhada em volta (antes de o desenho chegar, aparece só a foto).
  const comBorda = url ? RE_FOTO_BORDA.exec(url) : null;
  let espera = '';
  if (comBorda) {
    url = comBorda[1];
    const feita = desenhoFoto?.(url, Number(comBorda[2]), c);
    if (feita) return feita;
    if (!desenhoFoto) {
      void carregarPessoas();
      espera = ` data-av-borda="${comBorda[2]}" data-av-foto="${escAttr(url)}" data-av-cls="${escAttr(c)}"`;
    }
  }
  if (url && /^https:\/\//.test(url))
    return `<img class="${c}"${espera} src="${escAttr(url)}" alt="" width="128" height="128" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'${c} rk-avatar-vazio',textContent:this.dataset.l||'?'}))" data-l="${escAttr((nick.trim()[0] ?? '?').toUpperCase())}" />`;
  return `<span class="${c} rk-avatar-vazio" aria-hidden="true">${escAttr((nick.trim()[0] ?? '?').toUpperCase())}</span>`;
}
export const hrefPerfil = (nick: string) => `#/perfil/${encodeURIComponent(nick)}`;

export interface RankedGroupRow {
  rank: number;
  nickname: string;
  avatar?: string | null;
  /** Liga e divisão do jogador agora (o grupo mistura as ligas). `league` falta em servidor antigo. */
  league?: number;
  division?: number;
  points: number;
  games: number;
  wins: number;
  /** A medalha que ele leva se a semana fechar agora. */
  medal?: Medalha | null;
  me: boolean;
}

/** Rotação de mapas do competitivo: os mapas da semana e o que muda na próxima virada. */
export interface RankedRotation {
  since: string;
  total: number;
  /** Nomes dos mapas desta semana; null = todos os mapas (a rotação não está valendo). */
  maps: string[] | null;
  out: string[];
  next: { at: number; maps: string[]; in: string[]; out: string[] } | null;
}

/** Maestria por mapa (lugares cravados nas partidas da fila). */
export interface RankedMastery {
  /** Pontos a partir dos quais um lugar conta como cravado. */
  threshold: number;
  /** Lugares cravados (a conta só sobe; o total de lugares do jogo não vem). */
  mastered: number;
  rounds: number;
  maps: { id: string; name: string; mastered: number; rounds: number; average: number | null; wins: number }[];
}
/** A maestria do jogador logado. */
export const getRankedMastery = () => api<RankedMastery>('/api/ranked/mastery');

export interface RankedMe {
  rotation?: RankedRotation;
  /** O ranked está aberto neste servidor (fila e salas configuradas)? */
  open: boolean;
  /** Suspenso do competitivo até este instante (depois de uma denúncia procedente); null = livre. */
  suspendedUntil?: number | null;
  discord: { configured: boolean; linked: boolean; name: string | null };
  /** A conta tem senha, Google ou Discord? Sem nenhum, ela só existe na chave salva neste navegador. */
  hasLogin: boolean;
  placement: { played: number; total: number; done: boolean };
  /** 0 = Ferro … 8 = Radiante; null = ainda na colocação. */
  league: number | null;
  /** Divisão dentro da liga: 1, 2 ou 3 (1 = a mais baixa); null na colocação. */
  division?: number | null;
  /** Foto de perfil (do login vinculado); null sem foto. */
  avatar?: string | null;
  /** O último avatar pixel montado (fica mesmo com foto); null = nunca montou. */
  pixel?: string | null;
  /** Rating e a curva das últimas partidas; null durante a colocação. */
  rating?: RankedRating | null;
  record: { games: number; wins: number; losses: number; draws: number };
  /** Últimos resultados (até 10), do mais antigo para o mais novo. */
  form: RankedOutcome[];
  /** Sequência de vitórias atual e a melhor de todas. */
  streak: { current: number; best: number };
  week: { from: string; endsAt: number; minGamesForMedal?: number };
  entry: { points: number; games: number; wins: number } | null;
  group: { league: number; rows: RankedGroupRow[] } | null;
  /** Última semana fechada em que o jogador disputou. */
  last: {
    week: string;
    league: number;
    division?: number;
    /** A medalha da semana, ou 'ficou' (semanas antigas trazem 'subiu'/'caiu'). */
    result: Medalha | 'ficou' | 'subiu' | 'caiu';
    /** O elo na hora da virada. */
    newLeague: number;
    newDivision?: number;
    /** Posição final no grupo daquela semana, o tamanho do grupo e os pontos feitos. */
    position: number | null;
    size: number;
    points: number;
  } | null;
  /** A partida competitiva mais recente do jogador. */
  lastMatch: { at: number; opponent: string; outcome: RankedOutcome; points: number; delta?: number | null } | null;
}

export type RankedOutcome = 'win' | 'loss' | 'draw';

export interface RankedRating {
  value: number;
  /** O maior rating que o jogador já teve. */
  peak: number;
  /** O rating depois de cada uma das últimas partidas (o primeiro ponto é o de partida). */
  series: number[];
}

export interface RankedRound {
  /** Nome do lugar e do mapa (null se a foto saiu do jogo). */
  place: string | null;
  map: string | null;
  kind: 'foto' | 'nome';
  /** Foto recortada (detalhe). */
  zoom: boolean;
  /** Rodada com o mapa escondido. */
  hidden: boolean;
  me: number;
  opp: number;
  damage: number;
  mult: number;
  /** Quem levou o dano. */
  target: 'me' | 'opp' | null;
}

export interface RankedHistoryMatch {
  matchId: string;
  at: number;
  opponent: string;
  /** Foto do adversário (null = o boneco sorteado pelo apelido). */
  opponentAvatar?: string | null;
  outcome: RankedOutcome;
  /** Pontos da semana que a partida valeu (0 = colocação ou não pontuou). */
  points: number;
  reason: string | null;
  life: { me: number; opp: number } | null;
  rounds: RankedRound[];
  /** Variação do rating na partida; null durante a colocação. */
  delta?: number | null;
}

/** Uma rodada da partida vista de novo: o lugar certo, os dois palpites, o dano e a vida depois dela. */
export interface RankedMatchRound extends Omit<DueloRodada, 'alvo' | 'dano' | 'oculto' | 'zoom' | 'opp'> {
  kind: 'foto' | 'nome';
  zoom: number;
  hidden: boolean;
  timeMs: number | null;
  opp: DueloRodada['opp'] & { timeMs: number | null };
  target: 'me' | 'opp' | null;
  damage: number;
  life: { me: number; opp: number };
}

export interface RankedMatch extends Omit<RankedHistoryMatch, 'rounds' | 'delta'> {
  startLife: number;
  rounds: RankedMatchRound[];
  /** O jogador já denunciou o adversário desta partida? */
  reported?: boolean;
  /** Na partida vista pelo perfil de alguém: de quem é o lado "me" e a foto dele. */
  player?: string;
  playerAvatar?: string | null;
}
/** Uma partida do jogador, rodada a rodada (resultados e replay). */
export const getRankedMatch = (id: string) => api<RankedMatch>(`/api/ranked/match/${encodeURIComponent(id)}`);
/** Público: uma partida de outro jogador, vista do lado dele (o replay no perfil). */
export const getRankedMatchOf = (nick: string, id: string) => api<RankedMatch>(`/api/ranked/profile/${encodeURIComponent(nick)}/match/${encodeURIComponent(id)}`, { auth: false });
/** A partida de um jogador aberta a partir do perfil dele. */
export const hrefPartidaDe = (nick: string, id: string, replay = false) => `#/perfil/${encodeURIComponent(nick)}/partida/${encodeURIComponent(id)}${replay ? '/replay' : ''}`;

// ------------------------------------------------------------------ denúncia e revisão

export const MOTIVOS_DENUNCIA = ['trapaca', 'abandono', 'ofensa', 'outro'] as const;
export type MotivoDenuncia = (typeof MOTIVOS_DENUNCIA)[number];
export const ROTULO_MOTIVO: Record<MotivoDenuncia, string> = {
  trapaca: 'Trapaça (mapa aberto ao lado, ajuda de fora)',
  abandono: 'Abandonou ou entregou a partida de propósito',
  ofensa: 'Apelido ou foto ofensivos',
  outro: 'Outro motivo',
};
export const MAX_NOTA_DENUNCIA = 300;
/** Denuncia o adversário de uma partida que o jogador jogou (uma vez por partida). */
export const reportMatch = (matchId: string, reason: MotivoDenuncia, note: string) => api<{ ok: boolean }>('/api/ranked/report', { method: 'POST', body: { matchId, reason, note } });

export type StatusDenuncia = 'aberta' | 'procedente' | 'improcedente';
export interface AdminReport {
  id: number;
  matchId: string;
  reporter: string;
  reported: string;
  reason: MotivoDenuncia;
  note: string | null;
  at: number;
  status: StatusDenuncia;
  resolvedAt: number | null;
  /** Denúncias que o denunciado já recebeu, e quantas foram procedentes. */
  reportedTotal: number;
  reportedUpheld: number;
  suspendedUntil: number | null;
}
export interface AdminReports {
  open: number;
  suspendDays: number[];
  reports: AdminReport[];
}
/** Só o dono: a fila de denúncias (abertas, ou as já julgadas). */
export const getAdminReports = (julgadas = false) => api<AdminReports>(`/api/admin/reports${julgadas ? '?done=1' : ''}`);
/** Só o dono: uma denúncia com a partida inteira, vista por quem denunciou. */
export const getAdminReport = (id: number) => api<{ report: AdminReport; match: RankedMatch | null }>(`/api/admin/reports/${id}`);
/** Só o dono: julga a denúncia; `suspendDays` suspende o denunciado do competitivo (0 tira a suspensão). */
export const judgeReport = (id: number, status: StatusDenuncia, suspendDays?: number) =>
  api<{ ok: boolean; report: AdminReport | null }>('/api/admin/reports', { method: 'POST', body: { id, status, ...(suspendDays === undefined ? {} : { suspendDays }) } });

export interface RankedTop {
  visibleFrom: number;
  rows: { rank: number; nickname: string; avatar: string | null; league: number; division?: number; rating: number; games: number; wins: number }[];
}
/** Ranking global por rating (público): todos os que já têm liga. */
export const getRankedTop = () => api<RankedTop>('/api/ranked/top', { auth: false });

export interface RankedProfile {
  nickname: string;
  avatar: string | null;
  league: number | null;
  division?: number | null;
  placement: { played: number; total: number; done: boolean };
  rating: RankedRating | null;
  record: { games: number; wins: number; losses: number; draws: number };
  form: RankedOutcome[];
  streak: { current: number; best: number };
  /** `matchId`, `rounds` (quantas rodadas dá para rever) e `life` (vida no fim) faltam em servidor antigo. */
  matches: { matchId?: string; at: number; opponent: string; opponentAvatar?: string | null; outcome: RankedOutcome; rounds?: number; life?: { me: number; opp: number } | null }[];
  /** Ausente em servidor antigo. */
  badges?: RankedBadges;
  /** Maestria por mapa. Ausente em servidor antigo. */
  mastery?: RankedMastery;
  /** Pontos das diárias (Geral) hoje, na semana e desde sempre. Ausente em servidor antigo. */
  daily?: { day: DailyPeriodPoints; week: DailyPeriodPoints; all: DailyPeriodPoints };
  /** O último avatar pixel montado ("av:x:…"), mesmo se agora usa uma foto. Ausente = nunca montou (ou servidor antigo). */
  pixel?: string;
}
export interface DailyPeriodPoints {
  score: number;
  days: number;
  /** Posição no ranking Geral do período; null = sem pontos nele. */
  rank: number | null;
  totalPlayers: number;
}
/** Perfil público de um jogador no competitivo. */
export const getRankedProfile = (nick: string) => api<RankedProfile>(`/api/ranked/profile/${encodeURIComponent(nick)}`, { auth: false });

/** Um jogador achado pela busca de apelidos. */
export interface PlayerFound {
  nickname: string;
  avatar: string | null;
  league: number | null;
  division?: number | null;
}
/** Jogadores cujo apelido começa com `q` (público; até 8, em ordem alfabética). */
export const searchPlayers = (q: string) => api<{ players: PlayerFound[] }>(`/api/ranked/search?q=${encodeURIComponent(q)}`, { auth: false });

/** As últimas partidas competitivas do jogador, da mais nova para a mais antiga. */
export const getRankedHistory = () => api<{ matches: RankedHistoryMatch[] }>('/api/ranked/history');

export type QueueStatus =
  | { status: 'waiting'; waitedMs: number; inQueue: number; pollMs: number }
  | { status: 'matched'; code: string; ticket: string; opponent: string };

export interface LeagueBoard {
  week: string;
  endsAt: number;
  league: number;
  /** Quantos jogadores há na liga. */
  total: number;
  /** Jogadores em cada liga (índice = liga). */
  counts: number[];
  /** Jogadores em cada divisão desta liga (índice 0 = divisão I); ausente em servidor antigo. */
  divCounts?: number[];
  /** A divisão desta lista (null = a liga inteira). */
  division?: number | null;
  /** O primeiro a chegar nesta liga (só de Platina para cima). */
  first?: { nickname: string; at: number } | null;
  /** Esta liga dá o selo de "1º a chegar"? */
  firstBadge?: boolean;
  /** `rating` falta em servidor antigo. `points`, `games` e `wins` são os da semana. */
  rows: { rank: number; nickname: string; avatar?: string | null; division?: number; rating?: number; points: number; games: number; wins: number }[];
}
/** Quem está numa liga, por rating (público); com `division`, só a lista daquela divisão. */
export const getLeagueBoard = (league: number, division?: number) =>
  api<LeagueBoard>(`/api/ranked/leaderboard?league=${league}${division ? `&division=${division}` : ''}`, { auth: false });

/** Selos do competitivo no perfil. */
export interface RankedBadges {
  fundador: boolean;
  primeiros: number[];
  temporadas: { season: number; league: number; division: number }[];
  /** Medalhas da semana já ganhas. Ausente em servidor antigo. */
  medalhas?: Record<Medalha, number>;
}

export interface RankedDestaques {
  season: { number: number; endsAt: number; ended: boolean };
  founderUntil: number;
  top: { nickname: string; avatar: string | null; league: number; division: number; points: number; wins: number; games: number }[];
  promoted: { week: string | null; rows: { nickname: string; avatar: string | null; de: number; para: number; division: number }[] };
  firsts: { league: number; nickname: string; avatar: string | null; at: number }[];
}
/** Destaques do competitivo (público): temporada, top da semana, quem subiu e os 1º a chegar. */
export const getRankedDestaques = () => api<RankedDestaques>('/api/ranked/destaques', { auth: false });

export async function getRankedMe() {
  const r = await api<RankedMe>('/api/ranked/me');
  if (r.ok) {
    guardarLiga(r.data);
    guardarFoto(r.data.avatar, r.data.pixel ?? null);
  }
  return r;
}

let aberto: boolean | null = null;
/** O ranked já abriu? (público; guardado enquanto a página estiver aberta) */
export async function rankedOpen(): Promise<boolean> {
  if (!onlineEnabled()) return false;
  if (aberto !== null) return aberto;
  const r = await api<{ open: boolean }>('/api/ranked/status', { auth: false });
  if (r.ok) aberto = r.data.open;
  return r.ok && r.data.open;
}

/** Começa o vínculo com o Discord: devolve a URL para onde mandar o navegador. */
export const startDiscord = () => api<{ url: string }>('/api/auth/discord/start', { method: 'POST', body: {} });

/**
 * O login com Discord abre numa aba nova; a volta cai nela (#/ranked/discord/<motivo>). Pelo canal, a aba nova
 * avisa a aba do Trivia que ficou esperando, que trata o resultado; aí a aba nova pode fechar.
 */
const CANAL_DISCORD = 'triviavlr-discord';
type MsgCanal = { tipo: 'volta'; motivo: string; id: string } | { tipo: 'recebi'; id: string };

/** Aba que começou o login: recebe o motivo da volta. Devolve a função que para de ouvir. */
export function ouvirVoltaDiscord(onMotivo: (motivo: string) => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  const ch = new BroadcastChannel(CANAL_DISCORD);
  ch.onmessage = (e: MessageEvent<MsgCanal>) => {
    const d = e.data;
    if (d?.tipo !== 'volta' || typeof d.motivo !== 'string') return;
    ch.postMessage({ tipo: 'recebi', id: d.id } satisfies MsgCanal);
    onMotivo(d.motivo);
  };
  return () => ch.close();
}

/** Aba da volta: avisa a aba que esperava. `true` se alguma respondeu a tempo. */
export function avisarVoltaDiscord(motivo: string, esperaMs = 800): Promise<boolean> {
  if (typeof BroadcastChannel === 'undefined') return Promise.resolve(false);
  return new Promise((resolve) => {
    const ch = new BroadcastChannel(CANAL_DISCORD);
    const id = Math.random().toString(36).slice(2);
    const fim = (ok: boolean) => {
      window.clearTimeout(t);
      ch.close();
      resolve(ok);
    };
    const t = window.setTimeout(() => fim(false), esperaMs);
    ch.onmessage = (e: MessageEvent<MsgCanal>) => {
      if (e.data?.tipo === 'recebi' && e.data.id === id) fim(true);
    };
    ch.postMessage({ tipo: 'volta', motivo, id } satisfies MsgCanal);
  });
}

/** O Discord já era de outra conta: a volta do login traz "entrar-<código>". */
export const codigoDeLogin = (motivo: string | undefined) => (motivo?.startsWith('entrar-') ? motivo.slice(7) : null);

export interface LoginPendente {
  /** Apelido da conta dona do Discord. */
  nickname: string;
  /** Apelido da conta deste aparelho. */
  current: string;
  /** Quantos resultados a conta deste aparelho tem (o que "juntar" levaria). */
  history: number;
}
export const discordPending = (code: string) => api<LoginPendente>('/api/auth/discord/pending', { method: 'POST', body: { code } });

/** Entra na conta do Discord neste aparelho; `merge` leva junto o histórico da conta atual. */
export async function discordLogin(code: string, merge: boolean) {
  const r = await api<{ playerId: string; token: string; nickname: string; merged: boolean }>('/api/auth/discord/login', { method: 'POST', body: { code, merge } });
  if (r.ok) setAccount({ playerId: r.data.playerId, token: r.data.token, nickname: r.data.nickname });
  return r;
}

/** Uma batida na fila. Quando vem a partida, o ingresso da sala já fica salvo. */
/** Modo live: esconder o meu nome, foto e liga do adversário até a partida começar. Fica salvo neste navegador. */
const MODO_LIVE_KEY = 'trivia-vlr:rk-modo-live';
export const modoLive = () => {
  try {
    return localStorage.getItem(MODO_LIVE_KEY) === '1';
  } catch {
    return false;
  }
};
export const setModoLive = (on: boolean) => {
  try {
    localStorage.setItem(MODO_LIVE_KEY, on ? '1' : '0');
  } catch {
    /* sem armazenamento: vale só nesta visita */
  }
};

/**
 * Modo live: quanto a busca espera, depois do clique, para entrar na fila de verdade. Sorteado a cada busca, para
 * quem vê o streamer clicar na transmissão (e entra junto) não conseguir acertar o momento.
 */
export const ATRASO_FILA_MIN_MS = 5_000;
export const ATRASO_FILA_MAX_MS = 20_000;
export const atrasoDaFilaMs = (rand: () => number = Math.random) => Math.round(ATRASO_FILA_MIN_MS + rand() * (ATRASO_FILA_MAX_MS - ATRASO_FILA_MIN_MS));

export async function queueBeat() {
  const r = await api<QueueStatus>('/api/ranked/queue', { method: 'POST', body: modoLive() ? { oculto: true } : {} });
  if (r.ok && r.data.status === 'matched') saveTicket(r.data.code, r.data.ticket);
  return r;
}

export const queueLeave = () => api<{ ok: boolean }>('/api/ranked/queue', { method: 'DELETE' });

// ------------------------------------------------------------------ duplas (2v2): fila e ranking próprios

export type DuoQueueStatus =
  | { status: 'waiting'; waitedMs: number; inQueue: number; pollMs: number; /** 'ok' = dupla formada; 'waiting' = falta o amigo entrar na fila; null = entrou sozinho. */ partner: 'ok' | 'waiting' | null }
  | { status: 'matched'; code: string; ticket: string; partner: string; opponents: string[] };

export interface DuplasMe {
  open: boolean;
  suspendedUntil: number | null;
  rating: number;
  record: { games: number; wins: number; losses: number; draws: number };
  /** Posição no ranking das duplas; null até jogar `minGames` partidas. */
  rank: number | null;
  minGames: number;
  matches: { at: number; outcome: RankedOutcome; delta: number; partner: string; opponents: string[] }[];
}
export interface DuplasTop {
  minGames: number;
  rows: { rank: number; nickname: string; avatar: string | null; rating: number; games: number; wins: number }[];
}

/** Uma batida na fila de duplas; `partner` = apelido do amigo com quem entrar junto. */
export async function duoQueueBeat(partner?: string | null) {
  const r = await api<DuoQueueStatus>('/api/ranked/duplas/queue', { method: 'POST', body: partner ? { partner } : {} });
  if (r.ok && r.data.status === 'matched') saveTicket(r.data.code, r.data.ticket);
  return r;
}
export const duoQueueLeave = () => api<{ ok: boolean }>('/api/ranked/duplas/queue', { method: 'DELETE' });
export const getDuplasMe = () => api<DuplasMe>('/api/ranked/duplas/me');
export const getDuplasTop = () => api<DuplasTop>('/api/ranked/duplas/top', { auth: false });

/** "2 d 5 h", "3 h 20 min", "12 min" até a virada da semana. */
export function fmtAteVirada(ms: number): string {
  if (ms <= 0) return 'a qualquer momento';
  const min = Math.floor(ms / 60_000);
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  if (d > 0) return `${d} d ${h} h`;
  if (h > 0) return `${h} h ${min % 60} min`;
  return `${Math.max(1, min)} min`;
}

/** Mensagem da volta do login com Discord (#/ranked/discord/<motivo>). */
export function mensagemDiscord(motivo: string): { ok: boolean; text: string } {
  switch (motivo) {
    case 'ok':
      return { ok: true, text: 'Discord vinculado! Agora é só buscar partida.' };
    case 'em-uso':
      return { ok: false, text: 'Esse Discord já está vinculado a outra conta do Trivia VLR. Entre com o Discord de novo para abrir aquela conta aqui.' };
    case 'cancelado':
      return { ok: false, text: 'O login com Discord foi cancelado.' };
    case 'expirou':
      return { ok: false, text: 'O pedido de login expirou. Tente de novo.' };
    default:
      return { ok: false, text: 'Não deu para falar com o Discord agora. Tente de novo em instantes.' };
  }
}

/** "agora", "há 12 min", "há 3 h", "ontem" ou a data ("5 de dez."). */
export function fmtQuando(at: number, now = Date.now()): string {
  const min = Math.floor((now - at) / 60_000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h`;
  if (h < 48) return 'ontem';
  return new Date(at).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', timeZone: 'America/Sao_Paulo' });
}
