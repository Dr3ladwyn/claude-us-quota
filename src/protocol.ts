export interface QuotaWindow {
  label: string
  used_percent: number
  resets_at?: string
}

export interface QuotaState {
  status: 'ok' | 'unconfigured' | 'error'
  fetchedAt?: string
  windows: QuotaWindow[]
  error?: string
}

declare module 'orca' {
  interface PluginRequests {
    'quota.get': { output: QuotaState }
    'quota.refresh': { output: QuotaState }
  }
  interface PluginPanelEvents {
    'quota.updated': QuotaState
  }
}
