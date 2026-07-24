/** SEC fair-access requires a descriptive UA with a contact email. */
const DEFAULT_UA =
  process.env.SEC_USER_AGENT ?? 'Catalyst Research research@catalyst.local'

/** SEC fair-access: stay under 10 req/s. */
const MIN_INTERVAL_MS = 120

let lastRequestAt = 0
let chain: Promise<void> = Promise.resolve()

async function throttle(): Promise<void> {
  const run = chain.then(async () => {
    const wait = Math.max(0, MIN_INTERVAL_MS - (Date.now() - lastRequestAt))
    if (wait > 0) await new Promise((r) => setTimeout(r, wait))
    lastRequestAt = Date.now()
  })
  chain = run.catch(() => {})
  await run
}

export async function secFetch(url: string): Promise<Response> {
  await throttle()
  const res = await fetch(url, {
    headers: {
      'User-Agent': DEFAULT_UA,
      Accept: 'application/json, text/plain, */*',
    },
  })
  if (!res.ok) {
    throw new Error(`SEC ${res.status} ${res.statusText}: ${url}`)
  }
  return res
}

export async function secJson<T>(url: string): Promise<T> {
  const res = await secFetch(url)
  return (await res.json()) as T
}

export async function secText(url: string): Promise<string> {
  await throttle()
  const res = await fetch(url, {
    headers: {
      'User-Agent': DEFAULT_UA,
      Accept: 'text/html, text/plain, */*',
    },
  })
  if (!res.ok) {
    throw new Error(`SEC ${res.status} ${res.statusText}: ${url}`)
  }
  return res.text()
}
