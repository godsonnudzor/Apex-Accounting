import { useEffect, useState } from "react";
import { AuthContext, getApiUrl, readApiResponse } from "./auth";

function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = async () => {
    const response = await fetch(getApiUrl("/api/me"), { credentials: "include" });
    if (!response.ok) {
      setUser(null);
      return null;
    }
    const result = await readApiResponse(response);
    const currentUser = result.user || null;
    setUser(currentUser);
    return currentUser;
  };

  useEffect(() => {
    refreshUser()
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  const login = async (email, password) => {
    const response = await fetch(getApiUrl("/api/login"), {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const result = await readApiResponse(response);

    if (!response.ok) {
      throw new Error(
        typeof result === "object"
          ? result?.Error || result?.message || "Login failed"
          : "Login failed",
      );
    }

    const currentUserResponse = await fetch(getApiUrl("/api/me"), {
      credentials: "include",
    });
    const currentUser = currentUserResponse.ok
      ? (await readApiResponse(currentUserResponse)).user
      : null;
    setUser(currentUser);
    return currentUser;
  };

  const logout = () => setUser(null);
  const asBoolean = (value, fallback = false) => {
    if (value === undefined || value === null) return fallback;
    if (typeof value === "string") return value.trim().toLowerCase() === "true";
    return Boolean(value);
  };
  const permissionKeys = [
    "dashboard",
    "writeCheque",
    "payroll",
    "bills",
    "invoice",
    "departments",
    "employeeManagement",
    "taxBrackets",
    "taxJurisdictions",
    "userScenarios",
    "salaries",
    "leaveManagement",
    "bankReconciliation",
    "makeDeposit",
    "depositHistory",
    "journalEntries",
    "balanceSheet",
    "profitAndLoss",
    "assets",
    "suppliers",
    "customers",
    "supplierBills",
    "customerInvoices",
    "supplierPayments",
    "customerReceipts",
    "ledgerAccounts",
    "auditTrail",
    "payrollLiabilities",
    "employeePayroll",
    "cashBankAccounts",
    "companySettings",
    "taxAnalyzer",
    "supplierAging",
    "customerAging",
    "groupAccount",
    "reports",
  ];
  const legacyActionPolicy = {
    dashboard: ["view"],
    payroll: ["view"],
    employeeManagement: ["view"],
    salaries: ["view", "create"],
    leaveManagement: ["view", "create"],
    groupAccount: ["view", "create"],
    reports: ["view"],
  };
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
  const allAdminActions = () =>
    Object.fromEntries(
      permissionKeys.map((key) => [
        key,
        {
          view: true,
          create: !viewOnlyPermissions.has(key),
          update: !viewOnlyPermissions.has(key),
          delete: !viewOnlyPermissions.has(key),
        },
      ]),
    );
  const actionsForPermissions = (permissions) =>
    Object.fromEntries(
      permissionKeys.map((key) => {
        const enabled = Boolean(permissions[key]);
        const allowedActions = legacyActionPolicy[key] || [
          "view",
          "create",
          "update",
          "delete",
        ];
        return [
          key,
          {
            view: enabled,
            create: enabled && allowedActions.includes("create"),
            update: enabled && allowedActions.includes("update"),
            delete: enabled && allowedActions.includes("delete"),
          },
        ];
      }),
    );

  const getPermissions = (employee = user) => {
    if (String(employee?.role).toLowerCase() === "admin") {
      const permissions = Object.fromEntries(
        permissionKeys.map((key) => [key, true]),
      );
      return { ...permissions, actions: allAdminActions() };
    }
    const permissions = employee?.permissions || {};
    const normalized = {
      dashboard: asBoolean(permissions.dashboard),
      writeCheque: asBoolean(permissions.writeCheque ?? permissions.write_cheque),
      bills: asBoolean(permissions.bills),
      invoice: asBoolean(permissions.invoice),
      payroll: asBoolean(permissions.payroll),
      departments: asBoolean(permissions.departments),
      employeeManagement: asBoolean(permissions.employeeManagement ?? permissions.employee_management),
      taxBrackets: asBoolean(permissions.taxBrackets ?? permissions.tax_brackets),
      taxJurisdictions: asBoolean(permissions.taxJurisdictions ?? permissions.tax_jurisdictions),
      userScenarios: asBoolean(permissions.userScenarios ?? permissions.user_scenarios),
      salaries: asBoolean(permissions.salaries),
      leaveManagement: asBoolean(permissions.leaveManagement ?? permissions.leave_management),
      reports: asBoolean(permissions.reports),
      bankReconciliation: asBoolean(permissions.bankReconciliation ?? permissions.bank_reconciliation),
      makeDeposit: asBoolean(permissions.makeDeposit ?? permissions.make_deposit),
      depositHistory: asBoolean(permissions.depositHistory ?? permissions.deposit_history),
      journalEntries: asBoolean(permissions.journalEntries ?? permissions.journal_entries),
      balanceSheet: asBoolean(permissions.balanceSheet ?? permissions.balance_sheet),
      profitAndLoss: asBoolean(permissions.profitAndLoss ?? permissions.profit_and_loss),
      assets: asBoolean(permissions.assets ?? permissions.fixed_assets),
      suppliers: asBoolean(permissions.suppliers ?? permissions.supplier_management),
      customers: asBoolean(permissions.customers ?? permissions.customer_management),
      supplierBills: asBoolean(permissions.supplierBills ?? permissions.supplier_bills),
      customerInvoices: asBoolean(permissions.customerInvoices ?? permissions.customer_invoices),
      supplierPayments: asBoolean(permissions.supplierPayments ?? permissions.supplier_payments),
      customerReceipts: asBoolean(permissions.customerReceipts ?? permissions.customer_receipts),
      ledgerAccounts: asBoolean(permissions.ledgerAccounts ?? permissions.ledger_accounts),
      auditTrail: asBoolean(permissions.auditTrail ?? permissions.audit_trail),
      payrollLiabilities: asBoolean(permissions.payrollLiabilities ?? permissions.payroll_liabilities),
      employeePayroll: asBoolean(permissions.employeePayroll ?? permissions.employee_payroll),
      cashBankAccounts: asBoolean(permissions.cashBankAccounts ?? permissions.cash_bank_accounts),
      companySettings: asBoolean(permissions.companySettings ?? permissions.company_settings),
      taxAnalyzer: asBoolean(permissions.taxAnalyzer ?? permissions.tax_analyzer),
      supplierAging: asBoolean(permissions.supplierAging ?? permissions.supplier_aging),
      customerAging: asBoolean(permissions.customerAging ?? permissions.customer_aging),
      groupAccount: asBoolean(permissions.groupAccount ?? permissions.groupAccounts ?? permissions.GroupAccount ?? permissions.group_accounts ?? permissions.group_account),
    };
    return {
      ...normalized,
      actions: permissions.actions || actionsForPermissions(normalized),
    };
  };
  const updatePermissions = async (userId, nextPermissions) => {
    const response = await fetch(getApiUrl(`/api/users/${userId}/permissions`), {
      method: "PUT",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(nextPermissions),
    });
    const result = await readApiResponse(response);
    if (!response.ok) throw new Error(result.message || "Unable to update permissions");
    return result.permissions;
  };
  const selectCompany = async (companyId) => {
    const response = await fetch(getApiUrl("/api/companies/select"), {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ companyId }),
    });
    const result = await readApiResponse(response);
    if (!response.ok) throw new Error(result.message || "Unable to switch company");
    await refreshUser();
  };
  useEffect(() => {
    if (!user?.company?.name) return;
    document.title = `${user.company.name} | Apex ERP`;
  }, [user?.company?.name]);
  const hasPermission = (permission, action = "view") =>
    Boolean(getPermissions(user).actions?.[permission]?.[action]);
  return (
    <AuthContext.Provider value={{ user,
    loading,
    login,
    logout,
    getPermissions,
    refreshUser,
    updatePermissions,
    selectCompany,
    hasPermission,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export default AuthProvider;