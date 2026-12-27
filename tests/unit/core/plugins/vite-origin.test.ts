// O proxy de desenvolvimento usa o endereço em que o Vite abriu. No Linux, `localhost` pode abrir
// em ::1 enquanto o fetch do Bun só tenta 127.0.0.1: a página vinha sem JavaScript nem CSS.
import { createServer } from 'http'
import type { AddressInfo } from 'net'
import { describe, expect, it } from 'vitest'
import { viteOrigin } from '@core/plugins/built-in/vite/vite-dev'

const at = (address: string, family: string): AddressInfo => ({ address, family, port: 5173 })

describe('viteOrigin', () => {
  it.each([
    ['127.0.0.1', 'IPv4', 'http://127.0.0.1:5173'],
    ['::1', 'IPv6', 'http://[::1]:5173'],
    ['192.168.0.10', 'IPv4', 'http://192.168.0.10:5173'],
    ['0.0.0.0', 'IPv4', 'http://127.0.0.1:5173'],
    ['::', 'IPv6', 'http://[::1]:5173'],
  ])('%s vira um endereço que o servidor alcança', (address, family, origin) => {
    expect(viteOrigin(at(address, family))).toBe(origin)
  })

  it('alcança um servidor que só escuta em IPv6', async () => {
    const server = createServer((_req, res) => res.end('ok'))
    await new Promise<void>((done) => server.listen(0, '::1', done))
    const response = await fetch(viteOrigin(server.address() as AddressInfo))
    expect(await response.text()).toBe('ok')
    server.close()
  })
})
