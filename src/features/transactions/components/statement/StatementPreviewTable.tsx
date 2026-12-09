import React, { useContext } from 'react'
import {
  Box,
  Checkbox,
  Chip,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material'
import WarningAmberIcon from '@mui/icons-material/WarningAmber'
import dayjs from 'dayjs'
import { ColorModeContext } from '../../../../shared/contexts/ThemeContext'
import { commonTableHeadingStyles } from '../../../../constants'

/**
 * A preview row for the statement upload table. Used by both the PDF flow
 * (rows derived from backend Preview_Transaction) and any caller that supplies
 * this shape. Selection is explicit: `selected` controls whether the row is
 * imported. `isDuplicate`/`hasWarning` drive status chips.
 */
export interface PreviewRow {
  /** Stable key for this row (the backend `rowId` for PDF rows). */
  rowId: string
  transactionDate: string
  narration: string
  amount: string
  isCredit: boolean
  isDuplicate: boolean
  /** True when the backend flagged this row with a validation warning. */
  hasWarning?: boolean
  /** Whether this row is selected for import. */
  selected: boolean
}

interface StatementPreviewTableProps {
  rows: PreviewRow[]
  onToggleSelect: (rowId: string, selected: boolean) => void
  onToggleSelectAll: (selected: boolean) => void
}

const StatementPreviewTable: React.FC<StatementPreviewTableProps> = ({ rows, onToggleSelect, onToggleSelectAll }) => {
  const { mode } = useContext(ColorModeContext)
  const headingStyle = commonTableHeadingStyles(mode)
  const selectedCount = rows.filter(row => row.selected).length
  const allSelected = rows.length > 0 && selectedCount === rows.length
  const partiallySelected = selectedCount > 0 && !allSelected

  return (
    <TableContainer sx={{ maxHeight: '60vh' }}>
      <Table
        stickyHeader
        aria-label='statement preview table'
        size='small'
      >
        <TableHead>
          <TableRow>
            <TableCell
              padding='checkbox'
              sx={headingStyle}
            >
              <Checkbox
                checked={allSelected}
                indeterminate={partiallySelected}
                disabled={rows.length === 0}
                onChange={e => onToggleSelectAll(e.target.checked)}
                inputProps={{
                  'aria-label': 'Select all transactions',
                  'aria-checked': partiallySelected ? 'mixed' : allSelected,
                }}
              />
            </TableCell>
            <TableCell sx={headingStyle}>Date</TableCell>
            <TableCell sx={headingStyle}>Narration</TableCell>
            <TableCell sx={headingStyle}>Type</TableCell>
            <TableCell sx={headingStyle}>Amount</TableCell>
            <TableCell sx={headingStyle}>Status</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map(row => (
            <TableRow
              key={row.rowId}
              hover
              sx={{
                backgroundColor: row.isDuplicate
                  ? mode === 'dark'
                    ? 'rgba(255, 152, 0, 0.08)'
                    : 'rgba(255, 152, 0, 0.06)'
                  : 'inherit',
              }}
            >
              <TableCell padding='checkbox'>
                <Checkbox
                  checked={row.selected}
                  onChange={e => onToggleSelect(row.rowId, e.target.checked)}
                  inputProps={{ 'aria-label': `import transaction ${row.narration}` }}
                />
              </TableCell>
              <TableCell sx={{ whiteSpace: 'nowrap' }}>{dayjs(row.transactionDate).format('DD/MM/YYYY')}</TableCell>
              <TableCell sx={{ maxWidth: 300 }}>
                <Typography
                  variant='body2'
                  noWrap
                  title={row.narration}
                >
                  {row.narration}
                </Typography>
              </TableCell>
              <TableCell sx={{ textAlign: 'center' }}>{row.isCredit ? 'Credit' : 'Debit'}</TableCell>
              <TableCell
                sx={{
                  whiteSpace: 'nowrap',
                  textAlign: 'right',
                  fontWeight: 'bold',
                  color: row.isCredit ? '#4CAF50' : '#F44336',
                }}
              >
                ₹ {Number(row.amount).toFixed(2)}
              </TableCell>
              <TableCell>
                <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                  {row.isDuplicate && (
                    <Chip
                      icon={<WarningAmberIcon />}
                      label='Duplicate'
                      size='small'
                      color='warning'
                      variant='outlined'
                    />
                  )}
                  {row.hasWarning && (
                    <Chip
                      icon={<WarningAmberIcon />}
                      label='Warning'
                      size='small'
                      color='warning'
                      variant='outlined'
                    />
                  )}
                  {!row.isDuplicate && !row.hasWarning && (
                    <Chip
                      label='New'
                      size='small'
                      color='success'
                      variant='outlined'
                    />
                  )}
                </Box>
              </TableCell>
            </TableRow>
          ))}
          {rows.length === 0 && (
            <TableRow>
              <TableCell
                colSpan={6}
                sx={{ textAlign: 'center', py: 4 }}
              >
                <Typography
                  variant='body2'
                  color='text.secondary'
                >
                  No rows to preview.
                </Typography>
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </TableContainer>
  )
}

export { StatementPreviewTable }
