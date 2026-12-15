/**
 * Fotos de mapas enviadas pelos jogadores (regras usadas no site e no servidor).
 * O site reduz o screenshot para ENVIO_LARGURA × ENVIO_ALTURA (16:9, o tamanho das fotos do jogo)
 * antes de mandar; o servidor confere o tamanho, o tipo e os limites.
 */
export const ENVIO_LARGURA = 1280;
export const ENVIO_ALTURA = 720;
export const ENVIO_MAX_BYTES = 700 * 1024;
/** Envios por conta a cada 24 h, e quantos podem ficar esperando a decisão ao mesmo tempo. */
export const ENVIOS_POR_DIA = 5;
export const ENVIOS_PENDENTES_MAX = 10;
/** Tamanho do motivo da recusa (o jogador lê). */
export const MOTIVO_ENVIO_MAX = 200;
/** O screenshot original precisa ter pelo menos isto (menor que isso fica borrado no zoom). */
export const ENVIO_ORIGINAL_MIN_LARGURA = 1280;
export const ENVIO_ORIGINAL_MIN_ALTURA = 720;
