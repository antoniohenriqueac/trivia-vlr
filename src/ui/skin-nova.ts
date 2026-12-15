import { ACCOUNT_EVENT, RESULT_EVENT, getAccount, onlineEnabled } from '../online/api';
import { lerAvatar, lerPessoa, pixelDoNick, pixelParaMostrar } from '../game/avatar';
import { codigoPixel, lerPixel } from '../game/avatar-pixel';
import { NOME_RARIDADE, SKINS, TODAS_SKINS, idSkin, type ItemSkin, type PecaSkin, type Raridade } from '../game/skins';
import { getLoginInfo, getMinhasSkins, setAvatarCustom, setPhotoBorder } from '../online/auth';
import { avatarHtml, guardarFoto } from '../online/ranked';
import { esc } from './html';

/**
 * Aviso de skin nova: quando a conta bate a meta de uma skin, aparece um cartão no MEIO da tela (fundo
 * escurecido) com a skin já no avatar, o nome e a raridade, e os botões "Usar agora" e "Depois".
 * O servidor só conta cada skin como "nova" uma vez. Confere ao abrir o site, depois de um resultado
 * diário e ao trocar de página (no máximo a cada 3 min). No meio de uma partida ao vivo, ou com outra
 * janela aberta, o aviso espera.
 */

const ESPERA_MS = 3 * 60_000;
const TENTA_MS = 4_000;
const ORDEM: Raridade[] = ['raro', 'epico', 'lendario'];
const NOME_PECA: Record<PecaSkin, string> = { fundo: 'Fundo', acessorio: 'Acessório', moldura: 'Moldura', mascote: 'Mascote', borda: 'Borda' };

/** O item de um id guardado ("fundo:neon"); null se não existe mais. */
export function itemDaSkin(id: string): ItemSkin | null {
  const [peca, nome] = id.split(':') as [PecaSkin, string];
  return (SKINS[peca] as readonly ItemSkin[] | undefined)?.find((x) => x.id === nome && x.raridade) ?? null;
}

type Achada = { peca: PecaSkin; i: number; item: ItemSkin };
/** As skins dos ids (as que existem), as mais raras primeiro. */
function achar(ids: readonly string[]): Achada[] {
  return ids
    .map((id) => (itemDaSkin(id) ? TODAS_SKINS.find((x) => idSkin(x.peca, x.i) === id) : undefined))
    .filter((x): x is Achada => !!x)
    // Só as bordas aparecem no avatar de hoje (o pixel): fundo, acessório, moldura e mascote eram do avatar antigo.
    .filter((x) => x.peca === 'borda')
    .sort((a, b) => ORDEM.indexOf(b.item.raridade!) - ORDEM.indexOf(a.item.raridade!));
}

/** O cartão do aviso (vazio se nenhuma das skins existe). A mais rara vai em destaque; as outras, na lista. */
export function skinNovaHtml(ids: readonly string[]): string {
  const itens = achar(ids);
  if (!itens.length) return '';
  const { peca, item } = itens[0];
  const outras = itens.slice(1);
  const lista = outras
    .slice(0, 3)
    .map((x) => `<li class="sn-${x.item.raridade}"><b>${esc(x.item.nome)}</b> <small>${NOME_PECA[x.peca]} · ${NOME_RARIDADE[x.item.raridade!]}</small></li>`)
    .join('');
  const resto = outras.length > 3 ? `<li class="sn-mais">e mais ${outras.length - 3}</li>` : '';
  return `<div class="sn-cartao sn-${item.raridade}">
      <button type="button" class="sn-x" data-sn-fechar aria-label="Fechar o aviso">×</button>
      <p class="sn-selo">✨ ${itens.length === 1 ? 'Skin nova liberada!' : `${itens.length} skins novas liberadas!`}</p>
      <div class="sn-av" data-sn-av aria-hidden="true"><span class="sn-av-vazio">✨</span></div>
      <h2 class="sn-nome" id="sn-nome">${esc(item.nome)}</h2>
      <p class="sn-tipo">${NOME_PECA[peca]} · <b>${NOME_RARIDADE[item.raridade!]}</b></p>
      ${outras.length ? `<p class="sn-tambem">Também liberou:</p><ul class="sn-lista">${lista}${resto}</ul>` : ''}
      <p class="feedback" role="status" data-sn-msg></p>
      <div class="sn-acoes">
        <a class="btn primary" href="#/conta/perfil" data-sn-ver data-sn-usar>Ver no meu avatar</a>
        <button type="button" class="btn ghost" data-sn-fechar autofocus>Depois</button>
      </div>
    </div>`;
}

let dlg: HTMLDialogElement | null = null;
let timer: number | undefined;
let naTela: string[] = [];

/** Partida ao vivo (ou sala dela) na tela: o aviso espera a pessoa sair. */
const emPartida = () => /^#\/(1x1|duplas|desafio|convite|streamer-vs-chat)(\/|$)/.test(location.hash);

/** Mostra o aviso (as skins de um aviso que ainda está na tela, ou esperando, se juntam às novas). */
export function avisarSkins(ids: readonly string[]) {
  if (!ids.length || typeof document === 'undefined' || document.body.classList.contains('overlay')) return;
  naTela = [...new Set([...naTela, ...ids])];
  tentar();
}

function tentar() {
  window.clearTimeout(timer);
  if (!naTela.length) return;
  const h = skinNovaHtml(naTela);
  if (!h) {
    naTela = [];
    return;
  }
  if (!dlg && (emPartida() || document.querySelector('dialog[open]'))) {
    timer = window.setTimeout(tentar, TENTA_MS);
    return;
  }
  if (!dlg) {
    const d = document.createElement('dialog');
    if (typeof d.showModal !== 'function') return;
    d.className = 'snc';
    d.setAttribute('aria-labelledby', 'sn-nome');
    d.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t === d || t.closest('[data-sn-fechar], [data-sn-ver]')) d.close();
    });
    d.addEventListener('close', () => {
      naTela = [];
      d.remove();
      if (dlg === d) dlg = null;
    });
    document.body.append(d);
    dlg = d;
    d.innerHTML = h;
    d.showModal();
  } else dlg.innerHTML = h;
  void prepararUso(dlg, achar(naTela)[0]);
}

/**
 * Desenha a skin no avatar da conta e liga o "Usar agora". Onde a skin não cabe (foto do login só aceita
 * borda; avatar de emoji não aceita nada), fica o atalho "Ver no meu avatar".
 */
async function prepararUso(d: HTMLDialogElement, s: Achada) {
  const acc = getAccount();
  if (!acc) return;
  const li = await getLoginInfo();
  if (d !== dlg || !d.isConnected || achar(naTela)[0]?.item !== s.item || !li.ok || !li.data.avatar) return;
  const foto = li.data.avatar;
  const figura = lerAvatar(foto.custom);
  const pessoa = lerPessoa(foto.custom);
  const naFoto = !!foto.url && /^https:/.test(foto.url) && !figura && !pessoa && !lerPixel(foto.custom);
  // Fora a foto, todo avatar aparece como avatar pixel (os antigos, como o sorteado pelo apelido): só a borda cabe nele.
  const noAvatar = !naFoto;
  const av = d.querySelector<HTMLElement>('[data-sn-av]');
  if (s.peca !== 'borda') {
    if (av) av.innerHTML = avatarHtml(foto.url, acc.nickname);
    return;
  }
  const boneco = pixelParaMostrar(foto.custom ?? foto.url, acc.nickname) ?? pixelDoNick(acc.nickname);
  const desenho = noAvatar ? codigoPixel({ ...boneco, borda: s.i }) : `${(foto.url ?? '').split('#')[0]}#borda=${s.i}`;
  if (av) av.innerHTML = avatarHtml(desenho, acc.nickname);
  const ver = d.querySelector<HTMLElement>('[data-sn-usar]');
  if (!ver) return;
  const usar = document.createElement('button');
  usar.type = 'button';
  usar.className = 'btn primary';
  usar.textContent = 'Usar agora';
  ver.replaceWith(usar);
  usar.addEventListener('click', async () => {
    usar.disabled = true;
    const r = noAvatar ? await setAvatarCustom(desenho) : await setPhotoBorder(s.i);
    if (!d.isConnected) return;
    if (!r.ok) {
      usar.disabled = false;
      const msg = d.querySelector<HTMLElement>('[data-sn-msg]');
      if (msg) msg.innerHTML = `<span class="bad">${esc(r.status === 0 ? 'Sem conexão agora.' : r.error)}</span>`;
      return;
    }
    guardarFoto(r.data.avatar.url, r.data.avatar.pixel ?? null);
    d.close();
  });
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
