import { ACCOUNT_EVENT, RESULT_EVENT, api, getAccount, onlineEnabled } from '../online/api';
import { dateKeyInSaoPaulo } from '../game/daily';
import { fogoDe, type Sequencia } from '../game/streak';
import { BORDAS_DE_FOGO } from '../game/skins';
import { codigoPixel } from '../game/avatar-pixel';
import { avatarHtml, fotoGuardada, meuBoneco } from '../online/ranked';

/**
 * O foguinho do topo: quantos dias seguidos a conta terminou pelo menos um jogo diário. Aceso se já
 * jogou hoje; apagado (cinza) se ainda falta jogar hoje para não perder. O servidor é quem conta;
 * aqui fica só uma cópia para o topo aparecer na hora.
 */

const CHAVE = 'triviavlr:fogo';

function guardado(): Sequencia | null {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE) ?? 'null') as (Sequencia & { playerId: string }) | null;
    return v && v.playerId === getAccount()?.playerId ? v : null;
  } catch {
    return null;
  }
}

export function fogoHtml(n: number): string {
  return `<span class="me-fogo-ico" aria-hidden="true">🔥</span>${n}`;
}

const dias = (n: number) => `${n} dia${n === 1 ? '' : 's'}`;

/** A próxima borda de fogo (o recorde é que libera) e quantos dias faltam; null = já tem todas. */
export function proximaBordaDeFogo(recorde: number): { i: number; nome: string; dias: number; faltam: number } | null {
  const b = BORDAS_DE_FOGO.find((x) => x.dias > recorde);
  return b ? { ...b, faltam: b.dias - recorde } : null;
}

/** O prêmio da sequência: o avatar da pessoa com a próxima borda de fogo. */
function premioHtml(s: Sequencia | null): string {
  const acc = getAccount();
  if (!acc) return '';
  const prox = proximaBordaDeFogo(s?.best ?? 0);
  const mostra = prox ?? BORDAS_DE_FOGO[BORDAS_DE_FOGO.length - 1];
  // Quem usa foto vê a própria foto com a borda; quem não usa, o seu bonequinho.
  const guardada = fotoGuardada();
  const foto = guardada?.startsWith('https://') ? guardada.split('#')[0] : null;
  const boneco = meuBoneco(acc.nickname);
  const com = (borda: number, cls: string) => avatarHtml(foto ? `${foto}#borda=${borda}` : codigoPixel({ ...boneco, borda }), acc.nickname, cls);
  const av = com(mostra.i, 'fogo-premio-av');
  const txt = prox
    ? `<span>Próxima borda</span><b>${prox.nome}</b><small>aos ${dias(prox.dias)} seguidos · falta${prox.faltam === 1 ? '' : 'm'} ${prox.faltam}</small>`
    : `<span>Bordas de fogo</span><b>Você tem todas</b><small>até a ${mostra.nome}</small>`;
  return `<div class="fogo-premio"><span class="fogo-premio-foto">${av}</span><span class="fogo-premio-txt">${txt}</span></div>
    <ul class="fogo-trilha" aria-label="As bordas de fogo">${BORDAS_DE_FOGO.map((b) => `<li class="${(s?.best ?? 0) >= b.dias ? 'ok' : ''}"><span class="fogo-trilha-foto">${com(b.i, 'fogo-trilha-av')}</span><b>${b.nome}</b><i>${dias(b.dias)}</i></li>`).join('')}</ul>`;
}

/** O texto da caixinha que abre ao clicar no foguinho. */
export function fogoPopHtml(s: Sequencia | null, hoje: string): string {
  const f = fogoDe(s, hoje);
  const titulo = f.n ? `🔥 ${dias(f.n)} seguido${f.n === 1 ? '' : 's'}` : '🔥 Comece a sua sequência';
  const estado = f.aceso
    ? '<p>Hoje já está garantido. Volte amanhã para aumentar.</p>'
    : f.n
      ? '<p class="fogo-alerta">Jogue um diário hoje para não perder a sequência.</p>'
      : '<p>Termine um jogo diário hoje e volte amanhã: cada dia seguido aumenta o foguinho.</p>';
  const recorde = s && s.best > 0 ? `<p>Seu recorde: <b>${dias(s.best)}</b>.</p>` : '';
  return `<h3>${titulo}</h3>${estado}${recorde}<p>Vale qualquer jogo diário: Trivia, Jogador do dia, Top 5, Mapas, Maior ou menor, Linha do tempo, Conexões, Trajetória ou Flash.</p>${premioHtml(s)}${f.aceso ? '' : '<a class="btn primary small" href="#/" data-fogo-jogar>Ver os jogos de hoje</a>'}`;
}

export function iniciarFogo() {
  const botao = document.querySelector<HTMLButtonElement>('.me-fogo');
  if (!botao || !onlineEnabled()) return;
  const pop = document.createElement('div');
  pop.className = 'fogo-pop';
  pop.id = 'fogo-pop';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Sequência de dias');
  pop.hidden = true;
  document.body.append(pop);
  botao.setAttribute('aria-controls', pop.id);
  botao.setAttribute('aria-expanded', 'false');

  let nAntes: number | null = null;
  const desenhar = () => {
    const tem = !!getAccount();
    botao.hidden = !tem;
    if (!tem) return fechar();
    const hoje = dateKeyInSaoPaulo();
    const f = fogoDe(guardado(), hoje);
    botao.innerHTML = fogoHtml(f.n);
    botao.classList.toggle('apagado', !f.aceso);
    const rot = f.aceso ? `Sequência de ${dias(f.n)}: hoje já está garantido` : f.n ? `Sequência de ${dias(f.n)}: jogue hoje para não perder` : 'Sem sequência: jogue um diário hoje para começar';
    botao.setAttribute('aria-label', rot);
    botao.title = rot;
    // Subiu enquanto a pessoa estava no site: um pulinho.
    if (nAntes !== null && f.n > nAntes) {
      botao.classList.remove('subiu');
      void botao.offsetWidth;
      botao.classList.add('subiu');
    }
    nAntes = f.n;
    if (!pop.hidden) pop.innerHTML = fogoPopHtml(guardado(), hoje);
  };

  let buscando = false;
  async function buscar() {
    const acc = getAccount();
    if (!acc || buscando) return;
    buscando = true;
    const r = await api<Sequencia>('/api/me/streak');
    buscando = false;
    if (!r.ok || getAccount()?.playerId !== acc.playerId) return;
    try {
      localStorage.setItem(CHAVE, JSON.stringify({ ...r.data, playerId: acc.playerId }));
    } catch {
      /* sem armazenamento */
    }
    desenhar();
  }

  function fechar() {
    pop.hidden = true;
    botao!.setAttribute('aria-expanded', 'false');
  }
  botao.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!pop.hidden) return fechar();
    pop.innerHTML = fogoPopHtml(guardado(), dateKeyInSaoPaulo());
    pop.hidden = false;
    botao.setAttribute('aria-expanded', 'true');
    const r = botao.getBoundingClientRect();
    pop.style.top = `${Math.round(r.bottom + 8)}px`;
    pop.style.left = `${Math.round(Math.max(12, Math.min(r.right - pop.offsetWidth, window.innerWidth - pop.offsetWidth - 12)))}px`;
  });
  document.addEventListener('click', (e) => {
    if (pop.hidden) return;
    const t = e.target as HTMLElement;
    if (!pop.contains(t) || t.closest('[data-fogo-jogar]')) fechar();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !pop.hidden) {
      fechar();
      botao.focus();
    }
  });
  window.addEventListener('hashchange', fechar);
  window.addEventListener(ACCOUNT_EVENT, () => {
    nAntes = null;
    desenhar();
    void buscar();
  });
  window.addEventListener(RESULT_EVENT, () => void buscar());
  // A aba ficou aberta de um dia para o outro: o foguinho apaga sozinho ao voltar.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') desenhar();
  });
  desenhar();
  void buscar();
}
