import { describe, expect, it } from 'vitest'
import { formatLength, parseLength } from '../src/shared/units'

describe('parseLength', () => {
  it.each([
    [10, 10], ['10', 10], ['10mm', 10], ['2.5 cm', 25], ['1 ft', 304.8], ['2 foot', 609.6], ['1 in', 25.4],
    ['3/4 in', 19.05], ['1 1/2 in', 38.1], ['1-1/2"', 38.1], [`1' 6"`, 457.2], ['1 ft 6 in', 457.2],
    ['-3/4in', -19.05], ['.5in', 12.7], ['0', 0]
  ])('%s is %d mm', (text, mm) => expect(parseLength(text)).toBe(mm))

  it.each(['', 'abc', '5 bananas', '1 ft 6', '1/0', '--5', '1e5'])('rejects %j', (text) =>
    expect(parseLength(text)).toBeNull())

  it('uses the default unit only for bare numbers', () => {
    expect(parseLength('2', 'in')).toBe(50.8)
    expect(parseLength('2mm', 'in')).toBe(2)
  })
  it('formats', () => {
    expect(formatLength(304.8, 'in')).toBe('12')
    expect(formatLength(19.05, 'mm')).toBe('19.05')
  })
})
