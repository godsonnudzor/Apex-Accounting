import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/auth";

const reports = [
  { label: "Profit & Loss", path: "/financial-reports/profit-loss", permission: ["profitAndLoss", "reports", "writeCheque"] },
  { label: "Balance Sheet", path: "/financial-reports/balance-sheet", permission: ["balanceSheet", "reports", "writeCheque"] },
  { label: "Supplier Aging", path: "/suppliers/aging", permission: ["supplierAging", "bills", "writeCheque"] },
  { label: "Customer Aging", path: "/customers/aging", permission: ["customerAging", "invoice", "bills"] },
  { label: "Fixed Asset Register", path: "/asset-registry", permission: "assets" },
];

export default function ReportDropdown({ currentPath }) {
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const visibleReports = reports.filter(({ permission }) =>
    (Array.isArray(permission) ? permission : [permission]).some((key) =>
      hasPermission(key),
    ),
  );
  return (
    <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
      Report
      <select
        className="rounded border border-slate-300 bg-white px-3 py-2"
        value={currentPath}
        onChange={(event) => navigate(event.target.value)}
      >
        {visibleReports.map((report) => (
          <option value={report.path} key={report.path}>
            {report.label}
          </option>
        ))}
      </select>
    </label>
  );
}
