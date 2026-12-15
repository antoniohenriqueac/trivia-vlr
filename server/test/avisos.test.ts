import { describe, expect, it } from 'vitest';
import { AVISOS_TICKET_MS, podarTickets } from '../src/avisos/room';

describe('ingressos dos avisos', () => {
  it('ficam só os que valem, no máximo 20, os mais novos', () => {
    const agora = 1_000_000;
    expect(podarTickets({ velho: agora - 1, novo: agora + AVISOS_TICKET_MS }, agora)).toEqual({ novo: agora + AVISOS_TICKET_MS });
    const muitos = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`t${i}`, agora + i + 1]));
    const r = podarTickets(muitos, agora);
    expect(Object.keys(r)).toHaveLength(20);
    expect(r).not.toHaveProperty('t0');
    expect(r).toHaveProperty('t29');
  });
});
