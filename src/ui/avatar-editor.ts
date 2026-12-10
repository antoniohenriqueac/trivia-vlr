/**
 * Editor do avatar de pessoa (na conta): a prévia grande, um sorteio e as peças por categoria
 * (rosto, cabelo, barba, óculos, roupa, fundo). Cada opção mostra o próprio boneco com aquela peça.
 * Fica num pedaço à parte do site, junto com o desenho (só baixa quando a conta abre o editor).
 */
import { FUNDOS_AVATAR, PECAS_PESSOA, codigoPessoa, pessoaAleatoria, type PecaPessoa, type Pessoa } from '../game/avatar';
import { pessoaHtml } from './avatar-pessoa';

type Grupo = { peca: PecaPessoa; titulo: string; tipo: 'cor' | 'boneco'; nomes?: string[] };
const CATEGORIAS: { id: string; titulo: string; grupos: Grupo[]; zoom?: boolean }[] = [
  {
    id: 'rosto',
    titulo: 'Rosto',
    zoom: true,
    grupos: [
      { peca: 'pele', titulo: 'Pele', tipo: 'cor' },
      { peca: 'olhos', titulo: 'Olhos', tipo: 'boneco' },
      { peca: 'sobrancelhas', titulo: 'Sobrancelhas', tipo: 'boneco' },
      { peca: 'boca', titulo: 'Boca', tipo: 'boneco' },
    ],
  },
  {
    id: 'cabelo',
    titulo: 'Cabelo',
    grupos: [
      { peca: 'cabelo', titulo: 'Estilo', tipo: 'boneco' },
      { peca: 'corCabelo', titulo: 'Cor (também da barba)', tipo: 'cor' },
    ],
  },
  { id: 'barba', titulo: 'Barba', zoom: true, grupos: [{ peca: 'barba', titulo: 'Barba e bigode', tipo: 'boneco' }] },
  { id: 'oculos', titulo: 'Óculos', zoom: true, grupos: [{ peca: 'oculos', titulo: 'Óculos', tipo: 'boneco' }] },
  {
    id: 'roupa',
    titulo: 'Roupa',
    grupos: [
      { peca: 'roupa', titulo: 'Estilo', tipo: 'boneco' },
      { peca: 'corRoupa', titulo: 'Cor (também do chapéu)', tipo: 'cor' },
      { peca: 'estampa', titulo: 'Estampa (na camiseta com estampa)', tipo: 'boneco' },
    ],
  },
  { id: 'fundo', titulo: 'Fundo', grupos: [{ peca: 'fundo', titulo: 'Fundo', tipo: 'cor' }] },
];

const ROUPA_ESTAMPA = PECAS_PESSOA.roupa.indexOf('graphicShirt');
const corDe = (peca: PecaPessoa, i: number) =>
  peca === 'fundo' ? `linear-gradient(135deg,${FUNDOS_AVATAR[i][0]},${FUNDOS_AVATAR[i][1]})` : `#${PECAS_PESSOA[peca][i]}`;

export interface EditorAvatar {
  codigo(): string;
}

/** Monta o editor em `box`, começando por `inicial` (ou uma pessoa sorteada). */
export function montarEditorAvatar(box: HTMLElement, inicial?: Pessoa | null): EditorAvatar {
  let p: Pessoa = inicial ?? pessoaAleatoria();
  let cat = CATEGORIAS[0].id;

  const opcoes = (g: Grupo, zoom: boolean) =>
    PECAS_PESSOA[g.peca]
      .map((_, i) => {
        const on = p[g.peca] === i;
        const rot = `${g.titulo} ${i + 1}${PECAS_PESSOA[g.peca][i] === 'sem' ? ' (nenhum)' : ''}`;
        const dentro =
          g.tipo === 'cor'
            ? ''
            : `${pessoaHtml({ ...p, ...(g.peca === 'estampa' ? { roupa: ROUPA_ESTAMPA } : {}), [g.peca]: i }, `av-ed-mini${zoom ? ' av-ed-zoom' : ''}`, true)}${PECAS_PESSOA[g.peca][i] === 'sem' ? '<i class="av-ed-sem" aria-hidden="true">∅</i>' : ''}`;
        return `<button type="button" class="av-ed-op av-ed-${g.tipo}${on ? ' on' : ''}" data-peca="${g.peca}" data-i="${i}" aria-label="${rot}" aria-pressed="${on}"${
          g.tipo === 'cor' ? ` style="background:${corDe(g.peca, i)}"` : ''
        }>${dentro}</button>`;
      })
      .join('');

  const desenhar = () => {
    const c = CATEGORIAS.find((x) => x.id === cat)!;
    box.innerHTML = `<div class="av-ed">
      <div class="av-ed-previa">${pessoaHtml(p, 'rk-avatar av-ed-grande')}
        <button type="button" class="btn small" data-av-sortear>🎲 Aleatório</button></div>
      <div class="av-ed-lado">
        <div class="av-ed-cats" role="tablist">${CATEGORIAS.map(
          (x) => `<button type="button" role="tab" class="av-ed-cat${x.id === cat ? ' on' : ''}" aria-selected="${x.id === cat}" data-cat="${x.id}">${x.titulo}</button>`,
        ).join('')}</div>
        ${c.grupos
          .map((g) => `<p class="conta-avatar-rot">${g.titulo}</p><div class="av-ed-grade" role="group" aria-label="${g.titulo}">${opcoes(g, !!c.zoom)}</div>`)
          .join('')}
      </div>
    </div>`;
    box.querySelector('[data-av-sortear]')!.addEventListener('click', () => {
      p = { ...pessoaAleatoria(), fundo: p.fundo };
      desenhar();
    });
    box.querySelectorAll<HTMLButtonElement>('[data-cat]').forEach((b) =>
      b.addEventListener('click', () => {
        cat = b.dataset.cat!;
        desenhar();
      }),
    );
    box.querySelectorAll<HTMLButtonElement>('[data-peca]').forEach((b) =>
      b.addEventListener('click', () => {
        p = { ...p, [b.dataset.peca as PecaPessoa]: Number(b.dataset.i) };
        // A camiseta com estampa: escolher a estampa já veste ela.
        if (b.dataset.peca === 'estampa') p.roupa = ROUPA_ESTAMPA;
        desenhar();
        box.querySelector<HTMLElement>(`[data-peca="${b.dataset.peca}"][data-i="${b.dataset.i}"]`)?.focus({ preventScroll: true });
      }),
    );
  };
  desenhar();
  return { codigo: () => codigoPessoa(p) };
}

/**
 * O editor num modal: devolve o código do avatar escolhido em "Usar este avatar", ou null se a pessoa
 * cancelar (botão, Esc ou clique fora da caixa).
 */
export function abrirEditorAvatar(inicial?: Pessoa | null): Promise<string | null> {
  const dlg = document.createElement('dialog');
  dlg.className = 'confirmar-modal av-modal';
  dlg.setAttribute('aria-labelledby', 'av-modal-tit');
  dlg.innerHTML = `<div class="av-modal-topo"><h2 id="av-modal-tit">🎨 Monte o seu avatar</h2>
      <button type="button" class="creditos-fechar" data-av-fechar aria-label="Fechar">×</button></div>
    <div data-av-monta></div>
    <div class="confirmar-acoes"><button type="button" class="btn ghost" data-av-cancelar>Cancelar</button>
      <button type="button" class="btn primary" data-av-usar>Usar este avatar</button></div>`;
  document.body.append(dlg);
  const editor = montarEditorAvatar(dlg.querySelector<HTMLElement>('[data-av-monta]')!, inicial);
  return new Promise((resolve) => {
    let resposta: string | null = null;
    const fechar = (v: string | null) => {
      resposta = v;
      dlg.close();
    };
    dlg.querySelector('[data-av-cancelar]')!.addEventListener('click', () => fechar(null));
    dlg.querySelector('[data-av-fechar]')!.addEventListener('click', () => fechar(null));
    dlg.querySelector('[data-av-usar]')!.addEventListener('click', () => fechar(editor.codigo()));
    dlg.addEventListener('click', (e) => {
      if (e.target !== dlg) return;
      const r = dlg.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) fechar(null);
    });
    dlg.addEventListener('close', () => {
      dlg.remove();
      resolve(resposta);
    });
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', '');
  });
}
