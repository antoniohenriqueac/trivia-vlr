import { describe, expect, it } from 'vitest';
import { ligarSomDoAviso, somDoAviso } from '../src/ui/som';

describe('som de cada aviso', () => {
  it('liga e desliga mensagem e convite em separado', () => {
    expect(somDoAviso('mensagem')).toBe(true);
    expect(somDoAviso('convite')).toBe(true);
    ligarSomDoAviso('mensagem', false);
    expect(somDoAviso('mensagem')).toBe(false);
    expect(somDoAviso('convite')).toBe(true);
    ligarSomDoAviso('mensagem', true);
    ligarSomDoAviso('convite', false);
    expect(somDoAviso('mensagem')).toBe(true);
    expect(somDoAviso('convite')).toBe(false);
  });
});
