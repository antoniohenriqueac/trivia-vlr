/**
 * Abertura do site: na primeira página da visita (uma vez por aba), a marca aparece grande no meio
 * da tela e encolhe até o lugar dela no topo. O index.html decide se ela roda (classe `intro-on`
 * no <html>, posta antes de a página desenhar) e traz o desenho; aqui fica só o movimento.
 * Clique ou tecla pulam. Sem movimento para quem pediu menos animação (o index.html nem liga).
 */
const ENTRADA_MS = 1150;
const VOO_MS = 750;

export function abertura(): void {
  const html = document.documentElement;
  const caixa = document.querySelector<HTMLElement>('[data-intro]');
  if (!html.classList.contains('intro-on') || !caixa) return;
  const marca = caixa.querySelector<SVGElement>('[data-intro-mark]');
  const fundo = caixa.querySelector<HTMLElement>('[data-intro-fundo]');
  const texto = caixa.querySelector<HTMLElement>('[data-intro-text]');
  let acabou = false;
  let voando = false;
  const fim = () => {
    if (acabou) return;
    acabou = true;
    html.classList.remove('intro-on');
    caixa.remove();
    removeEventListener('pointerdown', voar);
    removeEventListener('keydown', voar);
  };
  /** A marca vai do meio da tela até a marca do topo; o fundo some no caminho. */
  function voar() {
    if (voando || acabou) return;
    voando = true;
    const alvo = document.querySelector<SVGElement>('.topbar .brand-mark')?.getBoundingClientRect();
    if (!marca || !alvo || !alvo.width) return fim();
    // O tamanho de repouso da marca (sem a animação de entrada, que mexe na escala).
    marca.style.animation = 'none';
    const de = marca.getBoundingClientRect();
    const dx = alvo.left + alvo.width / 2 - (de.left + de.width / 2);
    const dy = alvo.top + alvo.height / 2 - (de.top + de.height / 2);
    caixa!.classList.add('intro-voando');
    marca.style.transition = `transform ${VOO_MS}ms cubic-bezier(0.7, 0, 0.2, 1)`;
    marca.style.transform = `translate(${dx}px, ${dy}px) scale(${alvo.width / de.width})`;
    if (fundo) fundo.style.transition = `opacity ${VOO_MS}ms ease ${VOO_MS * 0.15}ms`;
    if (fundo) fundo.style.opacity = '0';
    if (texto) texto.style.opacity = '0';
    setTimeout(fim, VOO_MS + 60);
  }
  addEventListener('pointerdown', voar);
  addEventListener('keydown', voar);
  setTimeout(voar, ENTRADA_MS);
}
