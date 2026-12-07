/**
 * Confirmação no visual do site (um <dialog> próprio), no lugar do `confirm()` do navegador.
 * Resolve `true` em "Confirmar"; `false` em "Cancelar", Esc ou clique fora da caixa.
 */
export interface ConfirmarOpts {
  /** Título curto em negrito acima do texto. */
  titulo?: string;
  /** Texto do botão que confirma (padrão "Confirmar"). */
  ok?: string;
  /** Texto do botão que cancela (padrão "Cancelar"). */
  cancelar?: string;
  /** Ação destrutiva: botão de confirmar em vermelho. */
  perigo?: boolean;
}

export function confirmar(mensagem: string, opts: ConfirmarOpts = {}): Promise<boolean> {
  const dlg = document.createElement('dialog');
  if (typeof dlg.showModal !== 'function') return Promise.resolve(window.confirm(mensagem));

  dlg.className = 'confirmar-modal';
  dlg.setAttribute('aria-labelledby', 'confirmar-msg');
  if (opts.titulo) {
    const h = document.createElement('h2');
    h.textContent = opts.titulo;
    dlg.append(h);
  }
  const p = document.createElement('p');
  p.id = 'confirmar-msg';
  p.textContent = mensagem;
  const acoes = document.createElement('div');
  acoes.className = 'confirmar-acoes';
  const nao = document.createElement('button');
  nao.type = 'button';
  nao.className = 'btn ghost';
  nao.textContent = opts.cancelar ?? 'Cancelar';
  const sim = document.createElement('button');
  sim.type = 'button';
  sim.className = opts.perigo ? 'btn danger' : 'btn primary';
  sim.textContent = opts.ok ?? 'Confirmar';
  acoes.append(nao, sim);
  dlg.append(p, acoes);
  document.body.append(dlg);

  return new Promise<boolean>((resolve) => {
    let resposta = false;
    const fechar = (v: boolean) => {
      resposta = v;
      dlg.close();
    };
    nao.addEventListener('click', () => fechar(false));
    sim.addEventListener('click', () => fechar(true));
    // Clique no fundo escurecido (fora da caixa) cancela; Esc dispara `close` com a resposta padrão (false).
    dlg.addEventListener('click', (e) => {
      if (e.target !== dlg) return;
      const r = dlg.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) fechar(false);
    });
    dlg.addEventListener('close', () => {
      dlg.remove();
      resolve(resposta);
    });
    dlg.showModal();
    // Foco no botão seguro: Enter por engano não apaga nada.
    nao.focus();
  });
}
