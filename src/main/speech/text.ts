/**
 * Vocabulary only, with no example commands or sizes. An earlier hint that said
 * "15 mm taller" made Whisper hear "fifty" as "15".
 */
export const VOICE_HINT =
  'Commands for a 3D printing CAD app, with sizes in mm, inches and feet. ' +
  'Words used: chamfer, fillet, countersunk, counterbore, clearance hole, M3, M4, M5, bore, flange, washer, bracket.'

export function cleanTranscript(text: string): string {
  return text
    .replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*/g, ' ') // "[BLANK_AUDIO]", "(music)"
    .replace(/(\d)(M\d)/g, '$1 $2') // "4M3 holes" is four M3 holes
    .replace(/\s+/g, ' ')
    .trim()
}
