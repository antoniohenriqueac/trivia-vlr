import { DICA_MAX, DICA_MIN, JOGOS_DICA, type TipoDica } from '../game/dicas';
import { api, getAccount, onlineEnabled } from '../online/api';
import { esc } from './html';
import { withAccount } from './live';
import { abrirModal } from './modal';

/**
 * "Enviar uma dica": um modal para o jogador mandar uma ideia de jogo novo ou uma melhoria
 * num jogo que já existe. Precisa de conta; só o dono do site lê (em #/numeros).
 */

export interface Dica {
  id: string;
  nickname: string;
  tipo: TipoDica;
  jogo: string | null;
  texto: string;
  createdAt: number;
  lida: boolean;
}
export const enviarDica = (d: { tipo: TipoDica; jogo: string | null; texto: string }) => api<{ ok: boolean }>('/api/dicas', { method: 'POST', body: d });
export const getDicas = () => api<{ dicas: Dica[] }>('/api/dicas');
export const marcarDicaLida = (id: string, lida: boolean) => api<{ ok: boolean }>(`/api/dicas/${encodeURIComponent(id)}/lida`, { method: 'POST', body: { lida } });

export function dicaFormHtml(): string {
  return `<form class="dc-form" data-dc-form>
      <fieldset class="dc-tipo"><legend>Sobre o quê?</legend>
        <label><input type="radio" name="tipo" value="melhoria" checked /><span>🛠️ Melhorar um jogo</span></label>
        <label><input type="radio" name="tipo" value="jogo-novo" /><span>✨ Ideia de jogo novo</span></label>
        <label><input type="radio" name="tipo" value="foto" /><span>📸 Foto de mapa</span></label></fieldset>
      <div class="dc-foto" data-dc-foto hidden>
        <p>Tem um canto de mapa que só você conhece? Mande a foto: se for aprovada, ela vira um lugar novo no Mapas, com o seu apelido nos créditos.</p>
        <a class="btn primary big" href="#/mapas/enviar" data-dc-ir-foto>📸 Enviar uma foto</a></div>
      <div class="dc-texto" data-dc-texto>
      <label class="dc-jogo" data-dc-jogo>Qual jogo?
        <select name="jogo">${JOGOS_DICA.map((j) => `<option value="${j.id}">${esc(j.nome)}</option>`).join('')}</select></label>
      <textarea name="texto" rows="5" maxlength="${DICA_MAX}" required aria-label="Sua dica" placeholder="ex.: no Mapas, mostrar o nome do callout depois do palpite"></textarea>
      <p class="dc-conta"><span class="dc-fb" role="status" data-dc-fb></span><span data-dc-n>0/${DICA_MAX}</span></p>
      <button class="btn primary big" type="submit" disabled>Enviar dica</button></div></form>`;
}

export function abrirDica() {
  if (!onlineEnabled()) return;
  const m = abrirModal({ classe: 'dc', rotulo: 'Enviar uma dica' });
  if (!m) return;
  const { caixa } = m;
  caixa.innerHTML = `<p class="dc-icone" aria-hidden="true">💡</p><h2>Enviar uma dica</h2>
    <p class="dc-intro">Tem uma ideia de jogo novo, de como melhorar um que já existe, ou uma foto de mapa? Manda pra gente: tudo é lido.</p>
    <div data-dc-corpo></div>`;
  const corpo = caixa.querySelector<HTMLElement>('[data-dc-corpo]')!;
  const formulario = () => {
    corpo.innerHTML = dicaFormHtml();
    const form = corpo.querySelector<HTMLFormElement>('[data-dc-form]')!;
    const texto = form.querySelector<HTMLTextAreaElement>('textarea')!;
    const btn = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    const fb = form.querySelector<HTMLElement>('[data-dc-fb]')!;
    const tipo = () => (form.querySelector<HTMLInputElement>('input[name="tipo"]:checked')?.value === 'jogo-novo' ? 'jogo-novo' : 'melhoria') as TipoDica;
    const atualizar = () => {
      const n = texto.value.trim().length;
      form.querySelector('[data-dc-n]')!.textContent = `${texto.value.length}/${DICA_MAX}`;
      btn.disabled = n < DICA_MIN;
      const foto = form.querySelector<HTMLInputElement>('input[name="tipo"]:checked')?.value === 'foto';
      form.querySelector<HTMLElement>('[data-dc-jogo]')!.hidden = foto || tipo() === 'jogo-novo';
      form.querySelector<HTMLElement>('[data-dc-texto]')!.hidden = foto;
      form.querySelector<HTMLElement>('[data-dc-foto]')!.hidden = !foto;
    };
    form.addEventListener('input', atualizar);
    form.addEventListener('change', atualizar);
    form.querySelector('[data-dc-ir-foto]')!.addEventListener('click', m.fechar);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      btn.disabled = true;
      btn.textContent = 'Enviando…';
      const r = await enviarDica({ tipo: tipo(), jogo: tipo() === 'melhoria' ? form.querySelector<HTMLSelectElement>('select')!.value : null, texto: texto.value });
      if (r.ok) {
        corpo.innerHTML = '<p class="dc-ok">✓ Dica enviada, valeu!</p><p class="dc-intro">Se quiser, pode mandar outra.</p><button type="button" class="btn" data-dc-outra>Enviar outra dica</button>';
        corpo.querySelector('[data-dc-outra]')!.addEventListener('click', formulario);
        return;
      }
      btn.textContent = 'Enviar dica';
      atualizar();
      fb.innerHTML = `<span class="bad">${esc(r.status === 0 ? 'Sem conexão agora.' : r.error.charAt(0).toUpperCase() + r.error.slice(1) + '.')}</span>`;
    });
    texto.focus();
  };
  if (getAccount()) formulario();
  else withAccount(corpo, '<p class="rk-title">Crie um apelido para mandar a sua dica.</p>', 'Criar apelido', formulario);
}
