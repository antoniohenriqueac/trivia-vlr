import { canalInvalidoMsg, kickLigada, limparCanal, type Plataforma } from '../online/chat-fonte';
import { esc } from './html';

/**
 * Twitch ou Kick: a marca de cada uma, o campo "onde é a sua live" das telas de criar
 * (subathon, x1 contra o chat, Mapas no chat) e o passo a passo para colocar no OBS.
 */

const NOME: Record<Plataforma, string> = { twitch: 'Twitch', kick: 'Kick' };
const SITE: Record<Plataforma, string> = { twitch: 'twitch.tv/', kick: 'kick.com/' };
const MARCA: Record<Plataforma, string> = {
  twitch:
    'M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0L1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143l-3.428 3.429h-3.429l-3 3v-3H6.857V1.714h13.714Z',
  kick: 'M1.333 0h8v5.333H12V2.667h2.667V0h8v8H20v2.667h-2.667v2.666H20V16h2.667v8h-8v-2.667H12v-2.666H9.333V24h-8Z',
};

/** A marca da plataforma, na cor dela. */
export const logoPlataforma = (p: Plataforma, cls = '') =>
  `<svg class="plat-logo plat-logo-${p}${cls ? ` ${cls}` : ''}" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="${MARCA[p]}"/></svg>`;

/** "[marca] twitch.tv/canal" para os painéis. */
export const canalHtml = (rotulo: string, p: Plataforma) => `<span class="plat-canal">${logoPlataforma(p)}<b>${esc(rotulo)}</b></span>`;

const CHAVE = 'triviavlr:plataforma';
function lembrada(): Plataforma {
  try {
    return localStorage.getItem(CHAVE) === 'kick' ? 'kick' : 'twitch';
  } catch {
    return 'twitch';
  }
}

/** O bloco "Onde é a sua live?" + o campo do canal. `id` = id do <input> do canal. */
export function campoCanalHtml(id: string, canal = ''): string {
  const kick = canal.startsWith('kick:');
  const p: Plataforma = canal ? (kick ? 'kick' : 'twitch') : lembrada();
  const op = (x: Plataforma) =>
    `<button type="button" class="plat-op${x === p ? ' on' : ''}" role="radio" aria-checked="${x === p}" data-plat-op="${x}">${logoPlataforma(x)}<span>${NOME[x]}</span>${
      x === 'kick' ? '<small data-plat-breve hidden>em breve</small>' : ''
    }</button>`;
  return `<div class="plat" data-plat="${p}">
    <span class="plat-tit" id="${id}-plat">Onde é a sua live?</span>
    <div class="plat-ops" role="radiogroup" aria-labelledby="${id}-plat">${op('twitch')}${op('kick')}</div>
    <label for="${id}" data-plat-rotulo>Canal da ${NOME[p]}</label>
    <div class="plat-campo"><span data-plat-site>${SITE[p]}</span><input id="${id}" type="text" maxlength="60" placeholder="seu_canal" spellcheck="false" autocapitalize="off" autocomplete="off" required value="${esc(kick ? canal.slice(5) : canal)}" /></div>
    <p class="fine plat-dica" data-plat-dica></p>
  </div>`;
}

const DICA: Record<Plataforma, string> = {
  twitch: 'É o nome que aparece no endereço do seu canal. Não precisa de login nem de bot: o chat é lido direto, só leitura.',
  kick: 'É o nome que aparece no endereço do seu canal. Não precisa de login, bot nem moderador: o Trivia VLR lê o chat pela API oficial da Kick.',
};

/** Liga o bloco de `campoCanalHtml`. `canal()` devolve o canal pronto ("canal" ou "kick:canal") ou o texto do erro. */
export function ligarCampoCanal(root: HTMLElement, id: string, aoTrocar?: (p: Plataforma) => void) {
  const box = root.querySelector<HTMLElement>('[data-plat]')!;
  const input = root.querySelector<HTMLInputElement>(`#${id}`)!;
  let p = box.dataset.plat === 'kick' ? 'kick' : ('twitch' as Plataforma);
  const pintar = () => {
    box.dataset.plat = p;
    box.querySelectorAll<HTMLButtonElement>('[data-plat-op]').forEach((b) => {
      const on = b.dataset.platOp === p;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    });
    box.querySelector('[data-plat-rotulo]')!.textContent = `Canal da ${NOME[p]}`;
    box.querySelector('[data-plat-site]')!.textContent = SITE[p];
    box.querySelector('[data-plat-dica]')!.textContent = DICA[p];
  };
  const trocar = (x: Plataforma) => {
    if (x === p) return;
    p = x;
    try {
      localStorage.setItem(CHAVE, p);
    } catch {
      /* sem armazenamento */
    }
    pintar();
    aoTrocar?.(p);
  };
  box.querySelectorAll<HTMLButtonElement>('[data-plat-op]').forEach((b) => b.addEventListener('click', () => !b.disabled && trocar(b.dataset.platOp as Plataforma)));
  // Colou o link inteiro: a plataforma se acerta sozinha.
  input.addEventListener('input', () => {
    const v = input.value.toLowerCase();
    if (v.includes('kick.com/') && !box.querySelector<HTMLButtonElement>('[data-plat-op="kick"]')!.disabled) trocar('kick');
    else if (v.includes('twitch.tv/')) trocar('twitch');
  });
  pintar();
  // Servidor sem a Kick ligada: a opção fica "em breve".
  void kickLigada().then((ok) => {
    if (ok || !box.isConnected) return;
    const b = box.querySelector<HTMLButtonElement>('[data-plat-op="kick"]')!;
    b.disabled = true;
    b.querySelector<HTMLElement>('[data-plat-breve]')!.hidden = false;
    if (p === 'kick') {
      p = 'twitch';
      pintar();
      aoTrocar?.(p);
    }
  });
  return {
    plataforma: () => p,
    canal: (): { ok: true; canal: string } | { ok: false; erro: string } => {
      const c = limparCanal(input.value, p);
      return c ? { ok: true, canal: c } : { ok: false, erro: canalInvalidoMsg(p) };
    },
  };
}

export interface Passo {
  tit: string;
  /** HTML pronto (texto nosso, sem nada vindo do usuário). */
  txt: string;
}

/** Passo a passo numerado e ilustrado com as marcas, para quem nunca mexeu com overlay. */
export const guiaHtml = (passos: Passo[], aviso = '') => `<div class="guia">
  <p class="guia-plats">${logoPlataforma('twitch')}<span>Twitch</span>${logoPlataforma('kick')}<span>Kick</span><small>funciona igual nas duas</small></p>
  <ol class="guia-passos">${passos.map((x, i) => `<li><span class="guia-n" aria-hidden="true">${i + 1}</span><div><b>${x.tit}</b><p>${x.txt}</p></div></li>`).join('')}</ol>
  ${aviso ? `<p class="fine">${aviso}</p>` : ''}
</div>`;

/** Os passos que são iguais em todo modo com overlay. */
export const PASSO_OBS: Passo = {
  tit: 'Coloque o overlay no OBS',
  txt: 'No OBS (ou Streamlabs): <b>Fontes → + → Navegador</b>. Cole o <b>link do overlay</b>, largura <b>1920</b> e altura <b>1080</b>. Marque <b>“Atualizar navegador quando a cena se tornar ativa”</b> e <b>desmarque</b> “Desligar fonte quando não estiver visível”.',
};
export const PASSO_CANAL: Passo = {
  tit: 'Diga onde é a sua live',
  txt: 'Escolha <b>Twitch</b> ou <b>Kick</b> e escreva o nome do canal (o que vem depois de <code>twitch.tv/</code> ou <code>kick.com/</code>). Não precisa de login, bot nem dar moderador para ninguém: o chat é só lido.',
};
export const AVISO_CHAVE = '⚠️ O link do overlay tem a chave da sua sala: não mostre na live. Vazou? Gere uma chave nova no painel.';
