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

export function formatResetShort(iso?: string, nowMs = Date.now()): string {
  if (!iso) return ''
  const ms = Date.parse(iso) - nowMs
  if (!Number.isFinite(ms)) return ''
  if (ms <= 0) return '↻now'
  const mins = Math.ceil(ms / 60_000)
  if (mins < 60) return `↻${mins}m`
  const h = Math.floor(mins / 60)
  const m = mins % 60
  if (h < 24) return m > 0 ? `↻${h}h${m}m` : `↻${h}h`
  const d = Math.floor(h / 24)
  const rh = h % 24
  return rh > 0 ? `↻${d}d${rh}h` : `↻${d}d`
}

function formatPct(value: number): string {
  const pct = Math.max(0, Math.min(100, Number(value) || 0))
  return `${pct < 10 && pct % 1 !== 0 ? pct.toFixed(1) : Math.round(pct)}%`
}

function remainingPct(usedPercent: number): number {
  return Math.max(0, Math.min(100, 100 - (Number(usedPercent) || 0)))
}

export function buildStatusPatch(
  state: QuotaState,
  nowMs = Date.now(),
): { text: string; tone: string; tooltip: string } {
  if (state.status === 'unconfigured') {
    return {
      text: 'Claude US: set URL',
      tone: 'neutral',
      tooltip: 'Set Quota JSON URL in Settings → Plugins → Claude US Quota',
    }
  }
  if (state.status === 'error') {
    return {
      text: 'Claude US: err',
      tone: 'warning',
      tooltip: `Claude US Quota error: ${state.error ?? 'Unknown'}`.slice(0, 256),
    }
  }

  const session = state.windows.find((w) => w.label === 'Current session')
  const week = state.windows.find((w) => w.label === 'Current week')
  const sessionRem = session ? remainingPct(session.used_percent) : 100
  const weekRem = week ? remainingPct(week.used_percent) : 100
  const parts: string[] = []
  if (session) {
    const reset = formatResetShort(session.resets_at, nowMs)
    parts.push(`5h ${formatPct(sessionRem)}${reset ? ` ${reset}` : ''}`)
  } else if (state.windows.length > 0) {
    parts.push('5h 100%')
  }
  if (week) {
    const reset = formatResetShort(week.resets_at, nowMs)
    parts.push(`7d ${formatPct(weekRem)}${reset ? ` ${reset}` : ''}`)
  }

  const text = (parts.length ? `Claude US ${parts.join(' · ')}` : 'Claude US ?').slice(0, 64)
  const minRem = Math.min(sessionRem, weekRem)
  const tone = minRem <= 0 ? 'danger' : minRem <= 20 ? 'warning' : 'success'

  const tooltipParts: string[] = []
  if (!session && state.windows.length > 0) {
    tooltipParts.push('Current session: 100% left (idle)')
  }
  for (const w of state.windows) {
    const reset = formatResetShort(w.resets_at, nowMs)
    tooltipParts.push(`${w.label}: ${formatPct(remainingPct(w.used_percent))} left${reset ? ` (${reset})` : ''}`)
  }
  const tooltip = tooltipParts.join(' · ').slice(0, 256)

  return { text, tone, tooltip }
}

async function updateStatusBar(orca: OrcaWorkerApi, state: QuotaState): Promise<void> {
  const host = (orca as unknown as {
    host?: { call: (method: string, params: Record<string, unknown>) => Promise<unknown> }
  }).host
  if (!host?.call) return

  const patch = buildStatusPatch(state)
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
