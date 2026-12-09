import { atom, Badge, Button, Heading, plugin, read, Row, set, Stack, Text, type PanelContext } from 'orca'
import type { QuotaState } from './protocol'

const state = atom<QuotaState>({ status: 'unconfigured', windows: [] })
const loading = atom(false)

function formatReset(iso?: string): string {
  if (!iso) return ''
  const ms = Date.parse(iso) - Date.now()
  if (!Number.isFinite(ms)) return ''
  const mins = Math.max(0, Math.ceil(ms / 60_000))
  if (mins < 60) return `resets in ${mins}m`
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return m > 0 ? `resets in ${h}h ${m}m` : `resets in ${h}h`
}

function toneFor(pct: number): 'neutral' | 'accent' | 'warning' | 'danger' | 'success' {
  if (pct >= 100) return 'danger'
  if (pct >= 80) return 'warning'
  return 'success'
}

async function refresh(): Promise<void> {
  set(loading, true)
  try {
    const next = await plugin.request('quota.refresh')
    set(state, next)
  } finally {
    set(loading, false)
  }
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(plugin.on('quota.updated', (next) => set(state, next)))
  void plugin.request('quota.get').then((next) => set(state, next))
  const timer = setInterval(() => void refresh(), 60_000)
  ctx.subscriptions.push(() => clearInterval(timer))
}

export default function Panel() {
  const current = read(state)
  const busy = read(loading)

  return (
    <Stack gap="md">
      <Row justify="between">
        <Heading>Claude US Quota</Heading>
        <Button onPress={() => void refresh()}>{busy ? 'Loading…' : 'Refresh'}</Button>
      </Row>

      {current.status === 'unconfigured' && (
        <Text muted size="xs">
          Set Quota JSON URL in Settings → Plugins → Claude US Quota, then press Refresh.
        </Text>
      )}

      {current.status === 'error' && (
        <Text size="xs">Error: {current.error ?? 'Unknown error'}</Text>
      )}

      {current.windows.map((w) => {
        const pct = Math.max(0, Math.min(100, Number(w.used_percent) || 0))
        const pctText = `${pct < 10 && pct % 1 !== 0 ? pct.toFixed(1) : Math.round(pct)}%`
        const reset = formatReset(w.resets_at)
        return (
          <Stack gap="xs">
            <Row justify="between">
              <Text>{w.label}</Text>
              <Badge tone={toneFor(pct)}>{pctText}</Badge>
            </Row>
            {reset ? (
              <Text muted size="xs">
                {reset}
              </Text>
            ) : null}
          </Stack>
        )
      })}

      {current.fetchedAt ? (
        <Text muted size="xs">
          Observed: {current.fetchedAt}
        </Text>
      ) : null}
    </Stack>
  )
}
