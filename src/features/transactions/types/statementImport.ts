/**
 * Bank Statement PDF Import — client contract types (frontend task 1).
 *
 * These MIRROR the backend contract (money-mind-server/.kiro/specs/
 * bank-statement-pdf-import). The backend spec is the single source of truth;
 * these types must not diverge from it. The backend is STATELESS: parse returns
 * the full preview in the response body (no import token); confirm re-sends the
 * selected rows as { bankName, transactions }.
 */

/** The single machine-readable outcome of the parse operation. */
export type StatementParseStatus =
  | 'password_required'
  | 'password_incorrect'
  | 'unsupported_file'
  | 'file_too_large'
  | 'unsupported_scanned'
  | 'unsupported_bank'
  | 'ambiguous_bank'
  | 'extraction_failed'
  | 'parse_failed'
  | 'validation_failed'
  | 'preview_ready'

/** Machine-readable error codes accompanying non-success outcomes. */
export type StatementErrorCode =
  | 'PASSWORD_REQUIRED'
  | 'INVALID_PASSWORD'
  | 'UNSUPPORTED_FILE'
  | 'FILE_TOO_LARGE'
  | 'UNSUPPORTED_SCANNED'
  | 'UNSUPPORTED_BANK'
  | 'AMBIGUOUS_BANK'
  | 'EXTRACTION_FAILED'
  | 'PARSE_FAILED'
  | 'VALIDATION_FAILED'
  | 'UNAUTHORIZED'
  | 'INTERNAL_ERROR'

export type TransactionDirection = 'credit' | 'debit'

export type TransactionMode =
  | 'UPI'
  | 'NEFT'
  | 'RTGS'
  | 'IMPS'
  | 'ATM'
  | 'POS'
  | 'CHARGE'
  | 'INTEREST'
  | 'REVERSAL'
  | 'CASH'
  | 'OTHER'

/**
 * One normalized transaction, as produced by the backend parser.
 *
 * NOTE: `transactionDate` / `valueDate` arrive as ISO date STRINGS over JSON.
 * The client sends them back verbatim in the confirm request; the backend
 * revives them to dates. The client does not parse or reformat them.
 */
export interface CanonicalTransaction {
  transactionDate: string
  narration: string
  amount: number
  direction: TransactionDirection
  valueDate?: string
  referenceNumber?: string
  chequeNumber?: string
  runningBalance?: number
  transactionMode?: TransactionMode
  isCash?: boolean
}

export type DuplicateStatus = 'unique' | 'duplicate'
export type RowValidationStatus = 'ok' | 'warning'

/**
 * A previewed transaction. `rowId` is an opaque, response-scoped key used ONLY
 * for local selection state; it is never sent back to the backend.
 */
export interface PreviewTransaction {
  rowId: string
  transaction: CanonicalTransaction
  duplicateStatus: DuplicateStatus
  validationStatus: RowValidationStatus
}

export type ValidationClassification = 'ok' | 'warnings' | 'failed'

export interface RowValidationDetail {
  validationStatus: RowValidationStatus
  flags: string[]
}

export interface ValidationReport {
  classification: ValidationClassification
  reconciliationAvailable: boolean
  reasons: string[]
  perRow: Record<string, RowValidationDetail>
}

export interface StatementFileMetadata {
  pageCount: number
  sizeBytes: number
}

export interface StatementMetadata {
  bankId: string
  accountNumberMasked?: string
  ifsc?: string
  statementPeriodStart?: string
  statementPeriodEnd?: string
  openingBalance?: number
  closingBalance?: number
  sourceType: 'pdf'
  file: StatementFileMetadata
  parserVersion: string
}

/** A detection candidate (present on unsupported_bank / ambiguous_bank). */
export interface BankCandidate {
  bankId: string
  confidence: number
}

/** Successful parse: preview ready for review + confirmation. No import token. */
export interface StatementPreviewReady {
  status: 'preview_ready'
  bankId: string
  statementMetadata: StatementMetadata
  previewTransactions: PreviewTransaction[]
  validationReport: ValidationReport
}

/** Non-success parse outcome. */
export interface StatementParseError {
  status: Exclude<StatementParseStatus, 'preview_ready'>
  errorCode: StatementErrorCode
  message: string
  validationReport?: ValidationReport
  candidates?: BankCandidate[]
}

/** The parse operation resolves to exactly one of these. */
export type StatementParseResult = StatementPreviewReady | StatementParseError

/** Confirm request body (stateless): the selected rows + the bank display name. */
export interface StatementConfirmRequest {
  bankName: string
  transactions: CanonicalTransaction[]
}

/** Confirm response. */
export interface StatementConfirmResult {
  inserted: number
  skipped: number
  uploadKey: string | null
}

/** Type guard: did parse succeed with a preview? */
export const isPreviewReady = (r: StatementParseResult): r is StatementPreviewReady => r.status === 'preview_ready'
