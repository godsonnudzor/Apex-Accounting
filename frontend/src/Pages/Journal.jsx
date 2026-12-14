import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { getApiUrl, readApiResponse, useAuth } from "../context/auth";

const blankLine = () => ({
  accountSelection: "",
  debit: "",
  credit: "",
  memo: "",
});

const getLinePartyName = (line) =>
  line.supplier?.name ||
  line.customer?.name ||
  line.employee?.users?.name ||
  [line.employee?.first_name, line.employee?.last_name].filter(Boolean).join(" ");

const accountTypeLabels = {
  asset: "Assets",
  liability: "Liabilities",
  equity: "Equity",
  income: "Income",
  expense: "Expenses",
};

const Journal = () => {
  const location = useLocation();
  const { hasPermission } = useAuth();
  const [editingEntryId, setEditingEntryId] = useState(null);
  const [editingEntry, setEditingEntry] = useState(null);
  const [lookupsLoaded, setLookupsLoaded] = useState(false);
  const [entries, setEntries] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [parties, setParties] = useState({
    suppliers: [],
    employees: [],
    customers: [],
  });
  const [partyLookupError, setPartyLookupError] = useState("");
  const [form, setForm] = useState({
    entryDate: new Date().toISOString().slice(0, 10),
    reference: "",
    description: "",
  });
  const [lines, setLines] = useState([blankLine(), blankLine()]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [deletingEntryId, setDeletingEntryId] = useState(null);
  const canWriteEntry = hasPermission(
    "writeCheque",
    editingEntryId ? "update" : "create",
  );

  const loadEntries = async () => {
    const response = await fetch(getApiUrl("/api/journal"), {
      credentials: "include",
    });
    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.message || "Unable to load journal entries");
    }
    setEntries(result.entries || []);
  };

  const loadParties = async () => {
    const response = await fetch(getApiUrl("/api/journal/lookups"), {
      credentials: "include",
    });
    if (response.status !== 404) {
      const result = await readApiResponse(response);
      if (!response.ok) {
        throw new Error(result.message || "Unable to load suppliers, employees, and customers");
      }
      for (const key of ["suppliers", "employees", "customers"]) {
        if (!Array.isArray(result[key])) {
          throw new Error(`Journal lookup response is missing the ${key} list`);
        }
      }
      setParties({
        suppliers: result.suppliers,
        employees: result.employees,
        customers: result.customers,
      });
      setPartyLookupError("");
      return;
    }

    const sources = [
      ["suppliers", "/api/suppliers?includeInactive=true"],
      ["customers", "/api/customers?includeInactive=true"],
      ["employees", "/api/employees"],
    ];
    const results = await Promise.allSettled(
      sources.map(async ([key, path]) => {
        const lookupResponse = await fetch(getApiUrl(path), {
          credentials: "include",
        });
        const lookupResult = await readApiResponse(lookupResponse);
        if (!lookupResponse.ok) {
          throw new Error(
            lookupResult.message || `Unable to load ${key}`,
          );
        }
        if (!Array.isArray(lookupResult[key])) {
          throw new Error(`The API response is missing the ${key} list`);
        }
        return lookupResult[key];
      }),
    );
    const nextParties = { suppliers: [], customers: [], employees: [] };
    const lookupErrors = [];
    results.forEach((result, index) => {
      const [key] = sources[index];
      if (result.status === "fulfilled") {
        nextParties[key] = result.value;
      } else {
        lookupErrors.push(
          `${key}: ${result.reason?.message || "unable to load"}`,
        );
      }
    });
    setParties({
      ...nextParties,
    });
    setPartyLookupError(
      lookupErrors.length
        ? `Some party lists could not be loaded: ${lookupErrors.join("; ")}`
        : "",
    );
  };

  useEffect(() => {
    Promise.all([
      loadEntries(),
      loadParties(),
      fetch(getApiUrl("/api/ledger/accounts"), { credentials: "include" }).then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || "Unable to load ledger accounts");
        setAccounts(result.accounts || []);
      }),
    ])
      .then(() => setLookupsLoaded(true))
      .catch((loadError) => setError(loadError.message));
  }, []);

  useEffect(() => {
    const entryId = location.state?.entryId;
    if (!entryId) return undefined;
    let active = true;
    fetch(getApiUrl(`/api/journal?id=${encodeURIComponent(entryId)}`), {
      credentials: "include",
    })
      .then(async (response) => {
        const result = await readApiResponse(response);
        if (!response.ok) {
          throw new Error(result.message || "Unable to load journal entry");
        }
        if (result.entry?.source !== "manual") {
          throw new Error("This transaction is not a manual journal entry");
        }
        if (active) {
          setEditingEntryId(result.entry.id);
          setEditingEntry(result.entry);
        }
      })
      .catch((loadError) => {
        if (active) setError(loadError.message);
      });
    return () => {
      active = false;
    };
  }, [location.state?.entryId]);

  useEffect(() => {
    if (!editingEntry || !lookupsLoaded) return;
    setForm({
      entryDate: editingEntry.entry_date || "",
      reference: editingEntry.reference || "",
      description: editingEntry.description || "",
    });
    setLines((editingEntry.journal_lines || []).map((line) => ({
      accountSelection: line.supplier_id
        ? `supplier:${line.supplier_id}`
        : line.customer_id
          ? `customer:${line.customer_id}`
          : line.employee_id
            ? `employee:${line.employee_id}`
            : `ledger:${line.account}`,
      debit: String(line.debit || ""),
      credit: String(line.credit || ""),
      memo: line.memo || "",
      supplier_id: line.supplier_id || null,
      customer_id: line.customer_id || null,
      employee_id: line.employee_id || null,
    })));
  }, [editingEntry, lookupsLoaded]);

  const updateForm = (event) => {
    setForm((current) => ({
      ...current,
      [event.target.name]: event.target.value,
    }));
  };

  const updateLine = (index, event) => {
    setLines((current) =>
      current.map((line, lineIndex) =>
        lineIndex === index
          ? { ...line, [event.target.name]: event.target.value }
          : line,
      ),
    );
  };

  const totals = lines.reduce(
    (summary, line) => ({
      debit: summary.debit + Number(line.debit || 0),
      credit: summary.credit + Number(line.credit || 0),
    }),
    { debit: 0, credit: 0 },
  );

  const saveEntry = async (event) => {
    event.preventDefault();
    setError("");
    setMessage("");

    try {
      const mappedLines = lines.map(({ accountSelection, ...line }) => {
        const [selectionType = "", ...selectionParts] = accountSelection.split(":");
        const selectionValue = selectionParts.join(":");
        if (selectionType === "ledger") {
          return {
            ...line,
            account: selectionValue,
            supplier_id: null,
            customer_id: null,
            employee_id: null,
          };
        }
        const party = parties[`${selectionType}s`]?.find(
          (item) => String(item.id) === selectionValue,
        );
        const partyName =
          party?.name ||
          party?.users?.name ||
          [party?.first_name, party?.last_name].filter(Boolean).join(" ");
        return {
          ...line,
          account: partyName
            ? `${selectionType[0].toUpperCase()}${selectionType.slice(1)}: ${partyName}`
            : "",
          supplier_id: selectionType === "supplier" ? Number(selectionValue) : null,
          customer_id: selectionType === "customer" ? Number(selectionValue) : null,
          employee_id: selectionType === "employee" ? Number(selectionValue) : null,
          partyType: selectionType,
          partyId: selectionValue || null,
        };
      });
      const requestLines = editingEntryId
        ? mappedLines
        : mappedLines.map((line) =>
            Object.fromEntries(
              Object.entries(line).filter(
                ([key]) =>
                  !["supplier_id", "customer_id", "employee_id"].includes(key),
              ),
            ),
          );
      const response = await fetch(
        getApiUrl(
          editingEntryId
            ? `/api/journal?id=${encodeURIComponent(editingEntryId)}`
            : "/api/journal",
        ),
        {
        method: editingEntryId ? "PATCH" : "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          lines: requestLines,
          page: "Journal entries",
        }),
        },
      );
      const result = await readApiResponse(response);
      if (!response.ok) {
        throw new Error(result.message || `Unable to ${editingEntryId ? "update" : "save"} journal entry`);
      }

      setMessage(
        editingEntryId
          ? `Journal entry ${editingEntryId} updated.`
          : `Journal entry ${result.entryId} posted.`,
      );
      if (!editingEntryId) {
        setLines([blankLine(), blankLine()]);
        setForm((current) => ({ ...current, reference: "", description: "" }));
      }
      await loadEntries();
    } catch (saveError) {
      setError(saveError.message);
    }
  };

  const deleteEntry = async (entryId) => {
    if (
      !window.confirm(
        "Delete this manual journal entry? It will be voided and kept in the audit trail.",
      )
    ) {
      return;
    }

    setDeletingEntryId(entryId);
    setError("");
    setMessage("");
    try {
      const response = await fetch(
        getApiUrl(`/api/journal?id=${encodeURIComponent(entryId)}`),
        {
          method: "DELETE",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ page: "Journal entries" }),
        },
      );
      const result = await readApiResponse(response);
      if (!response.ok) {
        throw new Error(result.message || "Unable to delete journal entry");
      }

      if (editingEntryId === entryId) {
        setEditingEntryId(null);
        setEditingEntry(null);
        setForm({
          entryDate: new Date().toISOString().slice(0, 10),
          reference: "",
          description: "",
        });
        setLines([blankLine(), blankLine()]);
      }
      setMessage(`Journal entry ${entryId} deleted.`);
      await loadEntries();
    } catch (deleteError) {
      setError(deleteError.message);
    } finally {
      setDeletingEntryId(null);
    }
  };

  return (
    <main className="min-h-screen bg-slate-100 p-4 md:p-8">
      <div className="mx-auto max-w-7xl">
        <div className="mb-6">
          <p className="text-sm font-semibold uppercase tracking-wider text-teal-600">
            Accounting
          </p>
          {location.state?.returnTo ? (
            <Link
              to={location.state.returnTo}
              className="text-sm font-semibold text-teal-700 hover:underline"
            >
              ← Back to report
            </Link>
          ) : null}
          <h1 className="mt-1 text-3xl font-bold text-slate-900">
            {editingEntryId ? `Edit journal entry ${editingEntryId}` : "Journal"}
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            Enter balanced accounting records and review posted transactions.
          </p>
        </div>
        {error && (
          <p
            className="mb-4 rounded bg-red-50 px-4 py-3 text-red-700"
            role="alert"
          >
            {error}
          </p>
        )}
        {message && (
          <p
            className="mb-4 rounded bg-emerald-50 px-4 py-3 text-emerald-700"
            role="status"
          >
            {message}
          </p>
        )}
        {partyLookupError && (
          <p
            className="mb-4 rounded bg-amber-50 px-4 py-3 text-amber-800"
            role="status"
          >
            {partyLookupError}
          </p>
        )}
        <form
          onSubmit={saveEntry}
          className="mb-8 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
        >
          <div className="grid gap-4 md:grid-cols-3">
            <label className="text-sm font-medium text-slate-700">
              Date
              <input
                className="mt-1 w-full rounded border border-slate-300 px-3 py-2"
                type="date"
                name="entryDate"
                value={form.entryDate}
                onChange={updateForm}
                required
              />
            </label>
            <label className="text-sm font-medium text-slate-700">
              Reference
              <input
                className="mt-1 w-full rounded border border-slate-300 px-3 py-2"
                name="reference"
                value={form.reference}
                onChange={updateForm}
              />
            </label>
            <label className="text-sm font-medium text-slate-700">
              Description
              <input
                className="mt-1 w-full rounded border border-slate-300 px-3 py-2"
                name="description"
                value={form.description}
                onChange={updateForm}
                required
              />
            </label>
          </div>
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[800px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Account</th>
                  <th className="px-3 py-2">Debit</th>
                  <th className="px-3 py-2">Credit</th>
                  <th className="px-3 py-2">Memo</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {lines.map((line, index) => (
                  <tr key={index}>
                    <td className="px-2 py-2">
                      <div className="space-y-2">
                        <select
                          className="w-full rounded border border-slate-300 px-3 py-2"
                          name="accountSelection"
                          value={line.accountSelection}
                          onChange={(event) => updateLine(index, event)}
                          required
                        >
                          <option value="">Select ledger account or party</option>
                          {Object.entries(accountTypeLabels).map(([type, label]) => {
                            const typeAccounts = accounts.filter(
                              (account) => account.account_type === type,
                            );
                            if (!typeAccounts.length) return null;
                            return (
                              <optgroup key={type} label={label}>
                                {typeAccounts.map((account) => (
                                  <option
                                    key={account.id}
                                    value={`ledger:${account.code} - ${account.name}`}
                                  >
                                    {account.code} - {account.name}
                                  </option>
                                ))}
                              </optgroup>
                            );
                          })}
                          <optgroup label="Customers (Assets)">
                            {!parties.customers.length && (
                              <option disabled value="">
                                No customers returned by the API
                              </option>
                            )}
                            {parties.customers.map((customer) => (
                              <option key={customer.id} value={`customer:${customer.id}`}>
                                {customer.name}{customer.is_active === false ? " (inactive)" : ""}
                              </option>
                            ))}
                          </optgroup>
                          <optgroup label="Suppliers (Liabilities)">
                            {!parties.suppliers.length && (
                              <option disabled value="">
                                No suppliers returned by the API
                              </option>
                            )}
                            {parties.suppliers.map((supplier) => (
                              <option key={supplier.id} value={`supplier:${supplier.id}`}>
                                {supplier.name}{supplier.is_active === false ? " (inactive)" : ""}
                              </option>
                            ))}
                          </optgroup>
                          <optgroup label="Employees (Expenses / Liabilities)">
                            {!parties.employees.length && (
                              <option disabled value="">
                                No employees returned by the API
                              </option>
                            )}
                            {parties.employees.map((employee) => (
                              <option key={employee.id} value={`employee:${employee.id}`}>
                                {employee.name}
                              </option>
                            ))}
                          </optgroup>
                        </select>
                      </div>
                    </td>
                    <td className="px-2 py-2">
                      <input
                        className="w-full rounded border border-slate-300 px-3 py-2"
                        name="debit"
                        type="number"
                        min="0"
                        step="0.01"
                        value={line.debit}
                        onChange={(event) => updateLine(index, event)}
                      />
                    </td>
                    <td className="px-2 py-2">
                      <input
                        className="w-full rounded border border-slate-300 px-3 py-2"
                        name="credit"
                        type="number"
                        min="0"
                        step="0.01"
                        value={line.credit}
                        onChange={(event) => updateLine(index, event)}
                      />
                    </td>
                    <td className="px-2 py-2">
                      <input
                        className="w-full rounded border border-slate-300 px-3 py-2"
                        name="memo"
                        value={line.memo}
                        onChange={(event) => updateLine(index, event)}
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="text-red-600"
                        disabled={!canWriteEntry}
                        onClick={() =>
                          setLines((current) =>
                            current.filter(
                              (_, lineIndex) => lineIndex !== index,
                            ),
                          )
                        }
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              className="rounded border border-slate-300 px-3 py-2 text-sm"
              disabled={!canWriteEntry}
              onClick={() => setLines((current) => [...current, blankLine()])}
            >
              Add line
            </button>
            <span
              className={
                Math.abs(totals.debit - totals.credit) < 0.005
                  ? "font-semibold text-emerald-700"
                  : "font-semibold text-red-600"
              }
            >
              Debit {totals.debit.toFixed(2)} | Credit{" "}
              {totals.credit.toFixed(2)}
            </span>
            {editingEntryId && (
              <button
                type="button"
                className="rounded border border-red-300 px-4 py-2 font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                onClick={() => deleteEntry(editingEntryId)}
                disabled={
                  !hasPermission("writeCheque", "delete") ||
                  deletingEntryId === editingEntryId
                }
              >
                {deletingEntryId === editingEntryId ? "Deleting..." : "Delete"}
              </button>
            )}
            <button
              className="rounded bg-teal-600 px-4 py-2 font-semibold text-white disabled:opacity-50"
              disabled={
                !canWriteEntry ||
                Math.abs(totals.debit - totals.credit) >= 0.005 ||
                Boolean(editingEntryId && (!editingEntry || !lookupsLoaded))
              }
            >
              {editingEntryId ? "Update entry" : "Post entry"}
            </button>
          </div>
        </form>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full min-w-[850px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Description</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Reference</th>
                <th className="px-4 py-3">Suppliers / Employees / Customers</th>
                <th className="px-4 py-3">Lines</th>
                <th className="px-4 py-3">Action</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.id} className="border-t border-slate-100">
                  <td className="px-4 py-3">{entry.entry_date}</td>
                  <td className="px-4 py-3 font-medium">{entry.description}</td>
                  <td className="px-4 py-3 capitalize">{entry.source}</td>
                  <td className="px-4 py-3">{entry.reference || "-"}</td>
                  <td className="px-4 py-3">
                    {[...new Set((entry.journal_lines || []).map(getLinePartyName).filter(Boolean))].join(", ") || "-"}
                  </td>
                  <td className="px-4 py-3">
                    {entry.journal_lines?.length || 0}
                  </td>
                  <td className="px-4 py-3">
                    {entry.source === "manual" && entry.status === "posted" ? (
                      <button
                        type="button"
                        className="rounded border border-red-300 px-3 py-1.5 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                        onClick={() => deleteEntry(entry.id)}
                        disabled={
                          !hasPermission("writeCheque", "delete") ||
                          deletingEntryId === entry.id
                        }
                      >
                        {deletingEntryId === entry.id ? "Deleting..." : "Delete"}
                      </button>
                    ) : (
                      "-"
                    )}
                  </td>
                </tr>
              ))}
              {!entries.length && (
                <tr>
                  <td
                    colSpan="7"
                    className="px-4 py-8 text-center text-slate-500"
                  >
                    No journal entries found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </main>
  );
};

export default Journal;
