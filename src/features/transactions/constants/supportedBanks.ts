/**
 * Bank names shared by the statement import flows.
 *
 * Maps the backend `bankId` (returned by the PDF parse endpoint) to a canonical
 * display name. The selector uses a static list of major Indian banks; banks
 * not listed can be entered through the "Other / Not listed" option.
 *
 * The PDF-supported entries in BANK_DISPLAY_NAMES must match the backend
 * registry's `displayName` values.
 */

/** bankId (backend) → canonical display name. */
export const BANK_DISPLAY_NAMES: Record<string, string> = {
  dcb: 'DCB Bank',
  idfc_first: 'IDFC FIRST Bank',
  hdfc: 'HDFC Bank',
  standard_chartered: 'Standard Chartered',
  kotak: 'Kotak Mahindra Bank',
  sbi: 'State Bank of India',
}

/** Major Indian banks included in the shared searchable selector. */
export const CANONICAL_BANK_NAMES: string[] = [
  'Axis Bank',
  'Bandhan Bank',
  'Bank of Baroda',
  'Bank of India',
  'Bank of Maharashtra',
  'Canara Bank',
  'Central Bank of India',
  'City Union Bank',
  'DCB Bank',
  'HDFC Bank',
  'HSBC Bank',
  'ICICI Bank',
  'IDFC FIRST Bank',
  'Indian Bank',
  'Indian Overseas Bank',
  'IndusInd Bank',
  'Kotak Mahindra Bank',
  'Punjab National Bank',
  'RBL Bank',
  'Standard Chartered',
  'State Bank of India',
  'UCO Bank',
  'Union Bank of India',
  'Yes Bank',
]

export const OTHER_BANK_OPTION = 'Other / Not listed'

const LEGACY_BANK_IDS: Record<string, string> = {
  dcb: 'dcb',
  hdfc: 'hdfc',
  idfc: 'idfc_first',
  sbi: 'sbi',
}

const CANONICAL_NAMES_BY_KEY = new Map(CANONICAL_BANK_NAMES.map(name => [name.toLowerCase(), name]))

/** Resolve a bankId to its canonical display name, falling back to the id. */
export const bankDisplayName = (bankId: string): string => BANK_DISPLAY_NAMES[bankId] ?? bankId

/** Resolve known aliases and display-name casing to a canonical bank name. */
export const canonicalBankName = (name: string): string => {
  const trimmed = name.trim().replace(/\s+/g, ' ')
  const key = trimmed.toLowerCase()
  const legacyBankId = LEGACY_BANK_IDS[key]
  return (legacyBankId ? BANK_DISPLAY_NAMES[legacyBankId] : undefined) ?? CANONICAL_NAMES_BY_KEY.get(key) ?? trimmed
}

/**
 * Build the bank-selector options from the static list. The detected bank's
 * canonical name is guaranteed present.
 */
export const buildBankOptions = (detectedName?: string): string[] => {
  const seen = new Map<string, string>() // lowercased → original casing (first seen wins)
  const add = (name: string): void => {
    const trimmed = canonicalBankName(name)
    if (!trimmed) return
    const key = trimmed.toLowerCase()
    if (!seen.has(key)) seen.set(key, trimmed)
  }

  if (detectedName) add(detectedName)
  CANONICAL_BANK_NAMES.forEach(add)

  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b))
}
