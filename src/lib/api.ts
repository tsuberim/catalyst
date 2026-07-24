function apiErrorMessage(res: Response, bodyText: string): string {
  const trimmed = bodyText.trim()
  if (trimmed) {
    try {
      const body = JSON.parse(trimmed) as { error?: string }
      if (body.error) return body.error
    } catch {
      if (!trimmed.startsWith('<')) {
        if (res.status === 404) {
          return 'Resource not found. Restart dev (`npm run dev`) if routes were recently added.'
        }
        return trimmed
      }
    }
  }
  if (res.status === 404) {
    return 'Resource not found. Restart dev (`npm run dev`) if routes were recently added.'
  }
  return `${res.status} ${res.statusText}`.trim()
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init)
  if (!res.ok) {
    const bodyText = await res.text()
    throw new Error(apiErrorMessage(res, bodyText))
  }
  return res.json() as Promise<T>
}
