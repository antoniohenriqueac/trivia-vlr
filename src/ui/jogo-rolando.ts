import { roomInfo } from '../online/live';
import { esc } from './html';

/**
 * Botão flutuante "Partida rolando · Voltar": quem sai da página de uma partida ao vivo (competitivo, 1x1, Duo)
 * com ela em andamento vê o botão em qualquer outra página e volta com um clique. Some quando a partida acaba
 * (a sala é consultada de tempos em tempos), quando a pessoa volta para ela ou depois de MAX_MS.
 */

const CHAVE = 'triviavlr:jogo-rolando';
/** Nenhuma partida ao vivo dura isso: passado o prazo, o botão some mesmo sem resposta da sala. */
const MAX_MS = 90 * 60_000;
/** De quanto em quanto tempo a sala é consultada, com o botão na tela. */
const CONSULTA_MS = 15_000;

export interface JogoRolando {
  /** Código da sala ao vivo. */
  code: string;
  /** Endereço da página da partida (#/1x1/<código>, #/duplas/<código>). */
  href: string;
  /** O que aparece no botão ("Competitivo", "1x1", "Duo"). */
  rotulo: string;
  desde: number;
}

const ler = (): JogoRolando | null => {
  try {
    const j = JSON.parse(localStorage.getItem(CHAVE) ?? 'null') as JogoRolando | null;
    return j && typeof j.code === 'string' && typeof j.href === 'string' ? j : null;
  } catch {
    return null;
  }
};

/** A página da partida avisa, a cada estado com a partida rolando. */
export function marcarJogoRolando(j: Omit<JogoRolando, 'desde'>) {
  const atual = ler();
  if (atual?.code === j.code && atual.href === j.href && atual.rotulo === j.rotulo) return;
  try {
    localStorage.setItem(CHAVE, JSON.stringify({ ...j, desde: Date.now() } satisfies JogoRolando));
  } catch {
    /* sem localStorage: fica sem o botão */
  }
}

/** A partida acabou (ou a sala fechou): o botão some. Sem `code`, apaga qualquer uma. */
export function limparJogoRolando(code?: string) {
  const atual = ler();
  if (!atual || (code && atual.code !== code)) return;
  try {
    localStorage.removeItem(CHAVE);
  } catch {
    /* nada */
  }
  desenhar();
}

/** Na página da própria partida o botão não aparece. */
export const naPaginaDoJogo = (j: Pick<JogoRolando, 'href'>, hash: string) => {
  const [h, alvo] = [hash.toLowerCase(), j.href.toLowerCase()];
  return h === alvo || h.startsWith(`${alvo}/`);
};

/** Sala que não existe mais, ou partida que acabou: o botão pode sumir. */
export const partidaAcabou = (phase: string | undefined) => phase === undefined || phase === 'finished';

export function botaoJogoRolandoHtml(j: JogoRolando): string {
  return `<a class="jr-flut" href="${esc(j.href)}" data-jogo-rolando aria-label="Partida rolando: voltar para ${esc(j.rotulo)}">
    <span class="jr-pulso" aria-hidden="true"></span><span class="jr-txt"><small>Partida rolando</small><b>${esc(j.rotulo)}</b></span><span class="jr-voltar">← Voltar</span></a>`;
}

let el: HTMLElement | null = null;
let consultadoEm = 0;
let consultando = false;

function desenhar() {
  if (typeof document === 'undefined') return;
  const j = ler();
  const some = !j || Date.now() - j.desde > MAX_MS || naPaginaDoJogo(j, location.hash);
  if (j && Date.now() - j.desde > MAX_MS) limparJogoRolando(j.code);
  if (some) {
    el?.remove();
    el = null;
    return;
  }
  const html = botaoJogoRolandoHtml(j);
  if (!el) {
    el = document.createElement('div');
    el.className = 'jr-caixa';
    document.body.append(el);
  }
  if (el.dataset.code !== j.code || el.dataset.rotulo !== j.rotulo) {
    el.dataset.code = j.code;
    el.dataset.rotulo = j.rotulo;
    el.innerHTML = html;
  }
  void consultar(j);
}

/** Pergunta à sala se a partida ainda está rolando (no máximo a cada CONSULTA_MS). */
async function consultar(j: JogoRolando) {
  if (consultando || Date.now() - consultadoEm < CONSULTA_MS) return;
  consultando = true;
  consultadoEm = Date.now();
  try {
    const r = await roomInfo(j.code);
    // 404: a sala não existe mais. Outro erro (rede): tenta de novo depois, sem esconder.
    if ((!r.ok && r.status === 404) || (r.ok && partidaAcabou(r.data.phase))) limparJogoRolando(j.code);
  } finally {
    consultando = false;
  }
}

/** Liga o botão: redesenha a cada troca de página e de tempos em tempos (some sozinho quando a partida acaba). */
export function iniciarJogoRolando() {
  desenhar();
  window.addEventListener('hashchange', desenhar);
  window.addEventListener('storage', (e) => {
    if (e.key === CHAVE) desenhar();
  });
  window.setInterval(desenhar, CONSULTA_MS);
}
