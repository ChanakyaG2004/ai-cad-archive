import { expect, it } from 'vitest'
import { missingAmount, pickOption } from '../src/shared/vague'

it.each([
  ['make this thinner', 'How much thinner?'], ['Make it bigger.', 'How much bigger?'], ['make the left post taller', 'How much taller?'],
  ['change the hole size', 'What should it be?'], ['resize it', 'What should it be?']
])('%s: asks', (text, question) => expect(missingAmount(text, 'mm')?.text).toBe(question))

it.each([
  'make it 5 mm taller', 'make it twice as big', 'make it half as tall', 'make it five millimeters wider', 'make it a bit thicker',
  'make it wider than the base', 'change it to a cylinder', 'change the corners so they are round', 'add a hole', 'make a box',
  'make the lid thicker so that it matches the walls of the box below it'
])('%s: does not ask', (text) => expect(missingAmount(text, 'mm')).toBeNull())

it('offers amounts in the unit on screen', () => expect(missingAmount('longer', 'in')?.options[0]).toBe('1/16 in'))

it('understands "the second one"', () => {
  const options = ['1 mm', '2 mm', '5 mm']
  expect(pickOption('The second one.', options)).toBe('2 mm')
  expect(pickOption('last', options)).toBe('5 mm')
  expect(pickOption('the fourth one', options)).toBe('the fourth one')
  expect(pickOption('the first one on the left', options)).toBe('the first one on the left')
})
