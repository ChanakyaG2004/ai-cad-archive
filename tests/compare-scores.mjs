// Compares two scorecards from tests/local-ai.test.ts (EVAL_SCORES=file.json):
//   node tests/compare-scores.mjs before.json after.json
// A case only counts as better or worse when its pass rate changed by more than one run could by luck.
import { readFileSync } from 'node:fs'

const [before, after] = process.argv.slice(2).map((f) => JSON.parse(readFileSync(f, 'utf8')))
if (!before || !after) {
  console.error('Usage: node tests/compare-scores.mjs before.json after.json')
  process.exit(1)
}
const key = (s) => `${s.group}: ${s.name}`
const rate = (s) => s.passes / s.runs
const old = new Map(before.scores.map((s) => [key(s), s]))
const total = (scores) => {
  const runs = scores.reduce((n, s) => n + s.runs, 0)
  return runs ? Math.round((scores.reduce((n, s) => n + s.passes, 0) / runs) * 100) : 0
}

const rows = { better: [], worse: [], new: [] }
for (const s of after.scores) {
  const was = old.get(key(s))
  if (!was) { rows.new.push(`  ${s.passes}/${s.runs}  ${key(s)}`); continue }
  const change = rate(s) - rate(was)
  // One run either way is within what luck alone does at a few runs per case.
  const noise = 1 / Math.min(s.runs, was.runs)
  const line = `  ${was.passes}/${was.runs} -> ${s.passes}/${s.runs}  ${key(s)}`
  if (change > noise - 1e-9) rows.better.push(line)
  else if (-change > noise - 1e-9) rows.worse.push(line)
}
const shared = after.scores.filter((s) => old.has(key(s)))
console.log(`${before.model} (${before.date.slice(0, 16)}) -> ${after.model} (${after.date.slice(0, 16)})`)
console.log(`Pass rate on the same cases: ${total(shared.map((s) => old.get(key(s))))}% -> ${total(shared)}%`)
for (const [label, list] of Object.entries(rows)) if (list.length) console.log(`\n${label[0].toUpperCase() + label.slice(1)}:\n${list.join('\n')}`)
if (!rows.better.length && !rows.worse.length) console.log('\nNo case changed by more than luck alone could explain.')
