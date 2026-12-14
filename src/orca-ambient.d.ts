declare module 'orca' {
  export interface PluginRequests {}
  export interface PluginPanelEvents {}
}

declare module 'orca/worker' {
  import type { PluginPanelEvents, PluginRequests } from 'orca'

  export interface OrcaHostApi {
    call<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T>
  }

  export interface OrcaStorageApi {
    get<T = unknown>(key: string): Promise<T | undefined>
    set<T = unknown>(key: string, value: T): Promise<void>
    delete?(key: string): Promise<void>
  }

  export interface OrcaSettingsApi {
    get<T = unknown>(key: string): Promise<T | undefined>
    getAll?(): Promise<Record<string, unknown>>
    onChange?(listener: (changes: Record<string, unknown>) => void): () => void
  }

  export interface OrcaPanelsApi {
    handle<K extends keyof PluginRequests>(
      method: K,
      handler: (
        input: PluginRequests[K] extends { input: infer I } ? I : undefined
      ) => Promise<PluginRequests[K] extends { output: infer O } ? O : unknown> | (PluginRequests[K] extends { output: infer O } ? O : unknown)
    ): void
    post<K extends keyof PluginPanelEvents>(event: K, payload: PluginPanelEvents[K]): void
  }

  export interface OrcaCommandsApi {
    register(id: string, handler: (...args: unknown[]) => unknown): void
  }

  export interface OrcaEventsApi {
    on(event: string, handler: (payload: unknown) => void): void
  }

  export interface OrcaLogger {
    info?(...args: unknown[]): void
    warn?(...args: unknown[]): void
    error?(...args: unknown[]): void
  }

  export interface OrcaWorkerApi {
    host: OrcaHostApi
    storage: OrcaStorageApi
    settings: OrcaSettingsApi
    panels: OrcaPanelsApi
    commands: OrcaCommandsApi
    events: OrcaEventsApi
    log?: OrcaLogger
  }
}
