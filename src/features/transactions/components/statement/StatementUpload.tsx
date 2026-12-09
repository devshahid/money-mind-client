import React, { useState } from 'react'
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Checkbox,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Step,
  StepLabel,
  Stepper,
  TextField,
  Typography,
} from '@mui/material'
import CloudUploadIcon from '@mui/icons-material/CloudUpload'
import * as XLSX from 'xlsx'

import {
  parseStatement,
  confirmStatementImport,
  importTransactions,
  type ITransactionPayload,
} from '../../services/statementService'
import type {
  CanonicalTransaction,
  PreviewTransaction,
  StatementParseResult,
  ValidationReport,
} from '../../types/statementImport'
import { isPreviewReady } from '../../types/statementImport'
import { bankDisplayName, buildBankOptions, OTHER_BANK_OPTION } from '../../constants/supportedBanks'
import { listTransactions } from '../../store/transactionSlice'
import { useAppDispatch, useAppSelector } from '../../../../shared/hooks/slice-hooks'
import { useSnackbar } from '../../../../shared/contexts/SnackBarContext'
import { RootState } from '../../../../store'
import { StatementPreviewTable, type PreviewRow } from './StatementPreviewTable'

const ACCEPTED_FORMATS = '.csv,.xls,.xlsx,.pdf'
const MAX_PDF_SIZE_BYTES = 10 * 1024 * 1024 // align with backend default

/** User-facing messages for each non-success parse status. */
const PARSE_ERROR_MESSAGES: Record<string, string> = {
  password_incorrect: 'The password is incorrect. Please try again.',
  unsupported_file: 'This file is not a valid PDF. Please upload a PDF statement.',
  file_too_large: 'This file is too large. Please upload a smaller statement.',
  unsupported_scanned:
    'This looks like a scanned/image PDF, which is not supported. Please use a text-based statement.',
  unsupported_bank:
    'We don\u2019t support this bank yet. Supported banks: DCB, IDFC FIRST, HDFC, Standard Chartered, Kotak.',
  ambiguous_bank: 'We could not determine which bank this statement is from. Please check the file.',
  extraction_failed: 'We could not read this PDF. It may be corrupted or incomplete.',
  parse_failed: 'We could not interpret this statement\u2019s layout. Please try a different statement.',
  validation_failed: 'This statement could not be validated, so it was not imported.',
}

type WizardStep = 0 | 1 | 2 // Select File | Bank Name (spreadsheet) | Preview
type LocalPhase = 'idle' | 'parsing' | 'password' | 'importing'

interface StatementUploadProps {
  open: boolean
  onClose: () => void
}

const StatementUpload: React.FC<StatementUploadProps> = ({ open, onClose }) => {
  const dispatch = useAppDispatch()
  const { showErrorSnackbar, showSuccessSnackbar } = useSnackbar()
  const { page, limit } = useAppSelector((state: RootState) => state.transactions)

  const [activeStep, setActiveStep] = useState<WizardStep>(0)
  const [phase, setPhase] = useState<LocalPhase>('idle')
  const [file, setFile] = useState<File | null>(null)
  const [isPdf, setIsPdf] = useState(false)

  // Shared bank selection for PDF and spreadsheet imports.
  const [password, setPassword] = useState('')
  const [passwordError, setPasswordError] = useState(false)
  const [preview, setPreview] = useState<PreviewTransaction[] | null>(null)
  const [validation, setValidation] = useState<ValidationReport | null>(null)
  const [selectedBank, setSelectedBank] = useState('')
  const [customBankName, setCustomBankName] = useState('')
  const [bankOptions, setBankOptions] = useState<string[]>(buildBankOptions())
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(new Set())
  const [warningsAck, setWarningsAck] = useState(false)

  const STEPS = isPdf ? ['Select File', 'Review & Confirm'] : ['Select File', 'Bank Name', 'Preview & Confirm']
  const bankNameForImport = selectedBank === OTHER_BANK_OPTION ? customBankName : selectedBank

  const resetState = (): void => {
    setActiveStep(0)
    setPhase('idle')
    setFile(null)
    setIsPdf(false)
    setPassword('')
    setPasswordError(false)
    setPreview(null)
    setValidation(null)
    setSelectedBank('')
    setCustomBankName('')
    setBankOptions(buildBankOptions())
    setSelectedRowIds(new Set())
    setWarningsAck(false)
  }

  const handleClose = (): void => {
    resetState()
    onClose()
  }

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>): void => {
    const selected = e.target.files?.[0]
    if (!selected) return
    const ext = selected.name.split('.').pop()?.toLowerCase() ?? ''
    if (!['csv', 'xls', 'xlsx', 'pdf'].includes(ext)) {
      showErrorSnackbar('Unsupported file format. Please upload CSV, XLS, XLSX, or PDF.')
      return
    }
    const pdf = ext === 'pdf'
    if (pdf && selected.size > MAX_PDF_SIZE_BYTES) {
      showErrorSnackbar('This PDF is too large. Please upload a statement under 10 MB.')
      return
    }
    setFile(selected)
    setIsPdf(pdf)
    if (pdf) {
      void runParse(selected, undefined)
    } else {
      setSelectedBank('')
      setCustomBankName('')
      setBankOptions(buildBankOptions())
      setActiveStep(1)
    }
  }

  // ---- PDF flow ----

  const applyParseResult = (result: StatementParseResult): void => {
    if (result.status === 'password_required') {
      setPhase('password')
      return
    }
    if (result.status === 'password_incorrect') {
      setPhase('password')
      setPasswordError(true)
      return
    }
    if (!isPreviewReady(result)) {
      // Any other non-success status → friendly message, abandon to file step.
      showErrorSnackbar(PARSE_ERROR_MESSAGES[result.status] ?? 'We could not import this statement.')
      resetState()
      return
    }

    // preview_ready
    if (result.previewTransactions.length === 0) {
      showErrorSnackbar('No transactions were found in this statement.')
      resetState()
      return
    }

    const detectedName = bankDisplayName(result.bankId)

    setPreview(result.previewTransactions)
    setValidation(result.validationReport)
    setSelectedBank(detectedName)
    setCustomBankName('')
    setBankOptions(buildBankOptions(detectedName))
    // Default selection: unique rows selected, duplicates deselected.
    setSelectedRowIds(
      new Set(result.previewTransactions.filter(p => p.duplicateStatus !== 'duplicate').map(p => p.rowId))
    )
    setWarningsAck(false)
    setPassword('')
    setPasswordError(false)
    setPhase('idle')
    setActiveStep(1)
  }

  const runParse = async (pdfFile: File, pwd: string | undefined): Promise<void> => {
    setPhase('parsing')
    try {
      const result = await parseStatement(pdfFile, pwd)
      applyParseResult(result)
    } catch {
      showErrorSnackbar('Something went wrong while processing the statement. Please try again.')
      setPhase('idle')
    }
  }

  const handlePasswordSubmit = (): void => {
    if (!file || !password) return
    setPasswordError(false)
    void runParse(file, password)
  }

  const toggleRow = (rowId: string, selected: boolean): void => {
    setSelectedRowIds(prev => {
      const next = new Set(prev)
      if (selected) next.add(rowId)
      else next.delete(rowId)
      return next
    })
  }

  const handleConfirmPdf = async (): Promise<void> => {
    if (!preview) return
    const transactions: CanonicalTransaction[] = preview
      .filter(p => selectedRowIds.has(p.rowId))
      .map(p => p.transaction)

    if (transactions.length === 0) {
      showErrorSnackbar('Select at least one transaction to import.')
      return
    }
    if (!bankNameForImport.trim()) {
      showErrorSnackbar('Please choose a bank name.')
      return
    }

    setPhase('importing')
    try {
      const result = await confirmStatementImport(bankNameForImport.trim(), transactions)
      showSuccessSnackbar(`Imported ${result.inserted} transaction(s); skipped ${result.skipped}.`)
      void dispatch(listTransactions({ page: String(page), limit }))
      handleClose()
    } catch {
      showErrorSnackbar('Failed to import transactions. Please try again.')
      setPhase('idle')
    }
  }

  // ---- Excel/CSV flow ----

  const parseClientSide = (fileToRead: File): Promise<ITransactionPayload[]> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = (evt): void => {
        try {
          const wb = XLSX.read(evt.target?.result as ArrayBuffer, { type: 'array' })
          const ws = wb.Sheets[wb.SheetNames[0]]
          const rows: Record<string, string>[] = XLSX.utils.sheet_to_json(ws, { defval: '' })
          if (rows.length === 0) {
            reject(new Error('The file contains no data rows.'))
            return
          }
          const payloads: ITransactionPayload[] = rows.map(row => {
            const keys = Object.keys(row)
            const dateKey = keys.find(k => /date/i.test(k)) ?? keys[0]
            const narrationKey = keys.find(k => /narration|description|particular/i.test(k)) ?? keys[1]
            const withdrawKey = keys.find(k => /withdraw|debit/i.test(k))
            const depositKey = keys.find(k => /deposit|credit/i.test(k))
            const amountKey = keys.find(k => /amount/i.test(k))

            let deposit = ''
            let withdrawal = ''
            if (depositKey && row[depositKey] && Number(row[depositKey]) > 0) {
              deposit = String(row[depositKey])
            } else if (withdrawKey && row[withdrawKey] && Number(row[withdrawKey]) > 0) {
              withdrawal = String(row[withdrawKey])
            } else if (amountKey) {
              const val = Number(row[amountKey])
              if (val >= 0) deposit = String(Math.abs(val))
              else withdrawal = String(Math.abs(val))
            }
            return {
              date: row[dateKey] ?? '',
              narration: row[narrationKey] ?? '',
              depositAmount: deposit,
              withdrawlAmount: withdrawal,
              refNumber: '',
              valueDate: row[dateKey] ?? '',
              closingBalance: 0,
              isCash: false,
            }
          })
          resolve(payloads)
        } catch {
          reject(new Error('Failed to parse the file. Please check the format.'))
        }
      }
      reader.onerror = (): void => reject(new Error('Error reading the file.'))
      reader.readAsArrayBuffer(fileToRead)
    })
  }

  const handleExcelImport = async (): Promise<void> => {
    if (!file || !bankNameForImport.trim()) {
      showErrorSnackbar('Please choose or enter a bank name before proceeding.')
      return
    }
    setPhase('importing')
    try {
      const rows = await parseClientSide(file)
      await importTransactions(rows, bankNameForImport.trim())
      showSuccessSnackbar(`Imported ${rows.length} transaction(s).`)
      void dispatch(listTransactions({ page: String(page), limit }))
      handleClose()
    } catch (err: unknown) {
      showErrorSnackbar(err instanceof Error ? err.message : 'Failed to import transactions.')
      setPhase('idle')
    }
  }

  // ---- Render helpers ----

  const classification = validation?.classification
  const hasWarnings = classification === 'warnings'
  const confirmDisabled =
    phase === 'importing' || selectedRowIds.size === 0 || !bankNameForImport.trim() || (hasWarnings && !warningsAck)

  const previewRows: PreviewRow[] = (preview ?? []).map(p => ({
    rowId: p.rowId,
    transactionDate: p.transaction.transactionDate,
    narration: p.transaction.narration,
    amount: String(p.transaction.amount),
    isCredit: p.transaction.direction === 'credit',
    isDuplicate: p.duplicateStatus === 'duplicate',
    hasWarning: p.validationStatus === 'warning',
    selected: selectedRowIds.has(p.rowId),
  }))

  const busy = phase === 'parsing' || phase === 'importing'

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      maxWidth='lg'
      fullWidth
      sx={{ '& .MuiDialog-paper': { width: { xs: '95%', sm: 'auto' }, m: { xs: 1, sm: 4 } } }}
    >
      <DialogTitle>Upload Bank Statement</DialogTitle>
      <DialogContent>
        <Stepper
          activeStep={phase === 'password' ? 0 : activeStep}
          sx={{ my: 2 }}
        >
          {STEPS.map(label => (
            <Step key={label}>
              <StepLabel>{label}</StepLabel>
            </Step>
          ))}
        </Stepper>

        {/* Step 0: File selection */}
        {activeStep === 0 && phase !== 'password' && (
          <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', py: 4 }}>
            <Typography
              variant='body1'
              color='text.secondary'
              mb={2}
            >
              Select a bank statement file (CSV, XLS, XLSX, or PDF)
            </Typography>
            <Button
              variant='contained'
              component='label'
              startIcon={<CloudUploadIcon />}
              disabled={phase === 'parsing'}
            >
              Choose File
              <input
                type='file'
                accept={ACCEPTED_FORMATS}
                hidden
                onChange={handleFileSelect}
              />
            </Button>
          </Box>
        )}

        {/* Password prompt (PDF, encrypted) */}
        {phase === 'password' && (
          <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', py: 4, gap: 2 }}>
            <Typography
              variant='body1'
              color='text.secondary'
            >
              This statement is password protected. Please enter its password.
            </Typography>
            <TextField
              label='Statement password'
              type='password'
              value={password}
              onChange={e => setPassword(e.target.value)}
              error={passwordError}
              helperText={passwordError ? 'Incorrect password. Please try again.' : ' '}
              sx={{ width: { xs: '100%', sm: 320 } }}
              autoFocus
              onKeyDown={e => {
                if (e.key === 'Enter') handlePasswordSubmit()
              }}
              inputProps={{ 'aria-label': 'statement password' }}
            />
          </Box>
        )}

        {/* Spreadsheet bank selector */}
        {!isPdf && activeStep === 1 && (
          <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', py: 4, gap: 2 }}>
            <Typography
              variant='body1'
              color='text.secondary'
            >
              Select a bank for this statement
            </Typography>
            <Autocomplete
              options={[...bankOptions, OTHER_BANK_OPTION]}
              value={selectedBank}
              onChange={(_, value) => {
                setSelectedBank(value ?? '')
                setCustomBankName('')
              }}
              sx={{ width: { xs: '100%', sm: 300 } }}
              renderInput={params => (
                <TextField
                  {...params}
                  label='Bank Name'
                  helperText='Search for a bank or choose Other / Not listed.'
                />
              )}
            />
            {selectedBank === OTHER_BANK_OPTION && (
              <TextField
                label='Custom bank name'
                value={customBankName}
                onChange={e => setCustomBankName(e.target.value)}
                sx={{ width: { xs: '100%', sm: 300 } }}
              />
            )}
            {file && (
              <Typography
                variant='body2'
                color='text.secondary'
              >
                File: {file.name}
              </Typography>
            )}
          </Box>
        )}

        {/* PDF preview + validation + bank selector */}
        {isPdf && activeStep === 1 && phase !== 'password' && preview && (
          <Box>
            {classification === 'warnings' && (
              <Alert
                severity='warning'
                sx={{ mb: 2 }}
              >
                Some rows have warnings
                {validation && !validation.reconciliationAvailable
                  ? ' and balance checks were not possible for this statement.'
                  : '.'}{' '}
                Please review before importing.
              </Alert>
            )}
            {classification === 'ok' && validation && !validation.reconciliationAvailable && (
              <Alert
                severity='info'
                sx={{ mb: 2 }}
              >
                Balance reconciliation was not available for this statement; transactions were validated structurally.
              </Alert>
            )}

            <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: 2, mb: 2 }}>
              <Autocomplete
                options={[...bankOptions, OTHER_BANK_OPTION]}
                value={selectedBank}
                onChange={(_, value) => {
                  setSelectedBank(value ?? '')
                  setCustomBankName('')
                }}
                sx={{ width: { xs: '100%', sm: 320 } }}
                renderInput={params => (
                  <TextField
                    {...params}
                    label='Bank'
                    helperText='Detected automatically; choose another bank or select Other / Not listed.'
                  />
                )}
              />
              {selectedBank === OTHER_BANK_OPTION && (
                <TextField
                  label='Custom bank name'
                  value={customBankName}
                  onChange={e => setCustomBankName(e.target.value)}
                  sx={{ width: { xs: '100%', sm: 320 } }}
                />
              )}
              <Typography
                variant='body2'
                color='text.secondary'
                sx={{ alignSelf: 'center' }}
              >
                {selectedRowIds.size} of {preview.length} selected
              </Typography>
            </Box>

            <StatementPreviewTable
              rows={previewRows}
              onToggleSelect={toggleRow}
              onToggleSelectAll={selected =>
                setSelectedRowIds(selected ? new Set(preview.map(row => row.rowId)) : new Set())
              }
            />

            {hasWarnings && (
              <FormControlLabel
                sx={{ mt: 1 }}
                control={
                  <Checkbox
                    checked={warningsAck}
                    onChange={e => setWarningsAck(e.target.checked)}
                  />
                }
                label='I have reviewed the warnings and want to import the selected transactions.'
              />
            )}
          </Box>
        )}

        {phase === 'parsing' && (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 3 }}>
            <CircularProgress />
          </Box>
        )}
      </DialogContent>

      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button
          onClick={handleClose}
          disabled={phase === 'importing'}
        >
          Cancel
        </Button>

        {/* Password actions */}
        {phase === 'password' && (
          <Button
            variant='contained'
            onClick={handlePasswordSubmit}
            disabled={!password}
          >
            Unlock &amp; Parse
          </Button>
        )}

        {/* Excel confirm */}
        {!isPdf && activeStep === 1 && (
          <>
            <Button
              onClick={() => setActiveStep(0)}
              disabled={busy}
            >
              Back
            </Button>
            <Button
              variant='contained'
              onClick={() => void handleExcelImport()}
              disabled={busy || !selectedBank.trim()}
            >
              {phase === 'importing' ? <CircularProgress size={20} /> : 'Import'}
            </Button>
          </>
        )}

        {/* PDF confirm */}
        {isPdf && activeStep === 1 && phase !== 'password' && (
          <Button
            variant='contained'
            onClick={() => void handleConfirmPdf()}
            disabled={confirmDisabled}
          >
            {phase === 'importing' ? <CircularProgress size={20} /> : 'Confirm Import'}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  )
}

export { StatementUpload }
