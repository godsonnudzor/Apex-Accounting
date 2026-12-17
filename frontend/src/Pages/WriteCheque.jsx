import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import "../App.css";
import { getApiUrl, readApiResponse, useAuth } from "../context/auth";

const today = new Date().toISOString().slice(0, 10);
const formatMoney = (value) => `GHC ${Number(value || 0).toFixed(2)}`;
const emptySplit = () => ({
  account: "",
  amount: "",
  memo: "",
  assetCode: "",
  assetName: "",
  assetCategory: "",
  assetSalvageValue: "0",
  assetUsefulLifeMonths: "",
});
const readApiResult = async (response, fallbackMessage) => {
  const result = await readApiResponse(response);
  if (!response.ok)
    throw new Error(result.message || fallbackMessage);
  return result;
};

const numberWords = (amount) => {
  const units = [
    "zero",
    "one",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
    "eleven",
    "twelve",
    "thirteen",
    "fourteen",
    "fifteen",
    "sixteen",
    "seventeen",
    "eighteen",
    "nineteen",
  ];
  const tens = [
    "",
    "",
    "twenty",
    "thirty",
    "forty",
    "fifty",
    "sixty",
    "seventy",
    "eighty",
    "ninety",
  ];
  const underThousand = (value) => {
    if (value < 20) return units[value];
    if (value < 100)
      return `${tens[Math.floor(value / 10)]}${value % 10 ? `-${units[value % 10]}` : ""}`;
    return `${units[Math.floor(value / 100)]} hundred${value % 100 ? ` and ${underThousand(value % 100)}` : ""}`;
  };
  const whole = Math.floor(Number(amount) || 0);
  const cents = Math.round(((Number(amount) || 0) - whole) * 100);
  if (whole === 0 && cents === 0) return "Zero Ghana cedis";
  const words =
    whole >= 1000
      ? `${underThousand(Math.floor(whole / 1000))} thousand${whole % 1000 ? ` ${underThousand(whole % 1000)}` : ""}`
      : underThousand(whole);
  return `${words} Ghana cedis${cents ? ` and ${underThousand(cents)} pesewas` : ""}`;
};

function WriteCheque() {
  const location = useLocation();
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const editingEntryId = location.state?.entryId || null;
  const canSave = hasPermission(
    "writeCheque",
    editingEntryId ? "update" : "create",
  );
  const [editingEntryLoading, setEditingEntryLoading] = useState(Boolean(editingEntryId));
  const [transaction, setTransaction] = useState({
    type: "cheque",
    bank: "",
    currency: "GHC",
    number: "",
    date: today,
    payee: "",
    supplierId: null,
    address: "",
    memo: "",
    printLater: false,
  });
  const [selectedPayee, setSelectedPayee] = useState("");
  const [splits, setSplits] = useState([
    emptySplit(),
    emptySplit(),
    emptySplit(),
  ]);
  const [accounts, setAccounts] = useState([]);
  const [cashBankAccounts, setCashBankAccounts] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [paymentHistory, setPaymentHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const [editingEntry, setEditingEntry] = useState(null);
  const [status, setStatus] = useState("");
  const amount = useMemo(
    () => splits.reduce((sum, split) => sum + Number(split.amount || 0), 0),
    [splits],
  );
  const selectedBankAccount = cashBankAccounts.find(
    (account) => String(account.id) === transaction.bank,
  );
  const linkedLedgerAccount = Array.isArray(selectedBankAccount?.ledger_accounts)
    ? selectedBankAccount.ledger_accounts[0]
    : selectedBankAccount?.ledger_accounts;
  const endingBalance = Number(selectedBankAccount?.balance || 0) - amount;
  const isFixedAssetSplit = (split) =>
    accounts.some(
      (account) =>
        `${account.code} - ${account.name}` === split.account &&
        account.account_type === "asset" &&
        account.group_ledger?.toLowerCase() === "fixed assets",
    );

  useEffect(() => {
    Promise.all([
      fetch(getApiUrl("/api/ledger/accounts"), { credentials: "include" }).then(
        (response) => readApiResult(response, "Unable to load accounts"),
      ),
      fetch(getApiUrl("/api/cash-bank-accounts"), {
        credentials: "include",
      }).then((response) =>
        readApiResult(response, "Unable to load cash and bank accounts"),
      ),
      fetch(getApiUrl("/api/suppliers"), { credentials: "include" }).then(
        (response) => readApiResult(response, "Unable to load suppliers"),
      ),
      fetch(getApiUrl("/api/employees"), { credentials: "include" }).then(
        (response) => readApiResult(response, "Unable to load employees"),
      ),
    ])
      .then(
        async ([accountResult, cashBankResult, supplierResult, employeeResult]) => {
          if (accountResult.accounts) {
            setAccounts(accountResult.accounts);
          }
          if (cashBankResult.accounts) {
            setCashBankAccounts(cashBankResult.accounts);
            if (cashBankResult.accounts[0])
              setTransaction((current) => ({
                ...current,
                bank: String(cashBankResult.accounts[0].id),
              }));
          }
          if (supplierResult.suppliers) setSuppliers(supplierResult.suppliers);
          if (employeeResult.employees) setEmployees(employeeResult.employees);
          if (editingEntryId) {
            const response = await fetch(
              getApiUrl(`/api/journal?id=${encodeURIComponent(editingEntryId)}`),
              { credentials: "include" },
            );
            const result = await readApiResult(response, "Unable to load payment");
            const entry = result.entry;
            const payment = entry.payment_records?.[0];
            if (
              !payment ||
              !["cheque", "cash", "bank_transfer"].includes(entry.source) ||
              payment.settlement_type
            ) {
              throw new Error("This transaction cannot be edited on this page");
            }
            const bankAccount = (cashBankResult.accounts || []).find(
              (item) => String(item.id) === String(payment.cash_bank_account_id),
            );
            const linkedLedger = Array.isArray(bankAccount?.ledger_accounts)
              ? bankAccount.ledger_accounts[0]
              : bankAccount?.ledger_accounts;
            const bankAccountName = payment.bank_account ||
              (linkedLedger ? `${linkedLedger.code} - ${linkedLedger.name}` : "");
            const supplierId = payment.supplier_id ||
              entry.journal_lines?.find((line) => line.supplier_id)?.supplier_id;
            const employeeId = entry.journal_lines?.find((line) => line.employee_id)?.employee_id;
            setEditingEntry(entry);
            setTransaction((current) => ({
              ...current,
              type: entry.source,
              bank: String(payment.cash_bank_account_id || bankAccount?.id || ""),
              currency: bankAccount?.currency || current.currency,
              number: payment.payment_number || entry.reference || "",
              date: payment.payment_date || entry.entry_date || today,
              payee: payment.payee || "",
              supplierId: supplierId || null,
              memo: payment.memo || "",
            }));
            setSelectedPayee(
              supplierId
                ? `supplier:${supplierId}`
                : employeeId
                  ? `employee:${employeeId}`
                  : "",
            );
            setSplits(
              (entry.journal_lines || [])
                .filter((line) => line.account !== bankAccountName)
                .map((line) => ({
                  account: line.account || "",
                  amount: String(line.debit || line.credit || ""),
                  memo: line.memo || "",
                  supplier_id: line.supplier_id || null,
                  customer_id: line.customer_id || null,
                  employee_id: line.employee_id || null,
                })),
            );
            setEditingEntryLoading(false);
          }
        },
      )
      .catch((loadError) => {
        setEditingEntryLoading(false);
        notify(loadError.message || "Unable to load accounting lists");
      });
  }, [editingEntryId]);

  useEffect(() => {
    if (!transaction.payee) {
      setPaymentHistory([]);
      return undefined;
    }
    let cancelled = false;
    setHistoryLoading(true);
    const query = new URLSearchParams({ payee: transaction.payee.trim() });
    fetch(
      `${getApiUrl("/api/payments/history")}?${query}`,
      { credentials: "include" },
    )
      .then((response) =>
        readApiResult(response, "Unable to load payment history"),
      )
      .then((result) => {
        if (!cancelled) setPaymentHistory(result.payments || []);
      })
      .catch((loadError) => {
        if (!cancelled) notify(loadError.message);
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [transaction.payee, historyRefresh]);

  const updateTransaction = (event) => {
    const { name, value, type, checked } = event.target;
    setTransaction((current) => ({
      ...current,
      [name]: type === "checkbox" ? checked : value,
    }));
  };
  const updatePayee = (event) => {
    const value = event.target.value;
    const [type, id] = value.split(":");
    const supplier =
      type === "supplier"
        ? suppliers.find((item) => String(item.id) === id)
        : null;
    const employee =
      type === "employee"
        ? employees.find((item) => String(item.id) === id)
        : null;
    setSelectedPayee(value);
    setTransaction((current) => ({
      ...current,
      payee: supplier?.name || employee?.name || "",
      supplierId: supplier?.id || null,
    }));
  };
  const updateSplit = (index, event) => {
    const { name, value } = event.target;
    setSplits((current) =>
      current.map((split, splitIndex) =>
        splitIndex === index ? { ...split, [name]: value } : split,
      ),
    );
  };
  const notify = (message) => {
    setStatus(message);
    window.setTimeout(() => setStatus(""), 2400);
  };
  const clearTransaction = () => {
    setTransaction((current) => ({
      ...current,
      number: "",
      payee: "",
      supplierId: null,
      address: "",
      memo: "",
    }));
    setSelectedPayee("");
    setSplits([emptySplit(), emptySplit(), emptySplit()]);
    notify("Transaction cleared");
  };
  const save = async (next = false) => {
    if (
      !transaction.payee ||
      amount <= 0 ||
      splits.some((split) => split.amount && !split.account) ||
      splits.some(
        (split) =>
          split.amount &&
          isFixedAssetSplit(split) &&
          (!split.assetCode.trim() ||
            !split.assetName.trim() ||
            !split.assetCategory.trim() ||
            !split.assetUsefulLifeMonths),
      )
    ) {
      notify("Complete the payee, account splits, amount, and fixed asset details");
      return;
    }
    try {
      const requestBody = editingEntry
        ? {
            entryDate: transaction.date,
            reference: transaction.number,
            description: editingEntry.description,
            lines: [
              ...splits
                .filter((split) => split.amount)
                .map((split) => ({
                  account: split.account,
                  debit: Number(split.amount),
                  credit: 0,
                  memo: split.memo,
                  supplier_id: split.supplier_id || null,
                  customer_id: split.customer_id || null,
                  employee_id: split.employee_id || null,
                })),
              {
                account: linkedLedgerAccount
                  ? `${linkedLedgerAccount.code} - ${linkedLedgerAccount.name}`
                  : "",
                debit: 0,
                credit: amount,
                memo: "",
              },
            ],
            payment: {
              paymentType: transaction.type,
              payee: transaction.payee,
              memo: transaction.memo,
            },
            allocations: [],
            page: "Write cheque",
          }
        : {
            paymentType: transaction.type,
            paymentNumber: transaction.number,
            paymentDate: transaction.date,
            payee: transaction.payee,
            supplierId: transaction.supplierId,
            cashBankAccountId: Number(transaction.bank),
            bankAccount: linkedLedgerAccount
              ? `${linkedLedgerAccount.code} - ${linkedLedgerAccount.name}`
              : "",
            amount,
            memo: transaction.memo,
            lines: splits
              .filter((split) => split.amount)
              .map((split) => ({
                account: split.account,
                amount: split.amount,
                memo: split.memo,
                fixedAsset: isFixedAssetSplit(split)
                  ? {
                      assetCode: split.assetCode,
                      name: split.assetName,
                      category: split.assetCategory,
                      salvageValue: split.assetSalvageValue,
                      usefulLifeMonths: split.assetUsefulLifeMonths,
                    }
                  : null,
              })),
          };
      const response = await fetch(
        getApiUrl(
          editingEntry
            ? `/api/journal?id=${encodeURIComponent(editingEntry.id)}`
            : "/api/payments",
        ),
        {
        method: editingEntry ? "PATCH" : "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
        },
      );
      const result = await readApiResult(response, "Unable to save payment");
      if (editingEntry) {
        notify(`Payment ${editingEntry.id} updated`);
        if (next && location.state?.returnTo) {
          navigate(location.state.returnTo);
        }
        return;
      }
      setHistoryRefresh((current) => current + 1);
      const accountResponse = await fetch(getApiUrl("/api/ledger/accounts"), {
        credentials: "include",
      });
      const accountResult = await readApiResponse(accountResponse);
      if (accountResponse.ok && accountResult.accounts)
        setAccounts(accountResult.accounts);
      const cashBankResponse = await fetch(
        getApiUrl("/api/cash-bank-accounts"),
        { credentials: "include" },
      );
      const cashBankResult = await readApiResponse(cashBankResponse);
      if (cashBankResponse.ok && cashBankResult.accounts)
        setCashBankAccounts(cashBankResult.accounts);
      notify(
        next
          ? "Payment saved. New transaction started"
          : `Payment ${result.paymentId} saved`,
      );
      if (next) clearTransaction();
    } catch (saveError) {
      notify(saveError.message);
    }
  };

  return (
    <main className="cheque-app">
      <header className="cheque-toolbar">
        <div className="cheque-tabs">
          <button className="cheque-tab active">Main</button>
          <button className="cheque-tab">Reports</button>
        </div>
        <div className="cheque-tools">
          <button onClick={() => notify("Ready to find a transaction")}>
            Find
          </button>
          <button onClick={clearTransaction} disabled={Boolean(editingEntryId)}>New</button>
          <button onClick={() => save()} disabled={!canSave || editingEntryLoading || Boolean(editingEntryId && !editingEntry)}>{editingEntryId ? "Update" : "Save"}</button>
          <button onClick={clearTransaction} disabled={Boolean(editingEntryId)}>Delete</button>
          <button onClick={() => notify("Transaction memorized")}>
            Memorise
          </button>
          <button onClick={() => window.print()}>Print</button>
          <button onClick={() => notify("Splits recalculated")}>
            Recalculate
          </button>
          <button onClick={() => notify("Cheque ordering opened")}>
            Order Cheques
          </button>
        </div>
      </header>
      <div className="cheque-switcher">
        <label>
          <input
            type="radio"
            name="transactionType"
            value="cheque"
            checked={transaction.type === "cheque"}
            onChange={updateTransaction}
          />{" "}
          Cheque
        </label>
        <label>
          <input
            type="radio"
            name="transactionType"
            value="cash"
            checked={transaction.type === "cash"}
            onChange={updateTransaction}
          />{" "}
          Cash
        </label>
        <label>
          <input
            type="radio"
            name="transactionType"
            value="bank_transfer"
            checked={transaction.type === "bank_transfer"}
            onChange={updateTransaction}
          />{" "}
          Bank transfer
        </label>
        <label className="cheque-later">
          <input
            name="printLater"
            type="checkbox"
            checked={transaction.printLater}
            onChange={updateTransaction}
          />{" "}
          Print Later
        </label>
      </div>
      <div className="cheque-account-bar">
        <label>
          BANK ACCOUNT
          <select
            name="bank"
            value={transaction.bank}
            onChange={updateTransaction}
            disabled={editingEntryLoading || Boolean(editingEntry)}
            required
          >
            <option value="">Select cash or bank account</option>
            {cashBankAccounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.account_name} ({account.account_type})
              </option>
            ))}
          </select>
        </label>
        <span>
          ENDING BALANCE <strong>{formatMoney(endingBalance)}</strong>
        </span>
      </div>

      <div className="cheque-layout">
        <section className="cheque-sheet">
          <div className="cheque-paper">
            <div className="cheque-paper-title">
              <Link to={location.state?.returnTo || "/dashboard"}>
                {editingEntry ? "Back to report" : "Back to dashboard"}
              </Link>
              <h1>
                {transaction.type === "cheque"
                  ? "Write Cheque"
                  : "Cash Payment"}
              </h1>
            </div>
            <div className="cheque-meta">
              <label>
                NO.{" "}
                <input
                  name="number"
                  value={transaction.number}
                  onChange={updateTransaction}
                  placeholder="To print"
                />
              </label>
              <label>
                DATE{" "}
                <input
                  name="date"
                  type="date"
                  value={transaction.date}
                  onChange={updateTransaction}
                />
              </label>
              <label>
                AMOUNT <output>{formatMoney(amount)}</output>
              </label>
            </div>
            <label className="payee-field">
              PAY TO THE ORDER OF
              <select
                name="payee"
                value={selectedPayee}
                onChange={updatePayee}
                disabled={editingEntryLoading || Boolean(editingEntry)}
              >
                <option value="">Select supplier or employee</option>
                <optgroup label="Suppliers">
                  {suppliers.map((supplier) => (
                    <option
                      key={`supplier-${supplier.id}`}
                      value={`supplier:${supplier.id}`}
                    >
                      {supplier.name}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Employees">
                  {employees.map((employee) => (
                    <option
                      key={`employee-${employee.id}`}
                      value={`employee:${employee.id}`}
                    >
                      {employee.name}
                    </option>
                  ))}
                </optgroup>
              </select>
            </label>
            <label className="address-field">
              ADDRESS
              <textarea
                name="address"
                value={transaction.address}
                onChange={updateTransaction}
                placeholder="Payee address"
              />
            </label>
            <label className="cheque-memo">
              MEMO
              <input
                name="memo"
                value={transaction.memo}
                onChange={updateTransaction}
                placeholder="Purpose of payment"
              />
            </label>
            <div className="amount-words">
              <span>AMOUNT IN WORDS</span>
              <strong>{numberWords(amount)}</strong>
            </div>
          </div>

          <div className="cheque-section-bar">
            <strong>Account splits</strong>
            <span>{formatMoney(amount)}</span>
            <strong>Items</strong>
            <span>{formatMoney(amount)}</span>
          </div>
          <div
            className="cheque-table"
            role="table"
            aria-label="Cheque account splits"
          >
            <div className="cheque-table-head">
              <span>ACCOUNT</span>
              <span>AMOUNT (GHC)</span>
              <span>MEMO</span>
              <span />
            </div>
            {splits.map((split, index) => (
              <div key={index}>
                <div className="cheque-table-row">
                  <select
                    name="account"
                    value={split.account}
                    onChange={(event) => updateSplit(index, event)}
                    aria-label={`Account ${index + 1}`}
                  >
                    <option value="">Choose ledger account</option>
                    {accounts.map((account) => (
                      <option
                        key={account.id}
                        value={`${account.code} - ${account.name}`}
                      >
                        {account.code} - {account.name}
                      </option>
                    ))}
                  </select>
                  <input
                    name="amount"
                    type="number"
                    min="0"
                    step="0.01"
                    value={split.amount}
                    onChange={(event) => updateSplit(index, event)}
                    aria-label={`Amount ${index + 1}`}
                    placeholder="0.00"
                  />
                  <input
                    name="memo"
                    value={split.memo}
                    onChange={(event) => updateSplit(index, event)}
                    aria-label={`Memo ${index + 1}`}
                  />
                  <button
                    aria-label={`Remove split ${index + 1}`}
                    onClick={() =>
                      setSplits((current) =>
                        current.filter((_, splitIndex) => splitIndex !== index),
                      )
                    }
                  >
                    x
                  </button>
                </div>
                {isFixedAssetSplit(split) && !editingEntry ? (
                  <div className="grid gap-2 bg-amber-50 p-3 text-xs sm:grid-cols-5">
                    <label className="font-semibold text-slate-700">
                      Asset code
                      <input
                        required
                        maxLength={50}
                        name="assetCode"
                        value={split.assetCode}
                        onChange={(event) => updateSplit(index, event)}
                        className="mt-1 block w-full rounded border border-slate-300 px-2 py-1"
                      />
                    </label>
                    <label className="font-semibold text-slate-700">
                      Asset name
                      <input
                        required
                        maxLength={200}
                        name="assetName"
                        value={split.assetName}
                        onChange={(event) => updateSplit(index, event)}
                        className="mt-1 block w-full rounded border border-slate-300 px-2 py-1"
                      />
                    </label>
                    <label className="font-semibold text-slate-700">
                      Category
                      <input
                        required
                        maxLength={100}
                        name="assetCategory"
                        value={split.assetCategory}
                        onChange={(event) => updateSplit(index, event)}
                        className="mt-1 block w-full rounded border border-slate-300 px-2 py-1"
                      />
                    </label>
                    <label className="font-semibold text-slate-700">
                      Useful life (months)
                      <input
                        required
                        type="number"
                        min="1"
                        step="1"
                        name="assetUsefulLifeMonths"
                        value={split.assetUsefulLifeMonths}
                        onChange={(event) => updateSplit(index, event)}
                        className="mt-1 block w-full rounded border border-slate-300 px-2 py-1"
                      />
                    </label>
                    <label className="font-semibold text-slate-700">
                      Salvage value
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        name="assetSalvageValue"
                        value={split.assetSalvageValue}
                        onChange={(event) => updateSplit(index, event)}
                        className="mt-1 block w-full rounded border border-slate-300 px-2 py-1"
                      />
                    </label>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
          <button
            className="cheque-add-line"
            onClick={() => setSplits((current) => [...current, emptySplit()])}
          >
            + Add split
          </button>
          <div className="journal-check">
            <span>Journal status</span>
            <strong
              className={
                amount > 0 &&
                !splits.some((split) => split.amount && !split.account)
                  ? "balanced"
                  : "pending"
              }
            >
              {amount > 0 &&
              !splits.some((split) => split.amount && !split.account)
                ? "Ready to post"
                : "Needs account and amount"}
            </strong>
            <span>
              Credit cash/bank {formatMoney(amount)} | Debit selected accounts{" "}
              {formatMoney(amount)}
            </span>
          </div>
          <div className="cheque-footer">
            <span>
              Exchange rate 1 GHC ={" "}
              <input defaultValue="1" aria-label="Exchange rate" /> GHC
            </span>
            <div>
              <button onClick={() => save(true)} disabled={!canSave || editingEntryLoading || Boolean(editingEntryId && !editingEntry)}>
                {editingEntry ? "Update & Close" : "Save & Close"}
              </button>
              {!editingEntry ? (
                <button className="cheque-primary" onClick={() => save(true)} disabled={!canSave}>
                  Save &amp; New
                </button>
              ) : null}
              <button onClick={clearTransaction} disabled={Boolean(editingEntryId)}>Clear</button>
            </div>
          </div>
        </section>
        <aside className="cheque-sidebar">
          <h2>TRANSACTION SUMMARY</h2>
          <div className="cheque-side-total">{formatMoney(amount)}</div>
          <p>{transaction.payee || "No payee selected"}</p>
          <p>
            {transaction.type === "cheque" ? "Cheque payment" : "Cash payment"}
          </p>
          {transaction.payee ? (
            <>
              <hr />
              <h2>PAYEE DETAILS</h2>
              {(() => {
                const supplier = suppliers.find(
                  (item) => String(item.id) === String(transaction.supplierId),
                );
                const employee = employees.find(
                  (item) => item.name === transaction.payee,
                );
                const details = supplier || employee;
                return details ? (
                  <>
                    <p>{supplier ? "Supplier" : "Employee"}</p>
                    <p>
                      {details.email ||
                        details.phone ||
                        details.position ||
                        "No contact details"}
                    </p>
                    <p>{details.address || details.bank_name || ""}</p>
                  </>
                ) : (
                  <p className="side-muted">Payee details unavailable.</p>
                );
              })()}
            </>
          ) : null}
          <hr />
          <h2>PAYMENT HISTORY</h2>
          {historyLoading ? (
            <p className="side-muted">Loading history...</p>
          ) : paymentHistory.length ? (
            paymentHistory.slice(0, 5).map((payment) => (
              <div className="effect-row" key={payment.id}>
                <span>
                  {payment.payment_date}
                  <br />
                  {payment.payment_type}
                </span>
                <strong>{formatMoney(payment.amount)}</strong>
              </div>
            ))
          ) : (
            <p className="side-muted">No previous payments.</p>
          )}
          <hr />
          <h2>ACCOUNTING EFFECT</h2>
          <div className="effect-row">
            <span>Bank / cash</span>
            <strong>-{formatMoney(amount)}</strong>
          </div>
          <div className="effect-row">
            <span>Debit account splits</span>
            <strong>{formatMoney(amount)}</strong>
          </div>
          <hr />
          <h2>NOTES</h2>
          <p className="side-muted">
            Saved transaction notes will appear here.
          </p>
        </aside>
      </div>
      {status ? <div className="cheque-toast">{status}</div> : null}
    </main>
  );
}

export default WriteCheque;
