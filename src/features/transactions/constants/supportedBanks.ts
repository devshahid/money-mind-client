/**
 * Canonical supported-bank display names for the PDF import bank selector.
 *
 * Maps the backend `bankId` (returned by the parse endpoint) to a single
 * canonical display name so the SAME bank always stores the SAME `bankName`
 * string — avoiding free-text duplication ("IDFC" vs "Idfc First Bank") without
 * a `bankId` migration. The client unions these names with the user's existing
 * bank names (from GET /transaction-logs/bank-names) to populate the selector.
 *
 * Keep in sync with the backend registry's `displayName` values.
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

/** The canonical display names, for seeding the bank selector. */
export const CANONICAL_BANK_NAMES: string[] = Object.values(BANK_DISPLAY_NAMES)

/** Resolve a bankId to its canonical display name, falling back to the id. */
export const bankDisplayName = (bankId: string): string => BANK_DISPLAY_NAMES[bankId] ?? bankId

/**
 * Build the bank-selector option list: canonical names ∪ the user's existing
 * names, de-duplicated (case-insensitively) and sorted, with the detected bank's
 * canonical name guaranteed present.
 */
export const buildBankOptions = (userBankNames: string[], detectedName?: string): string[] => {
  const seen = new Map<string, string>() // lowercased → original casing (first seen wins)
  const add = (name: string): void => {
    const trimmed = name.trim()
    if (!trimmed) return
    const key = trimmed.toLowerCase()
    if (!seen.has(key)) seen.set(key, trimmed)
  }

  if (detectedName) add(detectedName)
  CANONICAL_BANK_NAMES.forEach(add)
  userBankNames.forEach(add)

  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b))
}
