---
product: acme-ledger
page: use-cases
status: current
updated: 2026-03-01
---

# Acme Ledger – use cases

## UC-AL-01 · Get my bank data into the ledger and out again

- **Status:** current
- **Actor:** A freelancer who keeps their books in Acme Ledger
- **Goal:** Import the bank's CSV and export the ledger for the accountant
- **Acceptance:** Every line of the bank CSV is a ledger entry, and the export opens in a spreadsheet
- **Source:** Launch interviews
- **Features:** [Exports](features/exports.md)
- **Verified by:** tests/e2e/import-export.test.ts
