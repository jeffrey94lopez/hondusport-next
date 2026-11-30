/** Normaliza un celular hondureño a '504XXXXXXXX' o null si no es válido. */
export function normalizarTelefonoHN(raw: string): string | null {
  let digitos = raw.replace(/\D/g, '')
  if (digitos.length === 11 && digitos.startsWith('504')) digitos = digitos.slice(3)
  return /^[389]\d{7}$/.test(digitos) ? '504' + digitos : null
}
