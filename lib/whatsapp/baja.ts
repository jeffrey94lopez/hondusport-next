const PALABRAS_BAJA = new Set(['baja', 'stop', 'detener', 'cancelar suscripcion', 'no quiero mas mensajes'])

/**
 * true si el mensaje entrante es EXACTAMENTE una petición de baja (sin distinguir
 * mayúsculas ni acentos, ignorando espacios y puntuación). Frases normales que solo
 * contienen la palabra («la talla es muy baja») no cuentan.
 */
export function esSolicitudBaja(cuerpo: string | null): boolean {
  if (!cuerpo) return false
  const normalizado = cuerpo
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return PALABRAS_BAJA.has(normalizado)
}
