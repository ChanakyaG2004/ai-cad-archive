import type { CadDocument, Part, Vec3 } from './schema'
import type { Unit } from './units'

export interface Bounds { min: Vec3; max: Vec3 }

export interface BuiltPart {
  id: string
  bounds: Bounds
  /** Translation that was applied after rotation. */
  origin: Vec3
  volume: number
  /** Disconnected pieces; more than 1 is usually a mistake. */
  pieces: number
  /** How many times the part is repeated. */
  copies: number
  positions: Float32Array
  normals: Float32Array
  indices: Uint32Array
  edges: Float32Array
}

export type ExportFormat = 'stl' | '3mf' | 'step'

/** Ollama is free and runs on this computer; Anthropic needs an API key. */
export type Provider = 'ollama' | 'anthropic'
export const RECOMMENDED_MODEL = 'qwen3.5:9b'

export interface Settings {
  unit: Unit
  bed: Vec3
  /** Build straight after speaking, without waiting for Enter. */
  autoBuild: boolean
  /** Let the AI ask when a request is too vague to build. */
  askQuestions: boolean
  provider: Provider
  /** The Ollama model to use. */
  model: string
  hasApiKey: boolean
}

export interface AppState {
  doc: CadDocument
  built: BuiltPart[]
  canUndo: boolean
  canRedo: boolean
  fileName: string
  dirty: boolean
  busy: boolean
  /** Changes when a different document is loaded. */
  docKey: number
}

export type ChatEvent =
  | { type: 'text'; text: string }
  | { type: 'status'; text: string }
  | { type: 'question'; text: string; options: string[] }
  | { type: 'assumptions'; items: string[] }

export type Result = { ok: true } | { ok: false; error: string; openSettings?: boolean; cancelled?: boolean }

/** Whether a request could run right now, and if not, what the user has to set up first. */
export type AiStatus = 'ready' | 'no-ollama' | 'no-model' | 'needs-key'

export type VoiceAccess = 'ready' | 'needs-model' | 'denied'
export type Transcript = { ok: true; text: string } | { ok: false; error: string }

export type MenuCommand = 'undo' | 'redo' | 'settings' | 'fit'

export interface Api {
  getState(): Promise<AppState>
  getSettings(): Promise<Settings>
  /** Models installed in Ollama, or null if it isn't running. */
  listModels(): Promise<string[] | null>
  saveSettings(patch: { autoBuild?: boolean; askQuestions?: boolean; unit?: Unit; bed?: Vec3; provider?: Provider; model?: string; apiKey?: string }): Promise<Settings>
  chat(text: string, selectedId: string | null): Promise<Result>
  cancelChat(): Promise<void>
  /** The user is about to ask for something, so get the AI ready. */
  prepareAi(): Promise<void>
  aiStatus(): Promise<AiStatus>
  /** Has Ollama download the chosen model. */
  installModel(): Promise<Result>
  onModelProgress(fn: (fraction: number) => void): () => void
  putPart(part: Part): Promise<Result>
  deletePart(id: string): Promise<Result>
  /** Checks for the speech model, then asks for the microphone if that hasn't been decided. */
  voiceAccess(): Promise<VoiceAccess>
  downloadVoice(): Promise<Result>
  openMicSettings(): Promise<void>
  /** 16 kHz mono 16-bit audio. */
  transcribe(audio: ArrayBuffer): Promise<Transcript>
  onVoiceProgress(fn: (fraction: number) => void): () => void
  /** Opens a model dropped on the window, asking first if there are unsaved changes. */
  openFile(file: File): Promise<void>
  undo(): Promise<Result>
  redo(): Promise<Result>
  exportModel(format: ExportFormat, partIds: string[] | null): Promise<Result>
  onState(fn: (state: AppState) => void): () => void
  onChat(fn: (event: ChatEvent) => void): () => void
  onMenu(fn: (command: MenuCommand) => void): () => void
}
