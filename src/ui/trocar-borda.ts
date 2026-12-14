import { codigoPixel, lerPixel } from '../game/avatar-pixel';
import { codigoPessoa, lerAvatar, lerPessoa, lerSkin, pessoaDoNick } from '../game/avatar';
import { SKINS, idSkin } from '../game/skins';
import { getLoginInfo, getMinhasSkins, setAvatarCustom, setPhotoBorder } from '../online/auth';
import { avatarHtml, guardarFoto } from '../online/ranked';
import { esc } from './html';

/**
 * Trocar a borda sem sair de onde está (painel do competitivo): uma janela com a prévia grande de um lado
 * e, do outro, as bordas que a conta já ganhou, cada uma já em volta da foto ou do avatar. Clicar numa borda
 * só a experimenta na prévia; "Salvar" grava e fecha. É a mesma troca de "Minha conta": em volta da foto do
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
    <div class="confirmar-acoes"><button type="button" class="btn ghost" data-fechar>Cancelar</button><button type="button" class="btn primary" data-salvar disabled>Salvar borda</button></div>`;
  return new Promise((resolve) => {
    let trocou = false;
    const corpo = dlg.querySelector<HTMLElement>('[data-corpo]')!;
    const salvar = dlg.querySelector<HTMLButtonElement>('[data-salvar]')!;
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
      const foto = li.data.avatar;
      const tenho = new Set(sk.ok ? sk.data.owned : []);
      const figura = lerAvatar(foto.custom);
      const pessoa = lerPessoa(foto.custom);
      // Avatar em pixel art: a borda é o final "~<borda>" do código dele.
      const px = lerPixel(foto.custom);
      const naFoto = !!foto.url && /^https:/.test(foto.url) && !figura && !pessoa && !px;
      const noAvatar = !naFoto && (!!pessoa || !!px || (!foto.url && !figura));
      if (!naFoto && !noAvatar) {
        corpo.innerHTML = '<p class="muted">O avatar que você está usando não aceita borda. Monte um avatar (ou use a foto do seu login) em <a href="#/conta">Minha conta</a>.</p>';
        return;
      }
      const pessoaAtual = pessoa ?? pessoaDoNick(nick);
      const skin = lerSkin(foto.custom) ?? { fundo: 0, acessorio: 0, moldura: 0, mascote: 0, borda: 0 };
      const base = (foto.url ?? '').split('#')[0];
      const atual = px ? (px.borda ?? 0) : noAvatar ? skin.borda : (foto.photoBorder ?? 0);
      const desenho = (i: number) =>
        px ? codigoPixel({ ...px, borda: i }) : noAvatar ? codigoPessoa(pessoaAtual, { ...skin, borda: i }) : i ? `${base}#borda=${i}` : base;
      const nomeDe = (i: number) => (i ? (SKINS.borda[i]?.nome ?? 'Borda') : 'Sem borda');
      const minhas = SKINS.borda.map((x, i) => ({ x, i })).filter(({ i }) => i > 0 && tenho.has(idSkin('borda', i)));
      let escolhida = atual;

      const item = (i: number) =>
        `<button type="button" class="conta-borda" data-borda="${i}" aria-pressed="${i === escolhida}"><span class="conta-borda-av">${avatarHtml(desenho(i), nick)}</span><small>${esc(nomeDe(i))}</small></button>`;
      corpo.innerHTML = `<div class="borda-cx">
          <div class="borda-previa"><div class="borda-previa-av" data-previa></div><b data-previa-nome></b><small class="muted" data-previa-st></small></div>
          <div class="conta-bordas" role="group" aria-label="Suas bordas">${item(0)}${minhas.map(({ i }) => item(i)).join('')}</div>
        </div>${
          minhas.length ? '' : '<p class="fine">Você ainda não ganhou nenhuma borda. Elas vêm do competitivo, da sequência de dias e de indicar amigos.</p>'
        }<p class="feedback" role="status" data-msg></p>`;
      const msg = corpo.querySelector<HTMLElement>('[data-msg]')!;
      // Só os botões: o desenho de um avatar com borda também leva `data-borda`.
      const botoes = [...corpo.querySelectorAll<HTMLButtonElement>('button[data-borda]')];

      /** Só a prévia e a marca da escolhida mudam: a grade não é redesenhada (não pisca nem perde a rolagem). */
      const mostrar = () => {
        corpo.querySelector<HTMLElement>('[data-previa]')!.innerHTML = avatarHtml(desenho(escolhida), nick, 'borda-previa-foto');
        corpo.querySelector<HTMLElement>('[data-previa-nome]')!.textContent = nomeDe(escolhida);
        corpo.querySelector<HTMLElement>('[data-previa-st]')!.textContent = escolhida === atual ? 'É a que você usa agora' : 'Prévia: ainda não salva';
        for (const b of botoes) {
          const on = Number(b.dataset.borda) === escolhida;
          b.classList.toggle('conta-borda-atual', on);
          b.setAttribute('aria-pressed', String(on));
        }
        salvar.disabled = escolhida === atual;
      };
      for (const b of botoes)
        b.addEventListener('click', () => {
          escolhida = Number(b.dataset.borda);
          msg.textContent = '';
          mostrar();
        });
      mostrar();
      botoes.find((b) => Number(b.dataset.borda) === atual)?.scrollIntoView({ block: 'nearest' });

      salvar.addEventListener('click', async () => {
        if (escolhida === atual) return;
        salvar.disabled = true;
        salvar.textContent = 'Salvando…';
        const r = noAvatar ? await setAvatarCustom(desenho(escolhida)) : await setPhotoBorder(escolhida);
        if (!dlg.isConnected) return;
        salvar.textContent = 'Salvar borda';
        if (!r.ok) {
          salvar.disabled = false;
          msg.innerHTML = `<span class="bad">${esc(r.status === 0 ? 'Sem conexão agora.' : r.error)}</span>`;
          return;
        }
        guardarFoto(r.data.avatar.url);
        trocou = true;
        dlg.close();
      });
    })();
  });
}
