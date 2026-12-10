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
      label: "Employee Center",
      icon: "♟",
      to: "/employee-center",
      visible: isAdmin || hasPermission("dashboard"),
      active: pathname === "/employee-center",
    },
    {
      label: "Customers",
      icon: "♙",
      to: "/customersCenter",
      visible: isAdmin || hasPermission("invoice") || hasPermission("bills"),
      active: pathname.startsWith("/customers"),
    },
    {
      label: "Suppliers",
      icon: "▤",
      to: "/suppliersCenter",
      visible: isAdmin || hasPermission("invoice") || hasPermission("bills"),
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
      to: "/write-cheque",
      visible: isAdmin || hasPermission("writeCheque"),
      active: [
        "/write-cheque",
        "/deposits",
        "/journal",
        "/bank-reconciliation",
      ].some((path) => pathname.startsWith(path)),
    },
    {
      label: "Reports",
      icon: "▥",
      to: "/financial-reports/profit-loss",
      visible:
        isAdmin || hasPermission("reports") || hasPermission("writeCheque"),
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
