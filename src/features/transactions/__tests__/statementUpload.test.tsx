/**
 * StatementUpload — PDF and spreadsheet import flow tests.
 *
 * Renders the real component against a real Redux store + Snackbar + theme,
 * mocking the statement service at the module boundary. Covers the stateless
 * PDF state machine: password required/incorrect, unsupported_bank (friendly),
 * preview_ready → confirm sends { bankName, transactions } with only the
 * selected rows, shared bank choices for spreadsheets, and that the password
 * is never persisted.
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
const { parseStatementMock, confirmStatementImportMock, importTransactionsMock } = vi.hoisted(() => ({
  parseStatementMock: vi.fn<(f: File, p?: string) => Promise<StatementParseResult>>(),
  confirmStatementImportMock:
    vi.fn<
      (b: string, t: CanonicalTransaction[]) => Promise<{ inserted: number; skipped: number; uploadKey: string | null }>
    >(),
  importTransactionsMock: vi.fn(),
}))

vi.mock('../services/statementService', async () => {
  const actual = await vi.importActual<typeof statementService>('../services/statementService')
  return {
    ...actual,
    parseStatement: parseStatementMock,
    confirmStatementImport: confirmStatementImportMock,
    importTransactions: importTransactionsMock,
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
  importTransactions: importTransactionsMock,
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
      .mockResolvedValueOnce(previewReady([previewRow({ rowId: 'r0' })]))
    renderComponent()
    selectPdf()

    const pwd = await screen.findByLabelText('statement password')
    fireEvent.change(pwd, { target: { value: 'wrong' } })
    fireEvent.click(screen.getByRole('button', { name: /unlock/i }))

    expect(await screen.findByText(/incorrect password/i)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('statement password'), { target: { value: 'correct' } })
    fireEvent.click(screen.getByRole('button', { name: /unlock/i }))
    expect(await screen.findByRole('button', { name: /confirm import/i })).toBeInTheDocument()
  })

  it('shows a friendly message for an unsupported bank and does not preview', async () => {
    mocked.parseStatement.mockResolvedValue(parseErr('unsupported_bank', 'UNSUPPORTED_BANK'))
    renderComponent()
    selectPdf()
    expect(await screen.findByText(/don.t support this bank yet/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /confirm import/i })).not.toBeInTheDocument()
  })

  it('imports a spreadsheet using the selected bank from the static list', async () => {
    mocked.importTransactions.mockResolvedValue([])
    renderComponent()

    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(input, {
      target: {
        files: [new File(['Date,Description,Amount\n01/01/2026,Test,10'], 'statement.csv', { type: 'text/csv' })],
      },
    })

    const bankSelector = await screen.findByRole('combobox', { name: /bank name/i })
    fireEvent.mouseDown(bankSelector)

    const hdfcOption = await screen.findByRole('option', { name: 'HDFC Bank' })
    expect(screen.getByRole('option', { name: 'Other / Not listed' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'HDFC', exact: true })).not.toBeInTheDocument()
    fireEvent.click(hdfcOption)

    fireEvent.click(screen.getByRole('button', { name: 'Import' }))

    await waitFor(() =>
      expect(mocked.importTransactions).toHaveBeenCalledWith(
        expect.arrayContaining([expect.objectContaining({ narration: 'Test' })]),
        'HDFC Bank'
      )
    )
  })

  it('allows a custom bank name when Other is selected', async () => {
    mocked.importTransactions.mockResolvedValue([])
    renderComponent()

    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(input, {
      target: {
        files: [new File(['Date,Description,Amount\n01/01/2026,Test,10'], 'statement.csv', { type: 'text/csv' })],
      },
    })

    const bankSelector = await screen.findByRole('combobox', { name: /bank name/i })
    fireEvent.mouseDown(bankSelector)
    fireEvent.click(await screen.findByRole('option', { name: 'Other / Not listed' }))
    fireEvent.change(screen.getByRole('textbox', { name: /custom bank name/i }), {
      target: { value: 'My Local Bank' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Import' }))

    await waitFor(() =>
      expect(mocked.importTransactions).toHaveBeenCalledWith(
        expect.arrayContaining([expect.objectContaining({ narration: 'Test' })]),
        'My Local Bank'
      )
    )
  })

  it.each([
    ['unsupported_file', 'UNSUPPORTED_FILE', /not a valid PDF/i],
    ['file_too_large', 'FILE_TOO_LARGE', /too large/i],
    ['unsupported_scanned', 'UNSUPPORTED_SCANNED', /scanned\/image PDF/i],
    ['ambiguous_bank', 'AMBIGUOUS_BANK', /could not determine which bank/i],
    ['extraction_failed', 'EXTRACTION_FAILED', /could not read this PDF/i],
    ['parse_failed', 'PARSE_FAILED', /could not interpret this statement/i],
    ['validation_failed', 'VALIDATION_FAILED', /could not be validated/i],
  ] as const)(
    'shows the safe message for %s and does not expose an import action',
    async (status, errorCode, expectedMessage) => {
      mocked.parseStatement.mockResolvedValue(parseErr(status, errorCode))
      renderComponent()
      selectPdf()

      expect(await screen.findByText(expectedMessage)).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /confirm import/i })).not.toBeInTheDocument()
      expect(mocked.confirmStatementImport).not.toHaveBeenCalled()
    }
  )

  it('rejects a PDF larger than the client limit without sending it to the parser', async () => {
    renderComponent()
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    const oversizedPdf = new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'large.pdf', {
      type: 'application/pdf',
    })
    fireEvent.change(input, { target: { files: [oversizedPdf] } })

    expect(await screen.findByText(/under 10 MB/i)).toBeInTheDocument()
    expect(mocked.parseStatement).not.toHaveBeenCalled()
  })

  it('does not expose import controls when the preview contains no transactions', async () => {
    mocked.parseStatement.mockResolvedValue(previewReady([]))
    renderComponent()
    selectPdf()

    expect(await screen.findByText(/no transactions were found/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /confirm import/i })).not.toBeInTheDocument()
    expect(mocked.confirmStatementImport).not.toHaveBeenCalled()
  })

  it.each([
    ['network failure', new Error('Network Error')],
    ['unauthorized response', new Error('UNAUTHORIZED: private response details')],
    ['internal server error', new Error('INTERNAL_ERROR: private response details')],
  ])('shows a generic message for a %s', async (_failure, error) => {
    mocked.parseStatement.mockRejectedValue(error)
    renderComponent()
    selectPdf()

    expect(await screen.findByText(/something went wrong while processing the statement/i)).toBeInTheDocument()
    expect(screen.queryByText(/private response details/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /confirm import/i })).not.toBeInTheDocument()
  })

  it('renders the preview and confirms only the selected rows as { bankName, transactions }', async () => {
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

  it('selects and deselects all preview rows, including duplicates', async () => {
    mocked.parseStatement.mockResolvedValue(
      previewReady([
        previewRow({ rowId: 'r0' }),
        previewRow({
          rowId: 'r1',
          duplicateStatus: 'duplicate',
          transaction: {
            transactionDate: '2026-02-02T00:00:00.000Z',
            narration: 'Duplicate payment',
            amount: 50,
            direction: 'debit',
          },
        }),
      ])
    )
    mocked.confirmStatementImport.mockResolvedValue({ inserted: 1, skipped: 1, uploadKey: 'u1' })
    renderComponent()
    selectPdf()

    const selectAll = await screen.findByRole('checkbox', { name: /select all transactions/i })
    const first = screen.getByRole('checkbox', { name: /import transaction UPI payment/i })
    const duplicate = screen.getByRole('checkbox', { name: /import transaction Duplicate payment/i })
    expect(first).toBeChecked()
    expect(duplicate).not.toBeChecked()
    expect(selectAll).toHaveAttribute('aria-checked', 'mixed')

    fireEvent.click(selectAll)
    expect(first).toBeChecked()
    expect(duplicate).toBeChecked()
    expect(selectAll).toBeChecked()

    fireEvent.click(selectAll)
    expect(first).not.toBeChecked()
    expect(duplicate).not.toBeChecked()
    expect(screen.getByRole('button', { name: /confirm import/i })).toBeDisabled()

    fireEvent.click(first)
    expect(selectAll).toHaveAttribute('aria-checked', 'mixed')
    fireEvent.click(selectAll)
    fireEvent.click(screen.getByRole('button', { name: /confirm import/i }))
    await waitFor(() => expect(mocked.confirmStatementImport).toHaveBeenCalledTimes(1))
    expect(mocked.confirmStatementImport.mock.calls[0][1]).toHaveLength(2)
  })

  it('lets the user change the PDF bank name selected by detection', async () => {
    mocked.parseStatement.mockResolvedValue(previewReady([previewRow({ rowId: 'r0' })]))
    mocked.confirmStatementImport.mockResolvedValue({ inserted: 1, skipped: 0, uploadKey: 'u1' })
    renderComponent()
    selectPdf()

    await screen.findByRole('button', { name: /confirm import/i })
    const bankSelector = screen.getByRole('combobox', { name: 'Bank' })
    fireEvent.mouseDown(bankSelector)
    fireEvent.click(await screen.findByRole('option', { name: 'State Bank of India' }))
    fireEvent.click(screen.getByRole('button', { name: /confirm import/i }))

    await waitFor(() =>
      expect(mocked.confirmStatementImport).toHaveBeenCalledWith(
        'State Bank of India',
        expect.arrayContaining([expect.objectContaining({ narration: 'UPI payment' })])
      )
    )
  })

  it('requires acknowledgement before importing a preview with warnings', async () => {
    mocked.parseStatement.mockResolvedValue({
      ...previewReady([previewRow({ rowId: 'r0', validationStatus: 'warning' })]),
      validationReport: {
        classification: 'warnings',
        reconciliationAvailable: false,
        reasons: ['balance_unavailable'],
        perRow: {},
      },
    })
    mocked.confirmStatementImport.mockResolvedValue({ inserted: 1, skipped: 0, uploadKey: 'u1' })

    renderComponent()
    selectPdf()

    const confirmButton = await screen.findByRole('button', { name: /confirm import/i })
    expect(confirmButton).toBeDisabled()
    fireEvent.click(screen.getByLabelText(/I have reviewed the warnings and want to import the selected transactions/i))
    expect(confirmButton).toBeEnabled()

    fireEvent.click(confirmButton)
    await waitFor(() => expect(mocked.confirmStatementImport).toHaveBeenCalledTimes(1))
  })

  it('prevents a second confirmation while the first import is in flight', async () => {
    mocked.parseStatement.mockResolvedValue(previewReady([previewRow({ rowId: 'r0' })]))
    let finishImport: () => void = () => undefined
    mocked.confirmStatementImport.mockReturnValue(
      new Promise<{ inserted: number; skipped: number; uploadKey: string | null }>(resolve => {
        finishImport = () => resolve({ inserted: 1, skipped: 0, uploadKey: 'u1' })
      })
    )

    renderComponent()
    selectPdf()

    const confirmButton = await screen.findByRole('button', { name: /confirm import/i })
    fireEvent.click(confirmButton)
    expect(confirmButton).toBeDisabled()
    fireEvent.click(confirmButton)
    expect(mocked.confirmStatementImport).toHaveBeenCalledTimes(1)

    finishImport()
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /confirm import/i })).not.toBeInTheDocument()
    })
  })

  it('never writes the password to localStorage', async () => {
    mocked.parseStatement
      .mockResolvedValueOnce(parseErr('password_required', 'PASSWORD_REQUIRED'))
      .mockResolvedValueOnce(previewReady([previewRow({ rowId: 'r0' })]))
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
