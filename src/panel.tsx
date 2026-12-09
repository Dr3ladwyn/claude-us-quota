import { atom, Badge, Button, Heading, plugin, read, Row, set, Stack, Text, type PanelContext } from 'orca'
import type { QuotaState } from './protocol'

const state = atom<QuotaState>({ status: 'unconfigured', windows: [] })
const loading = atom(false)

function formatReset(iso?: string): string {
  if (!iso) return ''
  const ms = Date.parse(iso) - Date.now()
  if (!Number.isFinite(ms)) return ''
  if (ms <= 0) return 'resetting'
  const mins = Math.ceil(ms / 60_000)
  if (mins < 60) return `resets in ${mins}m`
  const h = Math.floor(mins / 60)
  const m = mins % 60
  if (h < 24) return m > 0 ? `resets in ${h}h ${m}m` : `resets in ${h}h`
  const d = Math.floor(h / 24)
  const rh = h % 24
  return rh > 0 ? `resets in ${d}d ${rh}h` : `resets in ${d}d`
}

function toneFor(rem: number): 'neutral' | 'accent' | 'warning' | 'danger' | 'success' {
  if (rem <= 0) return 'danger'
  if (rem <= 20) return 'warning'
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
  const hasSession = current.windows.some((w) => w.label === 'Current session')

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

      {current.status === 'ok' && !hasSession && current.windows.length > 0 && (
        <Stack gap="xs">
          <Row justify="between">
            <Text>Current session</Text>
            <Badge tone="success">100% left</Badge>
          </Row>
          <Text muted size="xs">
            idle (starts on next request)
          </Text>
        </Stack>
      )}

      {current.windows.map((w) => {
        const rem = Math.max(0, Math.min(100, 100 - (Number(w.used_percent) || 0)))
        const pctText = `${rem < 10 && rem % 1 !== 0 ? rem.toFixed(1) : Math.round(rem)}%`
        const reset = formatReset(w.resets_at)
        return (
          <Stack gap="xs">
            <Row justify="between">
              <Text>{w.label}</Text>
              <Badge tone={toneFor(rem)}>{pctText} left</Badge>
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
