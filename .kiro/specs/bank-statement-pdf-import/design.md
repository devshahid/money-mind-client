# Design Document — Bank Statement PDF Import (Frontend)

## Overview

Frontend design for direct PDF statement import in `money-mind-client` (React 18 + TS + MUI + Redux Toolkit + Vite). It extends the existing `StatementUpload` wizard to drive the backend parse→preview→confirm flow, adds a password prompt, shows a validation summary, and reuses existing components and responsive patterns.

**Contract ownership:** the backend spec (`money-mind-server/.kiro/specs/bank-statement-pdf-import/`) owns the API endpoints, request/response schemas, `status`/`errorCode` sets, and `Canonical_Transaction`/`Preview_Transaction` models. This document references those and does not redefine them.

**Backend is stateless.** Parse returns the full preview in the response and stores nothing; there is no import session, no import token, and no session state machine. Confirmation re-sends the selected rows as `{ bankName, transactions }`, which the backend persists via its existing pipeline (per-user `Hash_Dedup` makes re-submits safe). The frontend holds the preview in component state between parse and confirm.

## Current State (facts observed in the repo)

- **Wizard exists**: `components/statement/StatementUpload.tsx` — 3 steps (Select File → Bank Name → Preview & Confirm); accepts `.csv,.xls,.xlsx,.pdf`; parses Excel/CSV client-side; for `.pdf` currently calls a dead `parsePdf()`.
- **Service partly dead**: `services/statementService.ts` → `parsePdf` (`/transaction-logs/parse-pdf`) and `checkDuplicates` (`/transaction-logs/check-duplicates`) hit **non-existent** backend routes; `importTransactions` posts to the real `/upload-data-from-file`.
- **Preview table exists**: `StatementPreviewTable.tsx` (per-row duplicate skip/overwrite).
- **Patterns**: `useSnackbar`, `useResponsive`, `CustomModal`, Redux `listTransactions`, `axiosClient`, routes in `routes/api-routes.ts`.

## Target Flow (drives UI off the backend `status`)

```
Select PDF ─▶ parse (multipart, optional password)
   ├─ password_required ─▶ Password prompt ─▶ parse (same PDF + transient password)
   │                                            ├─ password_incorrect ─▶ re-prompt
   │                                            └─ preview_ready ─▶ Preview
   ├─ unsupported_file / file_too_large / unsupported_scanned / unsupported_bank /
   │  ambiguous_bank / extraction_failed / parse_failed / validation_failed ─▶ error state (no import)
   └─ preview_ready ─▶ Preview + Validation_Summary (rows held in component state)
                          └─ Confirm ─▶ confirm ({ bankName, transactions: selectedRows })
                                            └─ success ─▶ Snackbar(counts) + dispatch(listTransactions)
```

There is no "session expired" branch — the client holds the preview locally, so confirm always has the rows. Excel/CSV continue through the existing client-side path unchanged.

## Component Design

### StatementUpload (extend, not replace)

- Add an explicit state machine keyed on the backend `status` (plus local `idle | importing | success`). Branch: PDF → backend parse; Excel/CSV → existing client parse.
- After `preview_ready`, hold `previewTransactions`, `statementMetadata` (for `bankName`), and `validationReport` in local state.
- Hold `transientPassword` in local `useState` only; clear on close/success/error; never dispatch to Redux or persist.
- Guard confirm against double-submit (disable while in flight). Backend dedup is the real safety net; this is belt-and-suspenders.

### PasswordPromptStep (sub-view)

- Masked `TextField`; submit re-sends parse with password; shows `password_incorrect` message; cancel abandons; accessible + responsive.

### PreviewStep + Validation_Summary

- Reuse `StatementPreviewTable`; render one row per `Preview_Transaction`, keyed by `rowId` (opaque, local-only).
- Validation_Summary banner: classification (`ok`/`warnings`), and a note when `reconciliationAvailable=false`.
- `warnings` requires an explicit acknowledgement before Confirm is enabled; `failed`/`empty`/`unsupported_*`/`parse_failed`/`extraction_failed` disable Confirm with the appropriate message.
- Each row has an import/skip selection; `duplicateStatus='duplicate'` rows default to NOT selected. On confirm, the selected rows' `transaction` objects are collected into the `transactions` array.

### Statement_Service (rewrite to the Backend_Contract)

- Replace dead methods with:
  - `parseStatement(file, password?, bankHint?) → ParseResponse` (union keyed by backend `status`).
  - `confirmStatementImport(bankName, transactions) → { inserted, skipped, uploadKey }`.
- Update `API_ROUTES.transactionLogs`: add `statementParse`, `statementConfirm`; keep `uploadFile` for Excel; remove dead `parsePdf`/`checkDuplicates`.
- Types (`status`, `errorCode`, `Preview_Transaction`, `Canonical_Transaction`) mirror the backend contract; keep them in one client types module aligned to the backend, not re-invented.

## API Integration (authoritative in backend spec; duplicated here for alignment)

- `POST /transaction-logs/statement/parse` (multipart `file`, optional `password`, optional `bankHint`) → `{ status, errorCode?, ... }`; on `preview_ready`: `{ status:'preview_ready', bankId, statementMetadata, previewTransactions, validationReport }`. **No importToken.**
- `POST /transaction-logs/statement/confirm` (`{ bankName, transactions: Canonical_Transaction[] }`) → `{ inserted, skipped, uploadKey }`.

**Serialization note:** `Canonical_Transaction.transactionDate` (and optional `valueDate`) arrive from parse as ISO date strings over JSON. The client sends them back unchanged in the confirm request; the backend revives them to dates. The client does not need to parse or reformat them.

### Status → HTTP → errorCode (identical to backend spec; client MUST NOT invent codes)

The backend uses only the project's defined HTTP codes (`200`, `400`, `401`; `500` for uncaught). No 403/404/409/410/413/415/422 in this stateless release.

| status / outcome                  | HTTP | errorCode             |
| --------------------------------- | ---- | --------------------- |
| `preview_ready` / confirm success | 200  | —                     |
| `password_required`               | 200  | `PASSWORD_REQUIRED`   |
| `password_incorrect`              | 400  | `INVALID_PASSWORD`    |
| `unsupported_file`                | 400  | `UNSUPPORTED_FILE`    |
| `file_too_large`                  | 400  | `FILE_TOO_LARGE`      |
| `unsupported_scanned`             | 400  | `UNSUPPORTED_SCANNED` |
| `unsupported_bank`                | 400  | `UNSUPPORTED_BANK`    |
| `ambiguous_bank`                  | 400  | `AMBIGUOUS_BANK`      |
| `extraction_failed`               | 400  | `EXTRACTION_FAILED`   |
| `parse_failed`                    | 400  | `PARSE_FAILED`        |
| `validation_failed`               | 400  | `VALIDATION_FAILED`   |
| foreign token / unauth            | 401  | `UNAUTHORIZED`        |
| unexpected                        | 500  | `INTERNAL_ERROR`      |

The client maps these to UI states/messages. `password_required` is a 200 flow-branch that triggers the password prompt. `unsupported_bank` covers both an unrecognized bank and a recognized-but-unparsed bank (e.g. SBI) → a friendly "not supported yet" message. There are **no** session error codes (`IMPORT_*`) in this release; the client MUST NOT reference them.

## Security (frontend)

- Password: masked input, local state only, cleared promptly; never in Redux/localStorage/IndexedDB/console/analytics; sent only in the multipart parse request body.
- Never render raw backend errors, PDF bytes, or coordinate data.
- Reuse existing auth (axios attaches the session token).
- PDF parse requests do not automatically retry on network or gateway failures; users may retry explicitly.

## Responsive & Accessibility

- Dialog 95% width on mobile; Preview_Table → card layout on small screens; ≥44px touch targets; aria-labels; focus trapped in dialog; masked password.

## Testing Architecture

- Vitest component/state tests for every backend `status` branch (Requirement 9), incl. password re-entry, warnings acknowledgement gate, empty preview, network/`INTERNAL_ERROR`, cancellation, double-confirm guard.
- Assert transient password never reaches Redux/localStorage/IndexedDB/mocked logs; confirm sends `{ bankName, transactions }` with only selected rows (no file re-upload, no `importToken`, no `rowDecisions`).

## Assumptions & Open Questions

- ⚪ Client-side max PDF size — align with the backend limit (default 10 MB).
- ❓ Exact Validation_Summary visual treatment (banner vs inline chips) — refine with design; behavior (gate on warnings) is fixed.
- Contract details (status/errorCode/models) are owned by the backend spec; any drift is resolved in favor of the backend.
