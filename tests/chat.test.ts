import { describe, expect, it } from 'vitest';
import { listaHtml, mencaoInicial, menuHtml, msgHtml, rodapeHtml } from '../src/ui/chat';
import { adminChatHtml } from '../src/ui/admin-chat';

const m = (id: number, nick: string, text: string, extra = {}) => ({ id, nick, avatar: null, liga: null, text, at: Date.parse('2026-12-10T18:00:00Z'), ...extra });
const base = { meuNick: 'Ana', dono: false, bloqueados: [] as string[], menu: null as number | null };

describe('chat geral', () => {
  it('o texto nunca vira HTML nem link clicável', () => {
    const h = msgHtml(m(1, 'Beto', '<img src=x onerror=alert(1)> https://golpe.example'), base);
    expect(h).not.toContain('<img src=x');
    expect(h).toContain('&lt;img');
    expect(h).not.toContain('href="https://golpe.example');
    expect(h).toContain('#/perfil/Beto');
  });

  it('nas mensagens dos outros dá para responder, denunciar e esconder; na minha, não', () => {
    const outro = msgHtml(m(1, 'Beto', 'oi'), base);
    expect(outro).toContain('data-papo-responder="Beto"');
    expect(outro).toContain('data-papo-menu="1"');
    const op = menuHtml(m(1, 'Beto', 'oi'), base);
    expect(op).toContain('data-papo-responder="Beto"');
    expect(op).toContain('data-papo-denunciar="1"');
    expect(op).toContain('data-papo-bloquear="Beto"');
    expect(op).not.toContain('data-papo-mudo');
    expect(op).not.toContain('data-papo-apagar');
    const minha = msgHtml(m(2, 'ana', 'oi'), base);
    expect(minha).not.toContain('data-papo-menu');
    expect(minha).not.toContain('data-papo-responder');
  });

  it('o dono apaga e bane pelo menu', () => {
    const v = { meuNick: 'OpalaTV', dono: true };
    const h = menuHtml(m(1, 'Beto', 'oi'), v);
    expect(h).toContain('data-papo-apagar="1"');
    expect(h.match(/data-papo-banir=/g)).toHaveLength(3);
    expect(h).not.toContain('Silenciar');
    // Na própria mensagem o dono só apaga.
    expect(msgHtml(m(2, 'OpalaTV', 'oi'), { ...v, menu: null })).toContain('data-papo-menu="2"');
    const minha = menuHtml(m(2, 'OpalaTV', 'oi'), v);
    expect(minha).toContain('data-papo-apagar="2"');
    expect(minha).not.toContain('data-papo-banir');
    expect(minha).not.toContain('data-papo-denunciar');
  });

  it('resposta é menção a um apelido conhecido, mesmo com espaço', () => {
    const nicks = ['Beto', 'Beto Silva', 'Caio'];
    expect(mencaoInicial('@Beto Silva boa!', nicks)).toBe('Beto Silva');
    expect(mencaoInicial('@beto, valeu', nicks)).toBe('Beto');
    expect(mencaoInicial('@Betinho oi', nicks)).toBeNull();
    expect(mencaoInicial('oi @Beto', nicks)).toBeNull();
    const h = msgHtml(m(3, 'Caio', '@Ana <b>oi</b>'), { ...base, nicks });
    expect(h).toContain('<span class="papo-arroba">@Ana</span> &lt;b&gt;oi');
    expect(h).toContain('papo-para-mim');
    expect(msgHtml(m(4, 'Caio', '@Beto oi'), { ...base, nicks })).not.toContain('papo-para-mim');
  });

  it('quem eu escondi some da lista', () => {
    const v = { ...base, msgs: [m(1, 'Beto', 'um'), m(2, 'Caio', 'dois')], bloqueados: ['beto'] };
    const h = listaHtml(v);
    expect(h).not.toContain('Beto');
    expect(h).toContain('Caio');
    expect(listaHtml({ ...base, msgs: [] })).toContain('Ninguém falou ainda');
  });

  it('o rodapé muda conforme a situação', () => {
    const r = { conta: true, status: 'online' as const, pode: true, motivo: null, cheio: false };
    expect(rodapeHtml(r)).toContain('maxlength="200"');
    expect(rodapeHtml({ ...r, conta: false })).toContain('Entrar para escrever');
    expect(rodapeHtml({ ...r, pode: false, motivo: 'Contas novas podem escrever no chat depois de 1 dia.' })).toContain('depois de 1 dia');
    expect(rodapeHtml({ ...r, cheio: true })).toContain('limite de mensagens de hoje');
    expect(rodapeHtml({ ...r, status: 'fora' })).toContain('fora do ar');
  });

  it('painel do dono: denúncias, com a opção de banir', () => {
    const h = adminChatHtml({ reports: [{ id: 3, text: '<b>feio</b>', msgAt: 1, at: Date.now(), author: 'Beto', reporter: 'Ana', total: 2 }] });
    expect(h).toContain('&lt;b&gt;feio');
    expect(h).toContain('2 denúncias contra Beto');
    expect(h).toContain('data-ac-ok="3"');
    expect(h).toContain('para sempre');
    expect(h).toContain('data-ac-banir="0" data-ac-quem="Beto"');
    expect(h).not.toContain('Silenc');
  });
});
