import { describe, expect, it } from 'vitest'

import { buildBankOptions, canonicalBankName } from '../constants/supportedBanks'

describe('supported bank names', () => {
  it.each([
    ['HDFC', 'HDFC Bank'],
    ['IDFC', 'IDFC FIRST Bank'],
    ['IDFC First Bank', 'IDFC FIRST Bank'],
    ['DCB', 'DCB Bank'],
    ['SBI', 'State Bank of India'],
  ])('canonicalizes %s to %s', (input, expected) => {
    expect(canonicalBankName(input)).toBe(expected)
  })

  it('includes major Indian banks and the detected bank in the searchable options', () => {
    const options = buildBankOptions('DCB Bank')

    expect(options).toContain('Axis Bank')
    expect(options).toContain('Bank of Baroda')
    expect(options).toContain('HDFC Bank')
    expect(options).toContain('IDFC FIRST Bank')
    expect(options).toContain('DCB Bank')
    expect(options).toContain('State Bank of India')
    expect(options).not.toContain('Other / Not listed')
  })
})
