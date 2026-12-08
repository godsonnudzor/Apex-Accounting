import { useEffect, useMemo, useState } from "react";
import { getApiUrl, readApiResponse } from "../context/auth";
import { formatCurrency } from "../utils/taxCalculator";
import { createPayrollWorkbook } from "../utils/payrollXlsx";

const getCurrentMonth = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
};

const formatDate = (value) =>
  new Date(`${value}T00:00:00`).toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

const EmployeePayrollRegister = () => {
  const [month, setMonth] = useState(getCurrentMonth);
  const [runs, setRuns] = useState([]);
  const [selectedRunId, setSelectedRunId] = useState("");
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    const loadPayrollRuns = async () => {
      setLoading(true);
      setError("");
      setRuns([]);
      setSelectedRunId("");

      try {
        const response = await fetch(
          getApiUrl(`/api/payroll/register?month=${encodeURIComponent(month)}`),
          { credentials: "include" },
        );
        const result = await readApiResponse(response);
        if (!response.ok) {
          throw new Error(result.message || "Unable to load payroll register");
        }

        if (active) {
          const payrollRuns = result.runs || [];
          setRuns(payrollRuns);
          setSelectedRunId(String(payrollRuns[0]?.id || ""));
        }
      } catch (loadError) {
        if (active) setError(loadError.message);
      } finally {
        if (active) setLoading(false);
      }
    };

    loadPayrollRuns();
    return () => {
      active = false;
    };
  }, [month]);

  const selectedRun = useMemo(
    () => runs.find((run) => String(run.id) === selectedRunId) || null,
    [runs, selectedRunId],
  );
  const entries = useMemo(
    () => selectedRun?.entries || [],
    [selectedRun],
  );
  const totals = useMemo(
    () =>
      entries.reduce(
        (sum, entry) => ({
          grossPay: sum.grossPay + entry.grossPay,
          ssnitDeduction: sum.ssnitDeduction + entry.ssnitDeduction,
          paye: sum.paye + entry.paye,
          netPay: sum.netPay + entry.netPay,
        }),
        { grossPay: 0, ssnitDeduction: 0, paye: 0, netPay: 0 },
      ),
    [entries],
  );

  const periodLabel = selectedRun
    ? `${formatDate(selectedRun.period_start)} to ${formatDate(selectedRun.period_end)}`
    : month;

  const exportToExcel = async () => {
    if (!selectedRun || !entries.length) return;

    setExporting(true);
    setError("");

    try {
      const rows = [
        ["Monthly payroll register"],
        ["Pay period", periodLabel],
        ["Run status", selectedRun.status],
        [],
        [
          "Employee",
          "Email",
          "Gross pay (GHS)",
          "SSNIT deduction (GHS)",
          "PAYE (GHS)",
          "Net pay (GHS)",
        ],
        ...entries.map((entry) => [
          entry.name,
          entry.email || "",
          entry.grossPay,
          entry.ssnitDeduction,
          entry.paye,
          entry.netPay,
        ]),
        [
          "Totals",
          "",
          totals.grossPay,
          totals.ssnitDeduction,
          totals.paye,
          totals.netPay,
        ],
      ];
      const workbookBytes = await createPayrollWorkbook(rows);
      const blob = new Blob([workbookBytes], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `payroll-register-${month}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (exportError) {
      setError(exportError.message || "Unable to export payroll register");
    } finally {
      setExporting(false);
    }
  };

  return (
    <main className="min-h-screen bg-slate-100 p-4 md:p-8 print:bg-white print:p-0">
      <div className="mx-auto max-w-7xl">
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wider text-teal-600 print:hidden">
              Employees
            </p>
            <h1 className="mt-1 text-3xl font-bold text-slate-900">
              Monthly payroll register
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              Pay period: {periodLabel}
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-2 print:hidden">
            <label className="text-xs font-semibold text-slate-600">
              Payroll month
              <input
                className="mt-1 block rounded border border-slate-300 bg-white px-3 py-2 text-sm"
                type="month"
                value={month}
                onChange={(event) => setMonth(event.target.value)}
              />
            </label>
            {runs.length > 1 && (
              <label className="text-xs font-semibold text-slate-600">
                Saved run
                <select
                  className="mt-1 block max-w-64 rounded border border-slate-300 bg-white px-3 py-2 text-sm"
                  value={selectedRunId}
                  onChange={(event) => setSelectedRunId(event.target.value)}
                >
                  {runs.map((run) => (
                    <option key={run.id} value={run.id}>
                      {run.period_start} to {run.period_end} ({run.status})
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              disabled={!entries.length}
              className="rounded border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Print
            </button>
            <button
              type="button"
              onClick={exportToExcel}
              disabled={!entries.length || exporting}
              className="rounded bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              {exporting ? "Exporting..." : "Export Excel"}
            </button>
            <button
              type="button"
              disabled
              title="Choose and configure an email provider to enable payslip delivery."
              className="rounded border border-slate-300 bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-500"
            >
              Email payslips
            </button>
          </div>
        </div>

        {error && (
          <p
            className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700"
            role="alert"
          >
            {error}
          </p>
        )}
        {loading && (
          <p className="mb-4 text-sm text-slate-600" role="status">
            Loading payroll runs...
          </p>
        )}

        {!loading && !error && !selectedRun && (
          <p className="rounded-lg border border-slate-200 bg-white px-4 py-8 text-center text-slate-600">
            No processed or paid payroll run was found for this month.
          </p>
        )}

        {selectedRun && (
          <>
            <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                ["Gross pay", totals.grossPay],
                ["SSNIT deduction", totals.ssnitDeduction],
                ["PAYE", totals.paye],
                ["Net pay", totals.netPay],
              ].map(([label, amount]) => (
                <div
                  key={label}
                  className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm print:shadow-none"
                >
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {label}
                  </p>
                  <p className="mt-2 text-xl font-bold text-slate-900">
                    {formatCurrency(amount)}
                  </p>
                </div>
              ))}
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white print:overflow-visible print:rounded-none">
              <table className="w-full min-w-[760px] border-collapse text-left text-sm print:min-w-0">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-600 print:bg-white">
                  <tr>
                    <th className="border-b border-slate-200 px-4 py-3">Employee</th>
                    <th className="border-b border-slate-200 px-4 py-3 text-right">Gross pay</th>
                    <th className="border-b border-slate-200 px-4 py-3 text-right">SSNIT deduction</th>
                    <th className="border-b border-slate-200 px-4 py-3 text-right">PAYE</th>
                    <th className="border-b border-slate-200 px-4 py-3 text-right">Net pay</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.length ? (
                    entries.map((entry) => (
                      <tr key={entry.employeeId}>
                        <td className="border-b border-slate-100 px-4 py-3">
                          <span className="font-semibold text-slate-900">{entry.name}</span>
                          {entry.email && (
                            <span className="block text-xs text-slate-500">{entry.email}</span>
                          )}
                        </td>
                        <td className="border-b border-slate-100 px-4 py-3 text-right">{formatCurrency(entry.grossPay)}</td>
                        <td className="border-b border-slate-100 px-4 py-3 text-right">{formatCurrency(entry.ssnitDeduction)}</td>
                        <td className="border-b border-slate-100 px-4 py-3 text-right">{formatCurrency(entry.paye)}</td>
                        <td className="border-b border-slate-100 px-4 py-3 text-right font-semibold text-teal-700">{formatCurrency(entry.netPay)}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan="5" className="px-4 py-8 text-center text-slate-600">
                        No active employees are included in this saved payroll run.
                      </td>
                    </tr>
                  )}
                  {entries.length > 0 && (
                    <tr className="bg-slate-50 font-bold print:bg-white">
                      <td className="px-4 py-3">Totals</td>
                      <td className="px-4 py-3 text-right">{formatCurrency(totals.grossPay)}</td>
                      <td className="px-4 py-3 text-right">{formatCurrency(totals.ssnitDeduction)}</td>
                      <td className="px-4 py-3 text-right">{formatCurrency(totals.paye)}</td>
                      <td className="px-4 py-3 text-right">{formatCurrency(totals.netPay)}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <p className="mt-3 text-xs text-slate-500 print:hidden">
              Automated payslip email is unavailable until an email provider is configured.
            </p>
          </>
        )}
      </div>
    </main>
  );
};

export default EmployeePayrollRegister;
