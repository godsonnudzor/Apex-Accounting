import { Fragment, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { getApiUrl, readApiResponse, useAuth } from "../context/auth";
import QuickReport from "../components/QuickReport";

const accountTypes = ["asset", "liability", "equity", "income", "expense"];
const formatMoney = (value) => `GHC ${Number(value || 0).toFixed(2)}`;
const initialAccountForm = {
  kind: "ledger",
  code: "",
  name: "",
  groupLedger: "",
  accountNumber: "",
  currency: "GHS",
  bankName: "",
  bankBranch: "",
};

const ChartOfAccounts = () => {
  const { hasPermission } = useAuth();
  const canViewAssetRegister = hasPermission("assets");
  const canViewInventory = hasPermission("ledgerAccounts");
  const [accounts, setAccounts] = useState([]);
  const [groupLedgers, setGroupLedgers] = useState([]);
  const [parties, setParties] = useState({ suppliers: [], customers: [], employees: [] });
  const [filter, setFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [partyError, setPartyError] = useState("");
  const [searchParams, setSearchParams] = useSearchParams();
  const [accountForm, setAccountForm] = useState(initialAccountForm);
  const [editingAccount, setEditingAccount] = useState(null);
  const [savingAccount, setSavingAccount] = useState(false);
  const [accountError, setAccountError] = useState("");
  const [accountMessage, setAccountMessage] = useState("");
  const [selectedAccount, setSelectedAccount] = useState(null);
  const [ledgerEntries, setLedgerEntries] = useState([]);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [ledgerFindOpen, setLedgerFindOpen] = useState(false);
  const [ledgerContextMenu, setLedgerContextMenu] = useState(null);
  const showCreateDialog = searchParams.get("create") === "1";
  const showAccountDialog = showCreateDialog || Boolean(editingAccount);
  const isFixedAssetSelection = accountForm.groupLedger === "Fixed Assets";
  const isStockSelection = accountForm.groupLedger === "Stock";
  const isSystemRegisterSelection =
    accountForm.kind === "ledger" &&
    (isFixedAssetSelection || isStockSelection);
  const currentAssetGroups = groupLedgers.filter(
    (group) => group.asset_category === "current",
  );
  const fixedAssetGroups = groupLedgers.filter(
    (group) => group.asset_category === "fixed",
  );
  const otherLedgerGroups = groupLedgers.filter(
    (group) => group.account_type !== "asset",
  );
  const canWriteLedgerAccount = hasPermission(
    "writeCheque",
    editingAccount ? "update" : "create",
  );

  const loadAccounts = async () => {
    const response = await fetch(getApiUrl("/api/ledger/accounts"), { credentials: "include" });
    const result = await readApiResponse(response);
    if (!response.ok) throw new Error(result.message || "Unable to load chart of accounts");
    setAccounts([
      ...(result.accounts || []),
      ...(result.fixedAssetRegister ? [result.fixedAssetRegister] : []),
      ...(result.stockRegister ? [result.stockRegister] : []),
    ]);
    setGroupLedgers(result.groupLedgers || []);
  };

  const loadParties = async () => {
    const response = await fetch(getApiUrl("/api/journal/lookups"), { credentials: "include" });
    if (response.status === 404) {
      const sources = [
        ["suppliers", "/api/suppliers?includeInactive=true"],
        ["customers", "/api/customers?includeInactive=true"],
        ["employees", "/api/employees"],
      ];
      const results = await Promise.all(
        sources.map(async ([key, path]) => {
          const lookupResponse = await fetch(getApiUrl(path), { credentials: "include" });
          const lookupResult = await readApiResponse(lookupResponse);
          if (!lookupResponse.ok) {
            throw new Error(lookupResult.message || `Unable to load ${key}`);
          }
          if (!Array.isArray(lookupResult[key])) {
            throw new Error(`The API response is missing the ${key} list`);
          }
          return lookupResult[key];
        }),
      );
      const agingResponse = await fetch(getApiUrl("/api/reports/aging"), { credentials: "include" });
      const agingResult = await readApiResponse(agingResponse);
      if (!agingResponse.ok) {
        throw new Error(agingResult.message || "Unable to load supplier and customer balances");
      }
      const supplierBalances = new Map(
        (agingResult.suppliers || []).map((supplier) => [
          String(supplier.supplier_id),
          Number(supplier.total || 0),
        ]),
      );
      const customerBalances = new Map(
        (agingResult.customers || []).map((customer) => [
          String(customer.customer_id),
          Number(customer.total || 0),
        ]),
      );
      setParties({
        suppliers: results[0].map((supplier) => ({
          ...supplier,
          balance: supplierBalances.get(String(supplier.id)) || 0,
        })),
        customers: results[1].map((customer) => ({
          ...customer,
          balance: customerBalances.get(String(customer.id)) || 0,
        })),
        employees: results[2].map((employee) => ({
          ...employee,
          balance: null,
        })),
      });
      return;
    }
    const result = await readApiResponse(response);
    if (!response.ok) throw new Error(result.message || "Unable to load party ledgers");
    for (const key of ["suppliers", "customers", "employees"]) {
      if (!Array.isArray(result[key])) {
        throw new Error(`Party ledger response is missing the ${key} list`);
      }
    }
    setParties({
      suppliers: result.suppliers || [],
      customers: result.customers || [],
      employees: result.employees || [],
    });
  };

  useEffect(() => {
    loadAccounts()
      .catch((loadError) => setError(loadError.message))
      .finally(() => setLoading(false));
    loadParties().catch((loadError) => setPartyError(loadError.message));
  }, []);

  const visibleAccounts = useMemo(
    () => {
      const partyAccounts = [
        ...parties.suppliers.map((party) => ({
          id: `supplier-${party.id}`,
          code: `SUP-${party.id}`,
          name: party.name,
          account_type: "liability",
          group_ledger: "Supplier",
          balance: party.balance,
          partyType: "supplier",
          partyId: party.id,
          is_active: party.is_active,
        })),
        ...parties.customers.map((party) => ({
          id: `customer-${party.id}`,
          code: `CUS-${party.id}`,
          name: party.name,
          account_type: "asset",
          group_ledger: "Accounts Receivable",
          balance: party.balance,
          partyType: "customer",
          partyId: party.id,
          is_active: party.is_active,
        })),
        ...parties.employees.map((party) => ({
          id: `employee-${party.id}`,
          code: `EMP-${party.id}`,
          name: party.name,
          account_type: "liability",
          group_ledger: "Employee",
          balance: party.balance,
          partyType: "employee",
          partyId: party.id,
          is_active: true,
        })),
      ];
      const allAccounts = [...accounts, ...partyAccounts];
      return filter === "all"
        ? allAccounts
        : allAccounts.filter((account) => account.account_type === filter);
    },
    [accounts, parties, filter],
  );

  const accountGroups = useMemo(() => {
    const groups = new Map();
    for (const group of groupLedgers) {
      if (filter !== "all" && group.account_type !== filter) continue;
      groups.set(group.name, {
        name: group.name,
        accountType: group.account_type,
        accounts: [],
      });
    }

    for (const account of visibleAccounts) {
      const name = account.group_ledger || "Ungrouped";
      if (!groups.has(name)) {
        groups.set(name, {
          name,
          accountType: account.account_type,
          accounts: [],
        });
      }
      groups.get(name).accounts.push(account);
    }

    return [...groups.values()]
      .map((group) => ({
        ...group,
        accounts: group.accounts.sort((left, right) =>
          String(left.code).localeCompare(String(right.code)),
        ),
        balance: group.accounts.reduce(
          (total, account) => total + Number(account.balance || 0),
          0,
        ),
      }))
      .sort((left, right) => left.name.localeCompare(right.name));
  }, [filter, groupLedgers, visibleAccounts]);

  const saveAccount = async (event) => {
    event.preventDefault();
    if (isSystemRegisterSelection) return;
    setAccountError("");
    setAccountMessage("");
    setSavingAccount(true);
    try {
      const isEditing = Boolean(editingAccount);
      const isCashBank = !isEditing && (accountForm.kind === "cash" || accountForm.kind === "bank");
      const response = await fetch(
        getApiUrl(isCashBank ? "/api/cash-bank-accounts" : "/api/ledger/accounts"),
        {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isEditing
            ? {
                accountId: editingAccount.id,
                code: accountForm.code,
                name: accountForm.name,
              }
            : isCashBank
              ? {
                accountType: accountForm.kind,
                accountNumber: accountForm.accountNumber,
                accountName: accountForm.name,
                currency: accountForm.currency,
                bankName: accountForm.bankName,
                bankBranch: accountForm.bankBranch,
              }
              : {
                code: accountForm.code,
                name: accountForm.name,
                groupLedger: accountForm.groupLedger,
              },
        ),
        },
      );
      const result = await readApiResponse(response);
      if (!response.ok) {
        throw new Error(result.message || `Unable to ${isEditing ? "update" : "create"} ledger account`);
      }
      setAccounts((current) => {
        const updatedAccounts = isEditing
          ? current.map((account) =>
              String(account.id) === String(result.account.id)
                ? { ...account, ...result.account }
                : account,
            )
          : [...current, result.account];
        return updatedAccounts.sort((left, right) =>
          String(left.code).localeCompare(String(right.code)),
        );
      });
      setAccountForm(initialAccountForm);
      setEditingAccount(null);
      setAccountMessage(isEditing
        ? `Updated ${result.account.code} — ${result.account.name}.`
        : isCashBank
          ? `${result.account.name} was added under Current Assets.`
          : `Created ${result.account.code} — ${result.account.name}.`);
      setSearchParams((current) => {
        const next = new URLSearchParams(current);
        next.delete("create");
        return next;
      }, { replace: true });
    } catch (saveError) {
      setAccountError(saveError.message);
    } finally {
      setSavingAccount(false);
    }
  };

  const updateAccountForm = (field, value) => {
    setAccountForm((current) => ({
      ...current,
      [field]: value,
      ...(field === "kind" && value !== "bank"
        ? { bankName: "", bankBranch: "" }
        : {}),
    }));
    setAccountError("");
    setAccountMessage("");
  };

  const editPayableAccount = (account) => {
    setAccountForm({
      ...initialAccountForm,
      code: account.code,
      name: account.name,
      groupLedger: account.group_ledger,
    });
    setEditingAccount(account);
    setAccountError("");
    setAccountMessage("");
  };

  const closeAccountDialog = () => {
    setEditingAccount(null);
    setAccountForm(initialAccountForm);
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.delete("create");
      return next;
    }, { replace: true });
  };

  const openLedgerReport = async (account, openFind = false) => {
    setSelectedAccount(account);
    setLedgerFindOpen(openFind);
    setLedgerLoading(true);
    try {
      const params = new URLSearchParams(
        account.partyType
          ? {
              partyType: account.partyType,
              partyId: String(account.partyId),
              year: "all",
            }
          : { account: `${account.code} - ${account.name}`, year: "all" },
      );
      const response = await fetch(`${getApiUrl("/api/reports/financial/details")}?${params}`, { credentials: "include" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Unable to load ledger report");
      setLedgerEntries(result.entries || []);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLedgerLoading(false);
    }
  };

  return (
    <main className="min-h-screen bg-slate-100 p-4 md:p-8">
      <div className="mx-auto max-w-7xl">
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wider text-teal-600">Accounting</p>
            <h1 className="mt-1 text-3xl font-bold text-slate-900">Chart of accounts</h1>
            <p className="mt-2 text-sm text-slate-500">
              Fixed asset purchases post to their shared control ledger; inventory remains register-only.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={!hasPermission("writeCheque", "create")}
              onClick={() => {
                setAccountError("");
                setAccountMessage("");
                setEditingAccount(null);
                setAccountForm(initialAccountForm);
                setSearchParams({ create: "1" });
              }}
              className="rounded bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
            >
              Create ledger account
            </button>
            <select value={filter} onChange={(event) => setFilter(event.target.value)} className="rounded border border-slate-300 bg-white px-3 py-2 text-sm">
              <option value="all">All account types</option>
              {accountTypes.map((type) => <option key={type} value={type}>{type[0].toUpperCase() + type.slice(1)}</option>)}
            </select>
          </div>
        </div>

        {error && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{error}</p>}
        {partyError && <p className="mb-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800" role="status">Party ledgers could not be loaded: {partyError}</p>}
        {accountMessage && <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">{accountMessage}</p>}

        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full min-w-[850px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Code</th><th className="px-4 py-3">Account</th><th className="px-4 py-3">Type</th><th className="px-4 py-3">Group Ledger</th><th className="px-4 py-3 text-right">Balance</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Report</th></tr></thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="7" className="px-4 py-8 text-center text-slate-500">
                    Loading accounts...
                  </td>
                </tr>
              ) : accountGroups.length ? (
                accountGroups.map((group) => (
                  <Fragment key={group.name}>
                    <tr className="border-t border-slate-200 bg-slate-50">
                      <td colSpan="2" className="px-4 py-3 font-semibold text-slate-900">
                        {group.name}
                      </td>
                      <td className="px-4 py-3 capitalize text-slate-600">
                        {group.accountType}
                      </td>
                      <td className="px-4 py-3 text-slate-500">
                        Group ledger · {group.accounts.length} account{group.accounts.length === 1 ? "" : "s"}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold">
                        {group.accountType === "expense" ? "—" : formatMoney(group.balance)}
                      </td>
                      <td colSpan="2" />
                    </tr>
                    {group.accounts.map((account) => (
                      <tr
                        key={account.id}
                        onContextMenu={(event) => {
                          if (account.isFixedAssetRegister || account.isStockRegister) return;
                          event.preventDefault();
                          setLedgerContextMenu({
                            account,
                            x: Math.min(event.clientX, window.innerWidth - 200),
                            y: Math.min(event.clientY, window.innerHeight - 100),
                          });
                        }}
                        onDoubleClick={(event) => {
                          if (account.group_ledger !== "Account Payable" || account.partyType) return;
                          if (event.target.closest("button, input, select, textarea, a")) return;
                          editPayableAccount(account);
                        }}
                        title={account.group_ledger === "Account Payable" && !account.partyType
                          ? "Double-click to edit this account"
                          : undefined}
                        className={`border-t border-slate-100 ${
                          account.group_ledger === "Account Payable" && !account.partyType
                            ? "cursor-pointer hover:bg-slate-50"
                            : "cursor-context-menu"
                        }`}
                      >
                        <td className="px-4 py-3 pl-8 font-semibold text-slate-900">{account.code}</td>
                        <td className="px-4 py-3">{account.name}</td>
                        <td className="px-4 py-3 capitalize text-slate-600">
                          {account.partyType ? `${account.partyType} (${account.account_type})` : account.account_type}
                        </td>
                        <td className="px-4 py-3">{account.group_ledger || "-"}</td>
                        <td className="px-4 py-3 text-right font-semibold">
                          {account.account_type === "expense" || account.balance == null
                            ? "—"
                            : formatMoney(account.balance)}
                        </td>
                        <td className={`px-4 py-3 ${account.is_active === false ? "text-slate-500" : "text-emerald-700"}`}>
                          {account.isFixedAssetRegister || account.isStockRegister
                            ? "Register value"
                            : account.is_active === false
                              ? "Inactive"
                              : "Active"}
                        </td>
                        <td className="px-4 py-3">
                          {account.isFixedAssetRegister && canViewAssetRegister ? (
                            <Link
                              to="/asset-registry"
                              className="rounded bg-teal-600 px-3 py-1 text-xs font-semibold text-white"
                            >
                              Open register
                            </Link>
                          ) : account.isStockRegister && canViewInventory ? (
                            <Link
                              to="/inventory"
                              className="rounded bg-teal-600 px-3 py-1 text-xs font-semibold text-white"
                            >
                              Open inventory
                            </Link>
                          ) : account.group_ledger?.toLowerCase() === "fixed assets" &&
                            canViewAssetRegister ? (
                            <Link
                              to="/asset-registry"
                              className="rounded bg-teal-600 px-3 py-1 text-xs font-semibold text-white"
                            >
                              Open register
                            </Link>
                          ) : account.isFixedAssetRegister || account.isStockRegister ? (
                            <span className="text-xs text-slate-500">
                              Register value
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="rounded bg-teal-600 px-3 py-1 text-xs font-semibold text-white"
                              onClick={() => openLedgerReport(account)}
                            >
                              Open report
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </Fragment>
                ))
              ) : (
                <tr>
                  <td colSpan="7" className="px-4 py-8 text-center text-slate-500">
                    No accounts found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {showAccountDialog ? (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget && !savingAccount) {
                closeAccountDialog();
              }
            }}
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="create-account-dialog-title"
              className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-white p-5 shadow-xl"
            >
              <div className="mb-5 flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold uppercase tracking-wider text-teal-600">Chart of Accounts</p>
                  <h2 id="create-account-dialog-title" className="mt-1 text-xl font-bold text-slate-900">
                    {editingAccount ? "Edit Accounts Payable account" : "Create ledger account"}
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    {editingAccount
                      ? "Update the account code or name. Its liability type and Accounts Payable group remain fixed."
                      : "Choose a current asset group or link to a fixed asset or stock register."}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close dialog"
                  disabled={savingAccount}
                  onClick={closeAccountDialog}
                  className="rounded px-2 py-1 text-xl text-slate-500 hover:bg-slate-100 disabled:opacity-50"
                >
                  ×
                </button>
              </div>
              <form onSubmit={saveAccount} className="space-y-4">
                {accountError ? (
                  <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
                    {accountError}
                  </p>
                ) : null}
                <div className="grid gap-4 sm:grid-cols-2">
                  {!editingAccount ? (
                    <label className="text-sm font-medium text-slate-700">
                      Account kind
                      <select
                        required
                        value={accountForm.kind}
                        onChange={(event) => updateAccountForm("kind", event.target.value)}
                        className="mt-1 block w-full rounded border border-slate-300 bg-white px-3 py-2"
                      >
                        <option value="ledger">General ledger</option>
                        <optgroup label="Current Asset">
                          <option value="cash">Cash account</option>
                          <option value="bank">Bank account</option>
                        </optgroup>
                      </select>
                    </label>
                  ) : null}
                  {accountForm.kind === "ledger" && !isSystemRegisterSelection ? (
                    <label className="text-sm font-medium text-slate-700">
                      Account code
                      <input
                        required
                        maxLength={30}
                        value={accountForm.code}
                        onChange={(event) => updateAccountForm("code", event.target.value)}
                        placeholder="5700"
                        className="mt-1 block w-full rounded border border-slate-300 px-3 py-2"
                      />
                    </label>
                  ) : accountForm.kind !== "ledger" ? (
                    <label className="text-sm font-medium text-slate-700">
                      Currency
                      <input
                        required
                        maxLength={3}
                        pattern="[A-Za-z]{3}"
                        title="Enter a three-letter currency code, for example GHS or USD"
                        value={accountForm.currency}
                        onChange={(event) => updateAccountForm("currency", event.target.value.toUpperCase())}
                        placeholder="GHS"
                        className="mt-1 block w-full rounded border border-slate-300 px-3 py-2 uppercase"
                      />
                    </label>
                  ) : null}
                  {!isSystemRegisterSelection ? (
                    <label className="text-sm font-medium text-slate-700">
                      Account name
                      <input
                        required
                        maxLength={150}
                        value={accountForm.name}
                        onChange={(event) => updateAccountForm("name", event.target.value)}
                        placeholder={accountForm.kind === "ledger" ? "Bank charges" : "Main operating account"}
                        className="mt-1 block w-full rounded border border-slate-300 px-3 py-2"
                      />
                    </label>
                  ) : null}
                  {accountForm.kind === "ledger" ? (
                    <label className="text-sm font-medium text-slate-700">
                      Group ledger
                      <select
                        value={accountForm.groupLedger}
                        onChange={(event) => updateAccountForm("groupLedger", event.target.value)}
                        disabled={loading || Boolean(editingAccount)}
                        className="mt-1 block w-full rounded border border-slate-300 bg-white px-3 py-2"
                      >
                        <option value="">Select a group ledger</option>
                        {currentAssetGroups.length ? (
                          <optgroup label="Current Asset">
                            {currentAssetGroups.map((group) => (
                              <option key={group.name} value={group.name}>
                                {group.name === "Stock" ? "Stock inventory" : group.name}
                              </option>
                            ))}
                          </optgroup>
                        ) : null}
                        {fixedAssetGroups.length ? (
                          <optgroup label="Fixed Asset">
                            {fixedAssetGroups.map((group) => (
                              <option key={group.name} value={group.name}>
                                Fixed Assets control ledger
                              </option>
                            ))}
                          </optgroup>
                        ) : null}
                        {otherLedgerGroups.map((group) => (
                          <option key={group.name} value={group.name}>
                            {group.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <>
                      <label className="text-sm font-medium text-slate-700">
                        Account number{accountForm.kind === "bank" ? " *" : ""}
                        <input
                          required={accountForm.kind === "bank"}
                          maxLength={100}
                          value={accountForm.accountNumber}
                          onChange={(event) => updateAccountForm("accountNumber", event.target.value)}
                          className="mt-1 block w-full rounded border border-slate-300 px-3 py-2"
                        />
                      </label>
                      {accountForm.kind === "bank" ? (
                        <>
                          <label className="text-sm font-medium text-slate-700">
                            Bank name
                            <input
                              required
                              maxLength={150}
                              value={accountForm.bankName}
                              onChange={(event) => updateAccountForm("bankName", event.target.value)}
                              placeholder="Bank name"
                              className="mt-1 block w-full rounded border border-slate-300 px-3 py-2"
                            />
                          </label>
                          <label className="text-sm font-medium text-slate-700">
                            Bank branch
                            <input
                              required
                              maxLength={150}
                              value={accountForm.bankBranch}
                              onChange={(event) => updateAccountForm("bankBranch", event.target.value)}
                              placeholder="Branch name"
                              className="mt-1 block w-full rounded border border-slate-300 px-3 py-2"
                            />
                          </label>
                        </>
                      ) : null}
                    </>
                  )}
                  {isSystemRegisterSelection ? (
                    <div className="rounded-lg bg-teal-50 p-4 text-sm text-teal-900 sm:col-span-2">
                      {isFixedAssetSelection ? (
                        <>
                          Fixed asset purchases post to the shared Fixed Assets control ledger and create linked register items. Depreciation is calculated in the register but is not journal-posted.
                          {canViewAssetRegister ? (
                            <Link
                              to="/asset-registry"
                              className="ml-1 font-semibold underline"
                            >
                              Open fixed asset register
                            </Link>
                          ) : null}
                        </>
                      ) : (
                        <>
                          Stock is valued using moving weighted average and is not journal-posted.
                          {canViewInventory ? (
                            <Link
                              to="/inventory"
                              className="ml-1 font-semibold underline"
                            >
                              Open inventory
                            </Link>
                          ) : null}
                        </>
                      )}
                    </div>
                  ) : null}
                  {accountForm.kind === "ledger" && !isSystemRegisterSelection && (
                    <p className="text-sm text-slate-600 sm:col-span-2">
                      Account type is determined by the selected group ledger.
                    </p>
                  )}
                  {accountForm.kind !== "ledger" && (
                    <p className="text-sm text-slate-600 sm:col-span-2">
                      This account will be created under Current Assets and linked to banking and payment workflows.
                    </p>
                  )}
                </div>
                <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
                  <button
                    type="button"
                    disabled={savingAccount}
                    onClick={closeAccountDialog}
                    className="rounded border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  {!isSystemRegisterSelection ? (
                    <button
                      type="submit"
                      disabled={
                        !canWriteLedgerAccount ||
                        savingAccount ||
                        (!editingAccount && accountForm.kind === "ledger" && loading)
                      }
                      className="rounded bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
                    >
                      {savingAccount ? "Saving…" : editingAccount ? "Save changes" : "Create account"}
                    </button>
                  ) : null}
                </div>
              </form>
            </section>
          </div>
        ) : null}

        {selectedAccount ? (
          <div
            className="chart-ledger-modal fixed inset-0 z-40 flex items-center justify-center bg-slate-950/60 p-3 md:p-6"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) {
                setSelectedAccount(null);
                setLedgerFindOpen(false);
              }
            }}
          >
            <section
              className="chart-ledger-modal-content flex max-h-[92vh] w-full max-w-7xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
              role="dialog"
              aria-modal="true"
              aria-labelledby="individual-ledger-title"
            >
              <header className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-3">
                <div>
                <p className="text-sm font-semibold uppercase tracking-wider text-teal-600">
                  Individual ledger report
                </p>
                <h2 id="individual-ledger-title" className="mt-1 text-xl font-bold text-slate-900">
                  {selectedAccount.partyType
                    ? `${selectedAccount.partyType[0].toUpperCase()}${selectedAccount.partyType.slice(1)}: ${selectedAccount.name}`
                    : `${selectedAccount.code} - ${selectedAccount.name}`}
                </h2>
                </div>
                <button
                  type="button"
                  aria-label="Close ledger report"
                  className="rounded border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  onClick={() => {
                    setSelectedAccount(null);
                    setLedgerFindOpen(false);
                  }}
                >
                  Close
                </button>
              </header>
              <div className="overflow-auto p-3 md:p-5">
                <QuickReport
                  account={selectedAccount}
                  entries={ledgerEntries}
                  loading={ledgerLoading}
                  findOpen={ledgerFindOpen}
                  onFindClose={() => setLedgerFindOpen(false)}
                  sourcePage="Chart of Accounts · Individual Ledger"
                  onRefresh={() => openLedgerReport(selectedAccount)}
                  onClose={() => {
                    setSelectedAccount(null);
                    setLedgerFindOpen(false);
                  }}
                />
              </div>
            </section>
          </div>
        ) : null}
        {ledgerContextMenu ? (
          <div
            className="fixed inset-0 z-40"
            onClick={() => setLedgerContextMenu(null)}
            onContextMenu={(event) => {
              event.preventDefault();
              setLedgerContextMenu(null);
            }}
          >
            <div
              role="menu"
              aria-label={`Actions for ${ledgerContextMenu.account.name}`}
              className="fixed w-48 rounded-md border border-slate-200 bg-white py-1 shadow-xl"
              style={{ left: ledgerContextMenu.x, top: ledgerContextMenu.y }}
              onClick={(event) => event.stopPropagation()}
            >
              <button
                type="button"
                role="menuitem"
                className="block w-full px-4 py-2 text-left text-sm text-slate-700 hover:bg-slate-100"
                onClick={() => {
                  const account = ledgerContextMenu.account;
                  setLedgerContextMenu(null);
                  openLedgerReport(account, true);
                }}
              >
                Find…
              </button>
              <button
                type="button"
                role="menuitem"
                className="block w-full px-4 py-2 text-left text-sm text-slate-700 hover:bg-slate-100"
                onClick={() => {
                  const account = ledgerContextMenu.account;
                  setLedgerContextMenu(null);
                  openLedgerReport(account);
                }}
              >
                Open ledger report
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </main>
  );
};

export default ChartOfAccounts;
