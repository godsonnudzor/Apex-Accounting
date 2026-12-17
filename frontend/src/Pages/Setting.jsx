import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { getApiUrl, useAuth } from "../context/auth";
import "../App.css";

const permissionLabels = [
  {
    key: "dashboard",
    label: "Dashboard",
    description: "View financial overview and activity",
  },
  {
    key: "writeCheque",
    label: "Write cheque",
    description: "Create cash and cheque transactions",
  },
  {
    key: "payroll",
    label: "Payroll",
    description: "Manage employee compensation and benefits",
  },
  {
    key: "bills",
    label: "Bills",
    description: "Create and manage supplier bills",
  },
  {
    key: "invoice",
    label: "Invoice",
    description: "Create and manage customer invoices",
  },
  {
    key: "departments",
    label: "Departments",
    description: "Manage organizational departments",
  },
  {
    key: "employeeManagement",
    label: "Employee Management",
    description: "Manage employee information and records",
  },
  {
    key: "taxBrackets",
    label: "Tax Brackets",
    description: "Manage tax bracket calculations",
  },
  {
    key: "taxJurisdictions",
    label: "Tax Jurisdictions",
    description: "Manage tax jurisdictions",
  },
  {
    key: "userScenarios",
    label: "User Scenarios",
    description: "Manage saved user tax scenarios",
  },
  {
    key: "salaries",
    label: "Salaries",
    description: "Manage employee salary records",
  },
  {
    key: "leaveManagement",
    label: "Leave",
    description: "Manage employee leave requests",
  },
  {
    key: "groupAccount",
    label: "Group Accounts",
    description: "Manage group account settings",
  },
  { key: "reports", label: "Reports", description: "Open financial reports" },
  { key: "bankReconciliation", label: "Bank reconciliation", description: "Reconcile bank statements" },
  { key: "makeDeposit", label: "Make deposit", description: "Create accounting deposits" },
  { key: "depositHistory", label: "Deposit history", description: "View posted deposit history" },
  { key: "journalEntries", label: "Journal entries", description: "View and manage journal entries" },
  { key: "balanceSheet", label: "Balance sheet", description: "View the balance sheet report" },
  { key: "profitAndLoss", label: "Profit & Loss", description: "View the profit and loss report" },
  { key: "assets", label: "Fixed assets", description: "Manage fixed assets and depreciation" },
  { key: "suppliers", label: "Supplier records", description: "Manage supplier records" },
  { key: "customers", label: "Customer records", description: "Manage customer records" },
  { key: "supplierBills", label: "Supplier bills", description: "Create and manage supplier bills" },
  { key: "customerInvoices", label: "Customer invoices", description: "Create and manage customer invoices" },
  { key: "supplierPayments", label: "Supplier payments", description: "Pay suppliers and view payment records" },
  { key: "customerReceipts", label: "Customer receipts", description: "Receive and manage customer payments" },
  { key: "ledgerAccounts", label: "Ledger accounts", description: "Manage chart of accounts and cash/bank accounts" },
  { key: "auditTrail", label: "Audit trail", description: "View accounting audit history" },
  { key: "payrollLiabilities", label: "Payroll liabilities", description: "View payroll liability records" },
  { key: "employeePayroll", label: "Employee payroll register", description: "View employee payroll register" },
  { key: "cashBankAccounts", label: "Cash and bank accounts", description: "View cash and bank account balances" },
  { key: "companySettings", label: "Company settings", description: "View company profile settings" },
  { key: "taxAnalyzer", label: "Tax analyzer", description: "Use tax analysis tools" },
  { key: "supplierAging", label: "Supplier aging", description: "View supplier aging reports" },
  { key: "customerAging", label: "Customer aging", description: "View customer aging reports" },
];
const permissionActions = ["view", "create", "update", "delete"];
const viewOnlyPermissions = new Set([
  "dashboard",
  "reports",
  "depositHistory",
  "balanceSheet",
  "profitAndLoss",
  "auditTrail",
  "payrollLiabilities",
  "employeePayroll",
  "companySettings",
  "taxAnalyzer",
  "supplierAging",
  "customerAging",
]);
const defaults = {
  dashboard: true,
  writeCheque: false,
  bills: false,
  invoice: false,
  payroll: false,
  departments: false,
  employeeManagement: false,
  taxBrackets: false,
  taxJurisdictions: false,
  userScenarios: false,
  salaries: false,
  leaveManagement: false,
  reports: false,
  groupAccount: false,
  actions: Object.fromEntries(
    permissionLabels.map(({ key }) => [
      key,
      {
        view: key === "dashboard",
        create: false,
        update: false,
        delete: false,
      },
    ]),
  ),
};

function Setting() {
  const {
    user,
    getPermissions,
    updatePermissions,
    refreshUser,
    selectCompany,
  } = useAuth();
  const [employees, setEmployees] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [savedPermissions, setSavedPermissions] = useState({});
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [companyProfile, setCompanyProfile] = useState({
    name: user?.company?.name || "",
    currency: user?.company?.currency || "GHS",
    fiscalYearStartMonth: 1,
  });
  const [companySaving, setCompanySaving] = useState(false);
  const [companyMessage, setCompanyMessage] = useState("");
  const [newCompanyName, setNewCompanyName] = useState("");
  const [memberEmail, setMemberEmail] = useState("");
  const [activeTab, setActiveTab] = useState("company");

  useEffect(() => {
    let active = true;
    setSavedPermissions({});
    setSelectedId("");
    fetch(getApiUrl("/api/company"), { credentials: "include" })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok)
          throw new Error(result.message || "Unable to load company settings");
        if (!active) return;
        setCompanyProfile({
          name: result.company.name,
          currency: result.company.currency || "GHS",
          fiscalYearStartMonth: result.company.fiscal_year_start_month || 1,
        });
      })
      .catch((loadError) => {
        if (active) setError(loadError.message);
      });
    fetch(getApiUrl("/api/users"), { credentials: "include" })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok)
          throw new Error(result.message || "Unable to load employees");
        return Array.isArray(result) ? result : result.users || [];
      })
      .then((result) => {
        if (!active) return;
        setEmployees(result);
        if (result[0]) setSelectedId(String(result[0].id));
      })
      .catch((loadError) => {
        if (active) setError(loadError.message);
      });
    return () => {
      active = false;
    };
  }, [user?.companyId]);

  if (user && user.role !== "admin")
    return <Navigate to="/EmployeeDashboard" replace />;

  const selectedEmployee = employees.find(
    (employee) => String(employee.id) === selectedId,
  );
  const selectedPermissions = selectedEmployee
    ? savedPermissions[selectedEmployee.id] || getPermissions(selectedEmployee)
    : defaults;

  const saveCompanyProfile = async (event) => {
    event.preventDefault();
    setError("");
    setCompanySaving(true);
    try {
      const response = await fetch(getApiUrl("/api/company"), {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(companyProfile),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.message || "Unable to save company settings");
      await refreshUser();
      setCompanyMessage("Company settings saved");
      window.setTimeout(() => setCompanyMessage(""), 2200);
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setCompanySaving(false);
    }
  };

  const createCompany = async (event) => {
    event.preventDefault();
    setError("");
    try {
      const response = await fetch(getApiUrl("/api/companies"), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newCompanyName }),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.message || "Unable to create company");
      setNewCompanyName("");
      await refreshUser();
    } catch (createError) {
      setError(createError.message);
    }
  };

  const addCompanyMember = async (event) => {
    event.preventDefault();
    setError("");
    try {
      const response = await fetch(getApiUrl("/api/company/members"), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: memberEmail }),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.message || "Unable to add company member");
      const usersResponse = await fetch(getApiUrl("/api/users"), {
        credentials: "include",
      });
      const usersResult = await usersResponse.json();
      if (!usersResponse.ok)
        throw new Error(usersResult.message || "Member added but user list could not be refreshed");
      const nextEmployees = usersResult.users || [];
      setEmployees(nextEmployees);
      setSelectedId(String(result.member.id));
      setMemberEmail("");
    } catch (addError) {
      setError(addError.message);
    }
  };

  const switchCompany = async (companyId) => {
    setError("");
    try {
      await selectCompany(companyId);
    } catch (switchError) {
      setError(switchError.message);
    }
  };

  const savePermissions = async (next) => {
    if (!selectedEmployee || selectedEmployee.role === "admin" || saving) return;
    const employee = selectedEmployee;
    setSavedPermissions((current) => ({
      ...current,
      [employee.id]: next,
    }));
    setError("");
    setSaving(true);
    try {
      const saved = await updatePermissions(employee.id, next);
      setSavedPermissions((current) => ({
        ...current,
        [employee.id]: saved,
      }));
      setMessage("Permissions saved");
      window.setTimeout(() => setMessage(""), 2200);
    } catch (saveError) {
      setSavedPermissions((current) => ({
        ...current,
        [employee.id]: selectedPermissions,
      }));
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  };
  const updateAction = (key, action, checked) => {
    const currentActions = selectedPermissions.actions[key];
    const nextActionsForModule =
      action === "view"
        ? checked
          ? { ...currentActions, view: true }
          : { view: false, create: false, update: false, delete: false }
        : { ...currentActions, [action]: checked, view: true };
    const actions = {
      ...selectedPermissions.actions,
      [key]: nextActionsForModule,
    };
    savePermissions({
      ...selectedPermissions,
      [key]: nextActionsForModule.view,
      actions,
    });
  };

  return (
    <main className="settings-app">
      <header className="settings-topbar">
        <div>
          <Link to="/dashboard" className="settings-back">
            Back to dashboard
          </Link>
          <p className="settings-eyebrow">Apex / administration</p>
          <h1>Settings</h1>
          <p>Manage your company profile and employee access.</p>
        </div>
        <span className="settings-admin-badge">Admin workspace</span>
      </header>
      {error ? (
        <div className="settings-error" role="alert">
          {error}
        </div>
      ) : null}
      <div className="settings-tabs" role="tablist" aria-label="Settings sections">
        <button
          id="company-settings-tab"
          className={`settings-tab ${activeTab === "company" ? "active" : ""}`}
          type="button"
          role="tab"
          aria-selected={activeTab === "company"}
          aria-controls="company-settings-panel"
          onClick={() => setActiveTab("company")}
        >
          Company settings
        </button>
        <button
          id="permissions-tab"
          className={`settings-tab ${activeTab === "permissions" ? "active" : ""}`}
          type="button"
          role="tab"
          aria-selected={activeTab === "permissions"}
          aria-controls="permissions-panel"
          onClick={() => setActiveTab("permissions")}
        >
          Permissions
        </button>
      </div>
      <section
        id="company-settings-panel"
        className="settings-content company-settings-panel"
        role="tabpanel"
        aria-labelledby="company-settings-tab"
        hidden={activeTab !== "company"}
      >
          <div className="settings-section-title">
            <div>
              <h2>Company profile</h2>
              <p>This profile is scoped to the currently selected company.</p>
            </div>
            {user?.companies?.length > 1 ? (
              <label>
                Active company
                <select
                  value={user.companyId}
                  onChange={(event) => switchCompany(event.target.value)}
                >
                  {user.companies.map((company) => (
                    <option value={company.id} key={company.id}>
                      {company.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>
          <form className="company-profile-form" onSubmit={saveCompanyProfile}>
            <label>
              Company name
              <input
                value={companyProfile.name}
                onChange={(event) =>
                  setCompanyProfile((current) => ({
                    ...current,
                    name: event.target.value,
                  }))
                }
                maxLength={150}
                required
                disabled={user?.role !== "admin" || companySaving}
              />
            </label>
            <label>
              Currency
              <input
                value={companyProfile.currency}
                onChange={(event) =>
                  setCompanyProfile((current) => ({
                    ...current,
                    currency: event.target.value.toUpperCase(),
                  }))
                }
                maxLength={3}
                required
                disabled={user?.role !== "admin" || companySaving}
              />
            </label>
            <label>
              Fiscal year starts
              <select
                value={companyProfile.fiscalYearStartMonth}
                onChange={(event) =>
                  setCompanyProfile((current) => ({
                    ...current,
                    fiscalYearStartMonth: Number(event.target.value),
                  }))
                }
                disabled={user?.role !== "admin" || companySaving}
              >
                {Array.from({ length: 12 }, (_, index) => (
                  <option key={index + 1} value={index + 1}>
                    {new Date(2020, index, 1).toLocaleString(undefined, {
                      month: "long",
                    })}
                  </option>
                ))}
              </select>
            </label>
            {user?.role === "admin" ? (
              <button type="submit" disabled={companySaving}>
                {companySaving ? "Saving..." : "Save company"}
              </button>
            ) : null}
          </form>
          {user?.role === "admin" ? (
            <form className="company-profile-form" onSubmit={createCompany}>
              <label>
                Add another company
                <input
                  value={newCompanyName}
                  onChange={(event) => setNewCompanyName(event.target.value)}
                  maxLength={150}
                  required
                />
              </label>
              <button type="submit">Create company</button>
            </form>
          ) : null}
          {user?.role === "admin" ? (
            <form className="company-profile-form" onSubmit={addCompanyMember}>
              <label>
                Add existing account to this company
                <input
                  type="email"
                  value={memberEmail}
                  onChange={(event) => setMemberEmail(event.target.value)}
                  required
                />
              </label>
              <button type="submit">Add member</button>
            </form>
          ) : null}
          {companyMessage ? <p role="status">{companyMessage}</p> : null}
      </section>
      <div
        id="permissions-panel"
        className="settings-layout"
        role="tabpanel"
        aria-labelledby="permissions-tab"
        hidden={activeTab !== "permissions"}
      >
        <aside className="settings-people">
          <div className="settings-panel-heading">
            <span>TEAM MEMBERS</span>
            <strong>{employees.length}</strong>
          </div>
          {employees.map((employee) => (
            <button
              className={`settings-person ${selectedId === String(employee.id) ? "selected" : ""}`}
              key={employee.id}
              onClick={() => setSelectedId(String(employee.id))}
            >
              <span className="settings-avatar">
                {employee.name
                  .split(" ")
                  .map((part) => part[0])
                  .join("")}
              </span>
              <span>
                <strong>{employee.name}</strong>
                <small>
                  {employee.role === "admin" ? "Administrator" : employee.email}
                </small>
              </span>
              <b>›</b>
            </button>
          ))}
        </aside>
        {selectedEmployee ? (
          <section className="settings-content">
            <div className="settings-profile">
              <span className="settings-avatar large">
                {selectedEmployee.name
                  .split(" ")
                  .map((part) => part[0])
                  .join("")}
              </span>
              <div>
                <p>PERMISSIONS FOR</p>
                <h2>{selectedEmployee.name}</h2>
                <span>{selectedEmployee.email}</span>
              </div>
              <strong
                className={
                  selectedEmployee.role === "admin"
                    ? "role-admin"
                    : "role-employee"
                }
              >
                {selectedEmployee.role}
              </strong>
            </div>
            <div className="settings-section-title">
              <div>
                <h2>Workspace access</h2>
                <p>
                  View is required for Create, Update, or Delete. Changes save
                  immediately.
                </p>
              </div>
              <span>
                {Object.values(selectedPermissions.actions).filter(
                  (actions) => actions.view,
                ).length}{" "}
                of{" "}
                {permissionLabels.length} enabled
              </span>
            </div>
            <div className="permission-list" aria-label="Permission actions">
              <div className="permission-row permission-actions-header">
                <span />
                {permissionActions.map((action) => (
                  <strong key={action}>{action}</strong>
                ))}
              </div>
              {permissionLabels.map((permission) => (
                <div className="permission-row" key={permission.key}>
                  <div>
                    <strong>{permission.label}</strong>
                    <p>{permission.description}</p>
                  </div>
                  {permissionActions.map((action) => (
                    <label className="permission-action" key={action}>
                      <input
                        type="checkbox"
                        checked={
                          selectedPermissions.actions[permission.key]?.[action] ||
                          false
                        }
                        disabled={
                          saving ||
                          selectedEmployee.role === "admin" ||
                          (action !== "view" &&
                            viewOnlyPermissions.has(permission.key)) ||
                          (action !== "view" &&
                            !selectedPermissions.actions[permission.key]?.view)
                        }
                        onChange={(event) =>
                          updateAction(
                            permission.key,
                            action,
                            event.target.checked,
                          )
                        }
                        aria-label={`${permission.label}: ${action}`}
                      />
                    </label>
                  ))}
                </div>
              ))}
            </div>
            <div className="settings-note">
              <strong>Admin access</strong>
              <p>
                Administrators always retain access to every workspace.
                Employees only receive the permissions enabled here.
              </p>
            </div>
          </section>
        ) : (
          <section className="settings-content">
            <p>No employees found.</p>
          </section>
        )}
      </div>
      {message ? <div className="settings-toast">{message}</div> : null}
    </main>
  );
}
export default Setting;
