import { avatarHtml, emblemaHtml, hrefPerfil, nomeLiga, searchPlayers, type PlayerFound } from '../online/ranked';
import { esc } from './html';

/**
 * Caixa "Procurar jogador": digita o apelido, escolhe na lista e abre o perfil (#/perfil/<apelido>).
 * Enter sem escolher ninguém abre o perfil do apelido digitado (a tela do perfil avisa se ele não existe).
 */

/** Mínimo de letras ou números para procurar (o mesmo do servidor). */
export const BUSCA_MIN = 2;
const ESPERA_MS = 220;

/** Quantas letras e números o texto tem (acento, espaço e pontuação não contam, como no servidor). */
export const letrasDaBusca = (q: string) => q.normalize('NFD').replace(/[^a-zA-Z0-9]/g, '').length;

export function buscaJogadorHtml(id = 'bj'): string {
  return `<form class="bj" role="search" autocomplete="off" data-bj>
      <label class="sr-only" for="${id}-input">Procurar jogador pelo apelido</label>
      <div class="bj-combo">
        <input id="${id}-input" type="search" role="combobox" aria-expanded="false" aria-controls="${id}-list" aria-autocomplete="list"
          placeholder="🔎 Procurar jogador…" maxlength="20" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="search" />
        <ul id="${id}-list" class="jd-list bj-list" role="listbox" aria-label="Jogadores" hidden></ul>
      </div>
      <button class="btn small" type="submit">Ver perfil</button>
    </form>`;
}

export function opcaoHtml(p: PlayerFound, i: number, id = 'bj'): string {
  const liga = p.league === null ? 'Sem liga' : nomeLiga(p.league, p.division);
  return `<li id="${id}-opt-${i}" role="option" aria-selected="false" data-nick="${esc(p.nickname)}">${avatarHtml(p.avatar, p.nickname, 'rk-mini-foto')}<span class="bj-nick">${esc(p.nickname)}</span><span class="bj-liga">${emblemaHtml(p.league, 'bj-brasao', p.division)}${esc(liga)}</span></li>`;
}

/** Liga a caixa que está dentro de `raiz`. Devolve a função que a desliga (para quando a tela sai). */
export function wireBuscaJogador(raiz: ParentNode, id = 'bj'): () => void {
  const form = raiz.querySelector<HTMLFormElement>('[data-bj]');
  const input = form?.querySelector<HTMLInputElement>('input');
  const list = form?.querySelector<HTMLUListElement>('ul');
  if (!form || !input || !list) return () => {};
  let vivo = true;
  let achados: PlayerFound[] = [];
  let ativo = -1;
  let espera: number | undefined;
  /** Só a resposta da última busca pedida entra na lista. */
  let pedido = 0;

  const fechar = () => {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    ativo = -1;
  };
  const abrir = (html: string) => {
    list.innerHTML = html;
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  };
  const marcar = () => {
    list.querySelectorAll('li[role="option"]').forEach((li, i) => li.setAttribute('aria-selected', String(i === ativo)));
    if (ativo >= 0) {
      input.setAttribute('aria-activedescendant', `${id}-opt-${ativo}`);
      list.children[ativo]?.scrollIntoView({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  };
  const ir = (nick: string) => {
    fechar();
    input.value = '';
    achados = [];
    input.blur();
    location.hash = hrefPerfil(nick);
  };

  async function procurar(q: string) {
    const meu = ++pedido;
    const r = await searchPlayers(q);
    if (!vivo || meu !== pedido) return;
    ativo = -1;
    achados = r.ok ? r.data.players : [];
    if (!r.ok) return abrir(`<li class="bj-vazio" role="presentation">${r.status === 0 ? 'Sem conexão com o servidor agora.' : 'Não deu para procurar agora.'}</li>`);
    abrir(achados.length ? achados.map((p, i) => opcaoHtml(p, i, id)).join('') : '<li class="bj-vazio" role="presentation">Nenhum jogador com esse apelido.</li>');
  }

  const aoDigitar = () => {
    window.clearTimeout(espera);
    const q = input.value.trim();
    if (letrasDaBusca(q) < BUSCA_MIN) {
      pedido++;
      achados = [];
      return fechar();
    }
    espera = window.setTimeout(() => void procurar(q), ESPERA_MS);
  };
  const aoTeclar = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!achados.length) return;
      e.preventDefault();
      if (list.hidden) list.hidden = false;
      const d = e.key === 'ArrowDown' ? 1 : -1;
      ativo = ativo === -1 && d === -1 ? achados.length - 1 : (ativo + d + achados.length) % achados.length;
      marcar();
    } else if (e.key === 'Escape' && !list.hidden) {
      e.preventDefault();
      fechar();
    }
  };
  const aoSair = () => window.setTimeout(fechar, 120);
  // mousedown (e não click) para escolher antes de o blur fechar a lista.
  const aoApertar = (e: MouseEvent) => {
    const li = (e.target as HTMLElement).closest<HTMLElement>('li[data-nick]');
    if (!li) return;
    e.preventDefault();
    ir(li.dataset.nick!);
  };
  const aoEnviar = (e: Event) => {
    e.preventDefault();
    window.clearTimeout(espera);
    if (ativo >= 0 && achados[ativo]) return ir(achados[ativo].nickname);
    const q = input.value.trim();
    if (letrasDaBusca(q) < BUSCA_MIN) return input.focus();
    ir(q);
  };

  input.addEventListener('input', aoDigitar);
  input.addEventListener('keydown', aoTeclar);
  input.addEventListener('blur', aoSair);
  list.addEventListener('mousedown', aoApertar);
  form.addEventListener('submit', aoEnviar);
  return () => {
    vivo = false;
    window.clearTimeout(espera);
  };
}
