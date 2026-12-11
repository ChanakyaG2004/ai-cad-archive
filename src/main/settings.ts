import { app, safeStorage } from 'electron'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { RECOMMENDED_MODEL, type Settings } from '../shared/types'

const schema = z.object({
  unit: z.enum(['mm', 'in']).catch('mm'),
  bed: z.tuple([z.number().min(10).max(5000), z.number().min(10).max(5000), z.number().min(10).max(5000)]).catch([256, 256, 256]),
  autoBuild: z.boolean().catch(true),
  askQuestions: z.boolean().catch(true),
  provider: z.enum(['ollama', 'anthropic']).catch('ollama'),
  model: z.string().min(1).max(200).catch(RECOMMENDED_MODEL),
  /** Encrypted with a key held in the macOS Keychain / Windows DPAPI. */
  encryptedKey: z.string().optional().catch(undefined)
})

export class SettingsStore {
  private path = join(app.getPath('userData'), 'settings.json')
  private data = this.read()

  private read() {
    try {
      return schema.parse(JSON.parse(readFileSync(this.path, 'utf8')))
    } catch {
      return schema.parse({})
    }
  }

  view(): Settings {
    const { unit, bed, autoBuild, askQuestions, provider, model, encryptedKey } = this.data
    return { unit, bed, autoBuild, askQuestions, provider, model, hasApiKey: Boolean(encryptedKey || process.env.ANTHROPIC_API_KEY) }
  }

  /** The key never leaves the main process. */
  apiKey(): string | null {
    if (this.data.encryptedKey) {
      try {
        return safeStorage.decryptString(Buffer.from(this.data.encryptedKey, 'base64'))
      } catch {
        return process.env.ANTHROPIC_API_KEY ?? null
      }
    }
    return process.env.ANTHROPIC_API_KEY ?? null
  }

  save(patch: { unit?: unknown; bed?: unknown; autoBuild?: unknown; askQuestions?: unknown; provider?: unknown; model?: unknown; apiKey?: unknown }): Settings {
    const next = { ...this.data }
    if (patch.unit !== undefined) next.unit = schema.shape.unit.parse(patch.unit)
    if (patch.bed !== undefined) next.bed = schema.shape.bed.parse(patch.bed)
    if (patch.autoBuild !== undefined) next.autoBuild = schema.shape.autoBuild.parse(patch.autoBuild)
    if (patch.askQuestions !== undefined) next.askQuestions = schema.shape.askQuestions.parse(patch.askQuestions)
    if (patch.provider !== undefined) next.provider = schema.shape.provider.parse(patch.provider)
    if (patch.model !== undefined) next.model = schema.shape.model.parse(patch.model)
    if (typeof patch.apiKey === 'string') {
      const key = patch.apiKey.trim()
      if (key && !safeStorage.isEncryptionAvailable()) throw new Error("This computer can't store the key securely.")
      next.encryptedKey = key ? safeStorage.encryptString(key).toString('base64') : undefined
    }
    writeFileSync(this.path, JSON.stringify(next, null, 2), { mode: 0o600 })
    this.data = next
    return this.view()
  }
}
