import { describe, expect, it } from 'vitest';
import { DICA_MAX, lerDica } from '../src/game/dicas';
import { amigosModalHtml } from '../src/ui/amigos-modal';
import { dicaFormHtml } from '../src/ui/dica';
import { renderDicas } from '../src/ui/numeros';

describe('dicas', () => {
  it('lerDica: valida tipo, jogo e tamanho, e limpa o texto', () => {
    expect(lerDica({ tipo: 'melhoria', jogo: 'mapas', texto: '  Mostrar o callout depois.  ' })).toEqual({ tipo: 'melhoria', jogo: 'mapas', texto: 'Mostrar o callout depois.' });
    expect(lerDica({ tipo: 'jogo-novo', jogo: 'mapas', texto: 'Adivinhar o agente.' })).toEqual({ tipo: 'jogo-novo', jogo: null, texto: 'Adivinhar o agente.' });
    for (const ruim of [null, 'oi', { tipo: 'bug', texto: 'x'.repeat(20) }, { tipo: 'melhoria', jogo: 'xadrez', texto: 'x'.repeat(20) }, { tipo: 'jogo-novo', texto: 'curta' }, { tipo: 'jogo-novo', texto: 'x'.repeat(DICA_MAX + 1) }])
      expect(typeof lerDica(ruim)).toBe('string');
  });
  it('o formulário tem os dois tipos, a lista de jogos e o limite de caracteres', () => {
    const h = dicaFormHtml();
    expect(h).toContain('value="melhoria" checked');
    expect(h).toContain('value="jogo-novo"');
    expect(h).toContain('<option value="mapas">Mapas</option>');
    expect(h).toContain(`maxlength="${DICA_MAX}"`);
  });
  it('o formulário oferece mandar foto de mapa, que leva à página de envio', () => {
    const h = dicaFormHtml();
    expect(h).toContain('value="foto"');
    expect(h).toMatch(/<div class="dc-foto" data-dc-foto hidden>[\s\S]*href="#\/mapas\/enviar"/);
  });
  it('lista do dono: conta as novas e escapa o texto', () => {
    const d = { id: 'a1', nickname: 'Ana', tipo: 'melhoria' as const, jogo: 'mapas', texto: '<b>oi</b> tudo', createdAt: Date.now(), lida: false };
    const h = renderDicas([d, { ...d, id: 'a2', tipo: 'jogo-novo', jogo: null, lida: true }]);
    expect(h).toContain('1 nova');
    expect(h).toContain('&lt;b&gt;oi&lt;/b&gt; tudo');
    expect(h).toContain('🛠️ Mapas');
    expect(h).toContain('✨ Jogo novo');
    expect(h).toContain('Marcar como não lida');
    expect(renderDicas([])).toContain('Nenhuma dica ainda');
  });
});

describe('modal de amigos', () => {
  const f = (nickname: string, online = false) => ({ nickname, avatar: null, league: null, division: null, rating: null, online, state: null, lastSeen: null }) as never;
  it('lista todos com X de desfazer (online primeiro) e os pedidos enviados com X de cancelar', () => {
    const h = amigosModalHtml({ friends: [f('Zeca'), f('Bia', true)], incoming: [], outgoing: [f('Novo')] } as never);
    expect(h.indexOf('data-am-remover="Bia" data-am-confirma')).toBeGreaterThan(-1);
    expect(h.indexOf('data-am-remover="Bia"')).toBeLessThan(h.indexOf('data-am-remover="Zeca"'));
    expect(h).toContain('Pedidos enviados');
    expect(h).toMatch(/data-am-remover="Novo" aria-label="Cancelar o pedido a Novo"/);
    expect(h).toContain('Adicionar pelo apelido');
    expect(amigosModalHtml({ friends: [], incoming: [], outgoing: [] } as never)).toContain('ainda não tem amigos');
  });
});
