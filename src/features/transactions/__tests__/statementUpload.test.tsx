/**
 * StatementUpload — PDF import flow tests (frontend task 8).
 *
 * Renders the real component against a real Redux store + Snackbar + theme,
 * mocking the statement service at the module boundary. Covers the stateless
 * PDF state machine: password required/incorrect, unsupported_bank (friendly),
 * preview_ready → confirm sends { bankName, transactions } with only the
 * selected rows, and that the password is never persisted.
 *
 * @vitest-environment jsdom
 */

/* eslint-disable @typescript-eslint/no-unsafe-call */
// vitest mock methods on a union-returning fn (parseStatement) resolve loosely;
// same convention as LedgerList/LedgerDetails tests in this repo.

import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { Provider } from 'react-redux'
import { configureStore } from '@reduxjs/toolkit'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { StatementUpload } from '../components/statement/StatementUpload'
import { transactionReducer } from '../store/transactionSlice'
import { SnackbarProvider } from '../../../shared/contexts/SnackBarContext'
import { ColorContextProvider } from '../../../shared/contexts/ThemeContext'
import { GlobalSnackbar } from '../../../shared/components/GlobalSnackbar'
import * as statementService from '../services/statementService'
import type {
  StatementParseResult,
  PreviewTransaction,
  CanonicalTransaction,
  StatementErrorCode,
} from '../types/statementImport'

// Typed mock fns so chained `.mockResolvedValue*` calls are well-typed (the repo
// lints with --max-warnings 0). Defined via vi.hoisted so they exist before the
// hoisted vi.mock factory runs. We drive parse via the mocked service since jsdom
// cannot exercise a real file→parse round trip.
const { parseStatementMock, confirmStatementImportMock, getUserBankNamesMock } = vi.hoisted(() => ({
  parseStatementMock: vi.fn<(f: File, p?: string) => Promise<StatementParseResult>>(),
  confirmStatementImportMock:
    vi.fn<
      (b: string, t: CanonicalTransaction[]) => Promise<{ inserted: number; skipped: number; uploadKey: string | null }>
    >(),
  getUserBankNamesMock: vi.fn<() => Promise<string[]>>(),
}))

vi.mock('../services/statementService', async () => {
  const actual = await vi.importActual<typeof statementService>('../services/statementService')
  return {
    ...actual,
    parseStatement: parseStatementMock,
    confirmStatementImport: confirmStatementImportMock,
    getUserBankNames: getUserBankNamesMock,
    importTransactions: vi.fn(),
  }
})

const makeStore = () => configureStore({ reducer: { transactions: transactionReducer } })

const renderComponent = () => {
  const store = makeStore()
  return render(
    <Provider store={store}>
      <ColorContextProvider>
        <SnackbarProvider>
          <StatementUpload
            open
            onClose={vi.fn()}
          />
          <GlobalSnackbar />
        </SnackbarProvider>
      </ColorContextProvider>
    </Provider>
  )
}

const pdfFile = (): File =>
  new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], 'statement.pdf', { type: 'application/pdf' })

const selectPdf = (): void => {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement
  fireEvent.change(input, { target: { files: [pdfFile()] } })
}

const previewRow = (over: Partial<PreviewTransaction> & { rowId: string }): PreviewTransaction => ({
  transaction: {
    transactionDate: '2026-02-01T00:00:00.000Z',
    narration: 'UPI payment',
    amount: 100,
    direction: 'debit',
  },
  duplicateStatus: 'unique',
  validationStatus: 'ok',
  ...over,
})

const parseErr = (
  status: Exclude<StatementParseResult['status'], 'preview_ready'>,
  errorCode: StatementErrorCode
): StatementParseResult => ({ status, errorCode, message: 'x' })

const previewReady = (rows: PreviewTransaction[]): StatementParseResult => ({
  status: 'preview_ready',
  bankId: 'dcb',
  statementMetadata: {
    bankId: 'dcb',
    sourceType: 'pdf',
    file: { pageCount: 1, sizeBytes: 100 },
    parserVersion: 'dcb@1',
  },
  previewTransactions: rows,
  validationReport: { classification: 'ok', reconciliationAvailable: true, reasons: [], perRow: {} },
})

const mocked = {
  parseStatement: parseStatementMock,
  confirmStatementImport: confirmStatementImportMock,
  getUserBankNames: getUserBankNamesMock,
}

describe('StatementUpload — PDF import', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('prompts for a password when the PDF is encrypted', async () => {
    mocked.parseStatement.mockResolvedValue(parseErr('password_required', 'PASSWORD_REQUIRED'))
    renderComponent()
    selectPdf()
    expect(await screen.findByLabelText('statement password')).toBeInTheDocument()
  })

  it('shows an incorrect-password message and re-prompts', async () => {
    mocked.parseStatement
      .mockResolvedValueOnce(parseErr('password_required', 'PASSWORD_REQUIRED'))
      .mockResolvedValueOnce(parseErr('password_incorrect', 'INVALID_PASSWORD'))
    renderComponent()
    selectPdf()

    const pwd = await screen.findByLabelText('statement password')
    fireEvent.change(pwd, { target: { value: 'wrong' } })
    fireEvent.click(screen.getByRole('button', { name: /unlock/i }))

    expect(await screen.findByText(/incorrect password/i)).toBeInTheDocument()
  })

  it('shows a friendly message for an unsupported bank and does not preview', async () => {
    mocked.parseStatement.mockResolvedValue(parseErr('unsupported_bank', 'UNSUPPORTED_BANK'))
    renderComponent()
    selectPdf()
    expect(await screen.findByText(/don.t support this bank yet/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /confirm import/i })).not.toBeInTheDocument()
  })

  it('renders the preview and confirms only the selected rows as { bankName, transactions }', async () => {
    mocked.getUserBankNames.mockResolvedValue([])
    mocked.parseStatement.mockResolvedValue(
      previewReady([
        previewRow({ rowId: 'r0' }),
        previewRow({ rowId: 'r1', duplicateStatus: 'duplicate' }), // defaults deselected
      ])
    )
    mocked.confirmStatementImport.mockResolvedValue({ inserted: 1, skipped: 0, uploadKey: 'u1' })

    renderComponent()
    selectPdf()

    const confirmBtn = await screen.findByRole('button', { name: /confirm import/i })
    fireEvent.click(confirmBtn)

    await waitFor(() => expect(mocked.confirmStatementImport).toHaveBeenCalledTimes(1))
    const [bankName, transactions] = mocked.confirmStatementImport.mock.calls[0]
    // Detected DCB → canonical display name.
    expect(bankName).toBe('DCB Bank')
    // Only the unique row (r0) is selected by default; the duplicate (r1) is not.
    expect(transactions).toHaveLength(1)
    expect(transactions[0].narration).toBe('UPI payment')
  })

  it('never writes the password to localStorage', async () => {
    mocked.parseStatement
      .mockResolvedValueOnce(parseErr('password_required', 'PASSWORD_REQUIRED'))
      .mockResolvedValueOnce(previewReady([previewRow({ rowId: 'r0' })]))
    mocked.getUserBankNames.mockResolvedValue([])
    renderComponent()
    selectPdf()

    const pwd = await screen.findByLabelText('statement password')
    fireEvent.change(pwd, { target: { value: 'secret-pass' } })
    fireEvent.click(screen.getByRole('button', { name: /unlock/i }))

    await screen.findByRole('button', { name: /confirm import/i })
    const dump = JSON.stringify(localStorage)
    expect(dump).not.toContain('secret-pass')
    // parse was called with the password as the 2nd arg (transient), but it is
    // never persisted anywhere.
    expect(mocked.parseStatement).toHaveBeenLastCalledWith(expect.any(File), 'secret-pass')
  })
})
