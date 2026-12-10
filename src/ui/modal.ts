/**
 * Um <dialog> no visual do site, com X de fechar. Fecha no X, no Esc e no clique fora da caixa;
 * ao fechar, sai da página. `aoFechar` roda uma vez. Devolve a caixa (para preencher) e `fechar`.
 */
export function abrirModal(o: { classe?: string; rotulo: string; aoFechar?: () => void }): { caixa: HTMLElement; fechar: () => void } | null {
  const dlg = document.createElement('dialog');
  if (typeof dlg.showModal !== 'function') return null;
  dlg.className = `confirmar-modal site-modal${o.classe ? ` ${o.classe}` : ''}`;
  dlg.setAttribute('aria-label', o.rotulo);
  const x = document.createElement('button');
  x.type = 'button';
  x.className = 'site-modal-x';
  x.setAttribute('aria-label', 'Fechar');
  x.textContent = '×';
  const caixa = document.createElement('div');
  caixa.className = 'site-modal-corpo';
  dlg.append(x, caixa);
  document.body.append(dlg);
  const fechar = () => dlg.close();
  x.addEventListener('click', fechar);
  // Clique no fundo escurecido (o alvo é o próprio <dialog>, fora da caixa).
  dlg.addEventListener('mousedown', (e) => {
    if (e.target !== dlg) return;
    const r = dlg.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) fechar();
  });
  dlg.addEventListener('close', () => {
    dlg.remove();
    o.aoFechar?.();
  });
  dlg.showModal();
  return { caixa, fechar };
}
