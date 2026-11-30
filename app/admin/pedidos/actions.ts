'use server'
import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { createClient } from '@/lib/supabase-server'
import { traducirErrorPedido } from '@/lib/store/variantes'
import { notificarCambioEstado } from '@/lib/whatsapp/notificar'
import type { ActionResult, EstadoPedido } from '@/types'

export async function cambiarEstado(id: string, estado: EstadoPedido): Promise<ActionResult> {
  const supabase = await createClient()
  // Estado previo para el aviso por WhatsApp; si no se puede leer, solo se omite el aviso.
  // Ni un error devuelto ni uno lanzado deben impedir el cambio de estado (la RPC corre igual).
  let estadoAnterior: EstadoPedido | null = null
  try {
    const { data: previo, error: previoError } = await supabase
      .from('pedidos')
      .select('estado')
      .eq('id', id)
      .maybeSingle()
    estadoAnterior = previoError ? null : ((previo?.estado as EstadoPedido | undefined) ?? null)
  } catch {
    estadoAnterior = null
  }

  const { error } = await supabase.rpc('cambiar_estado_pedido', {
    p_pedido_id: id,
    p_estado: estado,
  })
  if (error) return { error: traducirErrorPedido(error.message) ?? error.message }
  if (estadoAnterior) {
    after(() => notificarCambioEstado({ pedidoId: id, estadoAnterior, estadoNuevo: estado }))
  }
  revalidatePath('/admin/pedidos')
  return {}
}
