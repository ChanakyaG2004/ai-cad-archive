/** Ollama turns the schema into a grammar. Keep the structure; drop limits that bloat it (zod still enforces them). */
export function grammarSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(grammarSchema)
  if (!node || typeof node !== 'object') return node
  // Ollama has no tuples. All of ours hold one type, so "exactly n items" means the same.
  if ('prefixItems' in node) {
    const items = node.prefixItems as unknown[]
    return { type: 'array', items: grammarSchema(items[0]), minItems: items.length, maxItems: items.length }
  }
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(node)) {
    if (['default', 'description', 'pattern', 'minLength', 'maxLength', 'minimum', 'maximum'].includes(k)) continue
    if ((k === 'maxItems' || k === 'minItems') && (v as number) > 4) continue
    out[k === 'oneOf' ? 'anyOf' : k] = grammarSchema(v)
  }
  return out
}
