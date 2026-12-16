import { describe, expect, it } from 'vitest';
import { deltaHtml, filaDuplasHtml, fimHtml, hubDuplasHtml, salaHtml, type HubDuplas } from '../src/ui/duplas';
import { barraHtml } from '../src/ui/amigos-barra';

const me = { open: true, suspendedUntil: null, rating: 1024, record: { games: 4, wins: 3, losses: 1, draws: 0 }, rank: 2, minGames: 3, matches: [{ at: 1, outcome: 'win' as const, delta: 12, partner: 'Beto', opponents: ['Caio', 'Duda'] }] };
const amigo = (nickname: string, online: boolean) => ({ nickname, avatar: null, online, state: 'online', lastSeen: 1 }) as any;
const base: HubDuplas = { me, top: { minGames: 3, rows: [{ rank: 1, nickname: 'Ana', avatar: null, rating: 1100, games: 9, wins: 7 }] }, amigos: [amigo('Beto', true), amigo('Zeca', false)], fila: null, meuNick: 'Ana' };

describe('duplas: fila e ranking na tela', () => {
  it('mostra o rating, a posição, o ranking e só os amigos online para entrar em dupla', () => {
    const h = hubDuplasHtml(base);
    expect(h).toContain('1024');
    expect(h).toContain('2º');
    expect(h).toContain('data-dp-solo');
    expect(h).toContain('data-dp-com="Beto"');
    expect(h).not.toContain('data-dp-com="Zeca"');
    expect(h).toContain('rk-eu');
    expect(h).toContain('com Beto');
  });

  it('na fila: espera o amigo, depois avisa que a dupla fechou', () => {
    const espera = filaDuplasHtml({ ...base, fila: { parceiro: 'Beto', status: { status: 'waiting', waitedMs: 0, inQueue: 1, pollMs: 2000, partner: 'waiting' } } });
    expect(espera).toContain('Esperando <b>Beto</b> entrar na fila');
    const ok = filaDuplasHtml({ ...base, fila: { parceiro: 'Beto', status: { status: 'waiting', waitedMs: 0, inQueue: 2, pollMs: 2000, partner: 'ok' } } });
    expect(ok).toContain('formada');
    expect(ok).toContain('2 de 4');
    expect(filaDuplasHtml({ ...base, fila: { parceiro: null, status: null } })).toContain('Procurando partida Duo');
  });

  it('a variação do rating no fim da partida', () => {
    expect(deltaHtml(12, me)).toContain('+12');
    expect(deltaHtml(-9, { ...me, rank: null, record: { ...me.record, games: 1 } })).toContain('faltam 2');
  });

  it('partida da fila não tem "pronto" nem revanche', () => {
    const v: any = { phase: 'waiting', you: 0, ranked: true, rematch: [], players: ['A', 'B', 'C', 'D'].map((nickname) => ({ nickname, ready: false, connected: true })), result: null };
    expect(salaHtml(v, { amigos: [], convidados: [], url: 'x' })).not.toContain('data-dp-pronto');
    const fim = fimHtml({ ...v, phase: 'finished', result: { winner: 0, reason: 'vida' } }, null, false);
    expect(fim).not.toContain('data-dp-revanche');
    expect(fim).toContain('data-dp-delta');
  });

  it('o convite para a fila de duplas aparece na barra de amigos', () => {
    const h = barraHtml({ friends: [], incoming: [], outgoing: [], invites: [{ nickname: 'Beto', avatar: null, code: '', mode: 'fila2v2', at: 1, expiresAt: 2 }] } as any, { meuNick: 'Ana' });
    expect(h).toContain('fila Duo');
    expect(h).toContain('data-ab-modo="fila2v2"');
  });
});

import { recorteNoFoco } from '../src/game/mapas';
import { pistaHtml } from '../src/ui/mapas';

describe('rodada de detalhe: o recorte e os avisos', () => {
  it('o recorte fica em volta do foco e nunca sai da foto', () => {
    expect(recorteNoFoco(3.5, [0.5, 0.5])).toMatchObject({ zoom: 3.5, x: 0.5 - 1 / 7, y: 0.5 - 1 / 7 });
    expect(recorteNoFoco(3.5, [0.02, 0.99])).toMatchObject({ x: 0, y: 1 - 1 / 3.5 });
    expect(recorteNoFoco(1, [0.2, 0.2])).toMatchObject({ zoom: 1, x: 0, y: 0 });
  });

  it('com foco, o ponto fica em cima do detalhe e a dica pede o lugar dele; revelada, a foto inteira mostra o ponto', () => {
    const regras = { nome: 'Detalhe', desc: '', tempo: 60, zoom: 3.5, blur: 0, nitidezMs: 0, mult: 1 };
    const aberta = pistaHtml({ mapa: 'ascent', foto: 'mapas/x.webp', foco: [0.5, 0.5] }, regras, 'sal');
    expect(aberta).toContain('onde fica o ponto');
    expect(aberta).toContain('class="mp-foto-alvo" style="left:50%;top:50%"');
    expect(aberta).not.toContain('onde a câmera estava');
    // Detalhe perto da borda: o recorte encosta nela e o ponto sai do meio, mas continua em cima do detalhe.
    const borda = pistaHtml({ mapa: 'ascent', foto: 'mapas/x.webp', foco: [0.05, 0.95] }, regras, 'sal');
    expect(borda).toContain('class="mp-foto-alvo" style="left:17.5%;top:82.5%"');
    const semFoco = pistaHtml({ mapa: 'ascent', foto: 'mapas/x.webp' }, regras, 'sal');
    expect(semFoco).toContain('onde a câmera estava');
    const revelada = pistaHtml({ mapa: 'ascent', foto: 'mapas/x.webp', det: [0.9, 0.1] });
    expect(revelada).toContain('mp-foto-det');
    expect(revelada).toContain('left:90%;top:10%');
    // Na revelação (foto inteira) o aviso do detalhe tem a classe que o deixa aparecer.
    expect(revelada).toContain('mp-foto-dica-det mp-foto-nota-det');
    expect(revelada).toContain('ponto vermelho');
  });
});
