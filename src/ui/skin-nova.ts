import { ACCOUNT_EVENT, RESULT_EVENT, getAccount, onlineEnabled } from '../online/api';
import { getMinhasSkins } from '../online/auth';
import { NOME_RARIDADE, SKINS, type ItemSkin, type PecaSkin, type Raridade } from '../game/skins';
import { esc } from './html';

/**
 * Aviso de skin nova: quando a conta bate a meta de uma skin, aparece um cartão no canto com o nome
 * e a raridade, e um atalho para o editor do avatar. O servidor só conta cada skin como "nova" uma vez.
 * Confere ao abrir o site, depois de um resultado diário e ao trocar de página (no máximo a cada 3 min).
 */

const ESPERA_MS = 3 * 60_000;
const NO_AR_MS = 12_000;
const ORDEM: Raridade[] = ['raro', 'epico', 'lendario'];

/** O item de um id guardado ("fundo:neon"); null se não existe mais. */
export function itemDaSkin(id: string): ItemSkin | null {
  const [peca, nome] = id.split(':') as [PecaSkin, string];
  return (SKINS[peca] as readonly ItemSkin[] | undefined)?.find((x) => x.id === nome && x.raridade) ?? null;
}

/** O cartão do aviso (vazio se nenhuma das skins existe). As mais raras vêm primeiro. */
export function skinNovaHtml(ids: readonly string[]): string {
  const itens = ids.map(itemDaSkin).filter((x): x is ItemSkin => !!x).sort((a, b) => ORDEM.indexOf(b.raridade!) - ORDEM.indexOf(a.raridade!));
  if (!itens.length) return '';
  const melhor = itens[0].raridade!;
  const lista = itens
    .slice(0, 4)
    .map((x) => `<li class="sn-${x.raridade}"><b>${esc(x.nome)}</b> <small>${NOME_RARIDADE[x.raridade!]}</small></li>`)
    .join('');
  const resto = itens.length > 4 ? `<li class="sn-mais">e mais ${itens.length - 4}</li>` : '';
  return `<div class="sn-cartao sn-${melhor}">
      <button type="button" class="sn-x" data-sn-fechar aria-label="Fechar o aviso">×</button>
      <p class="sn-tit">✨ ${itens.length === 1 ? 'Skin nova liberada!' : `${itens.length} skins novas liberadas!`}</p>
      <ul class="sn-lista">${lista}${resto}</ul>
      <a class="btn primary small" href="#/conta/perfil" data-sn-ver>Ver no meu avatar</a>
    </div>`;
}

let caixa: HTMLElement | null = null;
let timer: number | undefined;

/** Mostra o aviso (as skins de um aviso que ainda está na tela se juntam às novas). */
let naTela: string[] = [];
export function avisarSkins(ids: readonly string[]) {
  if (!ids.length || typeof document === 'undefined' || document.body.classList.contains('overlay')) return;
  naTela = [...new Set([...naTela, ...ids])];
  const h = skinNovaHtml(naTela);
  if (!h) return;
  if (!caixa) {
    caixa = document.createElement('div');
    caixa.className = 'sn';
    caixa.setAttribute('role', 'status');
    caixa.setAttribute('aria-live', 'polite');
    caixa.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-sn-fechar], [data-sn-ver]')) fechar();
    });
    document.body.append(caixa);
  }
  caixa.innerHTML = h;
  caixa.hidden = false;
  window.clearTimeout(timer);
  timer = window.setTimeout(fechar, NO_AR_MS);
}
function fechar() {
  window.clearTimeout(timer);
  naTela = [];
  if (caixa) caixa.hidden = true;
}

let ultima = 0;
let conferindo = false;
/** Pergunta ao servidor se alguma meta foi batida. `ja`: sem esperar o intervalo. */
export async function conferirSkins(ja = false) {
  if (!onlineEnabled() || !getAccount() || conferindo || document.body.classList.contains('overlay')) return;
  if (!ja && Date.now() - ultima < ESPERA_MS) return;
  conferindo = true;
  ultima = Date.now();
  const r = await getMinhasSkins();
  conferindo = false;
  if (r.ok) avisarSkins(r.data.novas);
}

export function iniciarAvisoDeSkins() {
  if (!onlineEnabled() || typeof document === 'undefined') return;
  window.addEventListener(RESULT_EVENT, () => void conferirSkins(true));
  window.addEventListener(ACCOUNT_EVENT, () => void conferirSkins(true));
  // Vitórias de 1x1, liga e amigos não avisam o site: confere ao trocar de página, com intervalo.
  window.addEventListener('hashchange', () => void conferirSkins());
  void conferirSkins(true);
}
