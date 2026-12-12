import { codigoPessoa, lerAvatar, lerPessoa, lerSkin, pessoaDoNick } from '../game/avatar';
import { SKINS, idSkin } from '../game/skins';
import { getLoginInfo, getMinhasSkins, setAvatarCustom, setPhotoBorder } from '../online/auth';
import { avatarHtml, guardarFoto } from '../online/ranked';
import { esc } from './html';

/**
 * Trocar a borda sem sair de onde está (painel do competitivo): uma janelinha com as bordas que a conta já
 * ganhou, cada uma já em volta da foto ou do avatar. É a mesma troca de "Minha conta": em volta da foto do
 * login vinculado a borda é uma moldura; no avatar do site, é uma peça dele. Resolve `true` se trocou.
 */
export function abrirTrocaBorda(nick: string): Promise<boolean> {
  const dlg = document.createElement('dialog');
  if (typeof dlg.showModal !== 'function') {
    location.hash = '#/conta';
    return Promise.resolve(false);
  }
  dlg.className = 'confirmar-modal borda-modal';
  dlg.setAttribute('aria-labelledby', 'borda-modal-tit');
  dlg.innerHTML = `<h2 id="borda-modal-tit">🖼️ Trocar a borda</h2><div data-corpo><p class="muted">Carregando as suas bordas…</p></div>
    <div class="confirmar-acoes"><button type="button" class="btn ghost" data-fechar>Fechar</button></div>`;
  return new Promise((resolve) => {
    let trocou = false;
    const corpo = dlg.querySelector<HTMLElement>('[data-corpo]')!;
    const fim = () => {
      dlg.remove();
      resolve(trocou);
    };
    dlg.addEventListener('close', fim);
    dlg.querySelector('[data-fechar]')!.addEventListener('click', () => dlg.close());
    // Clique fora da caixa fecha.
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) dlg.close();
    });
    document.body.appendChild(dlg);
    dlg.showModal();

    void (async () => {
      const [li, sk] = await Promise.all([getLoginInfo(), getMinhasSkins()]);
      if (!dlg.isConnected) return;
      if (!li.ok || !li.data.avatar) {
        corpo.innerHTML = `<p class="bad">${esc(!li.ok && li.status === 0 ? 'Sem conexão agora.' : 'Não deu para carregar as bordas agora.')}</p>`;
        return;
      }
      let foto = li.data.avatar;
      const tenho = new Set(sk.ok ? sk.data.owned : []);
      const desenhar = () => {
        const figura = lerAvatar(foto.custom);
        const pessoa = lerPessoa(foto.custom);
        const naFoto = !!foto.url && /^https:/.test(foto.url) && !figura && !pessoa;
        const noAvatar = !naFoto && (!!pessoa || (!foto.url && !figura));
        if (!naFoto && !noAvatar) {
          corpo.innerHTML = '<p class="muted">O avatar que você está usando não aceita borda. Monte um avatar (ou use a foto do seu login) em <a href="#/conta">Minha conta</a>.</p>';
          return;
        }
        const pessoaAtual = pessoa ?? pessoaDoNick(nick);
        const skin = lerSkin(foto.custom) ?? { fundo: 0, acessorio: 0, moldura: 0, mascote: 0, borda: 0 };
        const base = (foto.url ?? '').split('#')[0];
        const atual = noAvatar ? skin.borda : (foto.photoBorder ?? 0);
        const desenho = (i: number) => (noAvatar ? codigoPessoa(pessoaAtual, { ...skin, borda: i }) : i ? `${base}#borda=${i}` : base);
        const item = (i: number, nome: string) =>
          `<button type="button" class="conta-borda${i === atual ? ' conta-borda-atual' : ''}" data-borda="${i}" aria-pressed="${i === atual}"><span class="conta-borda-av">${avatarHtml(desenho(i), nick)}</span><small>${esc(nome)}</small></button>`;
        const minhas = SKINS.borda.map((x, i) => ({ x, i })).filter(({ i }) => i > 0 && tenho.has(idSkin('borda', i)));
        corpo.innerHTML = `<div class="conta-bordas">${item(0, 'Sem borda')}${minhas.map(({ x, i }) => item(i, x.nome)).join('')}</div>${
          minhas.length ? '' : '<p class="fine">Você ainda não ganhou nenhuma borda. Elas vêm do competitivo, da sequência de dias e de indicar amigos.</p>'
        }<p class="feedback" role="status" data-msg></p>`;
        corpo.querySelectorAll<HTMLButtonElement>('[data-borda]').forEach((b) =>
          b.addEventListener('click', async () => {
            const i = Number(b.dataset.borda);
            if (i === atual) return;
            corpo.querySelectorAll<HTMLButtonElement>('[data-borda]').forEach((x) => (x.disabled = true));
            const r = noAvatar ? await setAvatarCustom(codigoPessoa(pessoaAtual, { ...skin, borda: i })) : await setPhotoBorder(i);
            if (!dlg.isConnected) return;
            if (!r.ok) {
              desenhar();
              const msg = corpo.querySelector<HTMLElement>('[data-msg]');
              if (msg) msg.innerHTML = `<span class="bad">${esc(r.status === 0 ? 'Sem conexão agora.' : r.error)}</span>`;
              return;
            }
            foto = r.data.avatar;
            guardarFoto(foto.url);
            trocou = true;
            desenhar();
          }),
        );
      };
      desenhar();
    })();
  });
}
