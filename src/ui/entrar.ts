import { nickForm, wireNickForm } from './ranking';

/**
 * A caixa de "Entrar" numa janela (botão do topo): criar um apelido ou entrar numa conta que já existe.
 * Devolve true se a pessoa entrou; false se fechou (botão, Esc ou clique fora).
 */
export function abrirEntrar(): Promise<boolean> {
  const dlg = document.createElement('dialog');
  dlg.className = 'confirmar-modal entrar-modal';
  dlg.setAttribute('aria-labelledby', 'entrar-modal-tit');
  dlg.innerHTML = `<div class="av-modal-topo"><h2 id="entrar-modal-tit">Entrar no Trivia VLR</h2>
      <button type="button" class="creditos-fechar" data-entrar-fechar aria-label="Fechar">×</button></div>
    <p>Escolha um apelido para jogar e entrar no ranking.</p>
    <div data-entrar-caixa>${nickForm('entrar-topo', 'Entrar')}</div>`;
  document.body.append(dlg);
  return new Promise((resolve) => {
    let entrou = false;
    wireNickForm(dlg.querySelector<HTMLElement>('[data-entrar-caixa]')!, () => {
      entrou = true;
      dlg.close();
    });
    dlg.querySelector('[data-entrar-fechar]')!.addEventListener('click', () => dlg.close());
    // Um link da caixa (Minha conta, chave) leva a outra página: a janela sai da frente.
    dlg.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => dlg.close()));
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) dlg.close();
    });
    dlg.addEventListener('close', () => {
      dlg.remove();
      resolve(entrou);
    });
    dlg.showModal();
    dlg.querySelector<HTMLInputElement>('#entrar-topo')?.focus();
  });
}
