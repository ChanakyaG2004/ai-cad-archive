import { expect, it } from 'vitest'
import type { Part } from '../src/shared/schema'
import { partLabels, unclearPart } from '../src/shared/which'

const part = (id: string, name: string) => ({ id, name }) as Part
const posts = [part('a', 'Left post'), part('b', 'Right post'), part('c', 'Base plate')]
const unclear = (text: string, parts = posts, selected: string | null = null) => unclearPart(text, parts, selected).map((p) => p.id)

it('notices when a name fits two parts', () => {
  expect(unclear('delete the post')).toEqual(['a', 'b'])
  expect(unclear('Make that post 5 mm taller.')).toEqual(['a', 'b'])
  expect(unclear('make the box wider', [part('box_1', 'Box 1'), part('box_2', 'Box 2')])).toEqual(['box_1', 'box_2'])
})
it('stays quiet when it is clear', () => {
  expect(unclear('delete the left post')).toEqual([])
  expect(unclear('delete the post on the right')).toEqual([])
  expect(unclear('delete the post', posts, 'a')).toEqual([])
  expect(unclear('delete the plate')).toEqual([])
  expect(unclear('delete all the posts')).toEqual([])
  expect(unclear('add a post')).toEqual([])
  expect(unclear('make the box 2 mm taller', [part('box_1', 'Box'), part('lid', 'Lid')])).toEqual([])
})
it('tells same-named parts apart', () => {
  expect(partLabels([part('p1', 'Post'), part('p2', 'Post'), part('x', 'Lid')])).toEqual(['Post (p1)', 'Post (p2)', 'Lid'])
})
