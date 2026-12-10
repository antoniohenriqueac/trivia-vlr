import { describe, expect, it } from 'vitest';
import type { AdminReport } from '../src/online/ranked';
import { denunciaHtml, listaHtml } from '../src/ui/admin-denuncias';
import { barraHtml } from '../src/ui/amigos-barra';
import { denunciarHtml } from '../src/ui/ranked-partida';

const AGORA = 1_800_000_000_000;
const r = (over: Partial<AdminReport> = {}): AdminReport => ({ id: 7, matchId: 'm1', reporter: 'Ana', reported: 'Beto', reason: 'trapaca', note: null, at: AGORA - 60_000, status: 'aberta', resolvedAt: null, reportedTotal: 1, reportedUpheld: 0, suspendedUntil: null, ...over });

describe('denúncia do adversário', () => {
  it('fechado mostra só o link; aberto mostra os motivos; enviado agradece', () => {
    const base = { enviada: false, aberta: false, motivo: null, nota: '', erro: '', oponente: '<b>x' };
    const fechado = denunciarHtml(base);
    expect(fechado).toContain('data-rkp-den="abrir"');
    expect(fechado).not.toContain('<b>x');
    const aberto = denunciarHtml({ ...base, aberta: true, motivo: 'abandono', nota: '</textarea><i>', erro: 'Ops' });
    expect(aberto.match(/type="radio"/g)).toHaveLength(4);
    expect(aberto).toContain('value="abandono" checked');
    expect(aberto).not.toContain('</textarea><i>');
    expect(aberto).toContain('Ops');
    expect(denunciarHtml({ ...base, enviada: true, aberta: true })).toContain('Denúncia enviada');
  });
});

describe('revisão do dono', () => {
  it('denúncia aberta tem os três julgamentos e o link da partida', () => {
    const h = denunciaHtml(r({ note: '<script>x' }), [0, 1, 7, 30], { verPartida: true, now: AGORA });
    expect(h).toContain('href="#/admin/denuncias/7"');
    for (const a of ['improcedente', 'procedente', 'suspender']) expect(h).toContain(`data-den-acao="${a}"`);
    expect(h.match(/<option/g)).toHaveLength(3);
    expect(h).toContain('<option value="7" selected>');
    expect(h).not.toContain('<script>x');
    expect(h).toContain('Primeira denúncia contra Beto');
  });
  it('julgada mostra o status, reabrir e a suspensão em vigor', () => {
    const h = denunciaHtml(r({ status: 'procedente', resolvedAt: AGORA - 1000, reportedTotal: 3, reportedUpheld: 2, suspendedUntil: AGORA + 86_400_000 }), [0, 1, 7, 30], { now: AGORA });
    expect(h).toContain('Procedente');
    expect(h).toContain('data-den-acao="reabrir"');
    expect(h).toContain('data-den-acao="liberar"');
    expect(h).toContain('<b>3</b> denúncias, <b>2</b> procedentes');
    expect(h).not.toContain('data-den-acao="suspender"');
    expect(h).not.toContain('Ver a partida');
    // Suspensão vencida não aparece.
    expect(denunciaHtml(r({ status: 'procedente', suspendedUntil: AGORA - 1 }), [0, 1, 7, 30], { now: AGORA })).not.toContain('liberar');
  });
  it('lista: contador nas abertas e o vazio', () => {
    expect(listaHtml({ open: 2, suspendDays: [0, 1, 7, 30], reports: [r(), r({ id: 8 })] }, false)).toContain('<b class="rk-conta">2</b>');
    expect(listaHtml({ open: 0, suspendDays: [0, 1, 7, 30], reports: [] }, false)).toContain('Nenhuma denúncia esperando');
    expect(listaHtml(null, true)).toContain('Carregando');
  });
});

describe('chave de receber pedidos de amizade', () => {
  const l = { max: 100, friends: [], incoming: [], outgoing: [], invites: [] };
  it('vem ligada por padrão e desligada quando o jogador desligou', () => {
    expect(barraHtml(l, { meuNick: 'Eu' })).toMatch(/data-ab-receber checked/);
    expect(barraHtml({ ...l, acceptRequests: true }, { meuNick: 'Eu' })).toMatch(/data-ab-receber checked/);
    const off = barraHtml({ ...l, acceptRequests: false }, { meuNick: 'Eu' });
    expect(off).toContain('data-ab-receber');
    expect(off).not.toMatch(/data-ab-receber checked/);
  });
});
