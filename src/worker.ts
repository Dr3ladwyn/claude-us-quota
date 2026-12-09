import type { OrcaWorkerApi } from 'orca/worker'
import type { QuotaState, QuotaWindow } from './protocol'

const POLL_MS = 60_000

async function readQuotaUrl(orca: OrcaWorkerApi): Promise<string> {
  const raw = await (orca.settings as { get: (k?: string) => Promise<unknown> }).get()
  if (raw && typeof raw === 'object' && 'quotaUrl' in raw) {
    const val = (raw as { quotaUrl?: unknown }).quotaUrl
    return typeof val === 'string' ? val.trim() : ''
  }
  return ''
}

async function fetchQuota(orca: OrcaWorkerApi): Promise<QuotaState> {
  const url = await readQuotaUrl(orca)
  if (!url) {
    return { status: 'unconfigured', windows: [] }
  }
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8_000) })
    if (!res.ok) {
      return { status: 'error', windows: [], error: `HTTP ${res.status}` }
    }
    const data = (await res.json()) as { fetched_at?: string; windows?: QuotaWindow[] }
    if (!Array.isArray(data.windows)) {
      return { status: 'error', windows: [], error: 'Invalid quota JSON' }
    }
    return { status: 'ok', fetchedAt: data.fetched_at, windows: data.windows }
  } catch (err) {
    return { status: 'error', windows: [], error: err instanceof Error ? err.message : String(err) }
  }
}

export default function activate(orca: OrcaWorkerApi): void {
  let latest: QuotaState = { status: 'unconfigured', windows: [] }

  const refresh = async (): Promise<QuotaState> => {
    latest = await fetchQuota(orca)
    orca.panels.post('quota.updated', latest)
    return latest
  }

  orca.panels.handle('quota.get', async () => {
    if (latest.status === 'unconfigured') return refresh()
    return latest
  })

  orca.panels.handle('quota.refresh', async () => refresh())

  setInterval(() => {
    void refresh()
  }, POLL_MS)
}
