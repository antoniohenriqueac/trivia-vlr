import { describe, expect, it } from 'vitest';
import { listaHtml, msgHtml, rodapeHtml } from '../src/ui/chat';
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

  it('nas mensagens dos outros dá para denunciar e esconder; na minha, não', () => {
    const outro = msgHtml(m(1, 'Beto', 'oi'), { ...base, menu: 1 });
    expect(outro).toContain('data-papo-denunciar="1"');
    expect(outro).toContain('data-papo-bloquear="Beto"');
    expect(outro).not.toContain('data-papo-mudo');
    const minha = msgHtml(m(2, 'ana', 'oi'), { ...base, menu: 2 });
    expect(minha).not.toContain('data-papo-menu');
    expect(minha).not.toContain('data-papo-denunciar');
  });

  it('o dono apaga e silencia', () => {
    const h = msgHtml(m(1, 'Beto', 'oi'), { meuNick: 'OpalaTV', dono: true, menu: 1 });
    expect(h).toContain('data-papo-apagar="1"');
    expect(h.match(/data-papo-mudo=/g)).toHaveLength(3);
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

  it('painel do dono: denúncias e silenciados', () => {
    const h = adminChatHtml({ reports: [{ id: 3, text: '<b>feio</b>', msgAt: 1, at: Date.now(), author: 'Beto', reporter: 'Ana', total: 2 }], mutes: [{ nickname: 'Caio', at: 1, until: null }] });
    expect(h).toContain('&lt;b&gt;feio');
    expect(h).toContain('2 denúncias contra Beto');
    expect(h).toContain('data-ac-ok="3"');
    expect(h).toContain('para sempre');
    expect(h).toContain('data-ac-liberar="Caio"');
  });
});
