export type EventoWhatsapp =
  | {
      tipo: 'entrante' | 'eco'
      wamid: string
      telefono: string
      tipoMensaje: string
      cuerpo: string | null
      fecha: Date
    }
  | {
      tipo: 'estado'
      wamid: string
      estado: 'enviado' | 'entregado' | 'leido' | 'fallido'
      fecha: Date
      /** Solo en 'fallido': «<code> <title>» de statuses[].errors[0] (forma sin verificar contra Meta). */
      error?: string
    }

type Obj = Record<string, unknown>

const esObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : [])
const str = (x: unknown): string | null => (typeof x === 'string' && x !== '' ? x : null)

function fechaDe(ts: unknown): Date | null {
  const n = typeof ts === 'number' ? ts : typeof ts === 'string' ? Number(ts) : NaN
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000) : null
}

const ESTADOS = {
  sent: 'enviado',
  delivered: 'entregado',
  read: 'leido',
  failed: 'fallido',
} as const

function mensaje(m: unknown, tipo: 'entrante' | 'eco'): EventoWhatsapp | null {
  if (!esObj(m)) return null
  const wamid = str(m.id)
  const fecha = fechaDe(m.timestamp)
  // entrante: el cliente es `from`; eco (enviado desde la app): el cliente es `to`.
  const telefono = (str(tipo === 'entrante' ? m.from : m.to) ?? '').replace(/\D/g, '')
  if (!wamid || !fecha || !telefono) return null
  const tipoMensaje = str(m.type) ?? 'unknown'
  const cuerpo = esObj(m.text) ? str(m.text.body) : null
  return { tipo, wamid, telefono, tipoMensaje, cuerpo, fecha }
}

/** «<code> <title>» del primer error; tolerante a formas inesperadas (devuelve null). */
function detalleError(errors: unknown): string | null {
  const e = arr(errors)[0]
  if (!esObj(e)) return null
  const code = typeof e.code === 'number' ? String(e.code) : str(e.code)
  const partes = [code, str(e.title)].filter((x): x is string => !!x)
  return partes.length ? partes.join(' ') : null
}

function estado(s: unknown): EventoWhatsapp | null {
  if (!esObj(s)) return null
  const wamid = str(s.id)
  const fecha = fechaDe(s.timestamp)
  const clave = str(s.status)
  const est = clave && Object.hasOwn(ESTADOS, clave) ? ESTADOS[clave as keyof typeof ESTADOS] : null
  if (!wamid || !fecha || !est) return null
  if (est === 'fallido') {
    const error = detalleError(s.errors)
    if (error) return { tipo: 'estado', wamid, estado: est, fecha, error }
  }
  return { tipo: 'estado', wamid, estado: est, fecha }
}

/** Convierte el payload del webhook de Meta en eventos. Nunca lanza; lo ajeno se ignora. */
export function parsearWebhook(payload: unknown): EventoWhatsapp[] {
  const eventos: EventoWhatsapp[] = []
  try {
    if (!esObj(payload)) return eventos
    for (const entry of arr(payload.entry)) {
      if (!esObj(entry)) continue
      for (const change of arr(entry.changes)) {
        if (!esObj(change) || !esObj(change.value)) continue
        const v = change.value
        const push = (e: EventoWhatsapp | null) => { if (e) eventos.push(e) }
        if (change.field === 'messages') {
          for (const m of arr(v.messages)) push(mensaje(m, 'entrante'))
          for (const s of arr(v.statuses)) push(estado(s))
        } else if (change.field === 'smb_message_echoes') {
          for (const m of arr(v.message_echoes)) push(mensaje(m, 'eco'))
        }
      }
    }
  } catch {
    // tolerante: ante cualquier forma inesperada devolvemos lo ya parseado
  }
  return eventos
}
