# Implementation Plan — Bank Statement PDF Import (Frontend)

Dependency-ordered tasks. All API/model details come from the **backend spec** (source of truth); the frontend references them and must not diverge. No change to existing Excel/CSV behavior.

**Backend is ready.** The stateless backend (parse + confirm) is implemented and tested for five banks (DCB, IDFC FIRST, HDFC, Standard Chartered, Kotak; SBI is detection-only → `unsupported_bank`). The frontend can integrate against the real endpoints immediately; no mocked contract is required.

**Stateless contract reminder:** confirm sends `{ bankName, transactions }` (the selected rows) — there is no `importToken`, no `rowDecisions`, and no session error codes.

---

- [x] 1. Align API routes and rewrite Statement_Service to the Backend_Contract

  - Add `statementParse`, `statementConfirm` to `API_ROUTES.transactionLogs`; remove dead `parsePdf`/`checkDuplicates`; keep `uploadFile` (Excel). Implement `parseStatement(file, password?, bankHint?)` and `confirmStatementImport(bankName, transactions)`. Add client types mirroring backend `status`/`errorCode`/`Preview_Transaction`/`Canonical_Transaction`.
  - Files: `services/statementService.ts`, `routes/api-routes.ts`, client statement types module.
  - Acceptance: method/route names and types match the backend exactly; confirm sends `{ bankName, transactions }` (no token/rowDecisions); Excel `uploadFile` unchanged; no dead-route references remain.
  - Tests: service unit tests (mocked axios) for parse (each status) and confirm.
  - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5_

- [x] 2. Outcome-driven state machine in StatementUpload (PDF branch vs Excel branch)

  - Add states keyed on backend `status` + local `idle|importing|success`; PDF→`parseStatement`, Excel/CSV→existing client parse; after `preview_ready` hold `previewTransactions` + `statementMetadata` + `validationReport` in local state; loading disables advance/confirm; cancel abandons.
  - Files: `components/statement/StatementUpload.tsx`.
  - Dependencies: 1.
  - Acceptance: Requirements 2.1–2.4; Excel path unchanged.
  - Tests: processing + cancellation state tests.
  - _Requirements: 1.1, 1.4, 2.1, 2.2, 2.3, 2.4_

- [x] 3. Password prompt + retry flow

  - On `password_required` prompt (masked); resend parse with same PDF + transient password; handle `password_incorrect` with re-entry; cancel abandons; unencrypted PDFs skip the prompt entirely.
  - Files: `components/statement/StatementUpload.tsx` (+ optional `PasswordPromptStep`).
  - Dependencies: 2.
  - Acceptance: Requirement 3; password local-only, cleared, never persisted/logged; masked.
  - Tests: required→resend→incorrect→retry→preview; password-never-persisted assertion.
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7_

- [x] 4. Preview + Validation_Summary + row selection (rowId-keyed, local)

  - Render `bankId`/display + one row per Preview_Transaction (keyed by opaque `rowId`) in `StatementPreviewTable`; Validation_Summary banner (classification + `reconciliationAvailable=false` note); per-row import/skip selection with `duplicateStatus='duplicate'` rows defaulting to deselected; gate confirm behind acknowledgement when `warnings`.
  - Files: `StatementUpload.tsx`, `StatementPreviewTable.tsx`, client preview types.
  - Dependencies: 2.
  - Acceptance: Requirement 4; `rowId` treated as opaque local key (never sent); warnings gate enforced.
  - Tests: preview render, warnings gate, selection state, duplicate default-deselected.
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7_

- [x] 5. Confirmation and import (stateless — send selected rows)

  - On confirm: collect the selected rows' `transaction` objects and call `confirmStatementImport(bankName, transactions)` where `bankName` comes from `statementMetadata`; success Snackbar (counts) + dispatch `listTransactions`; cancel discards the held preview; guard double-submit (disable while in flight).
  - Files: `StatementUpload.tsx`.
  - Dependencies: 1, 4.
  - Acceptance: Requirement 5; no re-upload/re-parse on confirm; sends `{ bankName, transactions }`; rows (incl. ISO `transactionDate`) sent verbatim.
  - Tests: confirm sends selected rows only (no token, no re-upload); success refresh; cancel discards; double-confirm guarded.
  - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5_

- [x] 6. Error and edge-case states

  - Handle `unsupported_file`, `file_too_large`, `unsupported_scanned`, `unsupported_bank` (friendly "not supported yet" — covers SBI + unknown banks), `ambiguous_bank`, `extraction_failed`, `parse_failed`, `validation_failed`, empty preview, and network/`INTERNAL_ERROR`/`UNAUTHORIZED`; non-technical messages; import disabled on all non-importable outcomes; no raw internals/bytes/password shown. (No session-expired handling — the backend is stateless.)
  - Files: `StatementUpload.tsx`.
  - Dependencies: 2, 5.
  - Acceptance: Requirement 6 in full.
  - Tests: each error/edge branch renders the correct message and disables import; `unsupported_bank` shows the friendly message.
  - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8_

- [x] 7. Responsive + accessibility pass

  - Dialog 95% mobile width; card/stacked preview on small screens; ≥44px targets; aria-labels; focus management; masked password.
  - Files: statement components.
  - Dependencies: 2–6.
  - Acceptance: Requirement 7.
  - _Requirements: 7.1, 7.2, 7.3_

- [x] 8. Frontend test suite for the full state machine
  - Vitest tests for all backend `status` branches + password persistence assertions + `{ bankName, transactions }` confirm (selected rows only) + double-confirm guard.
  - Files: `src/features/transactions/__tests__/statementUpload.test.tsx`.
  - Dependencies: 1–6.
  - Acceptance: Requirement 9.
  - **Status:** complete. Tests cover each parse status, an empty preview, oversize-file rejection, generic network/unauthorized/internal failures, password retry and non-persistence, warning acknowledgement, selected-row confirmation, and the in-flight double-submit guard.
  - _Requirements: 9.1, 9.2, 9.3_

## Notes

- The backend is live and stateless; integrate against the real parse + confirm endpoints. Five banks are supported today; SBI and any unrecognized bank return `unsupported_bank` (show the friendly "not supported yet" message).
- Do NOT reintroduce client-side PDF parsing; the client only uploads and previews.
- Do NOT reference `importToken`, `rowDecisions`, or session error codes — they are not in the stateless contract.
- If any contract detail here appears to conflict with the backend spec, the backend spec prevails (Requirement 8.5).
