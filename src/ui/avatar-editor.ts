/**
 * Editor do avatar de pessoa (na conta): a prévia grande, um sorteio e as peças por categoria
 * (rosto, cabelo, extras, fundo). Cada opção mostra o próprio boneco com aquela peça.
 * Fica num pedaço à parte do site, junto com o desenho (só baixa quando a conta abre o editor).
 */
import { FUNDOS_AVATAR, PECAS_PESSOA, codigoPessoa, pessoaAleatoria, type PecaPessoa, type Pessoa } from '../game/avatar';
import { NOME_RARIDADE, ORDEM_SKIN, SEM_SKIN, SKINS, TODAS_SKINS, idSkin, textoMeta, textoProgresso, type ItemSkin, type PecaSkin, type ProgressoSkins, type Skin } from '../game/skins';
import { pessoaHtml } from './avatar-pessoa';

/** O que a conta tem de skins (do servidor); null = não deu para saber agora. */
export interface MinhasSkins {
  progress: ProgressoSkins;
  owned: string[];
}
const TITULO_SKIN: Record<PecaSkin, string> = { fundo: 'Fundo especial', acessorio: 'Na cabeça', moldura: 'Moldura', mascote: 'Mascote', borda: 'Borda' };

type Grupo = { peca: PecaPessoa; titulo: string; tipo: 'cor' | 'boneco'; nomes?: string[] };
const CATEGORIAS: { id: string; titulo: string; grupos: Grupo[]; zoom?: boolean }[] = [
  {
    id: 'rosto',
    titulo: 'Rosto',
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
      { peca: 'corCabelo', titulo: 'Cor', tipo: 'cor' },
      { peca: 'cabelo', titulo: 'Estilo', tipo: 'boneco' },
    ],
  },
  {
    id: 'extras',
    titulo: 'Extras',
    grupos: [
      { peca: 'oculos', titulo: 'Óculos', tipo: 'boneco' },
      { peca: 'brincos', titulo: 'Brincos', tipo: 'boneco' },
      { peca: 'marca', titulo: 'Detalhes do rosto', tipo: 'boneco' },
    ],
  },
  { id: 'fundo', titulo: 'Fundo', grupos: [{ peca: 'fundo', titulo: 'Fundo', tipo: 'cor' }] },
];

const corDe = (peca: PecaPessoa, i: number) =>
  peca === 'fundo' ? `linear-gradient(135deg,${FUNDOS_AVATAR[i][0]},${FUNDOS_AVATAR[i][1]})` : `#${PECAS_PESSOA[peca][i]}`;

export interface EditorAvatar {
  codigo(): string;
}
export interface OpcoesEditor {
  /** As skins que o avatar salvo já usa. */
  skin?: Skin | null;
  /** O que a conta tem; sem isso a aba de skins avisa que não carregou. */
  skins?: MinhasSkins | null;
  /** Aba em que o editor abre. */
  aba?: string;
}

/** A aba de skins: cada peça com a raridade; as que faltam ganhar aparecem com cadeado e a meta. */
export function skinsHtml(p: Pessoa, skin: Skin, minhas: MinhasSkins | null | undefined, info: string | null): string {
  if (!minhas) return '<p class="muted">Não deu para carregar as suas skins agora. Feche e abra o editor de novo.</p>';
  const tenho = new Set(minhas.owned);
  const total = TODAS_SKINS.length;
  const meus = TODAS_SKINS.filter((x) => tenho.has(idSkin(x.peca, x.i))).length;
  const grupos = ORDEM_SKIN.map((peca) => {
    const ops = (SKINS[peca] as readonly ItemSkin[])
      .map((it, i) => {
        const id = idSkin(peca, i);
        const livre = i === 0 || tenho.has(id);
        const on = skin[peca] === i;
        const dica = i === 0 ? 'Sem' : `${it.nome} (${NOME_RARIDADE[it.raridade!]})${livre ? '' : `: ${textoMeta(it.meta!)}`}`;
        return `<button type="button" class="av-ed-op av-ed-boneco av-ed-skin${it.raridade ? ` av-ed-${it.raridade}` : ''}${on ? ' on' : ''}${livre ? '' : ' av-ed-trancada'}" data-skin="${peca}" data-i="${i}" aria-pressed="${on}" aria-label="${dica}" title="${dica}">${pessoaHtml(p, 'av-ed-mini-skin', false, { ...SEM_SKIN, [peca]: i })}${livre ? '' : '<i class="av-ed-cadeado" aria-hidden="true">🔒</i>'}${i === 0 ? '<i class="av-ed-sem" aria-hidden="true">∅</i>' : ''}</button>`;
      })
      .join('');
    return `<p class="conta-avatar-rot">${TITULO_SKIN[peca]}</p><div class="av-ed-grade" role="group" aria-label="${TITULO_SKIN[peca]}">${ops}</div>`;
  }).join('');
  let aviso = '';
  if (info) {
    const [peca, i] = info.split(':') as [PecaSkin, string];
    const it = (SKINS[peca] as readonly ItemSkin[])[Number(i)];
    if (it?.meta) aviso = `<p class="av-ed-meta av-ed-${it.raridade}" role="status">🔒 <b>${it.nome}</b> · ${NOME_RARIDADE[it.raridade!]}<br>${textoMeta(it.meta)} <span class="muted">(${textoProgresso(it.meta, minhas.progress)})</span></p>`;
  }
  return `<p class="av-ed-conta">Você tem <b>${meus}</b> de ${total} skins. As outras você ganha jogando: toque numa trancada para ver como.</p>${aviso}${grupos}`;
}

/** Monta o editor em `box`, começando por `inicial` (ou uma pessoa sorteada). */
export function montarEditorAvatar(box: HTMLElement, inicial?: Pessoa | null, o: OpcoesEditor = {}): EditorAvatar {
  let p: Pessoa = inicial ?? pessoaAleatoria();
  let skin: Skin = { ...SEM_SKIN, ...(o.skin ?? {}) };
  let cat = o.aba ?? CATEGORIAS[0].id;
  /** A skin trancada que a pessoa tocou ("peca:i"), para mostrar a meta. */
  let info: string | null = null;
  const tenho = new Set(o.skins?.owned ?? []);

  const opcoes = (g: Grupo, zoom: boolean) =>
    PECAS_PESSOA[g.peca]
      .map((_, i) => {
        const on = p[g.peca] === i;
        const rot = `${g.titulo} ${i + 1}${PECAS_PESSOA[g.peca][i] === 'sem' ? ' (nenhum)' : ''}`;
        const dentro =
          g.tipo === 'cor'
            ? ''
            : `${pessoaHtml({ ...p, [g.peca]: i }, `av-ed-mini${zoom ? ' av-ed-zoom' : ''}`, true)}${PECAS_PESSOA[g.peca][i] === 'sem' ? '<i class="av-ed-sem" aria-hidden="true">∅</i>' : ''}`;
        return `<button type="button" class="av-ed-op av-ed-${g.tipo}${on ? ' on' : ''}" data-peca="${g.peca}" data-i="${i}" aria-label="${rot}" aria-pressed="${on}"${
          g.tipo === 'cor' ? ` style="background:${corDe(g.peca, i)}"` : ''
        }>${dentro}</button>`;
      })
      .join('');

  const desenhar = () => {
    const c = CATEGORIAS.find((x) => x.id === cat);
    box.innerHTML = `<div class="av-ed">
      <div class="av-ed-previa">${pessoaHtml(p, 'rk-avatar av-ed-grande', false, skin)}
        <button type="button" class="btn small" data-av-sortear>🎲 Aleatório</button></div>
      <div class="av-ed-lado">
        <div class="av-ed-cats" role="tablist">${CATEGORIAS.map(
          (x) => `<button type="button" role="tab" class="av-ed-cat${x.id === cat ? ' on' : ''}" aria-selected="${x.id === cat}" data-cat="${x.id}">${x.titulo}</button>`,
        ).join('')}<button type="button" role="tab" class="av-ed-cat av-ed-cat-skins${cat === 'skins' ? ' on' : ''}" aria-selected="${cat === 'skins'}" data-cat="skins">✨ Skins</button></div>
        ${
          c
            ? c.grupos.map((g) => `<p class="conta-avatar-rot">${g.titulo}</p><div class="av-ed-grade" role="group" aria-label="${g.titulo}">${opcoes(g, !!c.zoom)}</div>`).join('')
            : skinsHtml(p, skin, o.skins, info)
        }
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
    box.querySelectorAll<HTMLButtonElement>('[data-skin]').forEach((b) =>
      b.addEventListener('click', () => {
        const peca = b.dataset.skin as PecaSkin;
        const i = Number(b.dataset.i);
        if (i > 0 && !tenho.has(idSkin(peca, i))) info = `${peca}:${i}`;
        else {
          info = null;
          skin = { ...skin, [peca]: i };
        }
        desenhar();
        box.querySelector<HTMLElement>(`[data-skin="${peca}"][data-i="${i}"]`)?.focus({ preventScroll: true });
      }),
    );
    box.querySelectorAll<HTMLButtonElement>('[data-peca]').forEach((b) =>
      b.addEventListener('click', () => {
        p = { ...p, [b.dataset.peca as PecaPessoa]: Number(b.dataset.i) };
        desenhar();
        box.querySelector<HTMLElement>(`[data-peca="${b.dataset.peca}"][data-i="${b.dataset.i}"]`)?.focus({ preventScroll: true });
      }),
    );
  };
  desenhar();
  return { codigo: () => codigoPessoa(p, skin) };
}

/**
 * O editor num modal: devolve o código do avatar escolhido em "Usar este avatar", ou null se a pessoa
 * cancelar (botão, Esc ou clique fora da caixa).
 */
export function abrirEditorAvatar(inicial?: Pessoa | null, o: OpcoesEditor = {}): Promise<string | null> {
  const dlg = document.createElement('dialog');
  dlg.className = 'confirmar-modal av-modal';
  dlg.setAttribute('aria-labelledby', 'av-modal-tit');
  dlg.innerHTML = `<div class="av-modal-topo"><h2 id="av-modal-tit">🎨 Monte o seu avatar</h2>
      <button type="button" class="creditos-fechar" data-av-fechar aria-label="Fechar">×</button></div>
    <div data-av-monta></div>
    <div class="confirmar-acoes"><button type="button" class="btn ghost" data-av-cancelar>Cancelar</button>
      <button type="button" class="btn primary" data-av-usar>Usar este avatar</button></div>`;
  document.body.append(dlg);
  const editor = montarEditorAvatar(dlg.querySelector<HTMLElement>('[data-av-monta]')!, inicial, o);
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
