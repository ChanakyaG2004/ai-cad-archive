import { rename, writeFile } from 'node:fs/promises'

/** Write beside the target, then swap, so a crash never leaves a half-written file. */
export async function writeSafely(path: string, data: string | Uint8Array) {
  const temp = `${path}.tmp-${process.pid}`
  await writeFile(temp, data)
  await rename(temp, path)
}
