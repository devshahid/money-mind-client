import { AxiosError } from 'axios'
import { axiosClient } from '../../../shared/services/axiosClient'
import { API_ROUTES } from '../../../routes'
import type { ITransaction } from '../types/transaction'
import type { CanonicalTransaction, StatementParseResult, StatementConfirmResult } from '../types/statementImport'

/**
 * Existing Excel/CSV upload path — UNCHANGED. The browser parses the file and
 * posts already-parsed rows to the existing endpoint.
 */
export const uploadStatementFile = async (file: File, bankName: string): Promise<ITransaction[]> => {
  const formData = new FormData()
  formData.append('file', file)
  formData.append('bankName', bankName)

  const response = await axiosClient.post<ITransaction[]>(API_ROUTES.transactionLogs.uploadFile, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  })
  return response.data
}

// Server's expected transaction payload format (Excel/CSV path).
export interface ITransactionPayload {
  date: string
  narration: string
  depositAmount: string
  withdrawlAmount: string
  refNumber: string
  valueDate: string
  closingBalance: number
  isCash: boolean
}

/**
 * Import parsed Excel/CSV transactions to the database (existing path, UNCHANGED).
 */
export const importTransactions = async (rows: ITransactionPayload[], bankName: string): Promise<ITransaction[]> => {
  const response = await axiosClient.post<ITransaction[]>(API_ROUTES.transactionLogs.uploadFile, {
    rows,
    bankName,
  })
  return response.data
}

/**
 * PDF import — PARSE (stateless).
 *
 * Uploads a bank statement PDF (multipart) with an optional transient password
 * and optional bankHint, and resolves to a `StatementParseResult` discriminated
 * by `status`.
 *
 * IMPORTANT: several parse outcomes (e.g. `password_incorrect`, `unsupported_bank`,
 * `validation_failed`) come back as HTTP 400 with a VALID result body. These are
 * normal flow branches, not thrown errors — so we read the 400 response body and
 * return it as a `StatementParseResult` rather than throwing. Only a genuinely
 * missing/parse-less error body (network failure, 401, 500 without a contract
 * body) is surfaced as a thrown error to the caller.
 *
 * The parse endpoint returns the raw result body (it does NOT use the server's
 * `sendResponse` envelope), so we read `response.data` directly.
 */
export const parseStatement = async (
  file: File,
  password?: string,
  bankHint?: string
): Promise<StatementParseResult> => {
  const formData = new FormData()
  formData.append('file', file)
  if (password) formData.append('password', password)
  if (bankHint) formData.append('bankHint', bankHint)

  // Parsing can consume significant server resources; let the user retry explicitly.
  const config = {
    headers: { 'Content-Type': 'multipart/form-data' },
    _skipRetry: true,
  }
  try {
    const response = await axiosClient.post<StatementParseResult>(
      API_ROUTES.transactionLogs.statementParse,
      formData,
      config
    )
    return response.data
  } catch (err) {
    // A 400 carrying a valid contract body is a normal parse outcome, not a failure.
    const axiosErr = err as AxiosError<StatementParseResult>
    const body = axiosErr.response?.data
    if (body && typeof body === 'object' && 'status' in body) {
      return body
    }
    // No contract body → genuine error (network/401/500); let the caller handle it.
    throw err instanceof Error ? err : new Error(String(err))
  }
}

/**
 * PDF import — CONFIRM (stateless).
 *
 * Re-sends the user-selected rows as `{ bankName, transactions }`. The backend
 * persists them via its existing pipeline; per-user dedup makes retries safe.
 * This endpoint uses the server's `sendResponse` envelope, so the result is at
 * `response.data.output`.
 */
export const confirmStatementImport = async (
  bankName: string,
  transactions: CanonicalTransaction[]
): Promise<StatementConfirmResult> => {
  const response = await axiosClient.post<{ output: StatementConfirmResult }>(
    API_ROUTES.transactionLogs.statementConfirm,
    { bankName, transactions }
  )
  return response.data.output
}

/**
 * The distinct bank names the user already has (for the bank selector). The
 * client unions these with the canonical supported-bank display names. Uses the
 * server's `sendResponse` envelope (`response.data.output`).
 */
export const getUserBankNames = async (): Promise<string[]> => {
  const response = await axiosClient.get<{ output: string[] }>(API_ROUTES.transactionLogs.bankNames)
  return response.data.output
}
