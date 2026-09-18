# Requirements Document — Bank Statement PDF Import (Frontend)

## Introduction

This is the **frontend** (`money-mind-client`) specification for direct bank statement PDF import. It covers the user experience: file upload, the password prompt for protected PDFs, processing/loading states, the extracted-transaction preview with a validation summary, per-row import/skip selection, confirmation and cancellation, all error/edge states, responsive behavior, and accessibility. It reuses the existing multi-step statement upload wizard and Money Mind's MUI/responsive patterns.

**The backend specification is the single source of truth for the API contract**, request/response schemas, `status` values, `errorCode` values, and the `Canonical_Transaction` and `Preview_Transaction` models. See `money-mind-server/.kiro/specs/bank-statement-pdf-import/`. This frontend spec **references** that contract and MUST NOT redefine or diverge from it. Where this document names a status, error code, endpoint, or field, it uses the backend's exact names.

### Backend architecture: stateless preview (no server-side session)

The backend is **stateless**: the parse endpoint returns the full preview in the response body and stores nothing server-side — there is **no import session, no import token, and no session state machine**. Confirmation re-sends the reviewed transaction rows, which the backend persists through its existing transaction pipeline; per-user duplicate detection (`Hash_Dedup`) makes re-submits safe. The frontend therefore:

- Holds the parsed `previewTransactions` in component state after `preview_ready`.
- On confirm, sends the **selected rows** back as `{ bankName, transactions }` — NOT a token, NOT a `rowDecisions` map.
- Has **no** "preview expired / re-upload" case (there is no session to expire) and does not handle the session error codes `IMPORT_SESSION_EXPIRED` / `IMPORT_SESSION_NOT_FOUND` / `IMPORT_IN_PROGRESS` (they are not in this release's contract).

The existing Excel/CSV client-side parse-and-upload path MUST continue to work unchanged. Client and server are separate git repos; this spec lives in the client repo.

## Glossary

- **Statement_Upload_Wizard**: The existing multi-step dialog at `src/features/transactions/components/statement/StatementUpload.tsx`.
- **Statement_Service**: The client service `src/features/transactions/services/statementService.ts` (currently references dead `parsePdf`/`checkDuplicates` routes that must be replaced with the backend contract).
- **API_Routes**: `src/routes/api-routes.ts`.
- **Preview_Table**: `src/features/transactions/components/statement/StatementPreviewTable.tsx`.
- **Backend_Contract**: The shared API/model contract owned by the backend spec (endpoints `POST /transaction-logs/statement/parse` and `/confirm`; the `status`/`errorCode` sets; `Preview_Transaction`, `Canonical_Transaction`).
- **Parse_Status**: The `status` field returned by the parse endpoint, as defined by the Backend_Contract (`password_required`, `password_incorrect`, `unsupported_file`, `file_too_large`, `unsupported_scanned`, `unsupported_bank`, `ambiguous_bank`, `extraction_failed`, `parse_failed`, `validation_failed`, `preview_ready`).
- **Preview_Transaction**: As defined by the Backend_Contract: `{ rowId, transaction, duplicateStatus, validationStatus }`. The frontend treats `rowId` as an opaque, stable key for per-row selection **within a single parse response** (it is not sent to the backend).
- **Canonical_Transaction**: The per-transaction shape inside `Preview_Transaction.transaction`. The confirm request sends the selected rows' `transaction` objects back verbatim.
- **Confirm_Request**: `{ bankName: string, transactions: Canonical_Transaction[] }` — the rows the user chose to import, plus the detected bank's display name (from `statementMetadata`).
- **Validation_Summary**: The frontend presentation of the backend `validationReport` (classification `ok|warnings|failed`, `reconciliationAvailable`, per-row flags).
- **Transient_Password**: The password the user types for a protected PDF; held only in component memory for the request; never persisted or logged.
- **Snackbar**: The existing `useSnackbar` context.
- **Responsive_Patterns**: Existing `useResponsive`/MUI `sx` conventions.

## Requirements

### Requirement 1: PDF File Selection

**User Story:** As a user, I want to select a bank statement PDF in the upload dialog, so that I can import it directly.

#### Acceptance Criteria

1. THE Statement_Upload_Wizard SHALL accept `.pdf` files in its file-selection step.
2. WHEN the user selects a file whose extension is not supported, THE Statement_Upload_Wizard SHALL show an error via Snackbar and SHALL NOT advance.
3. WHEN the selected file exceeds the client-side size limit (aligned with the Backend_Contract's limit), THE Statement_Upload_Wizard SHALL show a clear size-limit message and SHALL NOT upload.
4. THE existing Excel/CSV client-side parse path SHALL remain available and unchanged for non-PDF files.

### Requirement 2: Upload and Processing State

**User Story:** As a user, I want clear feedback while my PDF is processed, so that I know the system is working.

#### Acceptance Criteria

1. WHEN the user submits a PDF, THE Statement_Upload_Wizard SHALL call the Backend_Contract parse endpoint via the Statement_Service with the file (multipart) and any Transient_Password.
2. WHILE the parse request is in flight, THE Statement_Upload_Wizard SHALL show a loading indicator and SHALL disable the confirm/advance controls.
3. THE Statement_Upload_Wizard SHALL allow the user to cancel while processing, abandoning the flow without importing anything.
4. THE initial release SHALL treat parse as synchronous (per the Backend_Contract); the frontend SHALL NOT implement async polling unless the Backend_Contract adds an async variant (future/conditional).

### Requirement 3: Password Prompt and Retry Flow

**User Story:** As a user with a protected statement, I want to be prompted for a password only when needed, so that I can import it securely.

#### Acceptance Criteria

1. WHEN Parse_Status is `password_required` (errorCode `PASSWORD_REQUIRED`), THE Statement_Upload_Wizard SHALL prompt for the statement password.
2. WHEN the user submits a password, THE Statement_Upload_Wizard SHALL re-send the parse request with the same PDF plus the Transient_Password, consistent with the Backend_Contract retry flow.
3. WHEN Parse_Status is `password_incorrect` (errorCode `INVALID_PASSWORD`), THE Statement_Upload_Wizard SHALL show a clear "incorrect password" message and allow re-entry.
4. WHEN the user cancels at the password prompt, THE Statement_Upload_Wizard SHALL abandon the flow without importing.
5. THE Statement_Upload_Wizard SHALL hold the Transient_Password only in component state for the request and SHALL NOT store it in Redux, localStorage, IndexedDB, cookies, or any log/analytics/telemetry call.
6. THE password input SHALL be masked and SHALL NOT be echoed to any console output or error surface.
7. WHERE the PDF is not encrypted, THE user SHALL NOT be prompted for a password (the backend ignores an unneeded password and returns `preview_ready` directly).

### Requirement 4: Transaction Preview and Validation Summary

**User Story:** As a user, I want to review extracted transactions and any warnings before importing, so that I don't unknowingly import incorrect data.

#### Acceptance Criteria

1. WHEN Parse_Status is `preview_ready`, THE Statement_Upload_Wizard SHALL display the detected bank (from `bankId`/display name in `statementMetadata`) and each Preview_Transaction in the Preview_Table.
2. THE Statement_Upload_Wizard SHALL display a Validation_Summary reflecting the backend `classification` and, when relevant, that `reconciliationAvailable` is false (so the user understands balance checks were not possible).
3. WHEN a Preview_Transaction has `duplicateStatus = 'duplicate'`, THE Preview_Table SHALL indicate it and default it to NOT selected for import (mirroring the backend/Excel default of skipping duplicates); the user MAY still select it to attempt import (the backend will skip it via dedup).
4. THE Preview_Table SHALL let the user select/deselect any row for import, keyed by the opaque `rowId`; only selected rows are sent at confirmation (Requirement 5).
5. WHEN the `classification` is `warnings`, THE Statement_Upload_Wizard SHALL require an explicit user acknowledgement action before enabling the confirm control.
6. THE preview SHALL make incorrect imports hard to trigger accidentally: the confirm action SHALL be distinct and warnings SHALL be visually prominent.
7. THE frontend SHALL treat `rowId` as an opaque stable key used only for local selection state and SHALL NOT assume its format or send it to the backend.

### Requirement 4A: Bank Selector (consistent bank names, no free-text duplication)

**User Story:** As a user, I want to confirm the bank name from a controlled list rather than free-typing, so that my transactions are not fragmented across spelling variants ("IDFC" vs "Idfc First Bank").

Bank identity is stored as a free-text `bankName` string (no `bankId` on transactions yet — that is a documented future migration). To keep names consistent without a migration, the PDF preview offers a controlled Bank_Selector.

#### Acceptance Criteria

1. WHEN Parse_Status is `preview_ready`, THE Statement_Upload_Wizard SHALL show a Bank_Selector whose options are the union of (a) the canonical supported-bank display names and (b) the user's existing bank names fetched from `GET /transaction-logs/bank-names` (Backend Requirement 14A).
2. THE Bank_Selector SHALL be pre-selected to the detected bank's canonical display name (mapped from the parse response `bankId`), so the common case needs no user action.
3. THE Bank_Selector SHALL prefer selection over free text to avoid duplicate spellings; WHERE a free-text/creatable option is offered for flexibility, the union list SHALL be surfaced first so the user reuses an existing name when one matches.
4. THE chosen bank name SHALL be sent as `bankName` in the confirm request (Requirement 5).
5. THE Excel/CSV path's existing manual bank-name entry SHALL remain unchanged (this selector applies to the PDF preview).

### Requirement 5: Confirmation and Import (stateless)

**User Story:** As a user, I want to confirm the previewed transactions, so that they are saved to my account.

#### Acceptance Criteria

1. WHEN the user confirms, THE Statement_Upload_Wizard SHALL call the Backend_Contract confirm endpoint with a Confirm_Request `{ bankName, transactions }`, where `transactions` are the `transaction` objects of the rows the user selected (deselected rows are omitted), and `bankName` is the bank name chosen in the Bank_Selector (Requirement 4A), pre-filled with the detected bank's canonical display name.
2. WHEN the import succeeds, THE Statement_Upload_Wizard SHALL show a success Snackbar with the returned inserted/skipped counts and SHALL refresh the transaction list (dispatch the existing `listTransactions`).
3. THE Statement_Upload_Wizard SHALL send the reviewed rows verbatim as received from the parse response (including the `transactionDate`, which travels as an ISO string over JSON and is revived server-side); it SHALL NOT re-upload or re-parse the PDF.
4. WHEN the user cancels at the preview step, THE Statement_Upload_Wizard SHALL discard the preview without importing.
5. IF the user triggers confirm more than once (e.g. double-click), THEN the frontend SHALL guard against duplicate submissions (disable the confirm control while a request is in flight). Even if a duplicate request reaches the backend, its per-user `Hash_Dedup` skips already-imported rows, so no duplicate transactions are created.

### Requirement 6: Error and Edge-Case States

**User Story:** As a user, I want clear messages for every failure, so that I understand what happened and what to do.

#### Acceptance Criteria

1. WHEN Parse_Status is `unsupported_scanned`, THE Statement_Upload_Wizard SHALL inform the user that scanned/image PDFs are not supported.
2. WHEN Parse_Status is `unsupported_bank`, THE Statement_Upload_Wizard SHALL inform the user, in friendly non-technical language, that this bank is not supported yet (this covers both an unrecognized bank AND a recognized bank without a parser yet, e.g. SBI), and SHALL NOT present any transactions. WHERE practical, it MAY mention which banks are supported.
3. WHEN Parse_Status is `ambiguous_bank`, THE Statement_Upload_Wizard SHALL inform the user the bank could not be determined unambiguously and SHALL NOT present transactions from a guessed bank.
4. WHEN Parse_Status is `extraction_failed` or `parse_failed`, THE Statement_Upload_Wizard SHALL show a "could not read/interpret this statement" message and SHALL NOT enable import.
5. WHEN Parse_Status is `validation_failed`, THE Statement_Upload_Wizard SHALL show the failure summary and SHALL NOT enable import.
6. WHEN the preview contains zero transactions, THE Statement_Upload_Wizard SHALL show an "empty statement / no transactions found" message and SHALL NOT enable import.
7. WHEN a network/timeout/unexpected server error (`INTERNAL_ERROR`) or an auth error (`UNAUTHORIZED`) occurs, THE Statement_Upload_Wizard SHALL show a non-technical error via Snackbar and allow retry or cancel.
8. THE Statement_Upload_Wizard SHALL NOT display raw backend internals, stack traces, PDF bytes, or the Transient_Password.

### Requirement 7: Responsive UI, Reuse, and Accessibility

**User Story:** As a mobile user, I want the PDF import flow to work well on my device.

#### Acceptance Criteria

1. THE Statement_Upload_Wizard and Preview_Table SHALL follow Responsive_Patterns (dialog 95% width on mobile, card/stacked layouts on small screens, ≥44px touch targets).
2. THE flow SHALL reuse existing components (Statement_Upload_Wizard, Preview_Table, Snackbar, CustomModal) rather than introducing parallel UI systems.
3. THE flow SHALL be accessible: aria-labels on icon-only controls, focus management within the dialog, masked password input.

### Requirement 8: Contract Alignment and Compatibility

**User Story:** As a developer, I want the frontend to match the Backend_Contract exactly, so that integration is reliable and there are no conflicting names.

#### Acceptance Criteria

1. THE Statement_Service and API_Routes SHALL target the Backend_Contract parse and confirm endpoints exactly, and SHALL remove the current dead `parsePdf`/`checkDuplicates` references that point at non-existent routes.
2. THE frontend SHALL use the backend's `status`, `errorCode`, `Preview_Transaction`, and `Canonical_Transaction` names/shapes without introducing divergent names; frontend transaction types SHALL be derived from / aligned with the shared `Canonical_Transaction` fields.
3. THE confirm request SHALL be `{ bankName, transactions }` (no `importToken`, no `rowDecisions`), matching the stateless Backend_Contract.
4. THE existing Excel/CSV upload contract (`uploadFile`) SHALL remain unchanged, and the initial release SHALL NOT alter existing Excel client-side parsing behavior.
5. WHERE this spec and the backend spec appear to disagree on any contract detail, THE backend spec SHALL prevail and this spec SHALL be corrected.

### Requirement 9: Testing

**User Story:** As a developer, I want tests for the import UI states, so that regressions are caught.

#### Acceptance Criteria

1. THE frontend SHALL have Vitest tests covering the full Parse_Status state machine: processing, `password_required`, `password_incorrect`, `unsupported_file`, `file_too_large`, `unsupported_scanned`, `unsupported_bank`, `ambiguous_bank`, `extraction_failed`, `parse_failed`, `validation_failed`, empty preview, `preview_ready`, network/`INTERNAL_ERROR`, success, and cancellation.
2. THE tests SHALL assert the Transient_Password is never written to Redux/localStorage/IndexedDB and never appears in mocked log/analytics calls.
3. THE tests SHALL assert the confirm flow sends `{ bankName, transactions }` with only the selected rows (no file re-upload, no `importToken`, no `rowDecisions`), and that a double confirm does not send a second request while one is in flight.

## Out of Scope (frontend, initial release)

- Any change to existing Excel/CSV client-side parsing behavior (PDF support is purely additive).
- Client-side PDF parsing (all extraction is backend; the client only uploads and previews).
- Any session/import-token UI or "preview expired" handling (the backend is stateless; no session exists).
- Async polling UI (only if the Backend_Contract later adds an async variant).
- Any Gemini-related UI (future, backend-gated).
