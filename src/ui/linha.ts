import { GAP_DIAS } from '../game/linha';
import { shareLinhaText } from '../game/share';
import type { Store } from '../game/storage';
import { linhaState } from '../online/play';
import { mountOrdenar, type JogoOrdenar, type Top5Options } from './top5';

/**
 * Modo "Linha do tempo": a mesma tela de ordenar do Top 5 (trocar, cores, travas, 3 tentativas),
 * com 5 acontecimentos do VALORANT para pôr do mais antigo ao mais recente. As datas ficam no servidor.
 */
const LINHA: JogoOrdenar = {
  slot: 'linha',
  seed: 'lt',
  base: '#/linha-do-tempo',
  nome: 'Linha do tempo',
  classe: 'lt',
  state: linhaState,
  cabecalho: () => `<h1 class="jd-title">O que veio primeiro?</h1>
        <p class="lead">Coloque os 5 acontecimentos em ordem, do <b>mais antigo</b> (em cima) ao <b>mais recente</b>
          (embaixo). Entre dois deles há sempre pelo menos ${GAP_DIAS} dias.</p>`,
  rodape: () => `Fontes: VALORANT Wiki e valorant-api.com (lançamentos) e VLR.gg (finais). Só entra data que bate em duas
    conferências. <a href="#/como-jogar/linha-do-tempo">Como funciona →</a>`,
  rank: (pos) => `${pos + 1}º`,
  listaAria: 'Sua ordem, do mais antigo ao mais recente',
  respostaAria: 'Ordem certa, com as datas',
  sorteando: 'Sorteando uma linha do tempo…',
  errou: 'Não foi dessa vez — a ordem certa era',
  dica: 'Toque em dois itens para trocá-los de lugar, use as setas ou arraste pelo ⠿. O 1º é o mais antigo.',
  fimDia: { feito: 'Linha do tempo de hoje concluída', proximo: 'Próxima linha do tempo' },
  doDia: 'Linha do tempo do dia',
  share: shareLinhaText,
  ranking: false,
  acerto: 'linha',
};

export function mountLinha(root: HTMLElement, store: Store, opts: Top5Options): () => void {
  return mountOrdenar(root, store, opts, LINHA);
}
