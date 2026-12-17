import {
  createBrowserRouter,
  Navigate,
  RouterProvider,
  useSearchParams,
} from "react-router-dom";
import { useEffect, useState } from "react";
import {
  readOpenedDocuments,
  registerOpenedDocument,
  removeOpenedDocument,
} from "./lib/openDocuments";
import Login from "./Pages/Login";
import SignUp from "./Pages/Signup";
import Deshboard from "./Pages/Deshboard";
import Bill from "./Pages/Bill";
import Invoice from "./Pages/Invoice";
import Settlement from "./Pages/Settlement";
import WriteCheque from "./Pages/WriteCheque";
import Deposit from "./Pages/Deposit";
import BankReconciliation from "./Pages/BankReconciliation";
import Journal from "./Pages/Journal";
import Suppliers from "./Pages/Suppliers";
import SuppliersCenter from "./Pages/SuppliersCenter";
import Customers from "./Pages/Customers";
import CustomersCenter from "./Pages/CustomersCenter";
import AuthProvider from "./context/authContext";
import Setting from "./Pages/Setting";
import { useAuth } from "./context/auth";
import PayrollDashboard from "./Pages/PayrollDashboard";
import Department from "./Component/Department/Department";
import Employees from "./Component/Employee/Employees";
import EmployeeAdd from "./Component/Employee/Add";
import EmployeePayrollRegister from "./Pages/EmployeePayrollRegister";
import Salary from "./Pages/Salary";
import PayrollLiabilities from "./Pages/PayrollLiabilities";
import ChartOfAccounts from "./Pages/ChartOfAccounts";
import LedgerAccountCreate from "./Pages/LedgerAccountCreate";
import FinancialReports from "./Pages/FinancialReports";
import LeaveManagement from "./Pages/LeaveManagemet";
import Add from "./Component/Department/Add";
import TaxRoot from "./routes/root";
import Calculator from "./routes/calculator";
import { calculatorAction, calculatorLoader } from "./routes/calculatorData";
import { bracketsLoader } from "./routes/brackets";
import TaxDataTable from "./components/TaxDataTable";
import { useLoaderData } from "react-router-dom";
import GroupAccount from "./Pages/GroupAccount";
import AuditTrail from "./Pages/AuditTrail";
import ShortcutLinks from "./components/ShortcutLinks";
import AssetRegistry from "./Pages/AssetRegistry";
import Inventory from "./Pages/Inventory";

function AdminRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <div>Loading...</div>;
  if (!user) return <Navigate to="/" replace />;
  return String(user.role).toLowerCase() === "admin" ? (
    children
  ) : (
    <Navigate to="/EmployeeDashboard" replace />
  );
}

function AccessDenied() {
  return (
    <main className="grid min-h-screen place-items-center bg-slate-100 p-6 text-center text-slate-900">
      <div>
        <h1 className="text-2xl font-bold">Access not available</h1>
        <p className="mt-2 text-sm text-slate-600">
          Your account does not have permission to view this workspace.
        </p>
      </div>
    </main>
  );
}

function PermissionRoute({ permission, children, requireAll = false }) {
  const { user, loading, hasPermission, refreshUser } = useAuth();
  const permissions = Array.isArray(permission) ? permission : [permission];
  const hasRequiredPermission = requireAll
    ? permissions.every((requiredPermission) => hasPermission(requiredPermission))
    : permissions.some((requiredPermission) => hasPermission(requiredPermission));
  const [checkingPermission, setCheckingPermission] = useState(false);
  const [permissionChecked, setPermissionChecked] = useState(false);

  useEffect(() => {
    if (
      !loading &&
      user &&
      !hasRequiredPermission &&
      !permissionChecked &&
      !checkingPermission
    ) {
      setCheckingPermission(true);
      refreshUser().finally(() => {
        setPermissionChecked(true);
        setCheckingPermission(false);
      });
    }
  }, [
    loading,
    user,
    permission,
    requireAll,
    hasRequiredPermission,
    permissionChecked,
    checkingPermission,
    hasPermission,
    refreshUser,
  ]);

  if (loading) return <div>Loading...</div>;
  if (!user) return <Navigate to="/" replace />;
  if (checkingPermission) return <div>Loading...</div>;
  if (!hasRequiredPermission) return <AccessDenied />;
  return children;
}

function EmployeeDashboardRoute() {
  return (
    <PermissionRoute permission="dashboard">
      <Deshboard />
    </PermissionRoute>
  );
}

function TaxAnalyzerRoute() {
  const { hasPermission } = useAuth();
  return hasPermission("taxAnalyzer") ? (
    <TaxRoot />
  ) : (
    <Navigate to="/EmployeeDashboard" replace />
  );
}

function DepositRoute() {
  const { hasPermission } = useAuth();
  const [searchParams] = useSearchParams();
  const permission =
    searchParams.get("view") === "history" ? "depositHistory" : "makeDeposit";
  return hasPermission(permission) ? (
    <Deposit />
  ) : (
    <AccessDenied />
  );
}

function BracketsPage() {
  const { brackets, demo } = useLoaderData();
  return (
    <div className="tax-page">
      <div className="tax-intro">
        <div>
          <p className="tax-kicker">Tax intelligence</p>
          <h1>Bracket library.</h1>
          <p>Sort and filter the rates behind your estimate.</p>
        </div>
        <div className="tax-status">
          <span className={demo ? "status-dot demo" : "status-dot"} />
          {demo ? "Demo data" : "Live Supabase data"}
        </div>
      </div>
      <TaxDataTable brackets={brackets} />
    </div>
  );
}

const router = createBrowserRouter([
  { path: "/", element: <Login /> },
  { path: "/signup", element: <SignUp /> },
  {
    path: "/dashboard",
    element: (
      <AdminRoute>
        <Deshboard />
      </AdminRoute>
    ),
  },
  {
    path: "/settings",
    element: (
      <AdminRoute>
        <Setting />
      </AdminRoute>
    ),
  },
  { path: "/EmployeeDashboard", element: <EmployeeDashboardRoute /> },
  {
    path: "/employee-center",
    element: <Navigate to="/PayrollDashboard" replace />,
  },
  {
    path: "/bill",
    element: (
      <PermissionRoute permission="supplierBills">
        <Bill />
      </PermissionRoute>
    ),
  },
  {
    path: "/invoices",
    element: (
      <PermissionRoute permission="customerInvoices">
        <Invoice />
      </PermissionRoute>
    ),
  },
  {
    path: "/receipts",
    element: (
      <PermissionRoute permission="customerReceipts">
        <Settlement settlementType="receipt" />
      </PermissionRoute>
    ),
  },
  {
    path: "/supplier-payments",
    element: (
      <PermissionRoute permission="supplierPayments">
        <Settlement settlementType="supplier_payment" />
      </PermissionRoute>
    ),
  },
  {
    path: "/GroupAccount",
    element: (
      <PermissionRoute permission="groupAccount">
        <GroupAccount />
      </PermissionRoute>
    ),
  },
  {
    path: "/write-cheque",
    element: (
      <PermissionRoute permission="writeCheque">
        <WriteCheque />
      </PermissionRoute>
    ),
  },
  {
    path: "/deposits",
    element: <DepositRoute />,
  },
  {
    path: "/bank-reconciliation",
    element: (
      <PermissionRoute permission="bankReconciliation">
        <BankReconciliation />
      </PermissionRoute>
    ),
  },
  {
    path: "/journal",
    element: (
      <PermissionRoute permission="journalEntries">
        <Journal />
      </PermissionRoute>
    ),
  },
  {
    path: "/audit-trail",
    element: (
      <PermissionRoute permission="auditTrail">
        <AuditTrail />
      </PermissionRoute>
    ),
  },
  {
    path: "/chart-of-accounts",
    element: (
      <PermissionRoute permission="ledgerAccounts">
        <ChartOfAccounts />
      </PermissionRoute>
    ),
  },
  {
    path: "/ledger-accounts/new",
    element: (
      <PermissionRoute permission="ledgerAccounts">
        <LedgerAccountCreate />
      </PermissionRoute>
    ),
  },
  {
    path: "/financial-reports",
    element: (
      <PermissionRoute permission="profitAndLoss">
        <FinancialReports reportType="profit-loss" />
      </PermissionRoute>
    ),
  },
  {
    path: "/financial-reports/profit-loss",
    element: (
      <PermissionRoute permission="profitAndLoss">
        <FinancialReports reportType="profit-loss" />
      </PermissionRoute>
    ),
  },
  {
    path: "/financial-reports/balance-sheet",
    element: (
      <PermissionRoute permission="balanceSheet">
        <FinancialReports reportType="balance-sheet" />
      </PermissionRoute>
    ),
  },
  {
    path: "/suppliers/aging",
    element: (
      <PermissionRoute permission="supplierAging">
        <FinancialReports reportType="supplier-aging" />
      </PermissionRoute>
    ),
  },
  {
    path: "/customers/aging",
    element: (
      <PermissionRoute permission="customerAging">
        <FinancialReports reportType="customer-aging" />
      </PermissionRoute>
    ),
  },
  {
    path: "/asset-registry",
    element: (
      <PermissionRoute permission="assets">
        <AssetRegistry />
      </PermissionRoute>
    ),
  },
  {
    path: "/inventory",
    element: (
      <PermissionRoute permission="ledgerAccounts">
        <Inventory />
      </PermissionRoute>
    ),
  },
  {
    path: "/suppliers",
    element: (
      <PermissionRoute permission="suppliers">
        <Suppliers />
      </PermissionRoute>
    ),
  },
  {
    path: "/suppliersCenter",
    element: (
      <PermissionRoute
        permission={["suppliers", "supplierBills"]}
        requireAll
      >
        <SuppliersCenter />
      </PermissionRoute>
    ),
  },
  {
    path: "/customers",
    element: (
      <PermissionRoute permission="customers">
        <Customers />
      </PermissionRoute>
    ),
  },
  {
    path: "/customersCenter",
    element: (
      <PermissionRoute
        permission={["customers", "customerInvoices"]}
        requireAll
      >
        <CustomersCenter />
      </PermissionRoute>
    ),
  },
  {
    path: "/salary",
    element: (
      <PermissionRoute permission="salaries">
        <Salary />
      </PermissionRoute>
    ),
  },
  {
    path: "/payroll-liabilities",
    element: (
      <PermissionRoute permission="payrollLiabilities">
        <PayrollLiabilities />
      </PermissionRoute>
    ),
  },
  {
    path: "/invoice",
    element: (
      <PermissionRoute permission="customerInvoices">
        <Invoice />
      </PermissionRoute>
    ),
  },
  {
    path: "/department",
    element: (
      <PermissionRoute permission="departments">
        <Department />
      </PermissionRoute>
    ),
  },
  {
    path: "/department/add",
    element: (
      <PermissionRoute permission="departments">
        <Add />
      </PermissionRoute>
    ),
  },
  {
    path: "/employees",
    element: (
      <PermissionRoute permission="employeeManagement">
        <Employees />
      </PermissionRoute>
    ),
  },
  {
    path: "/employees/payroll",
    element: (
      <PermissionRoute permission="employeePayroll">
        <EmployeePayrollRegister />
      </PermissionRoute>
    ),
  },
  {
    path: "/employees/add",
    element: (
      <PermissionRoute permission="employeeManagement">
        <EmployeeAdd />
      </PermissionRoute>
    ),
  },
  {
    path: "/employees/:id",
    element: (
      <PermissionRoute permission="employeeManagement">
        <EmployeeAdd />
      </PermissionRoute>
    ),
  },
  {
    path: "/leaveManagement",
    element: (
      <PermissionRoute permission="leaveManagement">
        <LeaveManagement />
      </PermissionRoute>
    ),
  },
  {
    path: "/PayrollDashboard",
    element: (
      <PermissionRoute permission="payroll">
        <PayrollDashboard />
      </PermissionRoute>
    ),
  },
  {
    path: "/tax-analyzer",
    element: <TaxAnalyzerRoute />,
    children: [
      {
        index: true,
        element: <Calculator />,
        loader: calculatorLoader,
        action: calculatorAction,
      },
      {
        path: "brackets",
        element: (
          <PermissionRoute permission="taxBrackets">
            <BracketsPage />
          </PermissionRoute>
        ),
        loader: bracketsLoader,
      },
    ],
  },
  { path: "*", element: <Navigate to="/" replace /> },
]);

function OpenDocumentTracker() {
  const { user } = useAuth();
  const [openedDocuments, setOpenedDocuments] = useState(() =>
    readOpenedDocuments(user?.id),
  );
  const [currentLocation, setCurrentLocation] = useState(() => {
    const { pathname, search } = router.state.location;
    return `${pathname}${search}`;
  });

  useEffect(() => {
    if (!user?.id) {
      setOpenedDocuments([]);
      return undefined;
    }

    let lastRegisteredLocation = "";
    const trackLocation = (state) => {
      if (state.navigation.state !== "idle") return;

      const { pathname, search } = state.location;
      const locationKey = `${pathname}${search}`;
      if (locationKey === lastRegisteredLocation) return;

      lastRegisteredLocation = locationKey;
      registerOpenedDocument(user.id, pathname, search);
      setOpenedDocuments(readOpenedDocuments(user.id));
      setCurrentLocation(locationKey);
    };

    trackLocation(router.state);
    return router.subscribe(trackLocation);
  }, [user?.id]);

  const currentPath = currentLocation.split("?")[0];
  if (
    !user ||
    currentPath === "/" ||
    currentPath === "/signup" ||
    currentPath === "/dashboard"
  ) {
    return null;
  }

  return (
    <aside className="global-open-documents-sidebar">
      <ShortcutLinks
        className="nav-list"
        pathname={currentPath}
        navigate={router.navigate}
      />
      <section className="open-documents" aria-label="Opened documents">
        <div className="open-documents-heading">
          <h2>Opened documents</h2>
          {openedDocuments.length > 0 && <span>{openedDocuments.length}</span>}
        </div>
        {openedDocuments.length ? (
          <ul>
            {openedDocuments.map((document) => (
              <li
                className={currentLocation === document.href ? "current" : ""}
                key={document.href}
              >
                <a
                  href={document.href}
                  title={document.title}
                  aria-current={currentLocation === document.href ? "page" : undefined}
                  onClick={(event) => {
                    event.preventDefault();
                    router.navigate(document.href);
                  }}
                >
                  <span aria-hidden="true">▤</span>
                  <span>{document.title}</span>
                </a>
                <button
                  type="button"
                  aria-label={`Close ${document.title}`}
                  title={`Close ${document.title}`}
                  onClick={() => {
                    removeOpenedDocument(user.id, document.href);
                    setOpenedDocuments(readOpenedDocuments(user.id));
                  }}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="open-documents-empty">Pages you visit will appear here.</p>
        )}
      </section>
    </aside>
  );
}

function App() {
  return (
    <AuthProvider>
      <div className="app-shell">
        <OpenDocumentTracker />
        <div className="app-shell-content">
          <RouterProvider router={router} />
        </div>
      </div>
    </AuthProvider>
  );
}

export default App;
