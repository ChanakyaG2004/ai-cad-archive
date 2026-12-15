import { app } from 'electron'
import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'

const MAX_BYTES = 1_000_000
let path: string | null = null

/** The log file, in the system's usual place for app logs. Help > Show Log File opens it. */
export function logPath(): string {
  if (!path) {
    const dir = app.getPath('logs')
    mkdirSync(dir, { recursive: true })
    path = join(dir, 'main.log')
  }
  return path
}

const describe = (value: unknown): string =>
  value instanceof Error ? (value.stack ?? `${value.name}: ${value.message}`) : typeof value === 'string' ? value : JSON.stringify(value)

/**
 * Appends one line. Never throws: a full disk or a locked file must not break the app.
 * What the user asked for is never written, only what went wrong.
 */
export function log(level: 'info' | 'warn' | 'error', message: string, detail?: unknown) {
  try {
    const file = logPath()
    try {
      // One older file is kept, so a report can include what led up to the problem.
      if (statSync(file).size > MAX_BYTES) renameSync(file, `${file}.1`)
    } catch { /* not created yet */ }
    const line = `${new Date().toISOString()} ${level.toUpperCase()} ${message}${detail === undefined ? '' : ` ${describe(detail)}`}\n`
    appendFileSync(file, line)
    if (!app.isPackaged) process.stderr.write(line)
  } catch { /* nowhere left to report it */ }
}
