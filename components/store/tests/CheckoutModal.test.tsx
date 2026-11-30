import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import type { Envio } from '@/types'

const crearPedido = vi.fn()
const clear = vi.fn()

vi.mock('@/app/(store)/checkout/actions', () => ({ crearPedido: (...a: unknown[]) => crearPedido(...a) }))
vi.mock('@/lib/store/cart-context', () => ({
  useCart: () => ({
    cart: [{ id: 'p1', nombre: 'Camiseta', precio: 500, imagen: '', size: 'M', custom: '', qty: 1, personalizable: false }],
    activeDiscount: 0,
    clear,
  }),
}))

import CheckoutModal from '../CheckoutModal'

const envios: Envio[] = [
  { id: 'e1', nombre: 'Retiro en tienda', descripcion: null, tipo: 'pickup', costo: 0, descuento: 0, activo: true },
]

function llenarYEnviar() {
  fireEvent.change(screen.getByLabelText('Nombre completo'), { target: { value: 'Ana' } })
  fireEvent.change(screen.getByLabelText('Teléfono'), { target: { value: '99998888' } })
  fireEvent.change(screen.getByLabelText('Correo electrónico'), { target: { value: 'ana@ejemplo.com' } })
  fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }))
  fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }))
  fireEvent.click(screen.getByRole('button', { name: 'Finalizar pedido' }))
}

beforeEach(() => {
  // localStorage en memoria: el del entorno de pruebas no es fiable entre versiones de Node/jsdom.
  const datos = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => datos.get(k) ?? null,
    setItem: (k: string, v: string) => void datos.set(k, v),
    removeItem: (k: string) => void datos.delete(k),
    clear: () => datos.clear(),
  })
  crearPedido.mockReset().mockResolvedValue({ pedidoId: 'id-1', numero: 42 })
  clear.mockReset()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('CheckoutModal', () => {
  it('con la API de WhatsApp activa muestra la confirmación en el modal, vacía el carrito y no abre wa.me', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    const onClose = vi.fn()
    render(
      <CheckoutModal isOpen onClose={onClose} envios={envios} cupones={[]} whatsappNumber="" whatsappApiActivo />,
    )
    llenarYEnviar()

    expect(await screen.findByText('Pedido #42 recibido')).toBeTruthy()
    expect(clear).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Entendido' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    open.mockRestore()
  })

  it('al reabrir el modal se limpia la confirmación', async () => {
    const props = { onClose: () => {}, envios, cupones: [], whatsappNumber: '', whatsappApiActivo: true }
    const { rerender } = render(<CheckoutModal isOpen {...props} />)
    llenarYEnviar()
    await screen.findByText('Pedido #42 recibido')

    rerender(<CheckoutModal isOpen={false} {...props} />)
    rerender(<CheckoutModal isOpen {...props} />)
    expect(screen.queryByText('Pedido #42 recibido')).toBeNull()
    expect(screen.getByLabelText('Nombre completo')).toBeTruthy()
  })

  it('con la bandera apagada mantiene el flujo wa.me y cierra el modal', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    const onClose = vi.fn()
    render(<CheckoutModal isOpen onClose={onClose} envios={envios} cupones={[]} whatsappNumber="50499999999" />)
    llenarYEnviar()

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(open).toHaveBeenCalledTimes(1)
    expect(String(open.mock.calls[0][0])).toContain('https://wa.me/50499999999?text=')
    expect(clear).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(/recibido/)).toBeNull()
    open.mockRestore()
  })
})
