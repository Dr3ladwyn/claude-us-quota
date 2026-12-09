import type { OrcaWorkerApi } from 'orca/worker'
import type { QuotaState, QuotaWindow } from './protocol'

const POLL_MS = 60_000
const STATUS_ITEM_ID = 'claude-us-quota'

async function readQuotaUrl(orca: OrcaWorkerApi): Promise<string> {
  const raw = await (orca.settings as { get: (k?: string) => Promise<unknown> }).get()
  if (raw && typeof raw === 'object' && 'quotaUrl' in raw) {
    const val = (raw as { quotaUrl?: unknown }).quotaUrl
    return typeof val === 'string' ? val.trim() : ''
  }
  return ''
}

function formatResetShort(iso?: string): string {
  if (!iso) return ''
  const ms = Date.parse(iso) - Date.now()
  if (!Number.isFinite(ms)) return ''
  const mins = Math.max(0, Math.ceil(ms / 60_000))
  if (mins < 60) return `↻${mins}m`
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return m > 0 ? `↻${h}h${m}m` : `↻${h}h`
}

function formatPct(value: number): string {
  const pct = Math.max(0, Math.min(100, Number(value) || 0))
  return `${pct < 10 && pct % 1 !== 0 ? pct.toFixed(1) : Math.round(pct)}%`
}

async function updateStatusBar(orca: OrcaWorkerApi, state: QuotaState): Promise<void> {
  const host = (orca as unknown as {
    host?: { call: (method: string, params: Record<string, unknown>) => Promise<unknown> }
  }).host
  if (!host?.call) return

  let patch: { text: string; tone: string; tooltip: string }
  if (state.status === 'unconfigured') {
    patch = {
      text: 'Claude US: set URL',
      tone: 'neutral',
      tooltip: 'Set Quota JSON URL in Settings → Plugins → Claude US Quota',
    }
  } else if (state.status === 'error') {
    patch = {
      text: 'Claude US: err',
      tone: 'warning',
      tooltip: `Claude US Quota error: ${state.error ?? 'Unknown'}`.slice(0, 256),
    }
  } else {
    const session = state.windows.find((w) => w.label === 'Current session')
    const week = state.windows.find((w) => w.label === 'Current week')
    const parts: string[] = []
    if (session) {
      const reset = formatResetShort(session.resets_at)
      parts.push(`5h ${formatPct(session.used_percent)}${reset ? ` ${reset}` : ''}`)
    } else if (state.windows.length > 0) {
      parts.push('5h 0%')
    }
    if (week) {
      parts.push(`7d ${formatPct(week.used_percent)}`)
    }
    const text = (parts.length ? `Claude US ${parts.join(' · ')}` : 'Claude US ?').slice(0, 64)
    const maxPct = Math.max(session?.used_percent ?? 0, week?.used_percent ?? 0)
    const tone = maxPct >= 100 ? 'danger' : maxPct >= 80 ? 'warning' : 'success'
    const tooltip = state.windows
      .map((w) => `${w.label}: ${formatPct(w.used_percent)}${w.resets_at ? ` (${formatResetShort(w.resets_at)})` : ''}`)
      .join(' · ')
      .slice(0, 256)
    patch = { text, tone, tooltip }
  }

  try {
    await host.call('statusBar.update', { id: STATUS_ITEM_ID, ...patch })
  } catch (err) {
    orca.log?.(`statusBar.update failed: ${err instanceof Error ? err.message : String(err)}`)
  }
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
    await updateStatusBar(orca, latest)
    orca.panels.post('quota.updated', latest)
    return latest
  }

  orca.panels.handle('quota.get', async () => {
    if (latest.status === 'unconfigured') return refresh()
    return latest
  })

  orca.panels.handle('quota.refresh', async () => refresh())

  const settings = orca.settings as unknown as { onDidChange?: (cb: () => void) => void }
  settings.onDidChange?.(() => {
    void refresh()
  })

  void refresh()
  setInterval(() => {
    void refresh()
  }, POLL_MS)
}
