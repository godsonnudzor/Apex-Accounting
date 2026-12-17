import { AsyncLocalStorage } from "node:async_hooks";

const companyContext = new AsyncLocalStorage();

export const runWithCompany = (companyId, callback) =>
  companyContext.run({ companyId: String(companyId) }, callback);

export const getCompanyId = () => companyContext.getStore()?.companyId || null;

export const companyScopedTables = new Set([
  "accounting_audit_trail",
  "bank_reconciliation_lines",
  "bank_reconciliations",
  "cash_bank_accounts",
  "customer_invoices",
  "customer_invoice_lines",
  "customer_vat",
  "customers",
  "departments",
  "deposit_lines",
  "deposit_records",
  "employee_permissions",
  "employees",
  "fixed_assets",
  "inventory_items",
  "inventory_movements",
  "journal_entries",
  "journal_lines",
  "leave_applications",
  "ledger_accounts",
  "ledger_groups",
  "payroll_entries",
  "payroll_runs",
  "payment_allocations",
  "payment_records",
  "supplier_bills",
  "supplier_bill_lines",
  "supplier_vat",
  "suppliers",
]);
