import type { BrowserContext, Page, Locator } from '@playwright/test'
import { expect } from '@playwright/test'

/**
 * Registra o tráfego Live de uma página: requests HTTP em /api/live/* e
 * WebSockets em /api/live/ws. O WebSocket de HMR do Vite (porta do Vite, sem
 * /api/live) é ignorado.
 */
export interface LiveTraffic {
  requests: { method: string; path: string }[]
  liveSockets: string[]
  has(method: string, path: string): boolean
  count(method: string, path: string): number
}

export function recordLiveTraffic(page: Page): LiveTraffic {
  const traffic: LiveTraffic = {
    requests: [],
    liveSockets: [],
    has(method, path) {
      return this.count(method, path) > 0
    },
    count(method, path) {
      return this.requests.filter((r) => r.method === method && r.path === path).length
    },
  }
  page.on('request', (req) => {
    const url = new URL(req.url())
    if (url.pathname.startsWith('/api/live/')) {
      traffic.requests.push({ method: req.method(), path: url.pathname })
    }
  })
  page.on('websocket', (ws) => {
    const url = new URL(ws.url())
    if (url.pathname.startsWith('/api/live/')) traffic.liveSockets.push(url.pathname)
  })
  return traffic
}

/** Card de um contador na página /counter (ex.: 'Local state'). */
export function counterCard(page: Page, title: string): Locator {
  return page.locator('article', { has: page.getByRole('heading', { name: title, exact: true }) })
}

/** Valor numérico exibido por um card de /counter. */
export async function counterValue(card: Locator): Promise<number> {
  return Number((await card.locator('div.tabular-nums').innerText()).trim())
}

/**
 * Abre /counter, espera o Live conectar e verifica que incrementar o contador
 * local muda o número na tela (ida: action; volta: estado empurrado pelo servidor).
 */
export async function openCounterAndIncrement(page: Page): Promise<void> {
  await page.goto('/counter')
  const card = counterCard(page, 'Local state')
  await expect(card.getByText('Connected')).toBeVisible({ timeout: 30_000 })

  const before = await counterValue(card)
  await card.getByRole('button', { name: 'Increase Local state' }).click()
  await expect.poll(() => counterValue(card), { timeout: 10_000 }).toBe(before + 1)
  await card.getByRole('button', { name: 'Increase Local state' }).click()
  await expect.poll(() => counterValue(card), { timeout: 10_000 }).toBe(before + 2)
}

/** Número exibido em /shared-counter. */
export async function sharedValue(page: Page): Promise<number> {
  return Number((await page.locator('span.text-7xl').innerText()).trim())
}

/** Abre /shared-counter e espera conectar. */
export async function openShared(page: Page): Promise<void> {
  await page.goto('/shared-counter')
  await expect(page.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 30_000 })
}

/**
 * Dois clientes independentes (browser contexts) em /shared-counter: uma ação
 * em B precisa aparecer em A sem A fazer nada. Outros testes podem mexer no
 * mesmo contador global (só incrementando), então a asserção é de convergência:
 * A passa a mostrar exatamente o valor de B depois do clique, diferente do inicial.
 */
export async function assertRealtimeBetweenClients(a: Page, b: Page): Promise<void> {
  await openShared(a)
  await openShared(b)

  // Os dois começam sincronizados.
  await expect.poll(async () => (await sharedValue(a)) === (await sharedValue(b)), { timeout: 10_000 }).toBe(true)
  const initialA = await sharedValue(a)

  // Ação em B. Os testes só INCREMENTAM o contador global (nenhum dá reset ou
  // decrementa), então o valor é monotônico mesmo com testes em paralelo.
  await b.getByRole('button', { name: '+', exact: true }).click()

  await expect
    .poll(
      async () => {
        const va = await sharedValue(a)
        const vb = await sharedValue(b)
        return va === vb && va !== initialA
      },
      { timeout: 15_000, message: 'o clique em B deveria chegar em A em tempo real' },
    )
    .toBe(true)

  // E no sentido inverso.
  const beforeB = await sharedValue(b)
  await a.getByRole('button', { name: '+', exact: true }).click()
  await expect
    .poll(async () => (await sharedValue(b)) === (await sharedValue(a)) && (await sharedValue(b)) !== beforeB, {
      timeout: 15_000,
      message: 'o clique em A deveria chegar em B em tempo real',
    })
    .toBe(true)
}

/**
 * Chave para derrubar as conexões Live "pela rede", de dentro da página.
 *
 * Por que não só `context.setOffline(true)`: no Chromium o modo offline barra
 * requests NOVOS, mas não derruba um WebSocket ou um stream SSE já abertos, então
 * a conexão Live nem percebe. Aqui embrulhamos fetch/WebSocket para poder cortar
 * as conexões existentes com erro de rede (o sinal de abort do próprio cliente
 * NÃO é usado, logo para o LiveConnection é uma queda, não um fechamento
 * intencional). Combinado com setOffline: a conexão cai, as tentativas de
 * reconexão falham enquanto offline e, ao voltar, o cliente reconecta sozinho.
 */
export async function installLiveKillSwitch(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as {
      __liveKills: Array<() => void>
      __killLive: () => number
    }
    w.__liveKills = []
    w.__killLive = () => {
      const kills = w.__liveKills.splice(0)
      kills.forEach((k) => k())
      return kills.length
    }

    const isLive = (u: string) => {
      try {
        return new URL(u, location.href).pathname.startsWith('/api/live/')
      } catch {
        return false
      }
    }

    const realFetch = window.fetch.bind(window)
    // Object.assign preserva membros estáticos do fetch nativo (ex.: fetch.preconnect no Bun/TS lib)
    window.fetch = Object.assign((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (!isLive(url)) return realFetch(input, init)
      const ours = new AbortController()
      init?.signal?.addEventListener('abort', () => ours.abort(init.signal!.reason))
      const kill = () => ours.abort(new TypeError('network error (e2e kill)'))
      w.__liveKills.push(kill)
      // O kill fica registrado mesmo após o fetch resolver: o corpo de um stream
      // SSE continua sendo lido e abortar o sinal interrompe a leitura.
      return realFetch(input, { ...init, signal: ours.signal })
    }, window.fetch)

    const RealWS = window.WebSocket
    class TrackedWebSocket extends RealWS {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols)
        if (!isLive(String(url))) return
        w.__liveKills.push(() => {
          this.close(3000, 'e2e kill')
          // Offline, o Chromium pode levar dezenas de segundos para avisar que fechou.
          this.dispatchEvent(new CloseEvent('close', { code: 1006 }))
        })
      }
    }
    window.WebSocket = TrackedWebSocket as typeof WebSocket
  })
}

/** Corta todas as conexões Live abertas na página. Retorna quantas foram cortadas. */
export async function killLiveConnections(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { __killLive: () => number }).__killLive())
}

/**
 * Cenário de reconexão em /counter: rede cai (offline + conexões cortadas), o
 * badge vira Offline; rede volta, reconecta sozinho e a ação seguinte funciona.
 */
export async function assertReconnectsAfterOffline(
  page: Page,
  setOffline: (offline: boolean) => Promise<void>,
): Promise<void> {
  await installLiveKillSwitch(page)
  await page.goto('/counter')
  const card = counterCard(page, 'Local state')
  await expect(card.getByText('Connected')).toBeVisible({ timeout: 30_000 })

  await setOffline(true)
  expect(await killLiveConnections(page), 'havia conexão Live para derrubar').toBeGreaterThan(0)
  await expect(card.getByText('Offline')).toBeVisible({ timeout: 15_000 })
  // Continua offline enquanto não há rede (as tentativas de reconexão falham).
  await page.waitForTimeout(2_000)
  await expect(card.getByText('Offline')).toBeVisible()

  await setOffline(false)
  await expect(card.getByText('Connected')).toBeVisible({ timeout: 20_000 })

  const before = await counterValue(card)
  await card.getByRole('button', { name: 'Increase Local state' }).click()
  await expect.poll(() => counterValue(card), { timeout: 10_000 }).toBe(before + 1)
}

/**
 * Quem entra em /entrar está logado no Live, sem token nenhum. Sair numa aba vale na outra sem recarregar, e
 * entrar de novo também.
 */
export async function assertFollowsSiteLogin(context: BrowserContext): Promise<void> {
  const [site, live] = [await context.newPage(), await context.newPage()]
  const status = (text: string) =>
    expect(live.getByText(text, { exact: true }).first()).toBeVisible({ timeout: 30_000 })
  const email = `live-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@x.com`

  await live.goto('/auth')
  await status('Anonymous')

  await site.goto('/entrar')
  const account = site.getByRole('form', { name: 'Criar conta' })
  await account.getByLabel('Nome').fill('Lia')
  await account.getByLabel('E-mail').fill(email)
  await account.getByLabel('Senha').fill('segredo123')
  await account.getByRole('button', { name: 'Criar conta' }).click()
  await expect(site).toHaveURL(/\/blog$/, { timeout: 30_000 })
  await status('Authenticated')
  await expect(live.getByRole('link', { name: 'Olá, Lia' })).toBeVisible()

  await site.goto('/entrar')
  await site.getByRole('button', { name: 'Sair da conta' }).click()
  await expect(site).toHaveURL(/\/$/)
  await status('Anonymous')
  await expect(live.getByRole('link', { name: 'Entrar', exact: true })).toBeVisible()
}
