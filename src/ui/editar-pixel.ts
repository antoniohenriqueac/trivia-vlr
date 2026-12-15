import { lerPixel } from '../game/avatar-pixel';
import { getMinhasSkins, setAvatarCustom } from '../online/auth';
import { guardarFoto } from '../online/ranked';

/**
 * Clicar no próprio boneco pixel (hub, perfil) abre o editor pixel e salva o avatar escolhido.
 * Devolve o avatar salvo (o mesmo valor que a conta passa a mostrar) ou null se a pessoa cancelou ou deu erro.
 */
export async function editarMeuPixel(b: HTMLButtonElement, atual: string | null | undefined): Promise<string | null> {
  const px = lerPixel(atual);
  if (!px || b.disabled) return null;
  b.disabled = true;
  try {
    const [m, sk] = await Promise.all([import('./avatar-pixel'), getMinhasSkins()]);
    const code = await m.abrirEditorPixel(px, sk.ok ? sk.data.owned : [], sk.ok ? (sk.data.passe ?? null) : null);
    if (!code) return null;
    const r = await setAvatarCustom(code);
    if (!r.ok) return null;
    guardarFoto(r.data.avatar.url, r.data.avatar.pixel ?? null);
    return r.data.avatar.url;
  } catch {
    return null;
  } finally {
    b.disabled = false;
  }
}
