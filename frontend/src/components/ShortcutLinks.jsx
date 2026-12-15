import { useAuth } from "../context/auth";

const ShortcutLinks = ({
  pathname,
  navigate,
  onNavigate,
  className = "nav-list",
}) => {
  const { user, hasPermission } = useAuth();
  const isAdmin = String(user?.role).toLowerCase() === "admin";
  const shortcuts = [
    {
      label: "Home",
      icon: "⌂",
      to: isAdmin ? "/dashboard" : "/EmployeeDashboard",
      visible: true,
      active: pathname === (isAdmin ? "/dashboard" : "/EmployeeDashboard"),
    },
    {
      label: "Payroll",
      icon: "♟",
      to: "/PayrollDashboard",
      visible: isAdmin || hasPermission("payroll"),
      active: pathname === "/PayrollDashboard",
    },
    {
      label: "Customers",
      icon: "♙",
      to: hasPermission("customers") && hasPermission("customerInvoices")
        ? "/customersCenter"
        : hasPermission("customers")
          ? "/customers"
        : hasPermission("customerInvoices")
          ? "/invoices"
          : hasPermission("customerReceipts")
            ? "/receipts"
            : "/customers/aging",
      visible:
        isAdmin ||
        hasPermission("customers") ||
        hasPermission("customerInvoices") ||
        hasPermission("customerReceipts") ||
        hasPermission("customerAging"),
      active: pathname.startsWith("/customers"),
    },
    {
      label: "Suppliers",
      icon: "▤",
      to: hasPermission("suppliers") && hasPermission("supplierBills")
        ? "/suppliersCenter"
        : hasPermission("suppliers")
          ? "/suppliers"
        : hasPermission("supplierBills")
          ? "/bill"
          : hasPermission("supplierPayments")
            ? "/supplier-payments"
            : "/suppliers/aging",
      visible:
        isAdmin ||
        hasPermission("suppliers") ||
        hasPermission("supplierBills") ||
        hasPermission("supplierPayments") ||
        hasPermission("supplierAging"),
      active: pathname.startsWith("/suppliers"),
    },
    {
      label: "Employees",
      icon: "♟",
      to: "/employees",
      visible: isAdmin || hasPermission("employeeManagement"),
      active: pathname.startsWith("/employees"),
    },
    {
      label: "Leave",
      icon: "▣",
      to: "/leaveManagement",
      visible: hasPermission("leaveManagement"),
      active: pathname.startsWith("/leaveManagement"),
    },
    {
      label: "Online banking",
      icon: "▣",
      to: hasPermission("writeCheque")
        ? "/write-cheque"
        : hasPermission("bankReconciliation")
          ? "/bank-reconciliation"
          : hasPermission("makeDeposit")
            ? "/deposits"
            : hasPermission("depositHistory")
              ? "/deposits?view=history"
              : hasPermission("journalEntries")
                ? "/journal"
                : "/asset-registry",
      visible:
        isAdmin ||
        hasPermission("writeCheque") ||
        hasPermission("bankReconciliation") ||
        hasPermission("makeDeposit") ||
        hasPermission("depositHistory") ||
        hasPermission("journalEntries") ||
        hasPermission("assets"),
      active: [
        "/write-cheque",
        "/deposits",
        "/journal",
        "/bank-reconciliation",
        "/asset-registry",
      ].some((path) => pathname.startsWith(path)),
    },
    {
      label: "Reports",
      icon: "▥",
      to: hasPermission("profitAndLoss")
        ? "/financial-reports/profit-loss"
        : hasPermission("balanceSheet")
          ? "/financial-reports/balance-sheet"
          : hasPermission("supplierAging")
            ? "/suppliers/aging"
            : "/customers/aging",
      visible:
        isAdmin ||
        hasPermission("profitAndLoss") ||
        hasPermission("balanceSheet") ||
        hasPermission("supplierAging") ||
        hasPermission("customerAging"),
      active: pathname.startsWith("/financial-reports"),
    },
  ];

  return (
    <nav className={className} aria-label="My shortcuts">
      <p className="sidebar-section-title">My shortcuts</p>
      {shortcuts
        .filter((shortcut) => shortcut.visible)
        .map((shortcut) => (
          <a
            key={shortcut.to}
            className={`nav-item${shortcut.active ? " active" : ""}`}
            href={shortcut.to}
            onClick={(event) => {
              event.preventDefault();
              navigate(shortcut.to);
              onNavigate?.();
            }}
          >
            <span aria-hidden="true">{shortcut.icon}</span>
            {shortcut.label}
          </a>
        ))}
    </nav>
  );
};

export default ShortcutLinks;
