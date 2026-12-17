import express from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import sql from "../db.js";
import { supabase } from "../lib/supabaseClient.js";
import { createUser } from "../controller/User.js";
import { runWithCompany } from "../lib/companyContext.js";
import { calculateAssetRegisterBalance } from "../lib/fixedAssets.js";
import { calculateInventoryRegisterBalance } from "../lib/inventory.js";
import assetRouter from "./assetRoute.js";

const router = express.Router();
const fixedAssetRegisterAccount = {
  id: "fixed-asset-register",
  code: "FA-REGISTER",
  name: "Unposted Fixed Asset Register",
  account_type: "asset",
  group_ledger: "Fixed Assets",
  is_active: true,
  isFixedAssetRegister: true,
};
const fixedAssetsLedgerGroup = {
  name: "Fixed Assets",
  account_type: "asset",
  asset_category: "fixed",
};
const systemCurrentAssetGroups = [
  { name: "Current Assets", account_type: "asset", asset_category: "current" },
  { name: "Stock", account_type: "asset", asset_category: "current" },
  { name: "Accounts Receivable", account_type: "asset", asset_category: "current" },
  { name: "Bank", account_type: "asset", asset_category: "current" },
  { name: "Cash", account_type: "asset", asset_category: "current" },
];
const systemAssetGroups = [...systemCurrentAssetGroups, fixedAssetsLedgerGroup];
const stockRegisterAccount = {
  id: "stock-register",
  code: "STOCK-REGISTER",
  name: "Stock Register",
  account_type: "asset",
  group_ledger: "Stock",
  is_active: true,
  isStockRegister: true,
};
const getFixedAssetRegisterAssets = async () => {
  const { data, error } = await supabase
    .from("fixed_assets")
    .select(
      "purchase_date, purchase_cost, salvage_value, useful_life_months, status, disposal_date",
    )
    .is("purchase_supplier_bill_id", null)
    .is("purchase_payment_record_id", null);
  if (error) throw error;
  return data || [];
};
const getInventoryMovements = async () => {
  const movements = [];
  let offset = 0;
  let batch = [];
  do {
    const { data, error } = await supabase
      .from("inventory_movements")
      .select("created_at, value_change")
      .order("created_at")
      .range(offset, offset + 999);
    if (error) throw error;
    batch = data || [];
    movements.push(...batch);
    offset += batch.length;
  } while (batch.length === 1000);
  return movements;
};
const mergeAssetGroups = (groups) => {
  const merged = new Map(
    (groups || []).map((group) => [
      group.name.toLowerCase() === "account receivable"
        ? "accounts receivable"
        : group.name.toLowerCase(),
      {
        ...group,
        name:
          group.name.toLowerCase() === "account receivable"
            ? "Accounts Receivable"
            : group.name,
        asset_category:
          group.asset_category ||
          (group.account_type === "asset" ? "current" : null),
      },
    ]),
  );
  systemAssetGroups.forEach((group) => {
    merged.set(group.name.toLowerCase(), group);
  });
  return [...merged.values()].sort((left, right) =>
    left.name.localeCompare(right.name),
  );
};

const fallbackAdmin = {
  id: 1,
  email: (process.env.ADMIN_EMAIL || "admin@example.com").trim().toLowerCase(),
  password:
    process.env.ADMIN_PASSWORD ||
    "$2b$10$y6pN3M2fX9IUJ6/1sY6hQOh2sK8xqY1fZH6a7g0r5YQ5L0J0cx5u",
  role: "admin",
};

const normalizeEmail = (value = "") => String(value).trim().toLowerCase();
const permissionModules = [
  ["dashboard", "dashboard"],
  ["writeCheque", "write_cheque"],
  ["payroll", "payroll"],
  ["bills", "bills"],
  ["invoice", "invoice"],
  ["departments", "departments"],
  ["employeeManagement", "employee_management"],
  ["taxBrackets", "tax_brackets"],
  ["taxJurisdictions", "tax_jurisdictions"],
  ["userScenarios", "user_scenarios"],
  ["salaries", "salaries"],
  ["leaveManagement", "leave_management"],
  ["groupAccount", "group_accounts"],
  ["reports", "reports"],
  ["bankReconciliation", "bank_reconciliation"],
  ["makeDeposit", "make_deposit"],
  ["depositHistory", "deposit_history"],
  ["journalEntries", "journal_entries"],
  ["balanceSheet", "balance_sheet"],
  ["profitAndLoss", "profit_and_loss"],
  ["assets", "fixed_assets"],
  ["suppliers", "supplier_management"],
  ["customers", "customer_management"],
  ["supplierBills", "supplier_bills"],
  ["customerInvoices", "customer_invoices"],
  ["supplierPayments", "supplier_payments"],
  ["customerReceipts", "customer_receipts"],
  ["ledgerAccounts", "ledger_accounts"],
  ["auditTrail", "audit_trail"],
  ["payrollLiabilities", "payroll_liabilities"],
  ["employeePayroll", "employee_payroll"],
  ["cashBankAccounts", "cash_bank_accounts"],
  ["companySettings", "company_settings"],
  ["taxAnalyzer", "tax_analyzer"],
  ["supplierAging", "supplier_aging"],
  ["customerAging", "customer_aging"],
];
const permissionActions = ["view", "create", "update", "delete"];
const legacyActionPolicy = {
  dashboard: ["view"],
  payroll: ["view"],
  employeeManagement: ["view"],
  salaries: ["view", "create"],
  leaveManagement: ["view", "create"],
  groupAccount: ["view", "create"],
  reports: ["view"],
  depositHistory: ["view"],
  balanceSheet: ["view"],
  profitAndLoss: ["view"],
  auditTrail: ["view"],
  payrollLiabilities: ["view"],
  employeePayroll: ["view"],
  companySettings: ["view"],
  taxAnalyzer: ["view"],
  supplierAging: ["view"],
  customerAging: ["view"],
};
const viewOnlyModules = new Set([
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
const getLegacyActions = (key, enabled) =>
  Object.fromEntries(
    permissionActions.map((action) => [
      action,
      enabled &&
        (legacyActionPolicy[key] || permissionActions).includes(action),
    ]),
  );
const actionForMethod = (method) =>
  ({
    GET: "view",
    POST: "create",
    PUT: "update",
    PATCH: "update",
    DELETE: "delete",
  })[method] || "view";
const getActionPermissions = (data) =>
  Object.fromEntries(
    permissionModules.map(([key, column]) => {
      const configured = data?.action_permissions?.[key];
      if (!configured || typeof configured !== "object") {
        const enabled = data?.[column] === true;
        return [key, getLegacyActions(key, enabled)];
      }
      const view = configured.view === true;
      return [
        key,
        {
          view,
          create:
            view &&
            !viewOnlyModules.has(key) &&
            configured.create === true,
          update:
            view &&
            !viewOnlyModules.has(key) &&
            configured.update === true,
          delete:
            view &&
            !viewOnlyModules.has(key) &&
            configured.delete === true,
        },
      ];
    }),
  );
const hasModuleAction = (data, key, action) =>
  getActionPermissions(data)[key]?.[action] === true;

const passwordMatches = async (candidatePassword, storedPassword) => {
  if (!candidatePassword || !storedPassword) return false;

  const normalizedStoredPassword = String(storedPassword).trim();
  if (
    normalizedStoredPassword.startsWith("$2") &&
    normalizedStoredPassword.length > 20
  ) {
    return bcrypt.compare(candidatePassword, normalizedStoredPassword);
  }

  return candidatePassword === normalizedStoredPassword;
};

const authenticate = (req) => {
  const token = req.cookies?.token;
  if (!token) return null;
  try {
    return jwt.verify(token, process.env.JWT_SECRET || "secret_key_jwt");
  } catch {
    return null;
  }
};

const canUsePermission = async (req, permission, action = actionForMethod(req.method)) => {
  const currentUser = authenticate(req);
  if (!currentUser) return { currentUser: null, allowed: false };
  if (String(req.companyRole || currentUser.role).toLowerCase() === "admin")
    return { currentUser, allowed: true };
  const permissions = Array.isArray(permission) ? permission : [permission];
  if (permissions.some((name) => !permissionModules.some(([, column]) => column === name))) {
    throw new Error("Unknown permission module");
  }
  const { data, error } = await supabase
    .from("employee_permissions")
    .select(`${permissions.join(",")}, action_permissions`)
    .eq("user_id", currentUser.id)
    .maybeSingle();
  if (error) throw error;
  return {
    currentUser,
    allowed: permissions.some(
      (name) =>
        data?.[name] === true &&
        hasModuleAction(
          data,
          permissionModules.find(([, column]) => column === name)?.[0],
          action,
        ),
    ),
  };
};

const hasUserPermission = async (req) => {
  const { allowed } = await canUsePermission(req, "departments");
  return allowed;
};

const getUserCompanies = async (userId) => {
  const { data, error } = await supabase
    .from("company_memberships")
    .select("company_id, role, companies(id, name, currency)")
    .eq("user_id", userId)
    .eq("is_active", true);
  if (error) throw error;
  return (data || [])
    .filter((membership) => membership.companies)
    .map(({ company_id, role, companies }) => ({
      id: company_id,
      role,
      ...companies,
    }));
};

const setAuthCookie = (res, user, company) => {
  const token = jwt.sign(
    {
      id: user.id,
      email: user.email,
      role: company.role,
      companyId: company.id,
    },
    process.env.JWT_SECRET || "secret_key_jwt",
    { expiresIn: "1d" },
  );
  res.cookie("token", token, {
    httpOnly: true,
    sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
    secure: process.env.NODE_ENV === "production",
  });
};

const readPermissions = async (userId, role, companyId) => {
  if (String(role).toLowerCase() === "admin") {
    const permissions = Object.fromEntries(
      permissionModules.map(([key]) => [key, true]),
    );
    permissions.actions = Object.fromEntries(
      permissionModules.map(([key]) => [
        key,
        Object.fromEntries(
          permissionActions.map((action) => [
            action,
            action === "view" || !viewOnlyModules.has(key),
          ]),
        ),
      ]),
    );
    return permissions;
  }
  const { data, error } = await supabase
    .from("employee_permissions")
    .select(
      `${permissionModules.map(([, column]) => column).join(",")}, action_permissions`,
    )
    .eq("company_id", companyId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    console.error("Permission lookup error:", error.message);
    throw error;
  }
  return {
    ...Object.fromEntries(
      permissionModules.map(([key, column]) => [
        key,
        data?.[column] ?? key === "dashboard",
      ]),
    ),
    actions: getActionPermissions(data || { dashboard: true }),
  };
};

const companyIndependentPaths = new Set([
  "/api/login",
  "/login",
  "/admin/api/login",
  "/api/signup",
  "/api/me",
  "/api/companies",
]);

router.use(async (req, res, next) => {
  const currentUser = authenticate(req);
  const isCompanySelection =
    req.method === "PATCH" && req.path === "/api/company";
  if (
    !currentUser ||
    companyIndependentPaths.has(req.path) ||
    isCompanySelection
  ) {
    next();
    return;
  }

  const companyId = currentUser.companyId;
  if (!companyId) {
    res.status(403).json({ message: "Select a company to continue" });
    return;
  }

  try {
    const { data: membership, error } = await supabase
      .from("company_memberships")
      .select("role")
      .eq("company_id", companyId)
      .eq("user_id", currentUser.id)
      .eq("is_active", true)
      .maybeSingle();
    if (error) throw error;
    if (!membership) {
      res.status(403).json({ message: "You are not a member of this company" });
      return;
    }

    req.companyId = companyId;
    req.companyRole = membership.role;
    runWithCompany(companyId, next);
  } catch (error) {
    console.error("Company membership validation error:", error);
    res.status(500).json({ message: "Unable to validate company access" });
  }
});

router.use(assetRouter);

router.get("/api/companies", async (req, res) => {
  const currentUser = authenticate(req);
  if (!currentUser)
    return res.status(401).json({ message: "Authentication required" });
  try {
    return res.json({ companies: await getUserCompanies(currentUser.id) });
  } catch (error) {
    console.error("Company list error:", error);
    return res.status(500).json({ message: "Unable to load companies" });
  }
});

router.post("/api/companies", async (req, res) => {
  const currentUser = authenticate(req);
  if (!currentUser)
    return res.status(401).json({ message: "Authentication required" });
  const name = String(req.body?.name || "").trim();
  if (!name || name.length > 150)
    return res.status(400).json({ message: "Company name is required (max 150 characters)" });
  if (!currentUser.companyId)
    return res.status(403).json({ message: "Select a company to continue" });

  try {
    const { data: membership, error: activeMembershipError } = await supabase
      .from("company_memberships")
      .select("role")
      .eq("company_id", currentUser.companyId)
      .eq("user_id", currentUser.id)
      .eq("is_active", true)
      .maybeSingle();
    if (activeMembershipError) throw activeMembershipError;
    if (membership?.role !== "admin")
      return res.status(403).json({ message: "Company administrator access required" });
    const { data: company, error } = await supabase
      .from("companies")
      .insert({ name, created_by: currentUser.id })
      .select("id, name, currency, fiscal_year_start_month")
      .single();
    if (error) throw error;
    const { error: membershipError } = await supabase
      .from("company_memberships")
      .insert({
        company_id: company.id,
        user_id: currentUser.id,
        role: "admin",
      });
    if (membershipError) {
      const { error: cleanupError } = await supabase
        .from("companies")
        .delete()
        .eq("id", company.id);
      if (cleanupError) {
        console.error("Unable to clean up company after membership failure:", cleanupError);
      }
      throw membershipError;
    }

    const selectedCompany = { ...company, role: "admin" };
    setAuthCookie(res, currentUser, selectedCompany);
    return res.status(201).json({ company: selectedCompany });
  } catch (error) {
    console.error("Company creation error:", error);
    return res.status(500).json({ message: "Unable to create company" });
  }
});

router.patch("/api/company", async (req, res) => {
  const currentUser = authenticate(req);
  if (!currentUser)
    return res.status(401).json({ message: "Authentication required" });
  const companyId = String(req.body?.companyId || "");
  if (!/^[0-9a-f-]{36}$/i.test(companyId))
    return res.status(400).json({ message: "Select a valid company" });

  try {
    const { data: membership, error } = await supabase
      .from("company_memberships")
      .select("role, companies(id, name, currency, fiscal_year_start_month)")
      .eq("company_id", companyId)
      .eq("user_id", currentUser.id)
      .eq("is_active", true)
      .maybeSingle();
    if (error) throw error;
    if (!membership?.companies)
      return res.status(403).json({ message: "You are not a member of this company" });

    const company = { ...membership.companies, role: membership.role };
    setAuthCookie(res, currentUser, company);
    return res.json({ company });
  } catch (error) {
    console.error("Company selection error:", error);
    return res.status(500).json({ message: "Unable to select company" });
  }
});

router.get("/api/company", async (req, res) => {
  const currentUser = authenticate(req);
  if (!currentUser)
    return res.status(401).json({ message: "Authentication required" });
  try {
    const { allowed } = await canUsePermission(req, "company_settings");
    if (!allowed)
      return res.status(403).json({ message: "Company settings permission required" });
    const { data, error } = await supabase
      .from("companies")
      .select("id, name, currency, fiscal_year_start_month")
      .eq("id", req.companyId)
      .single();
    if (error) throw error;
    return res.json({ company: data });
  } catch (error) {
    console.error("Company settings lookup error:", error);
    return res.status(500).json({ message: "Unable to load company settings" });
  }
});

router.put("/api/company", async (req, res) => {
  const currentUser = authenticate(req);
  if (!currentUser)
    return res.status(401).json({ message: "Authentication required" });
  if (req.companyRole !== "admin")
    return res.status(403).json({ message: "Company administrator access required" });

  const name = String(req.body?.name || "").trim();
  const currency = String(req.body?.currency || "").trim().toUpperCase();
  const fiscalYearStartMonth = Number(req.body?.fiscalYearStartMonth);
  if (
    !name ||
    name.length > 150 ||
    !/^[A-Z]{3}$/.test(currency) ||
    !Number.isInteger(fiscalYearStartMonth) ||
    fiscalYearStartMonth < 1 ||
    fiscalYearStartMonth > 12
  ) {
    return res.status(400).json({ message: "Enter a company name, three-letter currency, and fiscal year start month from 1 to 12" });
  }

  try {
    const { data, error } = await supabase
      .from("companies")
      .update({
        name,
        currency,
        fiscal_year_start_month: fiscalYearStartMonth,
        updated_at: new Date().toISOString(),
      })
      .eq("id", req.companyId)
      .select("id, name, currency, fiscal_year_start_month")
      .single();
    if (error) throw error;
    return res.json({ company: data });
  } catch (error) {
    console.error("Company settings update error:", error);
    return res.status(500).json({ message: "Unable to update company settings" });
  }
});

router.post("/api/company/members", async (req, res) => {
  const currentUser = authenticate(req);
  if (!currentUser)
    return res.status(401).json({ message: "Authentication required" });
  if (req.companyRole !== "admin")
    return res.status(403).json({ message: "Company administrator access required" });
  const email = normalizeEmail(req.body?.email);
  if (!email || email.length > 254)
    return res.status(400).json({ message: "Enter a valid user email address" });

  try {
    const { data: user, error: userError } = await supabase
      .from("users")
      .select("id, name, email")
      .ilike("email", email)
      .maybeSingle();
    if (userError) throw userError;
    if (!user)
      return res.status(404).json({ message: "Create an account for this email before adding it to the company" });

    const { error: membershipError } = await supabase
      .from("company_memberships")
      .insert({
        company_id: req.companyId,
        user_id: user.id,
        role: "employee",
      });
    if (membershipError?.code === "23505")
      return res.status(409).json({ message: "This user is already a company member" });
    if (membershipError) throw membershipError;

    const { error: permissionError } = await supabase
      .from("employee_permissions")
      .upsert({ user_id: user.id, dashboard: true });
    if (permissionError) {
      const { error: cleanupError } = await supabase
        .from("company_memberships")
        .delete()
        .eq("company_id", req.companyId)
        .eq("user_id", user.id);
      if (cleanupError)
        console.error("Company membership cleanup error:", cleanupError);
      throw permissionError;
    }

    return res.status(201).json({
      member: { ...user, role: "employee" },
    });
  } catch (error) {
    console.error("Company member creation error:", error);
    return res.status(500).json({ message: "Unable to add company member" });
  }
});

const handleLogin = async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const password = String(req.body?.password ?? "");

    if (!email || !password) {
      return res
        .status(400)
        .json({ loginStatus: false, Error: "Email and password are required" });
    }

    let admin = null;

    try {
      const { data, error } = await supabase
        .from("users")
        .select("*")
        .ilike("email", email)
        .limit(1);

      if (!error && Array.isArray(data) && data.length > 0) {
        admin = data[0];
      }
    } catch (error) {
      admin = null;
    }

    if (!admin && sql) {
      try {
        const result =
          await sql`SELECT * FROM users WHERE LOWER(email) = ${email}`;
        if (Array.isArray(result) && result.length > 0) {
          admin = result[0];
        }
      } catch (error) {
        admin = null;
      }
    }

    if (!admin && email === normalizeEmail(fallbackAdmin.email)) {
      const isPasswordValid = await passwordMatches(
        password,
        fallbackAdmin.password,
      );
      if (isPasswordValid) {
        admin = {
          ...fallbackAdmin,
          email: fallbackAdmin.email,
          password: fallbackAdmin.password,
        };
      }
    }

    if (!admin) {
      return res
        .status(401)
        .json({ loginStatus: false, Error: "Wrong Email or Password" });
    }

    const storedPassword =
      admin.password ?? admin.password_hash ?? admin.password_hash ?? null;
    const isPasswordValid = await passwordMatches(password, storedPassword);
    if (!isPasswordValid) {
      return res
        .status(401)
        .json({ loginStatus: false, Error: "Wrong Email or Password" });
    }

    const companies = await getUserCompanies(admin.id);
    const activeCompany =
      companies.find((company) => company.id === admin.companyId) ||
      companies.find((company) => company.role === "admin") ||
      companies[0];
    if (!activeCompany) {
      return res.status(403).json({
        loginStatus: false,
        Error: "Your account is not a member of a company",
      });
    }
    setAuthCookie(res, admin, activeCompany);

    return res.json({
      loginStatus: true,
      id: admin.id,
      companyId: activeCompany.id,
    });
  } catch (error) {
    console.error("Admin login error:", error);
    const message = error?.message?.includes("password authentication failed")
      ? "Database authentication failed. Please update the backend database credentials."
      : error?.message?.includes('relation "employees" does not exist')
        ? "The employees table is not present in the connected database."
        : error.message || "Server error";
    return res.status(500).json({ loginStatus: false, Error: message });
  }
};

router.post("/api/login", handleLogin);
router.post("/login", handleLogin);
router.post("/admin/api/login", handleLogin);

router.post("/api/signup", async (req, res) => {
  try {
    const name = String(req.body?.name || "").trim();
    const email = normalizeEmail(req.body?.email);
    const password = String(req.body?.password || "");

    if (!name || !email || !password) {
      return res
        .status(400)
        .json({ message: "Name, email, and password are required" });
    }
    const companyName =
      String(req.body?.companyName || "").trim() || `${name}'s company`;
    if (companyName.length > 150)
      return res.status(400).json({ message: "Company name must be 150 characters or fewer" });

    const { data: existingUsers, error: lookupError } = await supabase
      .from("users")
      .select("id")
      .ilike("email", email)
      .limit(1);

    if (lookupError) {
      return res
        .status(500)
        .json({ message: "Database error while checking the email" });
    }

    if (existingUsers?.length) {
      return res
        .status(409)
        .json({ message: "An account with this email already exists" });
    }

    const result = await createUser({ name, email, password, role: "user" });
    if (!result.success) {
      return res.status(500).json({ message: "Unable to create account" });
    }

    const user = result.data?.[0];
    if (!user?.id) {
      return res.status(500).json({ message: "Account creation returned no user" });
    }

    let company;
    try {
      const { data, error: companyError } = await supabase
        .from("companies")
        .insert({ name: companyName, created_by: user.id })
        .select("id")
        .single();
      if (companyError) throw companyError;
      company = data;
      const { error: membershipError } = await supabase
        .from("company_memberships")
        .insert({
          company_id: company.id,
          user_id: user.id,
          role: "admin",
        });
      if (membershipError) throw membershipError;
    } catch (companySetupError) {
      if (company?.id) {
        const { error: cleanupError } = await supabase
          .from("companies")
          .delete()
          .eq("id", company.id);
        if (cleanupError)
          console.error("Signup company cleanup error:", cleanupError);
      }
      const { error: userCleanupError } = await supabase
        .from("users")
        .delete()
        .eq("id", user.id);
      if (userCleanupError)
        console.error("Signup user cleanup error:", userCleanupError);
      throw companySetupError;
    }

    return res.status(201).json({
      message: "Account created successfully",
      user: { id: user.id, name: user.name, email: user.email, role: "admin" },
      companyId: company.id,
    });
  } catch (error) {
    console.error("Signup error:", error);
    return res.status(500).json({ message: "Unable to create account" });
  }
});

router.get("/api/me", async (req, res) => {
  try {
    const token = req.cookies?.token;
    if (!token) {
      return res.status(401).json({ message: "Not authenticated" });
    }

    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET || "secret_key_jwt",
    );
    let users = [];

    const { data: supabaseUser, error: supabaseError } = await supabase
      .from("users")
      .select("id, name, email, role")
      .eq("id", decoded.id)
      .maybeSingle();

    if (!supabaseError && supabaseUser) {
      const companies = await getUserCompanies(supabaseUser.id);
      const company = companies.find((item) => item.id === decoded.companyId);
      if (!company) {
        return res.status(403).json({ message: "No active company membership" });
      }
      return res.json({
        user: {
          ...supabaseUser,
          role: company.role,
          companyId: company.id,
          company,
          companies,
          permissions: await readPermissions(
            supabaseUser.id,
            company.role,
            company.id,
          ),
        },
      });
    }

    if (sql) {
      users = await sql`
        SELECT id, name, email, role
        FROM users
        WHERE id = ${decoded.id}
        LIMIT 1
      `;
    }

    if (!users.length) {
      return res.status(404).json({ message: "User not found" });
    }

    const companies = await getUserCompanies(users[0].id);
    const company = companies.find((item) => item.id === decoded.companyId);
    if (!company)
      return res.status(403).json({ message: "No active company membership" });
    return res.json({
      user: {
        ...users[0],
        role: company.role,
        companyId: company.id,
        company,
        companies,
        permissions: await readPermissions(
          users[0].id,
          company.role,
          company.id,
        ),
      },
    });
  } catch (error) {
    console.error("Current user error:", error);
    const invalidToken = [
      "JsonWebTokenError",
      "TokenExpiredError",
      "NotBeforeError",
    ].includes(error.name);
    return res
      .status(invalidToken ? 401 : 500)
      .json({ message: invalidToken ? "Not authenticated" : "Unable to load current user" });
  }
});

router.get("/api/users", async (req, res) => {
  try {
    const currentUser = authenticate(req);
    if (!currentUser || req.companyRole !== "admin")
      return res.status(403).json({ message: "Admin access required" });
    const { data: memberships, error: membershipError } = await supabase
      .from("company_memberships")
      .select("user_id, role")
      .eq("company_id", currentUser.companyId)
      .eq("is_active", true);
    if (membershipError) throw membershipError;
    const memberIds = (memberships || []).map((membership) => membership.user_id);
    if (!memberIds.length) return res.json({ users: [] });
    const { data: users, error } = await supabase
      .from("users")
      .select("id, name, email, role")
      .in("id", memberIds)
      .order("name");
    if (error)
      return res.status(500).json({ message: "Unable to load employees" });
    const result = await Promise.all(
      users.map(async (employee) => {
        const membership = memberships.find(
          (item) => Number(item.user_id) === Number(employee.id),
        );
        return {
          ...employee,
          role: membership?.role || "employee",
          permissions: await readPermissions(
            employee.id,
            membership?.role,
            currentUser.companyId,
          ),
        };
      }),
    );
    return res.status(200).json({ users: result });
  } catch (error) {
    console.error("Users endpoint error:", error);
    const message = error?.message?.includes("password authentication failed")
      ? "Database authentication failed. Please update the backend database credentials."
      : error?.message?.includes('relation "users" does not exist')
        ? "The users table is not present in the connected database."
        : error.message || "Server error";
    return res.status(500).json({ message, error: error.message });
  }
});

router.get("/api/employees", async (req, res) => {
  try {
    const { currentUser, allowed } = await canUsePermission(
      req,
      [
        "employee_management",
        "salaries",
        "write_cheque",
        "employee_payroll",
        "make_deposit",
      ],
    );
    if (!currentUser)
      return res.status(401).json({ message: "Authentication required" });
    if (!allowed)
      return res.status(403).json({ message: "Employee permission required" });
    const { allowed: canViewEmployeeDetails } = await canUsePermission(req, [
      "employee_management",
      "salaries",
    ]);

    const { data: employeeRows, error: employeeError } = await supabase
      .from("employees")
      .select(
        "id, user_id, first_name, last_name, date_of_birth, sex, qualification, tin_no, ssni_no, position, department_id, basic_pay, allowance, bank_name, account_name, profile_image, is_active, users(id, name, email, role), departments(name)",
      )
      .order("first_name", { ascending: true });

    if (employeeError) throw employeeError;

    const employees = (employeeRows || []).map((employee) => ({
      id: employee.id,
      user_id: employee.user_id,
      name:
        employee.users?.name ||
        `${employee.first_name} ${employee.last_name}`.trim(),
      email: employee.users?.email || null,
      role: employee.users?.role || null,
      account_type: employee.user_id ? "software_user" : "payroll_only",
      first_name: employee.first_name,
      last_name: employee.last_name,
      date_of_birth: employee.date_of_birth,
      sex: employee.sex,
      qualification: employee.qualification,
      tin_no: employee.tin_no,
      ssni_no: employee.ssni_no,
      position: employee.position,
      department_id: employee.department_id,
      department: employee.departments?.name || null,
      basic_pay: employee.basic_pay,
      allowance: employee.allowance,
      bank_name: employee.bank_name,
      account_name: employee.account_name,
      profile_image: employee.profile_image,
      is_active: employee.is_active !== false,
    }));

    return res.json({
      employees: canViewEmployeeDetails
        ? employees
        : employees.map(({ id, name, email, role }) => ({
            id,
            name,
            email,
            role,
          })),
    });
  } catch (error) {
    console.error("Employees lookup error:", error);
    const message = error?.message || "Unable to load employees";
    return res.status(500).json({ message });
  }
});

router.get("/api/payroll/overview", async (req, res) => {
  try {
    const { currentUser, allowed } = await canUsePermission(req, [
      "payroll",
      "employee_payroll",
    ]);
    if (!currentUser)
      return res.status(401).json({ message: "Authentication required" });
    if (!allowed)
      return res.status(403).json({ message: "Payroll permission required" });
    const isAdmin =
      String(req.companyRole || currentUser.role).toLowerCase() === "admin";

    const leaveQuery = supabase
      .from("leave_applications")
      .select("id, user_id, status");
    const leaveResult = isAdmin
      ? await leaveQuery
      : await leaveQuery.eq("user_id", currentUser.id);
    if (leaveResult.error) throw leaveResult.error;
    const leaveApplications = leaveResult.data || [];
    const leaveSummary = {
      appliedFor: leaveApplications.length,
      approved: leaveApplications.filter((application) => application.status === "approved").length,
      pending: leaveApplications.filter((application) => application.status === "pending").length,
      rejected: leaveApplications.filter((application) => application.status === "rejected").length,
    };

    if (isAdmin) {
      const [employeeResult, departmentResult, payrollResult] = await Promise.all([
        supabase
          .from("employees")
          .select("id, user_id, first_name, last_name, position, is_active, users(name, email), departments(name)")
          .order("first_name", { ascending: true }),
        supabase.from("departments").select("id"),
        supabase
          .from("payroll_runs")
          .select("id, period_start, period_end, currency, total_gross, total_employer_cost")
          .neq("status", "draft")
          .order("period_end", { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);
      if (employeeResult.error) throw employeeResult.error;
      if (departmentResult.error) throw departmentResult.error;
      if (payrollResult.error) throw payrollResult.error;

      const employees = (employeeResult.data || []).map((employee) => ({
        id: employee.id,
        name:
          employee.users?.name ||
          `${employee.first_name} ${employee.last_name}`.trim(),
        email: employee.users?.email || null,
        position: employee.position || null,
        department: employee.departments?.name || null,
        account_type: employee.user_id ? "software_user" : "payroll_only",
        is_active: employee.is_active !== false,
      }));

      return res.json({
        view: "admin",
        employees,
        summary: {
          totalEmployees: employees.length,
          totalDepartments: departmentResult.data?.length || 0,
          latestPayroll: payrollResult.data
            ? {
                periodStart: payrollResult.data.period_start,
                periodEnd: payrollResult.data.period_end,
                currency: payrollResult.data.currency,
                grossPay: Number(payrollResult.data.total_gross || 0),
                employerCost: Number(payrollResult.data.total_employer_cost || 0),
              }
            : null,
          leave: leaveSummary,
        },
      });
    }

    const { data: employee, error: employeeError } = await supabase
      .from("employees")
      .select("id, first_name, last_name, position, is_active, users(name, email), departments(name)")
      .eq("user_id", currentUser.id)
      .maybeSingle();
    if (employeeError) throw employeeError;

    let latestPayroll = null;
    if (employee) {
      const { data: payrollEntry, error: payrollError } = await supabase
        .from("payroll_entries")
        .select("gross_pay, net_pay, payroll_runs(period_start, period_end, currency, status)")
        .eq("employee_id", employee.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (payrollError) throw payrollError;
      const payrollRun = Array.isArray(payrollEntry?.payroll_runs)
        ? payrollEntry.payroll_runs[0]
        : payrollEntry?.payroll_runs;
      if (payrollEntry && payrollRun) {
        latestPayroll = {
          periodStart: payrollRun.period_start,
          periodEnd: payrollRun.period_end,
          currency: payrollRun.currency,
          status: payrollRun.status,
          grossPay: Number(payrollEntry.gross_pay || 0),
          netPay: Number(payrollEntry.net_pay || 0),
        };
      }
    }

    return res.json({
      view: "employee",
      employee: employee
        ? {
            name:
              employee.users?.name ||
              `${employee.first_name} ${employee.last_name}`.trim(),
            email: employee.users?.email || currentUser.email || null,
            position: employee.position || null,
            department: employee.departments?.name || null,
            is_active: employee.is_active !== false,
          }
        : null,
      summary: { latestPayroll, leave: leaveSummary },
    });
  } catch (error) {
    console.error("Payroll overview lookup error:", error);
    return res.status(500).json({
      message: error?.message || "Unable to load payroll overview",
    });
  }
});

router.post("/api/payroll/runs", async (req, res) => {
  try {
    const { currentUser, allowed } = await canUsePermission(req, "salaries");
    if (!currentUser)
      return res.status(401).json({ message: "Authentication required" });
    if (!allowed)
      return res.status(403).json({ message: "Salary permission required" });

    const { periodStart, periodEnd, rates, totals, entries } = req.body || {};
    if (
      !periodStart ||
      !periodEnd ||
      !Array.isArray(entries) ||
      !entries.length
    ) {
      return res
        .status(400)
        .json({
          message: "Payroll period and at least one employee are required",
        });
    }

    const { data: run, error: runError } = await supabase
      .from("payroll_runs")
      .insert({
        period_start: periodStart,
        period_end: periodEnd,
        created_by: currentUser.id,
        ssnit_employee_rate: rates?.ssnitEmployee ?? 0.055,
        tier2_employee_rate: rates?.tier2Employee ?? 0,
        ssnit_employer_rate: rates?.ssnitEmployer ?? 0.08,
        tier2_employer_rate: rates?.tier2Employer ?? 0.05,
        total_gross: totals?.gross ?? 0,
        total_paye: totals?.paye ?? 0,
        total_employee_deductions: totals?.deductions ?? 0,
        total_net: totals?.net ?? 0,
        total_employer_contributions: totals?.employerContributions ?? 0,
        total_employer_cost: totals?.employerCost ?? 0,
      })
      .select("id")
      .single();
    if (runError) throw runError;

    const rows = entries.map((entry) => ({
      payroll_run_id: run.id,
      employee_id: entry.employeeId,
      basic_pay: entry.basicPay,
      allowance: entry.allowance,
      gross_pay: entry.grossPay,
      ssnit_employee: entry.ssnitEmployee,
      tier2_employee: entry.tier2Employee,
      paye: entry.paye,
      total_employee_deductions: entry.totalEmployeeDeductions,
      net_pay: entry.netPay,
      ssnit_employer: entry.ssnitEmployer,
      tier2_employer: entry.tier2Employer,
      total_employer_contributions: entry.totalEmployerContributions,
      employer_cost: entry.employerCost,
    }));
    const { error: entriesError } = await supabase
      .from("payroll_entries")
      .insert(rows);
    if (entriesError) throw entriesError;

    const payrollLines = [
      {
        account: "5600 - Wages expense",
        debit: Number(totals?.gross || 0),
        credit: 0,
        memo: "Gross payroll",
      },
      {
        account: "5610 - Employer SSNIT expense",
        debit: rows.reduce(
          (sum, entry) => sum + Number(entry.ssnit_employer || 0),
          0,
        ),
        credit: 0,
        memo: "Employer SSNIT contribution",
      },
      {
        account: "5620 - Employer Tier 2 expense",
        debit: rows.reduce(
          (sum, entry) => sum + Number(entry.tier2_employer || 0),
          0,
        ),
        credit: 0,
        memo: "Employer Tier 2 contribution",
      },
      {
        account: "2130 - Net wages payable",
        debit: 0,
        credit: Number(totals?.net || 0),
        memo: "Net wages owed to employees",
      },
      {
        account: "2100 - PAYE payable",
        debit: 0,
        credit: Number(totals?.paye || 0),
        memo: "PAYE withheld from employees",
      },
      {
        account: "2110 - SSNIT payable",
        debit: 0,
        credit: rows.reduce(
          (sum, entry) =>
            sum +
            Number(entry.ssnit_employee || 0) +
            Number(entry.ssnit_employer || 0),
          0,
        ),
        memo: "Employee and employer SSNIT",
      },
      {
        account: "2120 - Tier 2 payable",
        debit: 0,
        credit: rows.reduce(
          (sum, entry) =>
            sum +
            Number(entry.tier2_employee || 0) +
            Number(entry.tier2_employer || 0),
          0,
        ),
        memo: "Employee and employer Tier 2",
      },
    ].filter((line) => line.debit > 0 || line.credit > 0);

    const debitTotal = payrollLines.reduce((sum, line) => sum + line.debit, 0);
    const creditTotal = payrollLines.reduce(
      (sum, line) => sum + line.credit,
      0,
    );
    if (Math.abs(debitTotal - creditTotal) > 0.005) {
      throw new Error("Payroll journal entry is not balanced");
    }

    const { data: journalEntry, error: journalError } = await supabase
      .from("journal_entries")
      .insert({
        entry_date: periodEnd,
        reference: `PAYROLL-${run.id}`,
        description: `Payroll accrual for ${periodStart} to ${periodEnd}`,
        source: "payroll",
        created_by: currentUser.id,
      })
      .select("id")
      .single();
    if (journalError) throw journalError;

    const { error: journalLinesError } = await supabase
      .from("journal_lines")
      .insert(
        payrollLines.map((line) => ({
          ...line,
          journal_entry_id: journalEntry.id,
        })),
      );
    if (journalLinesError) throw journalLinesError;

    const { error: statusError } = await supabase
      .from("payroll_runs")
      .update({ status: "processed" })
      .eq("id", run.id);
    if (statusError) throw statusError;

    return res
      .status(201)
      .json({ runId: run.id, journalEntryId: journalEntry.id });
  } catch (error) {
    console.error("Payroll run creation error:", error);
    const message =
      error?.code === "23503"
        ? "Payroll employee records are not linked correctly. Apply the payroll employee ID migration in Supabase."
        : error?.message || "Unable to save payroll run";
    return res.status(500).json({ message });
  }
});

router.post("/api/employees", async (req, res) => {
  try {
    const { currentUser, allowed } = await canUsePermission(
      req,
      "employee_management",
    );
    if (!currentUser)
      return res.status(401).json({ message: "Authentication required" });
    if (!allowed)
      return res
        .status(403)
        .json({ message: "Employee management create permission required" });

    const firstName = String(req.body?.firstName || "").trim();
    const lastName = String(req.body?.lastName || "").trim();
    const dateOfBirth = String(req.body?.dateOfBirth || "").trim();
    const sex = String(req.body?.sex || "")
      .trim()
      .toLowerCase();
    const email = normalizeEmail(req.body?.email);
    const password = String(req.body?.password || "");
    const role = "user";
    const accountType = String(req.body?.accountType || "software_user")
      .trim()
      .toLowerCase();
    const departmentId = Number(req.body?.departmentId);
    const basicPay = Number(req.body?.basicPay);
    const allowance = Number(req.body?.allowance || 0);

    if (
      !firstName ||
      !lastName ||
      !dateOfBirth ||
      !sex ||
      !Number.isInteger(departmentId) ||
      !Number.isFinite(basicPay) ||
      !Number.isFinite(allowance)
    ) {
      return res
        .status(400)
        .json({
          message:
            "First name, last name, date of birth, sex, department, and basic pay are required",
        });
    }
    if (basicPay < 0 || allowance < 0)
      return res
        .status(400)
        .json({ message: "Basic pay and allowance cannot be negative" });
    if (!["female", "male"].includes(sex))
      return res
        .status(400)
        .json({ message: "Invalid sex. Use female or male." });
    if (!["software_user", "payroll_only"].includes(accountType))
      return res.status(400).json({ message: "Invalid employee account type" });
    if (accountType === "software_user" && (!email || !password))
      return res
        .status(400)
        .json({
          message: "Email and password are required for a software user",
        });

    const { data: department, error: departmentError } = await supabase
      .from("departments")
      .select("id")
      .eq("id", departmentId)
      .maybeSingle();
    if (departmentError) throw departmentError;
    if (!department)
      return res
        .status(400)
        .json({ message: "Selected department does not exist" });

    let user = null;
    if (accountType === "software_user") {
      const { data: existingUser, error: lookupError } = await supabase
        .from("users")
        .select("id")
        .ilike("email", email)
        .limit(1);
      if (lookupError) throw lookupError;
      if (existingUser?.length)
        return res
          .status(409)
          .json({ message: "An account with this email already exists" });

      const result = await createUser({
        ...req.body,
        firstName,
        lastName,
        dateOfBirth,
        sex,
        email,
        password,
        role,
        basicPay,
      });
      if (!result.success) throw result.error;
      user = result.data?.[0];
      if (!user) throw new Error("Employee account was not created");
      const { error: membershipError } = await supabase
        .from("company_memberships")
        .insert({
          company_id: currentUser.companyId,
          user_id: user.id,
          role: "employee",
        });
      if (membershipError) throw membershipError;
    }

    const { data: employee, error: employeeError } = await supabase
      .from("employees")
      .insert({
        user_id: user?.id || null,
        first_name: firstName,
        last_name: lastName,
        date_of_birth: dateOfBirth,
        sex,
        qualification: req.body?.qualification?.trim() || null,
        tin_no: req.body?.tinNo?.trim() || null,
        ssni_no: req.body?.ssniNo?.trim() || null,
        position: req.body?.position?.trim() || null,
        department_id: departmentId,
        basic_pay: basicPay,
        allowance,
        bank_name: req.body?.bankName?.trim() || null,
        account_name: req.body?.accountName?.trim() || null,
        profile_image: req.body?.profileImage || null,
        is_active: req.body?.isActive !== false,
      })
      .select()
      .single();
    if (employeeError) throw employeeError;
    if (user?.id) {
      const { error: permissionError } = await supabase
        .from("employee_permissions")
        .upsert({ user_id: user.id, dashboard: true })
        .select("user_id")
        .single();
      if (permissionError) throw permissionError;
    }

    return res
      .status(201)
      .json({
        employee: {
          ...employee,
          email: user?.email || null,
          role: user?.role || null,
          name: user?.name || `${firstName} ${lastName}`.trim(),
          account_type: accountType,
        },
      });
  } catch (error) {
    console.error("Employee creation error:", error);
    const message =
      error?.code === "22P02"
        ? "The employee account could not be created because the users table role is invalid."
        : error?.code === "23503"
          ? "The selected department is not available. Refresh departments and try again."
          : error?.message || "Unable to add employee";
    return res.status(500).json({ message });
  }
});

router.get("/api/payroll/liabilities", async (req, res) => {
  try {
    const { currentUser, allowed } = await canUsePermission(req, "payroll_liabilities");
    if (!currentUser)
      return res.status(401).json({ message: "Authentication required" });
    if (!allowed)
      return res.status(403).json({ message: "Salary permission required" });

    const { data: runs, error: runsError } = await supabase
      .from("payroll_runs")
      .select(
        "id, period_start, period_end, status, currency, total_gross, total_paye, total_employee_deductions, total_net, total_employer_contributions, total_employer_cost, created_at, payroll_entries(ssnit_employee, tier2_employee, ssnit_employer, tier2_employer)",
      )
      .order("period_start", { ascending: false });
    if (runsError) throw runsError;

    const liabilities = (runs || []).map((run) => {
      const entries = run.payroll_entries || [];
      const total = (field) =>
        entries.reduce((sum, entry) => sum + Number(entry[field] || 0), 0);
      const ssnitEmployee = total("ssnit_employee");
      const tier2Employee = total("tier2_employee");
      const ssnitEmployer = total("ssnit_employer");
      const tier2Employer = total("tier2_employer");

      return {
        id: run.id,
        period_start: run.period_start,
        period_end: run.period_end,
        status: run.status,
        currency: run.currency,
        gross_pay: Number(run.total_gross || 0),
        paye: Number(run.total_paye || 0),
        net_pay: Number(run.total_net || 0),
        ssnit_employee: ssnitEmployee,
        tier2_employee: tier2Employee,
        employee_deductions: Number(run.total_employee_deductions || 0),
        ssnit_employer: ssnitEmployer,
        tier2_employer: tier2Employer,
        employer_contributions: Number(run.total_employer_contributions || 0),
        employer_cost: Number(run.total_employer_cost || 0),
        total_payroll_liabilities:
          Number(run.total_net || 0) +
          Number(run.total_employee_deductions || 0) +
          Number(run.total_employer_contributions || 0),
        created_at: run.created_at,
      };
    });

    return res.json({ liabilities });
  } catch (error) {
    console.error("Payroll liabilities lookup error:", error);
    return res
      .status(500)
      .json({
        message: error?.message || "Unable to load payroll liabilities",
      });
  }
});

router.get("/api/payroll/register", async (req, res) => {
  try {
    const { currentUser, allowed } = await canUsePermission(req, [
      "salaries",
      "employee_payroll",
    ]);
    if (!currentUser)
      return res.status(401).json({ message: "Authentication required" });
    if (!allowed)
      return res.status(403).json({ message: "Salary permission required" });

    const period = String(req.query.month || "");
    const monthMatch = period.match(/^(\d{4})-(\d{2})$/);
    if (!monthMatch || Number(monthMatch[2]) < 1 || Number(monthMatch[2]) > 12) {
      return res.status(400).json({ message: "A valid payroll month is required" });
    }

    const year = Number(monthMatch[1]);
    const month = Number(monthMatch[2]);
    const periodStart = `${period}-01`;
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const periodEnd = `${period}-${String(lastDay).padStart(2, "0")}`;
    const { data: runs, error } = await supabase
      .from("payroll_runs")
      .select(
        "id, period_start, period_end, status, currency, created_at, payroll_entries(employee_id, gross_pay, ssnit_employee, paye, net_pay, employees!inner(first_name, last_name, is_active, users(name, email)))",
      )
      .in("status", ["processed", "paid"])
      .gte("period_start", periodStart)
      .lte("period_start", periodEnd)
      .order("created_at", { ascending: false });
    if (error) throw error;

    const payrollRuns = (runs || []).map((run) => ({
      id: run.id,
      period_start: run.period_start,
      period_end: run.period_end,
      status: run.status,
      currency: run.currency,
      created_at: run.created_at,
      entries: (run.payroll_entries || [])
        .filter((entry) => entry.employees?.is_active === true)
        .map((entry) => ({
          employeeId: entry.employee_id,
          name:
            entry.employees.users?.name ||
            `${entry.employees.first_name} ${entry.employees.last_name}`.trim(),
          email: entry.employees.users?.email || null,
          grossPay: Number(entry.gross_pay || 0),
          ssnitDeduction: Number(entry.ssnit_employee || 0),
          paye: Number(entry.paye || 0),
          netPay: Number(entry.net_pay || 0),
        }))
        .sort((left, right) => left.name.localeCompare(right.name)),
    }));

    return res.json({ runs: payrollRuns });
  } catch (error) {
    console.error("Payroll register lookup error:", error);
    return res
      .status(500)
      .json({ message: error?.message || "Unable to load payroll register" });
  }
});

const canUseAccounting = async (
  req,
  permission = "write_cheque",
  action = actionForMethod(req.method),
) => {
  return canUsePermission(req, permission, action);
};

const canUseLeaveManagement = async (req) => {
  return canUsePermission(req, "leave_management");
};

const isValidDateOnly = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
};

const leaveApplicationSelect =
  "id, user_id, leave_type, start_date, end_date, reason, status, admin_note, reviewed_at, created_at, updated_at, applicant:users!leave_applications_user_id_fkey(name, email), reviewer:users!leave_applications_reviewed_by_fkey(name)";

const getAccountingActorName = async (user) => {
  const { data, error } = await supabase
    .from("users")
    .select("name, email")
    .eq("id", user.id)
    .maybeSingle();
  if (error) throw error;
  return data?.name || data?.email || user.email || "Unknown user";
};

const getJournalMutationErrorStatus = (error) => {
  if (error?.code === "P0001" && /not found/i.test(error.message || "")) {
    return 404;
  }
  if (error?.code === "P0001") return 409;
  if (["22P02", "23503", "23514"].includes(error?.code)) return 400;
  return 500;
};

const permissionForJournalSource = (source) =>
  ({
    manual: "journal_entries",
    cheque: "write_cheque",
    cash: "write_cheque",
    bank_transfer: "write_cheque",
    receipt: "customer_receipts",
    supplier_payment: "supplier_payments",
    supplier_bill: "supplier_bills",
    supplier_credit: "supplier_bills",
    invoice: "customer_invoices",
    payroll: "payroll_liabilities",
  })[source] || "journal_entries";

router.get("/api/inventory", async (req, res) => {
  try {
    const { allowed } = await canUseAccounting(req, "ledger_accounts");
    if (!allowed)
      return res.status(403).json({ message: "Inventory permission required" });
    const [itemsResult, movementsResult] = await Promise.all([
      supabase
        .from("inventory_items")
        .select(
          "id, sku, name, unit, quantity_on_hand, average_cost, inventory_value, is_active, created_at",
        )
        .eq("is_active", true)
        .order("sku"),
      supabase
        .from("inventory_movements")
        .select(
          "id, item_id, movement_type, quantity, quantity_change, unit_cost, value_change, notes, created_at",
        )
        .order("created_at", { ascending: false })
        .limit(100),
    ]);
    if (itemsResult.error) throw itemsResult.error;
    if (movementsResult.error) throw movementsResult.error;
    const items = itemsResult.data || [];
    return res.json({
      items,
      movements: movementsResult.data || [],
      totals: {
        quantity: Number(
          items
            .reduce(
              (total, item) => total + Number(item.quantity_on_hand || 0),
              0,
            )
            .toFixed(3),
        ),
        value: Number(
          items
            .reduce(
              (total, item) => total + Number(item.inventory_value || 0),
              0,
            )
            .toFixed(2),
        ),
      },
    });
  } catch (error) {
    console.error("Inventory lookup error:", error);
    return res.status(500).json({
      message: error?.message || "Unable to load inventory",
    });
  }
});

router.post("/api/inventory", async (req, res) => {
  const resource = String(req.query?.resource || "");
  try {
    const { currentUser, allowed } = await canUseAccounting(
      req,
      "ledger_accounts",
      "create",
    );
    if (!allowed)
      return res.status(403).json({ message: "Inventory permission required" });

    if (resource === "items") {
      const sku = String(req.body?.sku || "").trim();
      const name = String(req.body?.name || "").trim();
      const unit = String(req.body?.unit || "").trim();
      if (!sku || sku.length > 50 || !name || name.length > 200 || !unit || unit.length > 30) {
        return res.status(400).json({
          message: "Enter a stock code, item name, and unit within the allowed lengths",
        });
      }
      const { data, error } = await supabase
        .from("inventory_items")
        .insert({ sku, name, unit, created_by: currentUser.id })
        .select(
          "id, sku, name, unit, quantity_on_hand, average_cost, inventory_value, is_active, created_at",
        )
        .single();
      if (error) {
        if (error.code === "23505")
          return res.status(409).json({
            message: "A stock item with that code already exists",
          });
        throw error;
      }
      return res.status(201).json({ item: data });
    }

    if (resource !== "movements") {
      return res.status(400).json({ message: "Select an inventory action" });
    }
    const itemId = Number(req.body?.itemId);
    const movementType = String(req.body?.movementType || "").trim();
    const quantity = Number(req.body?.quantity);
    const unitCost =
      req.body?.unitCost === "" || req.body?.unitCost == null
        ? null
        : Number(req.body.unitCost);
    const notes = String(req.body?.notes || "").trim();
    if (
      !Number.isSafeInteger(itemId) ||
      itemId < 1 ||
      !["receipt", "issue", "adjustment_in", "adjustment_out"].includes(
        movementType,
      ) ||
      !Number.isFinite(quantity) ||
      quantity <= 0 ||
      Math.round(quantity * 1000) !== quantity * 1000 ||
      notes.length > 500
    ) {
      return res.status(400).json({ message: "Enter valid stock movement details" });
    }
    const needsUnitCost = ["receipt", "adjustment_in"].includes(movementType);
    if (
      needsUnitCost &&
      (!Number.isFinite(unitCost) ||
        unitCost < 0 ||
        Math.round(unitCost * 10000) !== unitCost * 10000)
    ) {
      return res.status(400).json({
        message: "Enter a unit cost with at most four decimal places",
      });
    }
    const { data, error } = await supabase.rpc("record_inventory_movement", {
      p_item_id: itemId,
      p_movement_type: movementType,
      p_quantity: quantity,
      p_unit_cost: needsUnitCost ? unitCost : null,
      p_notes: notes || null,
      p_created_by: currentUser.id,
    });
    if (error) {
      if (error.code === "P0001")
        return res.status(409).json({ message: error.message });
      if (["22023", "22P02", "22003"].includes(error.code))
        return res.status(400).json({ message: error.message });
      throw error;
    }
    return res.status(201).json(data);
  } catch (error) {
    console.error("Inventory update error:", error);
    return res.status(500).json({
      message: error?.message || "Unable to update inventory",
    });
  }
});

router.get("/api/ledger/accounts", async (req, res) => {
  try {
    if (req.query?.resource === "groups") {
      const { allowed } = await canUseAccounting(req, [
        "ledger_accounts",
        "group_accounts",
      ]);
      if (!allowed)
        return res.status(403).json({ message: "Group ledger permission required" });
      const { data, error } = await supabase
        .from("ledger_groups")
        .select("name, account_type, asset_category, created_at")
        .order("name");
      if (error) throw error;
      return res.json({ groups: mergeAssetGroups(data) });
    }

    const { allowed } = await canUseAccounting(req, [
      "ledger_accounts",
      "cash_bank_accounts",
      "make_deposit",
      "bank_reconciliation",
      "write_cheque",
      "journal_entries",
      "supplier_bills",
      "customer_invoices",
    ]);
    if (!allowed)
      return res.status(403).json({ message: "Ledger permission required" });
    const { data, error } = await supabase
      .from("ledger_accounts")
      .select("id, code, name, account_type, group_ledger")
      .eq("is_active", true)
      .order("name");
    if (error) throw error;
    const { data: groupLedgerAccounts, error: groupsError } = await supabase
      .from("ledger_groups")
      .select("name, account_type, asset_category")
      .order("name");
    if (groupsError) throw groupsError;
    const groupLedgers = mergeAssetGroups(groupLedgerAccounts);
    const { data: lines, error: linesError } = await supabase
      .from("journal_lines")
      .select("account, debit, credit, journal_entries!inner(status)")
      .eq("journal_entries.status", "posted");
    if (linesError) throw linesError;
    const [
      fixedAssets,
      inventoryItemsResult,
      cashBankAccountsResult,
    ] = await Promise.all([
      getFixedAssetRegisterAssets(),
      supabase.from("inventory_items").select("inventory_value"),
      supabase
        .from("cash_bank_accounts")
        .select("ledger_account_id, account_type")
        .eq("is_active", true),
    ]);
    if (inventoryItemsResult.error) throw inventoryItemsResult.error;
    if (cashBankAccountsResult.error) throw cashBankAccountsResult.error;
    const fixedAssetRegisterBalance = calculateAssetRegisterBalance(
      fixedAssets,
      new Date().toISOString().slice(0, 10),
    );
    const stockRegisterBalance = Number(
      (inventoryItemsResult.data || [])
        .reduce((total, item) => total + Number(item.inventory_value || 0), 0)
        .toFixed(2),
    );
    const cashBankGroupByLedgerId = new Map(
      (cashBankAccountsResult.data || []).map((account) => [
        String(account.ledger_account_id),
        account.account_type === "bank" ? "Bank" : "Cash",
      ]),
    );
    const balances = (lines || []).reduce((summary, line) => {
      summary[line.account] =
        (summary[line.account] || 0) +
        Number(line.debit || 0) -
        Number(line.credit || 0);
      return summary;
    }, {});
    const groupLedgersWithFixedAssets = [
      ...groupLedgers.filter(
        (group) =>
          group.name.toLowerCase() !== fixedAssetsLedgerGroup.name.toLowerCase(),
      ),
      fixedAssetsLedgerGroup,
    ].sort((left, right) => left.name.localeCompare(right.name));
    return res.json({
      accounts: (data || []).map((account) => ({
        ...account,
        group_ledger:
          cashBankGroupByLedgerId.get(String(account.id)) ||
          (account.group_ledger?.toLowerCase() === "account receivable"
            ? "Accounts Receivable"
            : account.group_ledger),
        balance: balances[`${account.code} - ${account.name}`] || 0,
      })),
      fixedAssetRegister: {
        ...fixedAssetRegisterAccount,
        balance: fixedAssetRegisterBalance,
      },
      stockRegister: {
        ...stockRegisterAccount,
        balance: stockRegisterBalance,
      },
      groupLedgers: groupLedgersWithFixedAssets,
    });
  } catch (error) {
    console.error("Ledger accounts lookup error:", error);
    return res
      .status(500)
      .json({ message: error?.message || "Unable to load ledger accounts" });
  }
});

const updatePayableControlAccount = async (req, res) => {
  try {
    const { allowed } = await canUseAccounting(req, "ledger_accounts", "update");
    if (!allowed)
      return res.status(403).json({ message: "Ledger permission required" });

    const accountId = String(req.body?.accountId || "");
    const code = String(req.body?.code || "").trim();
    const name = String(req.body?.name || "").trim();
    if (!/^\d+$/.test(accountId))
      return res.status(400).json({ message: "Select a valid ledger account" });
    if (!code || code.length > 30)
      return res.status(400).json({ message: "Enter an account code up to 30 characters" });
    if (!name || name.length > 150)
      return res.status(400).json({ message: "Enter an account name up to 150 characters" });

    const { data: account, error } = await supabase.rpc(
      "update_payable_control_account",
      {
        p_account_id: accountId,
        p_code: code,
        p_name: name,
      },
    );
    if (error) {
      if (error.code === "23505")
        return res.status(409).json({ message: "An account with that code already exists" });
      if (error.code === "P0001")
        return res.status(400).json({ message: error.message });
      throw error;
    }
    return res.json({ account });
  } catch (error) {
    console.error("Accounts Payable account update error:", error);
    return res.status(500).json({
      message: error?.message || "Unable to update Accounts Payable account",
    });
  }
};

router.post("/api/ledger/accounts", async (req, res) => {
  try {
    if (req.query?.resource === "groups") {
      const { allowed } = await canUseAccounting(req, [
        "group_accounts",
        "ledger_accounts",
      ], "create");
      if (!allowed)
        return res.status(403).json({ message: "Group ledger permission required" });
      const name = String(req.body?.name || "").trim();
      const accountType = String(req.body?.accountType || "")
        .trim()
        .toLowerCase();
      const requestedAssetCategory = String(req.body?.assetCategory || "")
        .trim()
        .toLowerCase();
      if (!name || name.length > 100)
        return res.status(400).json({
          message: "Enter a group ledger name up to 100 characters",
        });
      if (systemAssetGroups.some((group) => group.name.toLowerCase() === name.toLowerCase())) {
        return res.status(409).json({
          message: "That asset group is built in and cannot be created again",
        });
      }
      if (!["asset", "liability", "equity", "income", "expense"].includes(accountType))
        return res.status(400).json({ message: "Select a valid account type" });
      if (
        accountType === "asset" &&
        requestedAssetCategory &&
        requestedAssetCategory !== "current"
      ) {
        return res.status(400).json({
          message: "Custom asset groups must be classified as current assets",
        });
      }

      const { data, error } = await supabase
        .from("ledger_groups")
        .insert({
          name,
          account_type: accountType,
          asset_category: accountType === "asset" ? "current" : null,
        })
        .select("name, account_type, asset_category, created_at")
        .single();
      if (error) {
        if (error.code === "23505")
          return res.status(409).json({
            message: "A group ledger with that name already exists",
          });
        throw error;
      }
      return res.status(201).json({ group: data });
    }

    if (req.body?.accountId) return updatePayableControlAccount(req, res);

    const { currentUser, allowed } = await canUseAccounting(
      req,
      "ledger_accounts",
      "create",
    );
    if (!allowed)
      return res.status(403).json({ message: "Ledger permission required" });
    const code = String(req.body?.code || "").trim();
    const name = String(req.body?.name || "").trim();
    const groupLedger = String(req.body?.groupLedger || "").trim();
    if (!code || !name || !groupLedger) {
      return res
        .status(400)
        .json({ message: "Code, name, and a group ledger are required" });
    }
    if (
      [fixedAssetRegisterAccount.code, stockRegisterAccount.code].includes(
        code.toUpperCase(),
      )
    ) {
      return res.status(409).json({
        message: "That account code is reserved for a system register",
      });
    }
    const builtInGroup = systemAssetGroups.find(
      (group) => group.name.toLowerCase() === groupLedger.toLowerCase(),
    );
    if (groupLedger.toLowerCase() === "stock") {
      return res.status(400).json({
        message: "Stock accounts are managed in Inventory",
      });
    }
    if (builtInGroup?.asset_category === "fixed") {
      return res.status(400).json({
        message: "Use the shared Fixed Assets control ledger for fixed asset purchases",
      });
    }
    let groupAccount = builtInGroup;
    if (!groupAccount) {
      const { data, error } = await supabase
        .from("ledger_groups")
        .select("account_type, asset_category")
        .eq("name", groupLedger)
        .maybeSingle();
      if (error) throw error;
      groupAccount = data;
    } else {
      groupAccount = { account_type: "asset" };
    }
    if (!groupAccount) {
      return res
        .status(400)
        .json({ message: "Select a valid Group Ledger option" });
    }
    const { data: account, error } = await supabase
      .from("ledger_accounts")
      .insert({
        code,
        name,
        account_type: groupAccount.account_type,
        group_ledger: groupLedger,
      })
      .select("id, code, name, account_type, group_ledger, is_active")
      .single();
    if (error) {
      if (error.code === "23505")
        return res
          .status(409)
          .json({ message: "An account with that code already exists" });
      throw error;
    }
    return res
      .status(201)
      .json({
        account: { ...account, balance: 0, created_by: currentUser.id },
      });
  } catch (error) {
    console.error("Ledger account creation error:", error);
    return res
      .status(500)
      .json({ message: error?.message || "Unable to create ledger account" });
  }
});

router.post("/api/cash-bank-accounts", async (req, res) => {
  try {
    const { allowed } = await canUseAccounting(req, "cash_bank_accounts", "create");
    if (!allowed)
      return res.status(403).json({ message: "Ledger permission required" });

    const accountName = String(req.body?.accountName || "").trim();
    const accountNumber = String(req.body?.accountNumber || "").trim();
    const currency = String(req.body?.currency || "").trim().toUpperCase();
    const bankName = String(req.body?.bankName || "").trim();
    const bankBranch = String(req.body?.bankBranch || "").trim();
    const accountType = String(req.body?.accountType || "").trim().toLowerCase();
    if (
      !accountName ||
      accountName.length > 150 ||
      !/^[A-Z]{3}$/.test(currency) ||
      !["cash", "bank"].includes(accountType)
    ) {
      return res.status(400).json({
        message: "Enter an account name, a three-letter currency, and a valid account type",
      });
    }
    if (accountType === "bank" && (!accountNumber || !bankName || !bankBranch)) {
      return res.status(400).json({
        message: "Bank accounts require an account number, bank name, and branch",
      });
    }
    if (
      accountNumber.length > 100 ||
      bankName.length > 150 ||
      bankBranch.length > 150
    ) {
      return res.status(400).json({ message: "One or more account details are too long" });
    }

    const { data, error } = await supabase.rpc("create_cash_bank_account", {
      p_account_name: accountName,
      p_account_number: accountNumber || null,
      p_currency: currency,
      p_bank_name: bankName || null,
      p_bank_branch: bankBranch || null,
      p_account_type: accountType,
    });
    if (error) {
      if (error.code === "23505") {
        return res.status(409).json({
          message: "A cash or bank account with that name already exists",
        });
      }
      if (error.code === "22023") {
        return res.status(400).json({ message: error.message });
      }
      throw error;
    }
    if (!data?.account || !data?.cashBankAccount) {
      throw new Error("Cash and bank account creation returned an incomplete result");
    }
    return res.status(201).json({
      account: {
        ...data.account,
        balance: 0,
      },
      cashBankAccount: data.cashBankAccount,
    });
  } catch (error) {
    console.error("Cash and bank account creation error:", error);
    return res.status(500).json({
      message: error?.message || "Unable to create cash or bank account",
    });
  }
});

router.get("/api/cash-bank-accounts", async (req, res) => {
  try {
    const { allowed } = await canUseAccounting(req, [
      "cash_bank_accounts",
      "bank_reconciliation",
      "make_deposit",
      "write_cheque",
      "supplier_payments",
      "customer_receipts",
    ]);
    if (!allowed)
      return res.status(403).json({ message: "Ledger permission required" });
    const { data: accounts, error } = await supabase
      .from("cash_bank_accounts")
      .select(
        "id, account_name, account_number, bank_name, bank_branch, account_type, currency, ledger_account_id, ledger_accounts(id, code, name, account_type)",
      )
      .eq("is_active", true)
      .order("account_name");
    if (error) throw error;
    const { data: lines, error: linesError } = await supabase
      .from("journal_lines")
      .select("account, debit, credit, journal_entries!inner(status)")
      .eq("journal_entries.status", "posted");
    if (linesError) throw linesError;
    const balances = (lines || []).reduce((summary, line) => {
      summary[line.account] =
        (summary[line.account] || 0) +
        Number(line.debit || 0) -
        Number(line.credit || 0);
      return summary;
    }, {});
    return res.json({
      accounts: (accounts || []).map((account) => ({
        ...account,
        balance:
          balances[
            `${account.ledger_accounts.code} - ${account.ledger_accounts.name}`
          ] || 0,
      })),
    });
  } catch (error) {
    console.error("Cash and bank accounts lookup error:", error);
    return res
      .status(500)
      .json({
        message: error?.message || "Unable to load cash and bank accounts",
      });
  }
});

router.get("/api/bank-reconciliations", async (req, res) => {
  try {
    const { allowed } = await canUseAccounting(req, "bank_reconciliation");
    if (!allowed)
      return res.status(403).json({ message: "Banking permission required" });

    const accountId = Number(req.query?.accountId);
    const startDate = String(req.query?.startDate || "");
    const endDate = String(req.query?.endDate || "");
    if (
      !Number.isSafeInteger(accountId) ||
      accountId < 1 ||
      !isValidDateOnly(startDate) ||
      !isValidDateOnly(endDate) ||
      startDate > endDate
    ) {
      return res.status(400).json({
        message: "A cash or bank account and valid statement date range are required",
      });
    }

    const { data: cashAccount, error: accountError } = await supabase
      .from("cash_bank_accounts")
      .select(
        "id, account_name, bank_name, account_number, account_type, currency, ledger_accounts(code, name)",
      )
      .eq("id", accountId)
      .eq("is_active", true)
      .in("account_type", ["bank", "cash"])
      .maybeSingle();
    if (accountError) throw accountError;
    if (!cashAccount)
      return res.status(404).json({ message: "Active bank account not found" });

    const ledgerAccount = Array.isArray(cashAccount.ledger_accounts)
      ? cashAccount.ledger_accounts[0]
      : cashAccount.ledger_accounts;
    if (!ledgerAccount?.code || !ledgerAccount?.name) {
      throw new Error("The selected bank account is not linked to a ledger account");
    }
    const ledgerName = `${ledgerAccount.code} - ${ledgerAccount.name}`;

    const [entriesResult, historyResult, clearedResult] = await Promise.all([
      supabase
        .from("journal_entries")
        .select(
          "id, entry_date, reference, description, journal_lines!inner(id, account, debit, credit, memo)",
        )
        .eq("status", "posted")
        .eq("journal_lines.account", ledgerName)
        .gte("entry_date", startDate)
        .lte("entry_date", endDate)
        .order("entry_date", { ascending: true })
        .order("id", { ascending: true }),
      supabase
        .from("bank_reconciliations")
        .select(
          "id, statement_start_date, statement_end_date, opening_balance, statement_ending_balance, cleared_amount, difference, created_at, bank_reconciliation_lines(journal_line_id)",
        )
        .eq("cash_bank_account_id", accountId)
        .order("statement_end_date", { ascending: false }),
      supabase
        .from("bank_reconciliation_lines")
        .select("journal_line_id"),
    ]);
    if (entriesResult.error) throw entriesResult.error;
    if (historyResult.error) throw historyResult.error;
    if (clearedResult.error) throw clearedResult.error;

    const alreadyReconciled = new Set(
      (clearedResult.data || []).map((line) => Number(line.journal_line_id)),
    );
    const transactions = (entriesResult.data || []).flatMap((entry) =>
      (entry.journal_lines || [])
        .filter((line) => !alreadyReconciled.has(Number(line.id)))
        .map((line) => ({
          id: line.id,
          entryId: entry.id,
          date: entry.entry_date,
          reference: entry.reference,
          description: entry.description || line.memo || "",
          amount: Number(line.debit || 0) - Number(line.credit || 0),
        })),
    );

    return res.json({
      transactions,
      reconciliations: historyResult.data || [],
    });
  } catch (error) {
    console.error("Bank reconciliation lookup error:", error);
    return res.status(500).json({
      message: error?.message || "Unable to load bank reconciliation data",
    });
  }
});

router.post("/api/bank-reconciliations", async (req, res) => {
  try {
    const { currentUser, allowed } = await canUseAccounting(
      req,
      "bank_reconciliation",
      "create",
    );
    if (!allowed)
      return res.status(403).json({ message: "Banking permission required" });

    const accountId = Number(req.body?.accountId);
    const startDate = String(req.body?.startDate || "");
    const endDate = String(req.body?.endDate || "");
    const openingBalanceValue = req.body?.openingBalance;
    const endingBalanceValue = req.body?.endingBalance;
    const openingBalance = Number(openingBalanceValue);
    const endingBalance = Number(endingBalanceValue);
    const clearedLineIds = req.body?.clearedLineIds;
    if (
      !Number.isSafeInteger(accountId) ||
      accountId < 1 ||
      !isValidDateOnly(startDate) ||
      !isValidDateOnly(endDate) ||
      startDate > endDate ||
      openingBalanceValue === "" ||
      openingBalanceValue === null ||
      openingBalanceValue === undefined ||
      endingBalanceValue === "" ||
      endingBalanceValue === null ||
      endingBalanceValue === undefined ||
      !Number.isFinite(openingBalance) ||
      !Number.isFinite(endingBalance) ||
      Math.abs(openingBalance * 100 - Math.round(openingBalance * 100)) > 1e-7 ||
      Math.abs(endingBalance * 100 - Math.round(endingBalance * 100)) > 1e-7 ||
      !Array.isArray(clearedLineIds) ||
      clearedLineIds.some((id) => !Number.isSafeInteger(Number(id)) || Number(id) < 1)
    ) {
      return res.status(400).json({ message: "Invalid reconciliation details" });
    }

    const { data: reconciliationId, error } = await supabase.rpc(
      "complete_bank_reconciliation",
      {
        p_cash_bank_account_id: accountId,
        p_statement_start_date: startDate,
        p_statement_end_date: endDate,
        p_opening_balance: openingBalance,
        p_statement_ending_balance: endingBalance,
        p_cleared_journal_line_ids: clearedLineIds.map(Number),
        p_created_by: currentUser.id,
      },
    );
    if (error) {
      if (error.code === "23505")
        return res.status(409).json({
          message: "The statement period already exists or a selected transaction was reconciled",
        });
      if (error.code === "22023")
        return res.status(400).json({ message: error.message });
      throw error;
    }

    return res.status(201).json({ reconciliationId });
  } catch (error) {
    console.error("Bank reconciliation save error:", error);
    return res.status(500).json({
      message: error?.message || "Unable to complete bank reconciliation",
    });
  }
});

const supplierSelect =
  "id, name, company_name, first_name, middle_name, last_name, salutation, job_title, email, main_email, cc_email, phone, main_phone, work_phone, mobile_phone, fax, website, other_email, address, billed_from, shipped_from, currency, account_number, credit_limit, payment_terms, print_name_on_cheque, billing_rate_level, bank_account_name, bank_sort_code, bank_account_number, vat_registration_number, supplier_vat(vat_registration_number), expense_account_1_id, expense_account_2_id, expense_account_3_id, supplier_type, custom_fields, is_active, created_at";
const formatSupplier = (supplier) => {
  const { supplier_vat: supplierVat, ...supplierDetails } = supplier;
  return {
    ...supplierDetails,
    vat_registration_number:
      supplierVat?.vat_registration_number ??
      supplierDetails.vat_registration_number,
  };
};
const supplierColumnByField = {
  companyName: "company_name",
  firstName: "first_name",
  middleName: "middle_name",
  lastName: "last_name",
  salutation: "salutation",
  jobTitle: "job_title",
  mainPhone: "main_phone",
  workPhone: "work_phone",
  mobilePhone: "mobile_phone",
  fax: "fax",
  mainEmail: "main_email",
  ccEmail: "cc_email",
  website: "website",
  otherEmail: "other_email",
  billedFrom: "billed_from",
  shippedFrom: "shipped_from",
  currency: "currency",
  accountNumber: "account_number",
  creditLimit: "credit_limit",
  paymentTerms: "payment_terms",
  printNameOnCheque: "print_name_on_cheque",
  billingRateLevel: "billing_rate_level",
  bankAccountName: "bank_account_name",
  bankSortCode: "bank_sort_code",
  bankAccountNumber: "bank_account_number",
  vatRegistrationNumber: "vat_registration_number",
  expenseAccount1Id: "expense_account_1_id",
  expenseAccount2Id: "expense_account_2_id",
  expenseAccount3Id: "expense_account_3_id",
  supplierType: "supplier_type",
  customFields: "custom_fields",
};
const supplierTextFields = new Set(
  Object.keys(supplierColumnByField).filter(
    (field) =>
      ![
        "creditLimit",
        "expenseAccount1Id",
        "expenseAccount2Id",
        "expenseAccount3Id",
        "customFields",
      ].includes(field),
  ),
);

const buildSupplierPayload = (body) => {
  const payload = {};
  const rawName = body.supplierName ?? body.name ?? body.companyName;
  if (rawName !== undefined) payload.name = String(rawName).trim();

  for (const [field, column] of Object.entries(supplierColumnByField)) {
    if (!Object.prototype.hasOwnProperty.call(body, field)) continue;
    if (supplierTextFields.has(field)) {
      const value = String(body[field] ?? "").trim();
      payload[column] = value || null;
    } else if (field === "creditLimit") {
      const value = String(body[field] ?? "").trim();
      if (!value) {
        payload[column] = null;
      } else {
        const amount = Number(value);
        if (!Number.isFinite(amount) || amount < 0)
          throw new Error("Credit limit must be a non-negative amount");
        payload[column] = amount;
      }
    } else if (field.startsWith("expenseAccount")) {
      const value = String(body[field] ?? "").trim();
      if (!value) {
        payload[column] = null;
      } else if (!/^\d+$/.test(value)) {
        throw new Error("Expense account selections must be valid account IDs");
      } else {
        payload[column] = value;
      }
    } else if (field === "customFields") {
      if (
        !body[field] ||
        typeof body[field] !== "object" ||
        Array.isArray(body[field])
      ) {
        throw new Error("Custom fields must be an object");
      }
      const customFields = Object.entries(body[field]).map(([key, value]) => [
        String(key).trim(),
        String(value ?? "").trim(),
      ]);
      if (customFields.some(([key]) => !key))
        throw new Error("Custom field names cannot be blank");
      payload[column] = Object.fromEntries(customFields);
    }
  }

  if (
    Object.prototype.hasOwnProperty.call(body, "name") ||
    Object.prototype.hasOwnProperty.call(body, "companyName")
  ) {
    payload.company_name =
      String(body.companyName ?? body.name ?? "").trim() || null;
  }
  if (
    Object.prototype.hasOwnProperty.call(body, "email") ||
    Object.prototype.hasOwnProperty.call(body, "mainEmail")
  ) {
    const email = normalizeEmail(body.mainEmail ?? body.email) || null;
    payload.main_email = email;
    payload.email = email;
  }
  if (
    Object.prototype.hasOwnProperty.call(body, "phone") ||
    Object.prototype.hasOwnProperty.call(body, "mainPhone")
  ) {
    const phone = String(body.mainPhone ?? body.phone ?? "").trim() || null;
    payload.main_phone = phone;
    payload.phone = phone;
  }
  if (
    Object.prototype.hasOwnProperty.call(body, "address") ||
    Object.prototype.hasOwnProperty.call(body, "billedFrom")
  ) {
    const address =
      String(body.billedFrom ?? body.address ?? "").trim() || null;
    payload.billed_from = address;
    payload.address = address;
  }
  if (Object.prototype.hasOwnProperty.call(body, "isActive")) {
    if (typeof body.isActive !== "boolean")
      throw new Error("Supplier status must be active or inactive");
    payload.is_active = body.isActive;
  }
  return payload;
};

router.get("/api/suppliers", async (req, res) => {
  try {
    const { allowed } = await canUseAccounting(req, [
      "supplier_management",
      "supplier_bills",
      "supplier_payments",
      "make_deposit",
      "write_cheque",
    ]);
    if (!allowed)
      return res.status(403).json({ message: "Supplier permission required" });
    const { allowed: canViewSupplierDetails } = await canUseAccounting(
      req,
      "supplier_management",
    );
    const supplierLookupSelect =
      "id, name, company_name, first_name, last_name, email, main_email, currency, is_active, created_at";
    let query = supabase
      .from("suppliers")
      .select(canViewSupplierDetails ? supplierSelect : supplierLookupSelect);
    if (req.query.includeInactive !== "true")
      query = query.eq("is_active", true);
    const { data, error } = await query.order("name");
    if (error) throw error;
    return res.json({ suppliers: (data || []).map(formatSupplier) });
  } catch (error) {
    console.error("Suppliers lookup error:", error);
    return res
      .status(500)
      .json({ message: error?.message || "Unable to load suppliers" });
  }
});

router.post("/api/suppliers", async (req, res) => {
  try {
    const { currentUser, allowed } = await canUseAccounting(
      req,
      "supplier_management",
      "create",
    );
    if (!allowed)
      return res.status(403).json({ message: "Supplier permission required" });

    const payload = buildSupplierPayload(req.body || {});
    if (!payload.name)
      return res.status(400).json({ message: "Supplier name is required" });

    const { data: existing, error: lookupError } = await supabase
      .from("suppliers")
      .select("id")
      .ilike("name", payload.name)
      .eq("is_active", true)
      .limit(1);
    if (lookupError) throw lookupError;
    if (existing?.length)
      return res
        .status(409)
        .json({ message: "A supplier with that name already exists" });

    const { data: supplier, error } = await supabase
      .from("suppliers")
      .insert({
        ...payload,
        is_active: payload.is_active ?? true,
        created_by: currentUser.id,
      })
      .select(supplierSelect)
      .single();
    if (error) throw error;
    return res.status(201).json({ supplier: formatSupplier(supplier) });
  } catch (error) {
    if (
      error.message === "Credit limit must be a non-negative amount" ||
      error.message ===
        "Expense account selections must be valid account IDs" ||
      error.message === "Custom fields must be an object" ||
      error.message === "Custom field names cannot be blank" ||
      error.message === "Supplier status must be active or inactive"
    ) {
      return res.status(400).json({ message: error.message });
    }
    console.error("Supplier creation error:", error);
    return res
      .status(500)
      .json({ message: error?.message || "Unable to create supplier" });
  }
});

router.patch("/api/suppliers/:id", async (req, res) => {
  try {
    const { allowed } = await canUseAccounting(
      req,
      "supplier_management",
      "update",
    );
    if (!allowed)
      return res.status(403).json({ message: "Supplier permission required" });
    if (!/^\d+$/.test(String(req.params.id)))
      return res.status(400).json({ message: "Invalid supplier ID" });

    const payload = buildSupplierPayload(req.body || {});
    if (!Object.keys(payload).length)
      return res
        .status(400)
        .json({ message: "At least one supplier field is required" });
    if (
      Object.prototype.hasOwnProperty.call(payload, "name") &&
      !payload.name
    ) {
      return res.status(400).json({ message: "Supplier name is required" });
    }

    if (payload.name && payload.is_active !== false) {
      const { data: existing, error: lookupError } = await supabase
        .from("suppliers")
        .select("id")
        .ilike("name", payload.name)
        .eq("is_active", true)
        .neq("id", req.params.id)
        .limit(1);
      if (lookupError) throw lookupError;
      if (existing?.length)
        return res
          .status(409)
          .json({ message: "A supplier with that name already exists" });
    }

    const { data: supplier, error } = await supabase
      .from("suppliers")
      .update(payload)
      .eq("id", req.params.id)
      .select(supplierSelect)
      .maybeSingle();
    if (error) throw error;
    if (!supplier)
      return res.status(404).json({ message: "Supplier not found" });
    return res.json({ supplier: formatSupplier(supplier) });
  } catch (error) {
    if (
      error.message === "Credit limit must be a non-negative amount" ||
      error.message ===
        "Expense account selections must be valid account IDs" ||
      error.message === "Custom fields must be an object" ||
      error.message === "Custom field names cannot be blank" ||
      error.message === "Supplier status must be active or inactive"
    ) {
      return res.status(400).json({ message: error.message });
    }
    console.error("Supplier update error:", error);
    return res
      .status(500)
      .json({ message: error?.message || "Unable to update supplier" });
  }
});

const supplierBillSelect =
  "id, supplier_id, document_type, reference, bill_date, due_date, payment_terms, currency, subtotal, discount_amount, tax_amount, total_amount, bill_received, memo, created_at, supplier:suppliers(id, name, currency), lines:supplier_bill_lines(id, ledger_account_id, amount, memo, asset_code, asset_name, asset_category, asset_salvage_value, asset_useful_life_months, ledger_account:ledger_accounts(id, code, name, account_type, group_ledger))";
const daysSinceDate = (dateValue, now = new Date()) => {
  const date = new Date(`${dateValue}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  const todayUtc = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  return Math.max(0, Math.floor((todayUtc - date.getTime()) / 86400000));
};
const formatSupplierBill = (bill, now = new Date()) => ({
  ...bill,
  age_days: daysSinceDate(bill.bill_date, now),
  signed_amount:
    Number(bill.total_amount || 0) * (bill.document_type === "credit" ? -1 : 1),
  lines: (bill.lines || []).map((line) => ({
    ...line,
    ledger_account: Array.isArray(line.ledger_account)
      ? line.ledger_account[0]
      : line.ledger_account,
  })),
  supplier: Array.isArray(bill.supplier) ? bill.supplier[0] : bill.supplier,
});

const sumPaymentAllocations = async (column, documentIds) => {
  if (!documentIds.length) return new Map();
  const { data, error } = await supabase
    .from("payment_allocations")
    .select(`${column}, amount, payment_records!inner(settlement_type)`)
    .in(column, documentIds);
  if (error) throw error;
  return (data || []).reduce((amounts, allocation) => {
    const settlementType = Array.isArray(allocation.payment_records)
      ? allocation.payment_records[0]?.settlement_type
      : allocation.payment_records?.settlement_type;
    if (!settlementType) return amounts;
    const id = String(allocation[column]);
    amounts.set(id, (amounts.get(id) || 0) + Number(allocation.amount || 0));
    return amounts;
  }, new Map());
};

const relationRecord = (relation) =>
  Array.isArray(relation) ? relation[0] || null : relation || null;

const withCustomerInvoiceBalances = async (invoices) => {
  const paidAmounts = await sumPaymentAllocations(
    "customer_invoice_id",
    invoices.map((invoice) => invoice.id),
  );
  return invoices.map((invoice) => {
    const openBalance =
      invoice.status === "open"
        ? Math.max(
            0,
            Number(invoice.total_amount || 0) -
              (paidAmounts.get(String(invoice.id)) || 0),
          )
        : 0;
    return {
      ...invoice,
      open_balance: Number(openBalance.toFixed(2)),
    };
  });
};

const getDirectSupplierPayablePayments = async (bills) => {
  const supplierIds = [
    ...new Set(bills.map((bill) => Number(bill.supplier_id)).filter(Boolean)),
  ];
  if (!supplierIds.length)
    return { amounts: new Map(), linkedAmounts: new Map() };

  const [supplierResult, payableAccountResult] = await Promise.all([
    supabase.from("suppliers").select("id, name").in("id", supplierIds),
    supabase
      .from("ledger_accounts")
      .select("code, name")
      .eq("account_type", "liability")
      .eq("group_ledger", "Account Payable"),
  ]);
  if (supplierResult.error) throw supplierResult.error;
  if (payableAccountResult.error) throw payableAccountResult.error;

  const payableAccounts = (payableAccountResult.data || []).map(
    (account) => `${account.code} - ${account.name}`,
  );
  if (!payableAccounts.length)
    return { amounts: new Map(), linkedAmounts: new Map() };

  const supplierIdsByName = new Map();
  for (const supplier of supplierResult.data || []) {
    const name = String(supplier.name || "").trim();
    if (!name) continue;
    supplierIdsByName.set(
      name,
      supplierIdsByName.has(name) ? null : Number(supplier.id),
    );
  }
  const supplierNames = [...supplierIdsByName.keys()];
  const paymentSelect =
    "id, journal_entry_id, supplier_id, payee, currency, journal_entries!inner(status, source)";
  const paymentQueries = [
    supabase
      .from("payment_records")
      .select(paymentSelect)
      .is("settlement_type", null)
      .in("supplier_id", supplierIds)
      .eq("journal_entries.status", "posted")
      .in("journal_entries.source", ["cheque", "cash", "bank_transfer"]),
  ];
  if (supplierNames.length) {
    paymentQueries.push(
      supabase
        .from("payment_records")
        .select(paymentSelect)
        .is("settlement_type", null)
        .in("payee", supplierNames)
        .eq("journal_entries.status", "posted")
        .in("journal_entries.source", ["cheque", "cash", "bank_transfer"]),
    );
  }
  const paymentResults = await Promise.all(paymentQueries);
  for (const result of paymentResults) {
    if (result.error) throw result.error;
  }

  const paymentsByEntry = new Map();
  for (const payment of paymentResults.flatMap((result) => result.data || [])) {
    const supplierId =
      Number(payment.supplier_id) ||
      supplierIdsByName.get(String(payment.payee || "").trim());
    if (!supplierIds.includes(Number(supplierId))) continue;
    paymentsByEntry.set(String(payment.journal_entry_id), {
      supplierId: Number(supplierId),
      currency: String(payment.currency || "GHS").toUpperCase(),
    });
  }
  if (!paymentsByEntry.size)
    return { amounts: new Map(), linkedAmounts: new Map() };

  const { data: lines, error: linesError } = await supabase
    .from("journal_lines")
    .select("journal_entry_id, account, debit, supplier_id")
    .in("journal_entry_id", [...paymentsByEntry.keys()])
    .in("account", payableAccounts)
    .gt("debit", 0);
  if (linesError) throw linesError;

  const amounts = new Map();
  const linkedAmounts = new Map();
  (lines || []).forEach((line) => {
    const payment = paymentsByEntry.get(String(line.journal_entry_id));
    if (!payment) return;
    const key = `${payment.supplierId}:${payment.currency}`;
    amounts.set(key, (amounts.get(key) || 0) + Number(line.debit || 0));
    if (Number(line.supplier_id) === payment.supplierId) {
      linkedAmounts.set(
        key,
        (linkedAmounts.get(key) || 0) + Number(line.debit || 0),
      );
    }
  });
  return { amounts, linkedAmounts };
};

const getSupplierBillBalanceDetails = async (bills) => {
  if (!bills.length)
    return { bills: [], linkedPaymentApplications: new Map() };
  const paidAmounts = await sumPaymentAllocations(
    "supplier_bill_id",
    bills.map((bill) => bill.id),
  );
  const directPayments = await getDirectSupplierPayablePayments(bills);
  const balances = new Map();
  const linkedPaymentApplications = new Map();
  const groupedBills = new Map();

  for (const bill of bills) {
    const key = `${bill.supplier_id}:${String(bill.currency || "GHS").toUpperCase()}`;
    if (!groupedBills.has(key)) groupedBills.set(key, []);
    groupedBills.get(key).push(bill);
  }

  for (const group of groupedBills.values()) {
    const firstBill = group[0];
    const groupKey =
      `${firstBill.supplier_id}:` +
      String(firstBill.currency || "GHS").toUpperCase();
    let directPaymentRemaining = directPayments.amounts.get(groupKey) || 0;
    let linkedPaymentRemaining =
      directPayments.linkedAmounts.get(groupKey) || 0;
    let linkedPaymentApplied = 0;
    const credits = group
      .filter((bill) => bill.document_type === "credit")
      .sort((left, right) =>
        String(left.bill_date).localeCompare(String(right.bill_date)) ||
        Number(left.id) - Number(right.id),
      )
      .map((bill) => ({
        id: String(bill.id),
        remaining: Number(bill.total_amount || 0),
      }));
    let creditIndex = 0;

    for (const bill of group
      .filter((item) => item.document_type === "bill")
      .sort((left, right) =>
        String(left.bill_date).localeCompare(String(right.bill_date)) ||
        Number(left.id) - Number(right.id),
      )) {
      let outstanding = Math.max(
        0,
        Number(bill.total_amount || 0) -
          (paidAmounts.get(String(bill.id)) || 0),
      );
      while (outstanding > 0.005 && creditIndex < credits.length) {
        const applied = Math.min(outstanding, credits[creditIndex].remaining);
        outstanding -= applied;
        credits[creditIndex].remaining -= applied;
        if (credits[creditIndex].remaining <= 0.005) creditIndex += 1;
      }
      const directPaymentApplied = Math.min(
        outstanding,
        directPaymentRemaining,
      );
      outstanding -= directPaymentApplied;
      directPaymentRemaining -= directPaymentApplied;
      const linkedPaymentAppliedForBill = Math.min(
        directPaymentApplied,
        linkedPaymentRemaining,
      );
      linkedPaymentRemaining -= linkedPaymentAppliedForBill;
      linkedPaymentApplied += linkedPaymentAppliedForBill;
      balances.set(String(bill.id), Number(Math.max(0, outstanding).toFixed(2)));
    }
    for (const credit of credits) {
      if (directPaymentRemaining <= 0.005) break;
      const applied = Math.min(credit.remaining, directPaymentRemaining);
      credit.remaining -= applied;
      directPaymentRemaining -= applied;
      const linkedPaymentAppliedToCredit = Math.min(
        applied,
        linkedPaymentRemaining,
      );
      linkedPaymentRemaining -= linkedPaymentAppliedToCredit;
      linkedPaymentApplied += linkedPaymentAppliedToCredit;
    }
    linkedPaymentApplications.set(groupKey, linkedPaymentApplied);

    for (const credit of credits) {
      balances.set(String(credit.id), Number((-credit.remaining).toFixed(2)));
    }
  }

  return {
    bills: bills.map((bill) => ({
      ...bill,
      open_balance:
        balances.get(String(bill.id)) ??
        Number(bill.total_amount || 0) *
          (bill.document_type === "credit" ? -1 : 1),
    })),
    linkedPaymentApplications,
  };
};

const withSupplierBillBalances = async (bills) =>
  (await getSupplierBillBalanceDetails(bills)).bills;

router.get("/api/supplier-bills", async (req, res) => {
  try {
    const { allowed } = await canUseAccounting(req, "supplier_bills");
    if (!allowed)
      return res
        .status(403)
        .json({ message: "Supplier bill permission required" });
    const { data, error } = await supabase
      .from("supplier_bills")
      .select(supplierBillSelect)
      .order("bill_date", { ascending: false })
      .order("id", { ascending: false });
    if (error) throw error;
    const bills = await withSupplierBillBalances(
      (data || []).map((bill) => formatSupplierBill(bill)),
    );
    return res.json({
      bills,
    });
  } catch (error) {
    console.error("Supplier bills lookup error:", error);
    return res
      .status(500)
      .json({
        message: error?.message || "Unable to load supplier transactions",
      });
  }
});

router.post("/api/supplier-bills", async (req, res) => {
  let insertedBillId = null;
  try {
    if (req.body?.billId) return updateSupplierBill(req, res);

    const { currentUser, allowed } = await canUseAccounting(
      req,
      "supplier_bills",
      "create",
    );
    if (!allowed)
      return res
        .status(403)
        .json({ message: "Supplier bill permission required" });

    const supplierId = String(req.body?.supplierId ?? "");
    const documentType =
      req.body?.documentType === "credit"
        ? "credit"
        : req.body?.documentType === "bill"
          ? "bill"
          : "";
    const billDate = String(req.body?.billDate || "");
    const dueDate = String(req.body?.dueDate || "") || null;
    const currencyCode = String(req.body?.currency || "GHS")
      .trim()
      .toUpperCase();
    const lines = Array.isArray(req.body?.lines) ? req.body.lines : [];
    const discountAmount = Number(req.body?.discountAmount || 0);
    const taxAmount = Number(req.body?.taxAmount || 0);
    if (!/^\d+$/.test(supplierId))
      return res.status(400).json({ message: "Select a valid supplier" });
    if (!documentType)
      return res
        .status(400)
        .json({ message: "Transaction type must be bill or credit" });
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(billDate) ||
      Number.isNaN(Date.parse(`${billDate}T00:00:00Z`))
    ) {
      return res.status(400).json({ message: "Enter a valid bill date" });
    }
    if (
      dueDate &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) ||
        Number.isNaN(Date.parse(`${dueDate}T00:00:00Z`)))
    ) {
      return res.status(400).json({ message: "Enter a valid due date" });
    }
    if (!/^[A-Z]{3,10}$/.test(currencyCode))
      return res.status(400).json({ message: "Enter a valid currency code" });
    if (!lines.length || lines.length > 100)
      return res
        .status(400)
        .json({ message: "Add between 1 and 100 transaction lines" });
    if (
      !Number.isFinite(discountAmount) ||
      discountAmount < 0 ||
      !Number.isFinite(taxAmount) ||
      taxAmount < 0
    ) {
      return res
        .status(400)
        .json({
          message: "Discount and tax amounts must be non-negative numbers",
        });
    }

    const normalizedLines = lines.map((line) => ({
      ledger_account_id:
        line.ledgerAccountId == null || line.ledgerAccountId === ""
          ? null
          : String(line.ledgerAccountId),
      amount: Number(line.amount),
      memo: String(line.memo || "").trim() || null,
      asset_code: String(line.assetCode || "").trim() || null,
      asset_name: String(line.assetName || "").trim() || null,
      asset_category: String(line.assetCategory || "").trim() || null,
      asset_salvage_value: Number(line.assetSalvageValue || 0),
      asset_useful_life_months:
        line.assetUsefulLifeMonths == null || line.assetUsefulLifeMonths === ""
          ? null
          : Number(line.assetUsefulLifeMonths),
    }));
    if (
      normalizedLines.some(
        (line) =>
          (line.ledger_account_id !== null &&
            !/^\d+$/.test(line.ledger_account_id)) ||
          !Number.isFinite(line.amount) ||
          line.amount <= 0,
      )
    ) {
      return res
        .status(400)
        .json({
          message:
            "Every line needs an amount greater than zero, and any supplied expense account must be valid and active",
        });
    }
    const accountIds = [
      ...new Set(
        normalizedLines.map((line) => line.ledger_account_id).filter(Boolean),
      ),
    ];
    let accountById = new Map();
    if (accountIds.length) {
      const { data: validAccounts, error: accountError } = await supabase
        .from("ledger_accounts")
        .select("id, account_type, group_ledger")
        .in("id", accountIds)
        .eq("is_active", true);
      if (accountError) throw accountError;
      accountById = new Map(
        (validAccounts || []).map((account) => [String(account.id), account]),
      );
      if (accountById.size !== accountIds.length) {
        return res
          .status(400)
          .json({
            message:
              "Choose active ledger accounts for all assigned transaction lines",
          });
      }
    }
    for (const line of normalizedLines) {
      if (!line.ledger_account_id) continue;
      const account = accountById.get(line.ledger_account_id);
      const isFixedAssetLedger =
        account?.account_type === "asset" &&
        account.group_ledger?.toLowerCase() === "fixed assets";
      if (account?.account_type !== "expense" && !isFixedAssetLedger) {
        return res.status(400).json({
          message: "Supplier bill lines must use an expense or Fixed Assets ledger",
        });
      }
      if (documentType === "bill" && isFixedAssetLedger) {
        if (
          !line.asset_code ||
          line.asset_code.length > 50 ||
          !line.asset_name ||
          line.asset_name.length > 200 ||
          !line.asset_category ||
          line.asset_category.length > 100 ||
          !Number.isInteger(line.asset_useful_life_months) ||
          line.asset_useful_life_months < 1 ||
          !Number.isFinite(line.asset_salvage_value) ||
          line.asset_salvage_value < 0 ||
          line.asset_salvage_value > line.amount
        ) {
          return res.status(400).json({
            message: "Enter asset code, name, category, useful life, and a valid salvage value for each Fixed Assets bill line",
          });
        }
      }
    }

    const { data: supplier, error: supplierError } = await supabase
      .from("suppliers")
      .select("id")
      .eq("id", supplierId)
      .eq("is_active", true)
      .maybeSingle();
    if (supplierError) throw supplierError;
    if (!supplier)
      return res.status(400).json({ message: "Choose an active supplier" });

    const subtotal = normalizedLines.reduce(
      (sum, line) => sum + line.amount,
      0,
    );
    if (discountAmount > subtotal)
      return res
        .status(400)
        .json({ message: "Discount cannot exceed the transaction subtotal" });
    const totalAmount = Number(
      (subtotal - discountAmount + taxAmount).toFixed(2),
    );
    if (totalAmount <= 0)
      return res
        .status(400)
        .json({ message: "Transaction total must be greater than zero" });

    const { data: bill, error: billError } = await supabase
      .from("supplier_bills")
      .insert({
        supplier_id: supplierId,
        document_type: documentType,
        reference: String(req.body?.reference || "").trim() || null,
        bill_date: billDate,
        due_date: dueDate,
        payment_terms: String(req.body?.paymentTerms || "").trim() || null,
        currency: currencyCode,
        subtotal: Number(subtotal.toFixed(2)),
        discount_amount: Number(discountAmount.toFixed(2)),
        tax_amount: Number(taxAmount.toFixed(2)),
        total_amount: totalAmount,
        bill_received: req.body?.billReceived !== false,
        memo: String(req.body?.memo || "").trim() || null,
        created_by: currentUser.id,
      })
      .select("id")
      .single();
    if (billError) throw billError;
    insertedBillId = bill.id;

    const { data: savedLines, error: linesError } = await supabase
      .from("supplier_bill_lines")
      .insert(
        normalizedLines.map((line) => {
          const account = accountById.get(line.ledger_account_id);
          const isFixedAssetPurchase =
            documentType === "bill" &&
            account?.account_type === "asset" &&
            account.group_ledger?.toLowerCase() === "fixed assets";
          return {
            supplier_bill_id: bill.id,
            ledger_account_id: line.ledger_account_id,
            amount: line.amount,
            memo: line.memo,
            asset_code: isFixedAssetPurchase ? line.asset_code : null,
            asset_name: isFixedAssetPurchase ? line.asset_name : null,
            asset_category: isFixedAssetPurchase ? line.asset_category : null,
            asset_salvage_value: isFixedAssetPurchase
              ? line.asset_salvage_value
              : 0,
            asset_useful_life_months: isFixedAssetPurchase
              ? line.asset_useful_life_months
              : null,
          };
        }),
      )
      .select(
        "id, ledger_account_id, amount, memo, asset_code, asset_name, asset_category, asset_salvage_value, asset_useful_life_months",
      );
    if (linesError) throw linesError;

    const fixedAssetRows = (savedLines || []).flatMap((line) => {
      const account = accountById.get(String(line.ledger_account_id || ""));
      if (
        documentType !== "bill" ||
        account?.account_type !== "asset" ||
        account.group_ledger?.toLowerCase() !== "fixed assets"
      ) {
        return [];
      }
      return [{
        ledger_account_id: line.ledger_account_id,
        purchase_supplier_bill_id: bill.id,
        purchase_supplier_bill_line_id: line.id,
        asset_code: line.asset_code,
        name: line.asset_name,
        category: line.asset_category,
        purchase_date: billDate,
        purchase_cost: line.amount,
        salvage_value: line.asset_salvage_value,
        useful_life_months: line.asset_useful_life_months,
        status: "active",
        description: line.memo,
        created_by: currentUser.id,
      }];
    });
    if (fixedAssetRows.length) {
      const { error: fixedAssetError } = await supabase
        .from("fixed_assets")
        .insert(fixedAssetRows);
      if (fixedAssetError) throw fixedAssetError;
    }

    const { error: postingError } = await supabase.rpc(
      "post_supplier_bill_journal",
      {
        p_supplier_bill_id: bill.id,
        p_created_by: currentUser.id,
      },
    );
    if (postingError) throw postingError;

    const { data: savedBill, error: savedBillError } = await supabase
      .from("supplier_bills")
      .select(supplierBillSelect)
      .eq("id", bill.id)
      .single();
    if (savedBillError) throw savedBillError;
    const { data: supplierBills, error: supplierBillsError } = await supabase
      .from("supplier_bills")
      .select(supplierBillSelect)
      .eq("supplier_id", savedBill.supplier_id)
      .order("bill_date", { ascending: true })
      .order("id", { ascending: true });
    if (supplierBillsError) throw supplierBillsError;
    const supplierBalances = await withSupplierBillBalances(
      (supplierBills || []).map((item) => formatSupplierBill(item)),
    );
    const billWithBalance = supplierBalances.find(
      (item) => String(item.id) === String(savedBill.id),
    );
    return res.status(201).json({ bill: billWithBalance });
  } catch (error) {
    if (insertedBillId) {
      const { error: rollbackError } = await supabase
        .from("supplier_bills")
        .delete()
        .eq("id", insertedBillId);
      if (rollbackError)
        console.error("Supplier bill cleanup error:", rollbackError);
    }
    console.error("Supplier bill creation error:", error);
    return res
      .status(error?.code === "23505" ? 409 : 500)
      .json({
        message: error?.message || "Unable to save supplier transaction",
      });
  }
});

const updateSupplierBill = async (req, res) => {
  try {
    const { currentUser, allowed } = await canUseAccounting(
      req,
      "supplier_bills",
      "update",
    );
    if (!allowed)
      return res
        .status(403)
        .json({ message: "Supplier bill permission required" });

    const billId = String(req.params.billId || req.body?.billId || "");
    const supplierId = String(req.body?.supplierId || "");
    const documentType = String(req.body?.documentType || "");
    const billDate = String(req.body?.billDate || "");
    const dueDate = String(req.body?.dueDate || "") || null;
    const currencyCode = String(req.body?.currency || "GHS")
      .trim()
      .toUpperCase();
    const discountAmount = Number(req.body?.discountAmount || 0);
    const taxAmount = Number(req.body?.taxAmount || 0);
    const lines = Array.isArray(req.body?.lines) ? req.body.lines : [];

    if (!/^\d+$/.test(billId) || !/^\d+$/.test(supplierId))
      return res.status(400).json({ message: "Select a valid supplier transaction" });
    const { data: linkedAssets, error: linkedAssetsError } = await supabase
      .from("fixed_assets")
      .select("id")
      .eq("purchase_supplier_bill_id", billId)
      .limit(1);
    if (linkedAssetsError) throw linkedAssetsError;
    if (linkedAssets?.length) {
      return res.status(409).json({
        message: "This supplier bill contains a registered fixed asset and cannot be edited; use a supplier credit or a correcting transaction",
      });
    }
    if (!["bill", "credit"].includes(documentType))
      return res.status(400).json({ message: "Transaction type must be bill or credit" });
    if (!isValidDateOnly(billDate)) {
      return res.status(400).json({ message: "Enter a valid bill date" });
    }
    if (dueDate && !isValidDateOnly(dueDate)) {
      return res.status(400).json({ message: "Enter a valid due date" });
    }
    if (!/^[A-Z]{3,10}$/.test(currencyCode))
      return res.status(400).json({ message: "Enter a valid currency code" });
    if (!lines.length || lines.length > 100)
      return res.status(400).json({ message: "Add between 1 and 100 transaction lines" });
    if (
      !Number.isFinite(discountAmount) ||
      discountAmount < 0 ||
      !Number.isFinite(taxAmount) ||
      taxAmount < 0
    ) {
      return res
        .status(400)
        .json({ message: "Discount and tax amounts must be non-negative numbers" });
    }

    const updatedAccountIds = [
      ...new Set(
        lines
          .map((line) => String(line.ledgerAccountId || ""))
          .filter((id) => /^\d+$/.test(id)),
      ),
    ];
    if (updatedAccountIds.length) {
      const { data: updatedAccounts, error: updatedAccountsError } =
        await supabase
          .from("ledger_accounts")
          .select("id, account_type, group_ledger")
          .in("id", updatedAccountIds)
          .eq("is_active", true);
      if (updatedAccountsError) throw updatedAccountsError;
      if (
        (updatedAccounts || []).some(
          (account) =>
            account.account_type === "asset" &&
            account.group_ledger?.toLowerCase() === "fixed assets",
        )
      ) {
        return res.status(409).json({
          message: "Create fixed asset purchases as new supplier bills so the asset register can be linked",
        });
      }
    }

    const normalizedLines = lines.map((line) => ({
      ledgerAccountId:
        line.ledgerAccountId == null || line.ledgerAccountId === ""
          ? null
          : String(line.ledgerAccountId),
      amount: Number(Number(line.amount).toFixed(2)),
      memo: String(line.memo || "").trim() || null,
    }));
    if (
      normalizedLines.some(
        (line) =>
          (line.ledgerAccountId !== null &&
            !/^\d+$/.test(line.ledgerAccountId)) ||
          !Number.isFinite(line.amount) ||
          line.amount <= 0,
      )
    ) {
      return res.status(400).json({
        message:
          "Every line needs an amount greater than zero, and any supplied expense account must be valid and active",
      });
    }

    const subtotal = normalizedLines.reduce((sum, line) => sum + line.amount, 0);
    if (discountAmount > subtotal)
      return res
        .status(400)
        .json({ message: "Discount cannot exceed the transaction subtotal" });
    const totalAmount = Number((subtotal - discountAmount + taxAmount).toFixed(2));
    if (totalAmount <= 0)
      return res
        .status(400)
        .json({ message: "Transaction total must be greater than zero" });

    const actorName = await getAccountingActorName(currentUser);
    const { error: updateError } = await supabase.rpc(
      "update_supplier_bill_transaction",
      {
        p_supplier_bill_id: billId,
        p_supplier_id: supplierId,
        p_document_type: documentType,
        p_bill_date: billDate,
        p_due_date: dueDate,
        p_reference: String(req.body?.reference || "").trim() || null,
        p_payment_terms: String(req.body?.paymentTerms || "").trim() || null,
        p_currency: currencyCode,
        p_subtotal: Number(subtotal.toFixed(2)),
        p_discount_amount: Number(discountAmount.toFixed(2)),
        p_tax_amount: Number(taxAmount.toFixed(2)),
        p_total_amount: totalAmount,
        p_bill_received: req.body?.billReceived !== false,
        p_memo: String(req.body?.memo || "").trim() || null,
        p_lines: normalizedLines,
        p_actor_id: currentUser.id,
        p_actor_name: actorName,
        p_page: documentType === "credit" ? "Supplier credit" : "Supplier bill",
      },
    );
    if (updateError) throw updateError;

    const { data: savedBill, error: savedBillError } = await supabase
      .from("supplier_bills")
      .select(supplierBillSelect)
      .eq("id", billId)
      .single();
    if (savedBillError) throw savedBillError;
    const { data: supplierBills, error: supplierBillsError } = await supabase
      .from("supplier_bills")
      .select(supplierBillSelect)
      .eq("supplier_id", savedBill.supplier_id)
      .order("bill_date", { ascending: true })
      .order("id", { ascending: true });
    if (supplierBillsError) throw supplierBillsError;
    const supplierBalances = await withSupplierBillBalances(
      (supplierBills || []).map((item) => formatSupplierBill(item)),
    );
    return res.json({
      bill: supplierBalances.find((item) => String(item.id) === billId),
    });
  } catch (error) {
    console.error("Supplier transaction update error:", error);
    return res
      .status(error?.code === "P0001" ? 409 : 500)
      .json({ message: error?.message || "Unable to update supplier transaction" });
  }
};

router.patch("/api/supplier-bills/:billId", updateSupplierBill);

router.patch("/api/supplier-bill-lines/:lineId", async (req, res) => {
  try {
    const { allowed } = await canUseAccounting(
      req,
      "supplier_bills",
      "update",
    );
    if (!allowed)
      return res
        .status(403)
        .json({ message: "Supplier bill permission required" });
    const lineId = String(req.params.lineId || "");
    const accountId = String(req.body?.ledgerAccountId || "");
    if (!/^\d+$/.test(lineId) || !/^\d+$/.test(accountId)) {
      return res
        .status(400)
        .json({
          message: "Select a valid transaction line and ledger account",
        });
    }
    const { data: account, error: accountError } = await supabase
      .from("ledger_accounts")
      .select("id, code, name, account_type")
      .eq("id", accountId)
      .eq("is_active", true)
      .eq("account_type", "expense")
      .maybeSingle();
    if (accountError) throw accountError;
    if (!account)
      return res
        .status(400)
        .json({ message: "Choose an active expense ledger account" });

    const { data: existingLine, error: existingLineError } = await supabase
      .from("supplier_bill_lines")
      .select("supplier_bill_id")
      .eq("id", lineId)
      .maybeSingle();
    if (existingLineError) throw existingLineError;
    if (!existingLine)
      return res.status(404).json({ message: "Supplier transaction line not found" });
    const { data: linkedAssets, error: linkedAssetsError } = await supabase
      .from("fixed_assets")
      .select("id")
      .eq("purchase_supplier_bill_id", existingLine.supplier_bill_id)
      .limit(1);
    if (linkedAssetsError) throw linkedAssetsError;
    if (linkedAssets?.length) {
      return res.status(409).json({
        message: "The supplier bill contains a registered fixed asset and its ledger lines cannot be changed",
      });
    }

    const { data: line, error } = await supabase
      .from("supplier_bill_lines")
      .update({ ledger_account_id: accountId })
      .eq("id", lineId)
      .select("id, supplier_bill_id, ledger_account_id, amount, memo")
      .maybeSingle();
    if (error) throw error;
    if (!line)
      return res
        .status(404)
        .json({ message: "Supplier transaction line not found" });
    return res.json({ line: { ...line, ledger_account: account } });
  } catch (error) {
    console.error("Supplier transaction account update error:", error);
    return res
      .status(500)
      .json({
        message:
          error?.message || "Unable to update transaction ledger account",
      });
  }
});

const customerProfileSelect =
  "id, name, company_name, salutation, first_name, middle_name, last_name, job_title, main_phone, work_phone, mobile_phone, fax, main_email, cc_email, website, other_email, invoice_address, shipping_address, currency, account_number, credit_limit, payment_terms, price_level, preferred_delivery_method, preferred_payment_method, vat_code, vat_registration_number, customer_vat(vat_code, vat_registration_number), customer_type, sales_rep, custom_fields, job_description, job_type, job_status, job_start_date, projected_end_date, job_end_date, email, phone, address, is_active, created_at";
const formatCustomer = (customer) => {
  const { customer_vat: customerVat, ...customerDetails } = customer;
  const vat = Array.isArray(customerVat) ? customerVat[0] : customerVat;
  return {
    ...customerDetails,
    vat_code: vat?.vat_code ?? customer.vat_code ?? null,
    vat_registration_number:
      vat?.vat_registration_number ?? customer.vat_registration_number ?? null,
  };
};
const customerProfileFields = {
  companyName: "company_name",
  salutation: "salutation",
  firstName: "first_name",
  middleName: "middle_name",
  lastName: "last_name",
  jobTitle: "job_title",
  mainPhone: "main_phone",
  workPhone: "work_phone",
  mobilePhone: "mobile_phone",
  fax: "fax",
  mainEmail: "main_email",
  ccEmail: "cc_email",
  website: "website",
  otherEmail: "other_email",
  invoiceAddress: "invoice_address",
  shippingAddress: "shipping_address",
  currency: "currency",
  accountNumber: "account_number",
  creditLimit: "credit_limit",
  paymentTerms: "payment_terms",
  priceLevel: "price_level",
  preferredDeliveryMethod: "preferred_delivery_method",
  preferredPaymentMethod: "preferred_payment_method",
  vatCode: "vat_code",
  vatRegistrationNumber: "vat_registration_number",
  customerType: "customer_type",
  salesRep: "sales_rep",
  jobDescription: "job_description",
  jobType: "job_type",
  jobStatus: "job_status",
  jobStartDate: "job_start_date",
  projectedEndDate: "projected_end_date",
  jobEndDate: "job_end_date",
};
const buildCustomerPayload = (body) => {
  const payload = {};
  for (const [field, column] of Object.entries(customerProfileFields)) {
    if (!Object.prototype.hasOwnProperty.call(body, field)) continue;
    const value = body[field];
    if (field === "creditLimit") {
      if (value === "" || value == null) payload[column] = null;
      else {
        const amount = Number(value);
        if (!Number.isFinite(amount) || amount < 0)
          throw new Error("Credit limit must be a non-negative amount");
        payload[column] = amount;
      }
    } else if (
      ["jobStartDate", "projectedEndDate", "jobEndDate"].includes(field)
    ) {
      if (
        value &&
        (!/^\d{4}-\d{2}-\d{2}$/.test(String(value)) ||
          Number.isNaN(Date.parse(`${value}T00:00:00Z`)))
      ) {
        throw new Error("Job dates must be valid calendar dates");
      }
      payload[column] = String(value || "").trim() || null;
    } else if (
      field === "mainEmail" ||
      field === "ccEmail" ||
      field === "otherEmail"
    ) {
      const email = normalizeEmail(value) || null;
      if (value && !email)
        throw new Error("Enter a valid customer email address");
      payload[column] = email;
    } else {
      payload[column] = String(value ?? "").trim() || null;
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, "customFields")) {
    if (
      !body.customFields ||
      typeof body.customFields !== "object" ||
      Array.isArray(body.customFields)
    ) {
      throw new Error("Custom fields must be an object");
    }
    const customFields = Object.entries(body.customFields).map(
      ([key, value]) => [String(key).trim(), String(value ?? "").trim()],
    );
    if (customFields.some(([key]) => !key))
      throw new Error("Custom field names cannot be blank");
    payload.custom_fields = Object.fromEntries(customFields);
  }

  if (Object.prototype.hasOwnProperty.call(body, "name")) {
    payload.name = String(body.name ?? "").trim();
  }
  if (
    Object.prototype.hasOwnProperty.call(body, "mainEmail") ||
    Object.prototype.hasOwnProperty.call(body, "email")
  ) {
    const email = normalizeEmail(body.mainEmail ?? body.email) || null;
    payload.main_email = email;
    payload.email = email;
  }
  if (
    Object.prototype.hasOwnProperty.call(body, "mainPhone") ||
    Object.prototype.hasOwnProperty.call(body, "phone")
  ) {
    const phone = String(body.mainPhone ?? body.phone ?? "").trim() || null;
    payload.main_phone = phone;
    payload.phone = phone;
  }
  if (
    Object.prototype.hasOwnProperty.call(body, "invoiceAddress") ||
    Object.prototype.hasOwnProperty.call(body, "address")
  ) {
    const address =
      String(body.invoiceAddress ?? body.address ?? "").trim() || null;
    payload.invoice_address = address;
    payload.address = address;
  }
  if (Object.prototype.hasOwnProperty.call(body, "isActive")) {
    if (typeof body.isActive !== "boolean")
      throw new Error("Customer status must be active or inactive");
    payload.is_active = body.isActive;
  }
  return payload;
};

const isCustomerValidationError = (message) =>
  [
    "Credit limit must be a non-negative amount",
    "Job dates must be valid calendar dates",
    "Enter a valid customer email address",
    "Custom fields must be an object",
    "Custom field names cannot be blank",
    "Customer status must be active or inactive",
  ].includes(message);

router.get("/api/customers", async (req, res) => {
  try {
    const { allowed } = await canUseAccounting(req, [
      "customer_management",
      "customer_invoices",
      "customer_receipts",
      "make_deposit",
      "write_cheque",
    ]);
    if (!allowed)
      return res.status(403).json({ message: "Customer permission required" });
    const { allowed: canViewCustomerDetails } = await canUseAccounting(
      req,
      "customer_management",
    );
    const customerLookupSelect =
      "id, name, company_name, first_name, last_name, email, main_email, currency, is_active, created_at";
    let query = supabase
      .from("customers")
      .select(canViewCustomerDetails ? customerProfileSelect : customerLookupSelect);
    if (req.query.includeInactive !== "true")
      query = query.eq("is_active", true);
    const { data, error } = await query.order("name");
    if (error) throw error;
    return res.json({ customers: (data || []).map(formatCustomer) });
  } catch (error) {
    console.error("Customers lookup error:", error);
    return res
      .status(500)
      .json({ message: error?.message || "Unable to load customers" });
  }
});

router.post("/api/customers", async (req, res) => {
  try {
    const { currentUser, allowed } = await canUseAccounting(
      req,
      "customer_management",
      "create",
    );
    if (!allowed)
      return res.status(403).json({ message: "Invoice permission required" });

    const payload = buildCustomerPayload(req.body || {});
    if (!payload.name)
      return res.status(400).json({ message: "Customer name is required" });

    const { data: existing, error: lookupError } = await supabase
      .from("customers")
      .select("id")
      .ilike("name", payload.name)
      .eq("is_active", true)
      .limit(1);
    if (lookupError) throw lookupError;
    if (existing?.length)
      return res
        .status(409)
        .json({ message: "A customer with that name already exists" });

    const { data: customer, error } = await supabase
      .from("customers")
      .insert({
        ...payload,
        is_active: payload.is_active ?? true,
        currency: payload.currency || "GHS",
        custom_fields: payload.custom_fields || {},
        created_by: currentUser.id,
      })
      .select(customerProfileSelect)
      .single();
    if (error) throw error;
    return res.status(201).json({ customer: formatCustomer(customer) });
  } catch (error) {
    if (isCustomerValidationError(error.message))
      return res.status(400).json({ message: error.message });
    console.error("Customer creation error:", error);
    return res
      .status(500)
      .json({ message: error?.message || "Unable to create customer" });
  }
});

router.patch("/api/customers/:id", async (req, res) => {
  try {
    const { allowed } = await canUseAccounting(
      req,
      "customer_management",
      "update",
    );
    if (!allowed)
      return res.status(403).json({ message: "Invoice permission required" });
    if (!/^\d+$/.test(String(req.params.id)))
      return res.status(400).json({ message: "Invalid customer ID" });

    const payload = buildCustomerPayload(req.body || {});
    if (!Object.keys(payload).length)
      return res
        .status(400)
        .json({ message: "At least one customer field is required" });
    if (
      Object.prototype.hasOwnProperty.call(payload, "name") &&
      !payload.name
    ) {
      return res.status(400).json({ message: "Customer name is required" });
    }

    if (payload.name && payload.is_active !== false) {
      const { data: existing, error: lookupError } = await supabase
        .from("customers")
        .select("id")
        .ilike("name", payload.name)
        .eq("is_active", true)
        .neq("id", req.params.id)
        .limit(1);
      if (lookupError) throw lookupError;
      if (existing?.length)
        return res
          .status(409)
          .json({ message: "A customer with that name already exists" });
    }

    const { data: customer, error } = await supabase
      .from("customers")
      .update(payload)
      .eq("id", req.params.id)
      .select(customerProfileSelect)
      .maybeSingle();
    if (error) throw error;
    if (!customer)
      return res.status(404).json({ message: "Customer not found" });
    return res.json({ customer: formatCustomer(customer) });
  } catch (error) {
    if (isCustomerValidationError(error.message))
      return res.status(400).json({ message: error.message });
    console.error("Customer update error:", error);
    return res
      .status(500)
      .json({ message: error?.message || "Unable to update customer" });
  }
});

const customerInvoiceSelect =
  "id, customer_id, invoice_number, invoice_date, receivable_account_id, currency, exchange_rate, total_amount, customer_message, memo, status, created_at, customer:customers(id, name, currency), receivable_account:ledger_accounts(id, code, name), lines:customer_invoice_lines(id, line_number, item, description, quantity, rate, amount, income_account_id, income_account:ledger_accounts(id, code, name))";
const formatCustomerInvoice = (invoice) => ({
  ...invoice,
  customer: Array.isArray(invoice.customer)
    ? invoice.customer[0]
    : invoice.customer,
  receivable_account: Array.isArray(invoice.receivable_account)
    ? invoice.receivable_account[0]
    : invoice.receivable_account,
  lines: (invoice.lines || [])
    .map((line) => ({
      ...line,
      income_account: Array.isArray(line.income_account)
        ? line.income_account[0]
        : line.income_account,
    }))
    .sort((left, right) => left.line_number - right.line_number),
  open_balance: Number(invoice.open_balance ?? (
    invoice.status === "open" ? Number(invoice.total_amount || 0) : 0
  )),
});

router.get("/api/customer-invoices", async (req, res) => {
  try {
    const { allowed } = await canUseAccounting(req, "customer_invoices");
    if (!allowed)
      return res.status(403).json({ message: "Invoice permission required" });
    let query = supabase
      .from("customer_invoices")
      .select(customerInvoiceSelect);
    if (req.query.customerId) {
      if (!/^\d+$/.test(String(req.query.customerId))) {
        return res.status(400).json({ message: "Invalid customer ID" });
      }
      query = query.eq("customer_id", req.query.customerId);
    }
    const { data, error } = await query
      .order("invoice_date", { ascending: false })
      .order("id", { ascending: false });
    if (error) throw error;
    const invoices = await withCustomerInvoiceBalances(data || []);
    return res.json({ invoices: invoices.map(formatCustomerInvoice) });
  } catch (error) {
    console.error("Customer invoices lookup error:", error);
    return res
      .status(500)
      .json({
        message: error?.message || "Unable to load customer transactions",
      });
  }
});

router.post("/api/customer-invoices", async (req, res) => {
  let createdInvoiceId = null;
  try {
    const { currentUser, allowed } = await canUseAccounting(
      req,
      "customer_invoices",
      "create",
    );
    if (!allowed)
      return res.status(403).json({ message: "Invoice permission required" });
    const customerId = String(req.body?.customerId ?? "");
    const invoiceNumber = String(req.body?.invoiceNumber || "").trim();
    const invoiceDate = String(req.body?.invoiceDate || "");
    const accountId = String(req.body?.receivableAccountId ?? "");
    const currencyCode = String(req.body?.currency || "GHS")
      .trim()
      .toUpperCase();
    const exchangeRate = Number(req.body?.exchangeRate ?? 1);
    const lines = Array.isArray(req.body?.lines) ? req.body.lines : [];
    if (!/^\d+$/.test(customerId))
      return res.status(400).json({ message: "Select a valid customer" });
    if (!invoiceNumber)
      return res.status(400).json({ message: "Invoice number is required" });
    if (!/^\d+$/.test(accountId))
      return res
        .status(400)
        .json({ message: "Select a valid receivable account" });
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(invoiceDate) ||
      Number.isNaN(Date.parse(`${invoiceDate}T00:00:00Z`))
    ) {
      return res.status(400).json({ message: "Enter a valid invoice date" });
    }
    if (!/^[A-Z]{3,10}$/.test(currencyCode))
      return res.status(400).json({ message: "Enter a valid currency code" });
    if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) {
      return res
        .status(400)
        .json({ message: "Exchange rate must be greater than zero" });
    }
    if (!lines.length || lines.length > 100) {
      return res
        .status(400)
        .json({ message: "Add between 1 and 100 invoice lines" });
    }
    const normalizedLines = lines.map((line, index) => {
      const quantity = Number(line.quantity);
      const rate = Number(line.rate);
      return {
        line_number: index + 1,
        item: String(line.item || "").trim() || null,
        description: String(line.description || "").trim() || null,
        income_account_id: String(line.incomeAccountId ?? ""),
        quantity,
        rate,
        amount: Number((quantity * rate).toFixed(2)),
      };
    });
    if (
      normalizedLines.some(
        (line) =>
          !Number.isFinite(line.quantity) ||
          line.quantity <= 0 ||
          !Number.isFinite(line.rate) ||
          line.rate < 0 ||
          !/^\d+$/.test(line.income_account_id) ||
          !Number.isFinite(line.amount) ||
          line.amount <= 0,
      )
    ) {
      return res
        .status(400)
        .json({
          message:
            "Each invoice line needs a positive quantity and amount, and an income account",
        });
    }
    const totalAmount = Number(
      normalizedLines.reduce((sum, line) => sum + line.amount, 0).toFixed(2),
    );

    const { data: customer, error: customerError } = await supabase
      .from("customers")
      .select("id")
      .eq("id", customerId)
      .eq("is_active", true)
      .maybeSingle();
    if (customerError) throw customerError;
    if (!customer)
      return res.status(400).json({ message: "Choose an active customer" });

    const { data: account, error: accountError } = await supabase
      .from("ledger_accounts")
      .select("id, code, name, group_ledger")
      .eq("id", accountId)
      .eq("is_active", true)
      .eq("account_type", "asset")
      .ilike("group_ledger", "Account Receivable")
      .maybeSingle();
    if (accountError) throw accountError;
    if (!account)
      return res
        .status(400)
        .json({
          message:
            "Choose an active ledger account from the Account Receivable group",
        });

    const incomeAccountIds = [
      ...new Set(normalizedLines.map((line) => line.income_account_id)),
    ];
    const { data: incomeAccounts, error: incomeAccountsError } = await supabase
      .from("ledger_accounts")
      .select("id, code, name")
      .in("id", incomeAccountIds)
      .eq("is_active", true)
      .eq("account_type", "income");
    if (incomeAccountsError) throw incomeAccountsError;
    if ((incomeAccounts || []).length !== incomeAccountIds.length) {
      return res
        .status(400)
        .json({
          message: "Choose an active income account for every invoice line",
        });
    }
    const incomeAccountsById = new Map(
      incomeAccounts.map((incomeAccount) => [
        String(incomeAccount.id),
        incomeAccount,
      ]),
    );

    const { data: invoice, error: invoiceError } = await supabase
      .from("customer_invoices")
      .insert({
        customer_id: customerId,
        invoice_number: invoiceNumber,
        invoice_date: invoiceDate,
        receivable_account_id: accountId,
        currency: currencyCode,
        exchange_rate: exchangeRate,
        total_amount: totalAmount,
        customer_message:
          String(req.body?.customerMessage || "").trim() || null,
        memo: String(req.body?.memo || "").trim() || null,
        created_by: currentUser.id,
      })
      .select("id")
      .single();
    if (invoiceError) {
      if (invoiceError.code === "23505") {
        return res
          .status(409)
          .json({
            message: "This invoice number is already used for this customer",
          });
      }
      throw invoiceError;
    }
    createdInvoiceId = invoice.id;

    const { error: linesError } = await supabase
      .from("customer_invoice_lines")
      .insert(
        normalizedLines.map((line) => ({
          ...line,
          customer_invoice_id: invoice.id,
        })),
      );
    if (linesError) throw linesError;

    const { data: journalEntry, error: journalEntryError } = await supabase
      .from("journal_entries")
      .insert({
        entry_date: invoiceDate,
        reference: invoiceNumber,
        description: `Customer invoice ${invoiceNumber}`,
        source: "invoice",
        customer_invoice_id: invoice.id,
        created_by: currentUser.id,
      })
      .select("id")
      .single();
    if (journalEntryError) throw journalEntryError;

    const journalLines = [
      {
        journal_entry_id: journalEntry.id,
        account: `${account.code} - ${account.name}`,
        debit: totalAmount,
        credit: 0,
        memo: `Receivable for invoice ${invoiceNumber}`,
      },
      ...normalizedLines.map((line) => {
        const incomeAccount = incomeAccountsById.get(line.income_account_id);
        return {
          journal_entry_id: journalEntry.id,
          account: `${incomeAccount.code} - ${incomeAccount.name}`,
          debit: 0,
          credit: line.amount,
          memo:
            line.description ||
            line.item ||
            `Income for invoice ${invoiceNumber}`,
        };
      }),
    ];
    const { error: journalLinesError } = await supabase
      .from("journal_lines")
      .insert(journalLines);
    if (journalLinesError) throw journalLinesError;

    const { data: savedInvoice, error: savedInvoiceError } = await supabase
      .from("customer_invoices")
      .select(customerInvoiceSelect)
      .eq("id", invoice.id)
      .single();
    if (savedInvoiceError) throw savedInvoiceError;
    return res
      .status(201)
      .json({ invoice: formatCustomerInvoice(savedInvoice) });
  } catch (error) {
    if (createdInvoiceId) {
      const { error: cleanupError } = await supabase
        .from("customer_invoices")
        .delete()
        .eq("id", createdInvoiceId);
      if (cleanupError)
        console.error("Customer invoice cleanup error:", cleanupError);
    }
    console.error("Customer invoice creation error:", error);
    return res
      .status(500)
      .json({ message: error?.message || "Unable to save customer invoice" });
  }
});

router.get("/api/deposits", async (req, res) => {
  try {
    const { allowed } = await canUseAccounting(req, "deposit_history");
    if (!allowed)
      return res.status(403).json({ message: "Deposit permission required" });
    const { data, error } = await supabase
      .from("deposit_records")
      .select(
        "id, journal_entry_id, deposit_date, reference, currency, subtotal, cash_back_amount, memo, created_at, cash_bank_accounts(account_name), deposit_ledger_accounts:ledger_accounts!deposit_records_deposit_ledger_account_id_fkey(code, name), deposit_lines(id)",
      )
      .order("deposit_date", { ascending: false })
      .order("id", { ascending: false })
      .limit(200);
    if (error) throw error;
    return res.json({
      deposits: (data || []).map((deposit) => ({
        ...deposit,
        account_name:
          (() => {
            const ledger = relationRecord(deposit.deposit_ledger_accounts);
            return ledger
              ? `${ledger.code} - ${ledger.name}`
              : relationRecord(deposit.cash_bank_accounts)?.account_name || "";
          })(),
        line_count: (deposit.deposit_lines || []).length,
      })),
    });
  } catch (error) {
    console.error("Deposit history lookup error:", error);
    return res
      .status(500)
      .json({ message: error?.message || "Unable to load deposit history" });
  }
});

router.post("/api/deposits", async (req, res) => {
  try {
    const { currentUser, allowed } = await canUseAccounting(
      req,
      "make_deposit",
      "create",
    );
    if (!allowed)
      return res.status(403).json({ message: "Deposit permission required" });

    const depositDate = String(req.body?.depositDate || "").trim();
    const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(depositDate)
      ? new Date(`${depositDate}T00:00:00Z`)
      : null;
    if (
      !parsedDate ||
      Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== depositDate
    )
      return res.status(400).json({ message: "Enter a valid deposit date" });

    const depositLedgerAccountId = Number(req.body?.depositLedgerAccountId);
    const cashBackAmount = Number(req.body?.cashBackAmount || 0);
    const rawLines = Array.isArray(req.body?.lines) ? req.body.lines : [];
    if (!Number.isSafeInteger(depositLedgerAccountId) || depositLedgerAccountId <= 0)
      return res.status(400).json({ message: "Select a valid asset account to deposit into" });
    if (!rawLines.length || rawLines.length > 100)
      return res.status(400).json({
        message: "A deposit must have between 1 and 100 payment lines",
      });
    if (
      !Number.isFinite(cashBackAmount) ||
      cashBackAmount < 0 ||
      cashBackAmount > 999999999999.99 ||
      Math.abs(cashBackAmount * 100 - Math.round(cashBackAmount * 100)) > 1e-7
    )
      return res.status(400).json({ message: "Enter a valid cash back amount" });
    const lines = rawLines.map((line) => ({
      paymentRecordId:
        line?.paymentRecordId === null ||
        line?.paymentRecordId === undefined ||
        line?.paymentRecordId === ""
          ? null
          : Number(line.paymentRecordId),
      partyType: String(line?.partyType || "").trim().toLowerCase(),
      partyId:
        line?.partyId === null || line?.partyId === undefined || line?.partyId === ""
          ? null
          : Number(line.partyId),
      receivedFrom: String(line?.receivedFrom || "").trim(),
      fromAccount: String(line?.fromAccount || "").trim(),
      memo: String(line?.memo || "").trim(),
      chequeNumber: String(line?.chequeNumber || "").trim(),
      paymentMethod: String(line?.paymentMethod || "").trim().toLowerCase(),
      amount: Number(line?.amount),
    }));
    if (
      lines.some(
        (line) =>
          (line.paymentRecordId !== null &&
            (!Number.isSafeInteger(line.paymentRecordId) ||
              line.paymentRecordId <= 0)) ||
          !["supplier", "customer", "employee"].includes(line.partyType) ||
          !Number.isSafeInteger(line.partyId) ||
          line.partyId <= 0 ||
          !line.receivedFrom ||
          line.receivedFrom.length > 200 ||
          !line.fromAccount ||
          line.fromAccount.length > 150 ||
          line.memo.length > 5000 ||
          line.chequeNumber.length > 100 ||
          !["cash", "cheque", "bank_transfer"].includes(line.paymentMethod) ||
          !Number.isFinite(line.amount) ||
          line.amount <= 0 ||
          line.amount > 999999999999.99 ||
          Math.abs(line.amount * 100 - Math.round(line.amount * 100)) > 1e-7
      )
    )
      return res.status(400).json({
        message:
          "Each line needs a name, account, valid payment method, and positive amount with up to two decimals",
      });
    const subtotalCents = lines.reduce(
      (sum, line) => sum + Math.round(line.amount * 100),
      0,
    );
    if (subtotalCents > 99999999999999)
      return res.status(400).json({ message: "Deposit total exceeds the supported amount" });
    if (subtotalCents <= Math.round(cashBackAmount * 100))
      return res.status(400).json({
        message: "Cash back must be less than the deposit subtotal",
      });

    const reference = String(req.body?.reference || "").trim();
    const memo = String(req.body?.memo || "").trim();
    const cashBackAccount = String(req.body?.cashBackAccount || "").trim();
    const cashBackMemo = String(req.body?.cashBackMemo || "").trim();
    if (
      reference.length > 100 ||
      memo.length > 5000 ||
      cashBackAccount.length > 150 ||
      cashBackMemo.length > 5000
    )
      return res.status(400).json({ message: "Deposit details are too long" });
    if (cashBackAmount > 0 && !cashBackAccount)
      return res.status(400).json({
        message: "Select an asset account for the cash back",
      });

    const { data: entryId, error } = await supabase.rpc(
      "create_accounting_deposit",
      {
        p_deposit_date: depositDate,
        p_reference: reference || null,
        p_memo: memo || null,
        p_deposit_ledger_account_id: depositLedgerAccountId,
        p_cash_back_account: cashBackAmount > 0 ? cashBackAccount : null,
        p_cash_back_memo: cashBackMemo || null,
        p_cash_back_amount: cashBackAmount,
        p_lines: lines,
        p_created_by: currentUser.id,
      },
    );
    if (error) {
      if (error.code === "23505")
        return res.status(409).json({
          message: "A selected customer payment was already included in another deposit",
        });
      if (["P0001", "22023", "23503", "23514"].includes(error.code))
        return res.status(400).json({ message: error.message });
      throw error;
    }
    return res.status(201).json({ entryId });
  } catch (error) {
    console.error("Deposit creation error:", error);
    return res
      .status(500)
      .json({ message: error?.message || "Unable to save deposit" });
  }
});

router.get("/api/payments/history", async (req, res) => {
  try {
    const { allowed } = await canUseAccounting(req);
    if (!allowed)
      return res.status(403).json({ message: "Payment permission required" });
    const payee = String(req.query?.payee || "").trim();
    if (!payee) return res.json({ payments: [] });
    const { data, error } = await supabase
      .from("payment_records")
      .select(
        "id, payment_type, payment_number, payment_date, payee, amount, memo, bank_account, journal_entry_id",
      )
      .ilike("payee", payee)
      .order("payment_date", { ascending: false })
      .order("id", { ascending: false })
      .limit(20);
    if (error) throw error;
    return res.json({ payments: data || [] });
  } catch (error) {
    console.error("Payment history lookup error:", error);
    return res
      .status(500)
      .json({ message: error?.message || "Unable to load payment history" });
  }
});

router.get("/api/reports/financial", async (req, res) => {
  try {
    const reportType = String(req.query?.type || "");
    if (!["profit-loss", "balance-sheet"].includes(reportType))
      return res.status(400).json({ message: "Select a valid financial report" });
    const reportPermission =
      reportType === "balance-sheet" ? "balance_sheet" : "profit_and_loss";
    const { allowed } = await canUseAccounting(req, reportPermission);
    if (!allowed)
      return res.status(403).json({ message: "Report permission required" });
    const year = /^\d{4}$/.test(String(req.query?.year || ""))
      ? String(req.query.year)
      : String(new Date().getUTCFullYear());
    const yearEnd = `${year}-12-31`;
    const fixedAssetRegisterAssets =
      reportType === "balance-sheet"
        ? await getFixedAssetRegisterAssets()
        : [];
    const inventoryMovements =
      reportType === "balance-sheet" ? await getInventoryMovements() : [];
    const fixedAssetRegisterBalance =
      reportType === "balance-sheet"
        ? calculateAssetRegisterBalance(fixedAssetRegisterAssets, yearEnd)
        : 0;
    const stockRegisterBalance =
      reportType === "balance-sheet"
        ? calculateInventoryRegisterBalance(inventoryMovements, yearEnd)
        : 0;
    const { data: accounts, error: accountError } = await supabase
      .from("ledger_accounts")
      .select("id, code, name, account_type, is_active")
      .order("code");
    if (accountError) throw accountError;
    const entries = [];
    let offset = 0;
    let entryBatch = [];
    do {
      const { data, error } = await supabase
        .from("journal_entries")
        .select(
          "id, entry_date, reference, description, source, journal_lines(account, debit, credit, memo)",
        )
        .eq("status", "posted")
        .order("entry_date")
        .order("id")
        .range(offset, offset + 999);
      if (error) throw error;
      entryBatch = data || [];
      entries.push(...entryBatch);
      offset += entryBatch.length;
    } while (entryBatch.length === 1000);
    const months = Array.from({ length: 12 }, (_, index) => {
      const date = new Date();
      date.setUTCDate(1);
      date.setUTCMonth(date.getUTCMonth() - (11 - index));
      const key = date.toISOString().slice(0, 7);
      return {
        key,
        label: date.toLocaleString("en", {
          month: "short",
          year: "numeric",
          timeZone: "UTC",
        }),
      };
    });
    const monthlyFixedAssetBalances = Object.fromEntries(
      months.map(({ key }) => {
        const [monthYear, monthNumber] = key.split("-").map(Number);
        const monthEnd = new Date(
          Date.UTC(monthYear, monthNumber, 0),
        ).toISOString().slice(0, 10);
        return [
          key,
          calculateAssetRegisterBalance(fixedAssetRegisterAssets, monthEnd),
        ];
      }),
    );
    const monthlyStockBalances = Object.fromEntries(
      months.map(({ key }) => {
        const [monthYear, monthNumber] = key.split("-").map(Number);
        const monthEnd = new Date(
          Date.UTC(monthYear, monthNumber, 0),
        ).toISOString().slice(0, 10);
        return [
          key,
          calculateInventoryRegisterBalance(inventoryMovements, monthEnd),
        ];
      }),
    );
    const yearEntries = entries.filter((entry) =>
      String(entry.entry_date || "").startsWith(year),
    );
    const throughYearEntries = entries.filter(
      (entry) => String(entry.entry_date || "") <= yearEnd,
    );
    const balancesFor = (sourceEntries) =>
      sourceEntries.reduce((summary, entry) => {
        (entry.journal_lines || []).forEach((line) => {
          summary[line.account] =
            (summary[line.account] || 0) +
            Number(line.debit || 0) -
            Number(line.credit || 0);
        });
        return summary;
      }, {});
    const balancesForYear = balancesFor(yearEntries);
    const balancesThroughYear = balancesFor(throughYearEntries);
    const reportAccounts =
      reportType === "balance-sheet"
        ? [
            ...(accounts || []),
            fixedAssetRegisterAccount,
            stockRegisterAccount,
          ]
        : accounts || [];
    const rowsFor = (balances) =>
      reportAccounts.map((account) => {
        const rawBalance = account.isFixedAssetRegister
          ? fixedAssetRegisterBalance
          : account.isStockRegister
            ? stockRegisterBalance
            : balances[`${account.code} - ${account.name}`] || 0;
        const balance = ["liability", "equity", "income"].includes(
          account.account_type,
        )
          ? -rawBalance
          : rawBalance;
        return { ...account, balance };
      });
    const yearRows = rowsFor(balancesForYear);
    const closingRows = rowsFor(balancesThroughYear);
    const hasBalanceOrIsActive = (account) =>
      account.is_active || Math.abs(account.balance) >= 0.005;
    const profitLoss = yearRows.filter(
      (account) =>
        ["income", "expense"].includes(account.account_type) &&
        hasBalanceOrIsActive(account),
    );
    const balanceSheet = closingRows.filter(
      (account) =>
        ["asset", "liability", "equity"].includes(account.account_type) &&
        hasBalanceOrIsActive(account),
    );
    const cumulativeProfitLoss = closingRows.filter((account) =>
      ["income", "expense"].includes(account.account_type),
    );
    const totalForType = (sourceRows, type) =>
      sourceRows
        .filter((account) => account.account_type === type)
        .reduce((sum, account) => sum + account.balance, 0);
    const assetsTotal = totalForType(balanceSheet, "asset");
    const liabilitiesTotal = totalForType(balanceSheet, "liability");
    const equityAccountsTotal = totalForType(balanceSheet, "equity");
    const retainedEarnings =
      totalForType(cumulativeProfitLoss, "income") -
      totalForType(cumulativeProfitLoss, "expense");
    const totalEquity = equityAccountsTotal + retainedEarnings;
    const liabilitiesAndEquityTotal = liabilitiesTotal + totalEquity;
    const balanceSheetDifference = assetsTotal - liabilitiesAndEquityTotal;
    const monthlyRaw = {};
    months.forEach((month) => {
      monthlyRaw[month.key] = {};
    });
    yearEntries.forEach((entry) => {
      const month = String(entry.entry_date || "").slice(0, 7);
      if (!monthlyRaw[month]) return;
      (entry.journal_lines || []).forEach((line) => {
        monthlyRaw[month][line.account] =
          (monthlyRaw[month][line.account] || 0) +
          Number(line.debit || 0) -
          Number(line.credit || 0);
      });
    });
    const monthlyRows = (sourceRows, closing) =>
      sourceRows.map((account) => {
        let cumulative = 0;
        const values = account.isFixedAssetRegister
          ? months.map((month) => monthlyFixedAssetBalances[month.key])
          : account.isStockRegister
            ? months.map((month) => monthlyStockBalances[month.key])
          : months.map((month) => {
              const raw =
                monthlyRaw[month.key][`${account.code} - ${account.name}`] || 0;
              const signed = ["liability", "equity", "income"].includes(
                account.account_type,
              )
                ? -raw
                : raw;
              cumulative += signed;
              return closing ? cumulative : signed;
            });
        return { ...account, months: values };
      });
    const monthlyProfitLoss = monthlyRows(profitLoss, false);
      const monthlyBalanceSheet = monthlyRows(
        yearRows.filter((account) =>
          ["asset", "liability", "equity"].includes(account.account_type),
        ),
        true,
      );
    const monthlyNetProfit = months.map((_, index) =>
      monthlyProfitLoss.reduce(
        (sum, account) =>
          sum +
          (account.account_type === "income"
            ? account.months[index]
            : -account.months[index]),
        0,
      ),
    );
    const result = { year };
    if (reportType === "profit-loss") {
      result.profitLoss = profitLoss;
      result.netProfit = profitLoss.reduce(
        (sum, account) =>
          sum +
          (account.account_type === "income"
            ? account.balance
            : -account.balance),
        0,
      );
      result.months = months;
      result.monthlyProfitLoss = monthlyProfitLoss;
      result.monthlyNetProfit = monthlyNetProfit;
    } else {
      result.balanceSheet = balanceSheet;
      result.balanceSheetTotal = assetsTotal;
      result.balanceSheetSummary = {
        assets: assetsTotal,
        liabilities: liabilitiesTotal,
        equityAccounts: equityAccountsTotal,
        retainedEarnings,
        totalEquity,
        liabilitiesAndEquity: liabilitiesAndEquityTotal,
        difference: balanceSheetDifference,
      };
      result.months = months;
      result.monthlyBalanceSheet = monthlyBalanceSheet;
    }
    return res.json(result);
  } catch (error) {
    console.error("Financial report lookup error:", error);
    return res
      .status(500)
      .json({ message: error?.message || "Unable to load financial reports" });
  }
});

router.get("/api/reports/financial/details", async (req, res) => {
  try {
    const report = String(req.query?.report || "").trim();
    const permission =
      report === "balance-sheet"
        ? "balance_sheet"
        : report === "profit-loss"
          ? "profit_and_loss"
          : "ledger_accounts";
    const { allowed } = await canUseAccounting(req, permission);
    if (!allowed)
      return res.status(403).json({ message: "Report permission required" });
    const account = String(req.query?.account || "").trim();
    const partyType = String(req.query?.partyType || "").trim();
    const partyId = Number(req.query?.partyId);
    const allYears = req.query?.year === "all";
    const year = /^\d{4}$/.test(String(req.query?.year || ""))
      ? String(req.query.year)
      : allYears
        ? null
        : String(new Date().getUTCFullYear());
    const month = String(req.query?.month || "").trim();
    const reportTypes =
      report === "profit-loss"
        ? ["income", "expense"]
        : report === "balance-sheet"
          ? ["asset", "liability", "equity"]
          : [];
    if (
      (!account && !reportTypes.length) &&
      !(
        ["supplier", "customer", "employee"].includes(partyType) &&
        Number.isSafeInteger(partyId) &&
        partyId > 0
      )
    )
      return res.status(400).json({ message: "Account or report is required" });
    if (
      (partyType || req.query?.partyId !== undefined) &&
      (!["supplier", "customer", "employee"].includes(partyType) ||
        !Number.isSafeInteger(partyId) ||
        partyId <= 0)
    ) {
      return res.status(400).json({ message: "A valid party type and ID are required" });
    }
    const { data: entries, error } = await supabase
      .from("journal_entries")
      .select(
        "id, entry_date, reference, description, source, supplier_bill:supplier_bills(due_date), journal_lines(id, account, debit, credit, memo, supplier_id, customer_id, employee_id, supplier:suppliers(name), customer:customers(name), employee:employees(first_name, last_name, users(name))), payment_records(payee)",
      )
      .eq("status", "posted")
      .order("entry_date", { ascending: false })
      .order("id", { ascending: false });
    if (error) throw error;
    const accountNames = reportTypes.length
      ? (
          await supabase
            .from("ledger_accounts")
            .select("code, name")
            .in("account_type", reportTypes)
        ).data || []
      : [];
    const reportAccounts = new Set(
      accountNames.map((item) => `${item.code} - ${item.name}`),
    );
    const details = (entries || [])
      .filter(
        (entry) =>
          (!year || String(entry.entry_date).startsWith(year)) &&
          (!month || String(entry.entry_date).startsWith(month)),
      )
      .map((entry) => ({
        ...entry,
        lines: (entry.journal_lines || []).flatMap((line, lineIndex) => {
          const matches = partyType
            ? Number(line[`${partyType}_id`]) === partyId
            : account
              ? line.account === account
              : reportAccounts.has(line.account);
          if (!matches) return [];
          const split = (entry.journal_lines || [])
            .filter((_, index) => index !== lineIndex)
            .map((splitLine) => splitLine.account)
            .filter(Boolean)
            .join(", ");
          return [{ ...line, split }];
        }),
      }))
      .filter((entry) => entry.lines.length);
    return res.json({ account, partyType, partyId: partyType ? partyId : null, month, entries: details });
  } catch (error) {
    console.error("Financial report detail lookup error:", error);
    return res
      .status(500)
      .json({ message: error?.message || "Unable to load report details" });
  }
});

router.get("/api/reports/aging", async (req, res) => {
  try {
    const type = String(req.query?.type || "all");
    if (!["all", "supplier-aging", "customer-aging"].includes(type))
      return res.status(400).json({ message: "Select a valid aging report" });
    const supplierAccess = await canUseAccounting(req, "supplier_aging");
    const customerAccess = await canUseAccounting(req, "customer_aging");
    const allowed =
      type === "supplier-aging"
        ? supplierAccess.allowed
        : type === "customer-aging"
          ? customerAccess.allowed
          : supplierAccess.allowed || customerAccess.allowed;
    if (!allowed)
      return res.status(403).json({ message: "Report permission required" });
    const { data, error } = await supabase
      .from("supplier_bills")
      .select(
        "id, supplier_id, document_type, reference, bill_date, due_date, currency, total_amount, supplier:suppliers(id, name, currency)",
      )
      .order("bill_date", { ascending: true });
    if (error) throw error;
    const bills = await withSupplierBillBalances(data || []);
    const { data: invoiceData, error: invoiceError } = await supabase
      .from("customer_invoices")
      .select(
        "id, customer_id, invoice_number, invoice_date, currency, total_amount, status, customer:customers(id, name, currency)",
      )
      .eq("status", "open")
      .order("invoice_date", { ascending: true });
    if (invoiceError) throw invoiceError;
    const invoices = await withCustomerInvoiceBalances(invoiceData || []);
    const suppliersById = new Map();
    for (const bill of bills) {
      const supplier = Array.isArray(bill.supplier)
        ? bill.supplier[0]
        : bill.supplier;
      if (!supplier) continue;
      const ageDays = daysSinceDate(bill.bill_date);
      const signedAmount = Number(bill.open_balance || 0);
      if (signedAmount === 0) continue;
      const summary = suppliersById.get(String(supplier.id)) || {
        supplier_id: supplier.id,
        name: supplier.name,
        currency: supplier.currency || bill.currency || "GHS",
        total: 0,
        current: 0,
        days1to30: 0,
        days31to60: 0,
        days61to90: 0,
        over90: 0,
        transactions: [],
      };
      summary.total += signedAmount;
      if (ageDays <= 30) summary.days1to30 += signedAmount;
      else if (ageDays <= 60) summary.days31to60 += signedAmount;
      else if (ageDays <= 90) summary.days61to90 += signedAmount;
      else summary.over90 += signedAmount;
      summary.transactions.push({
        id: bill.id,
        document_type: bill.document_type,
        reference: bill.reference,
        bill_date: bill.bill_date,
        due_date: bill.due_date,
        age_days: ageDays,
        amount:
          Number(bill.total_amount || 0) *
          (bill.document_type === "credit" ? -1 : 1),
        open_balance: signedAmount,
      });
      suppliersById.set(String(supplier.id), summary);
    }
    const customersById = new Map();
    for (const invoice of invoices) {
      const customer = Array.isArray(invoice.customer)
        ? invoice.customer[0]
        : invoice.customer;
      if (!customer) continue;
      const ageDays = daysSinceDate(invoice.invoice_date);
      const amount = Number(invoice.open_balance || 0);
      if (amount === 0) continue;
      const summary = customersById.get(String(customer.id)) || {
        customer_id: customer.id,
        name: customer.name,
        currency: customer.currency || invoice.currency || "GHS",
        total: 0,
        days1to30: 0,
        days31to60: 0,
        days61to90: 0,
        over90: 0,
        transactions: [],
      };
      summary.total += amount;
      if (ageDays <= 30) summary.days1to30 += amount;
      else if (ageDays <= 60) summary.days31to60 += amount;
      else if (ageDays <= 90) summary.days61to90 += amount;
      else summary.over90 += amount;
      summary.transactions.push({
        id: invoice.id,
        document_type: "invoice",
        reference: invoice.invoice_number,
        invoice_date: invoice.invoice_date,
        age_days: ageDays,
        amount: Number(invoice.total_amount || 0),
        open_balance: amount,
      });
      customersById.set(String(customer.id), summary);
    }
    const result = {
      message: "Outstanding balances include recorded receipts, payments, and supplier credits.",
    };
    if (type !== "customer-aging" && supplierAccess.allowed) {
      result.suppliers = [...suppliersById.values()].filter(
        (supplier) => supplier.total !== 0,
      );
    }
    if (type !== "supplier-aging" && customerAccess.allowed) {
      result.customers = [...customersById.values()].filter(
        (customer) => customer.total !== 0,
      );
    }
    return res.json(result);
  } catch (error) {
    console.error("Aging report lookup error:", error);
    return res
      .status(500)
      .json({ message: error?.message || "Unable to load aging reports" });
  }
});

router.get(
  ["/api/settlements/pending", "/api/settlements-pending"],
  async (req, res) => {
  try {
    const type = String(req.query?.type || "");
    if (!["receipt", "supplier_payment"].includes(type)) {
      return res.status(400).json({ message: "Select receipts or supplier payments" });
    }
    const currency = String(req.query?.currency || "").trim().toUpperCase();
    if (currency && !/^[A-Z]{3,10}$/.test(currency)) {
      return res.status(400).json({ message: "Enter a valid currency code" });
    }
    const partyId = String(req.query?.partyId || "");
    if (!/^\d+$/.test(partyId) || Number(partyId) <= 0) {
      return res.status(400).json({ message: "Select a valid customer or supplier" });
    }
    const permission =
      type === "receipt" ? "customer_receipts" : "supplier_payments";
    const { allowed } = await canUseAccounting(req, permission);
    if (!allowed)
      return res.status(403).json({ message: "Settlement permission required" });

    if (type === "receipt") {
      const { data, error } = await supabase
        .from("customer_invoices")
        .select(
          "id, customer_id, invoice_number, invoice_date, currency, total_amount, status, customer:customers(id, name)",
        )
        .eq("status", "open")
        .eq("customer_id", partyId)
        .order("invoice_date", { ascending: true })
        .order("id", { ascending: true });
      if (error) throw error;
      const invoices = await withCustomerInvoiceBalances(
        (data || []).filter(
          (invoice) => !currency || invoice.currency.toUpperCase() === currency,
        ),
      );
      return res.json({
        transactions: invoices
          .filter((invoice) => invoice.open_balance > 0)
          .map((invoice) => ({
            ...invoice,
            customer: relationRecord(invoice.customer),
          })),
        },
      );
    }

    const { data, error } = await supabase
      .from("supplier_bills")
      .select(
        "id, supplier_id, document_type, reference, bill_date, due_date, currency, total_amount, supplier:suppliers(id, name)",
      )
      .eq("supplier_id", partyId)
      .order("bill_date", { ascending: true })
      .order("id", { ascending: true });
    if (error) throw error;
    const bills = await withSupplierBillBalances(data || []);
    return res.json({
      transactions: bills
        .filter(
          (bill) =>
            bill.document_type === "bill" &&
            bill.open_balance > 0 &&
            (!currency || bill.currency.toUpperCase() === currency),
        )
        .map((bill) => ({
          ...bill,
          supplier: relationRecord(bill.supplier),
        })),
    });
  } catch (error) {
    console.error("Pending settlement lookup error:", error);
    return res.status(500).json({
      message: error?.message || "Unable to load pending transactions",
    });
  }
});

const createSettlement = async (req, res, settlementType) => {
  try {
    const permission =
      settlementType === "receipt" ? "customer_receipts" : "supplier_payments";
    const { currentUser, allowed } = await canUseAccounting(
      req,
      permission,
      "create",
    );
    if (!allowed)
      return res.status(403).json({ message: "Settlement permission required" });

    const partyId = Number(req.body?.partyId);
    const cashBankAccountId = Number(req.body?.cashBankAccountId);
    const settlementDate = String(req.body?.settlementDate || "").trim();
    const paymentType = String(req.body?.paymentType || "").trim();
    const reference = String(req.body?.reference || "").trim();
    const memo = String(req.body?.memo || "").trim();
    const rawAllocations = Array.isArray(req.body?.allocations)
      ? req.body.allocations
      : [];
    if (!Number.isSafeInteger(partyId) || partyId <= 0) {
      return res.status(400).json({ message: "Select a valid customer or supplier" });
    }
    if (!Number.isSafeInteger(cashBankAccountId) || cashBankAccountId <= 0) {
      return res.status(400).json({ message: "Select a cash or bank account" });
    }
    const parsedSettlementDate = /^\d{4}-\d{2}-\d{2}$/.test(settlementDate)
      ? new Date(`${settlementDate}T00:00:00Z`)
      : null;
    if (
      !parsedSettlementDate ||
      Number.isNaN(parsedSettlementDate.getTime()) ||
      parsedSettlementDate.toISOString().slice(0, 10) !== settlementDate
    ) {
      return res.status(400).json({ message: "Enter a valid settlement date" });
    }
    if (!["cheque", "cash", "bank_transfer"].includes(paymentType)) {
      return res.status(400).json({ message: "Select cash, cheque, or bank transfer" });
    }
    if (reference.length > 100 || memo.length > 5000) {
      return res.status(400).json({ message: "Reference or memo is too long" });
    }
    if (!rawAllocations.length || rawAllocations.length > 100) {
      return res.status(400).json({
        message: "Select between 1 and 100 outstanding transactions",
      });
    }
    const allocations = rawAllocations.map((allocation) => ({
      documentId: Number(allocation?.documentId),
      amount: Number(allocation?.amount),
    }));
    if (
      allocations.some(
        (allocation) =>
          !Number.isSafeInteger(allocation.documentId) ||
          allocation.documentId <= 0 ||
          !Number.isFinite(allocation.amount) ||
          allocation.amount <= 0 ||
          Math.round(allocation.amount * 100) !== allocation.amount * 100,
      )
    ) {
      return res.status(400).json({
        message: "Every selected transaction needs a valid amount",
      });
    }
    if (
      new Set(allocations.map((allocation) => allocation.documentId)).size !==
      allocations.length
    ) {
      return res.status(400).json({
        message: "A transaction can only be selected once",
      });
    }

    const { data, error } = await supabase.rpc("create_document_settlement", {
      p_settlement_type: settlementType,
      p_party_id: partyId,
      p_settlement_date: settlementDate,
      p_payment_type: paymentType,
      p_reference: reference || null,
      p_cash_bank_account_id: cashBankAccountId,
      p_memo: memo || null,
      p_allocations: allocations,
      p_created_by: currentUser.id,
    });
    if (error) {
      if (error.code === "P0001" || error.code === "22023") {
        return res.status(400).json({ message: error.message });
      }
      throw error;
    }
    return res.status(201).json({ settlement: data });
  } catch (error) {
    console.error(`${settlementType} creation error:`, error);
    return res.status(500).json({
      message: error?.message || "Unable to save settlement",
    });
  }
};

router.post(
  ["/api/settlements/receipts", "/api/settlements-receipts"],
  (req, res) => createSettlement(req, res, "receipt"),
);

router.post(
  [
    "/api/settlements/supplier-payments",
    "/api/settlements-supplier-payments",
  ],
  (req, res) => createSettlement(req, res, "supplier_payment"),
);

router.get("/api/leave-applications", async (req, res) => {
  try {
    const { currentUser, allowed } = await canUseLeaveManagement(req);
    if (!currentUser)
      return res.status(401).json({ message: "Authentication required" });
    if (!allowed)
      return res.status(403).json({ message: "Leave management permission required" });

    let query = supabase
      .from("leave_applications")
      .select(leaveApplicationSelect)
      .order("created_at", { ascending: false });
    const { allowed: canReview } = await canUsePermission(
      req,
      "leave_management",
      "update",
    );
    if (
      String(req.companyRole || currentUser.role).toLowerCase() !== "admin" &&
      !canReview
    ) {
      query = query.eq("user_id", currentUser.id);
    }

    const { data, error } = await query;
    if (error) throw error;
    return res.json({ applications: data || [] });
  } catch (error) {
    console.error("Leave application lookup error:", error);
    return res.status(500).json({
      message: error?.message || "Unable to load leave applications",
    });
  }
});

router.post("/api/leave-applications", async (req, res) => {
  try {
    const { currentUser, allowed } = await canUseLeaveManagement(req);
    if (!currentUser)
      return res.status(401).json({ message: "Authentication required" });
    if (!allowed)
      return res.status(403).json({ message: "Leave management permission required" });

    const leaveType = String(req.body?.leaveType || "").trim();
    const startDate = String(req.body?.startDate || "").trim();
    const endDate = String(req.body?.endDate || "").trim();
    const reason = String(req.body?.reason || "").trim();
    if (!leaveType || leaveType.length > 80) {
      return res.status(400).json({ message: "Enter a valid leave type" });
    }
    if (!isValidDateOnly(startDate) || !isValidDateOnly(endDate)) {
      return res.status(400).json({ message: "Enter valid leave dates" });
    }
    if (endDate < startDate) {
      return res.status(400).json({
        message: "Leave end date must be on or after the start date",
      });
    }
    if (!reason || reason.length > 2000) {
      return res.status(400).json({
        message: "Enter a reason of no more than 2000 characters",
      });
    }

    const { data, error } = await supabase
      .from("leave_applications")
      .insert({
        user_id: currentUser.id,
        leave_type: leaveType,
        start_date: startDate,
        end_date: endDate,
        reason,
      })
      .select(leaveApplicationSelect)
      .single();
    if (error) throw error;
    return res.status(201).json({ application: data });
  } catch (error) {
    console.error("Leave application creation error:", error);
    return res.status(500).json({
      message: error?.message || "Unable to submit leave application",
    });
  }
});

router.patch("/api/leave-applications", async (req, res) => {
  try {
    const { currentUser, allowed } = await canUsePermission(
      req,
      "leave_management",
    );
    if (!currentUser)
      return res.status(401).json({ message: "Authentication required" });
    if (!allowed)
      return res
        .status(403)
        .json({ message: "Leave update permission required" });

    const applicationId = Number(req.query?.id);
    if (!Number.isSafeInteger(applicationId) || applicationId < 1) {
      return res.status(400).json({ message: "Invalid leave application ID" });
    }
    const status = String(req.body?.status || "").trim();
    if (!["approved", "rejected"].includes(status)) {
      return res.status(400).json({
        message: "Leave application status must be approved or rejected",
      });
    }
    const adminNote = String(req.body?.adminNote || "").trim();
    if (adminNote.length > 2000) {
      return res.status(400).json({
        message: "Administrator note must be no more than 2000 characters",
      });
    }

    const { data, error } = await supabase
      .from("leave_applications")
      .update({
        status,
        admin_note: adminNote || null,
        reviewed_by: currentUser.id,
        reviewed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", applicationId)
      .eq("status", "pending")
      .select(leaveApplicationSelect)
      .maybeSingle();
    if (error) throw error;
    if (!data) {
      return res.status(409).json({
        message: "Leave application not found or already reviewed",
      });
    }
    return res.json({ application: data });
  } catch (error) {
    console.error("Leave application review error:", error);
    return res.status(500).json({
      message: error?.message || "Unable to review leave application",
    });
  }
});

router.get("/api/journal/lookups", async (req, res) => {
  try {
    const [
      journalAccess,
      ledgerAccess,
      supplierAccess,
      supplierBillAccess,
      customerAccess,
      chequeAccess,
    ] = await Promise.all(
      [
        "journal_entries",
        "ledger_accounts",
        "supplier_management",
        "supplier_bills",
        "customer_management",
        "write_cheque",
      ].map((permission) => canUseAccounting(req, permission)),
    );
    if (
      ![
        journalAccess,
        ledgerAccess,
        supplierAccess,
        supplierBillAccess,
        customerAccess,
        chequeAccess,
      ].some(({ allowed }) => allowed)
    )
      return res.status(403).json({ message: "Journal permission required" });
    const showAllParties = journalAccess.allowed || ledgerAccess.allowed;

    const [supplierResult, customerResult, employeeResult] = await Promise.all([
      supabase
        .from("suppliers")
        .select("id, name, is_active")
        .order("name"),
      supabase
        .from("customers")
        .select("id, name, is_active")
        .order("name"),
      supabase
        .from("employees")
        .select("id, first_name, last_name, users(name)")
        .order("first_name", { ascending: true }),
    ]);

    if (supplierResult.error) throw supplierResult.error;
    if (customerResult.error) throw customerResult.error;
    if (employeeResult.error) throw employeeResult.error;

    const { data: partyLines, error: partyLinesError } = await supabase
      .from("journal_lines")
      .select(
        "supplier_id, customer_id, employee_id, debit, credit, journal_entries!inner(status, source)",
      )
      .eq("journal_entries.status", "posted");
    if (partyLinesError) throw partyLinesError;
    const partyBalances = (partyLines || []).reduce((balances, line) => {
      const entry = relationRecord(line.journal_entries);
      if (
        [
          "invoice",
          "receipt",
          "supplier_bill",
          "supplier_credit",
          "supplier_payment",
        ].includes(entry?.source)
      ) {
        return balances;
      }
      for (const partyType of ["supplier", "customer", "employee"]) {
        const partyId = line[`${partyType}_id`];
        if (partyId === null || partyId === undefined) continue;
        const key = `${partyType}:${partyId}`;
        const balanceDelta =
          partyType === "customer"
            ? Number(line.debit || 0) - Number(line.credit || 0)
            : Number(line.credit || 0) - Number(line.debit || 0);
        balances[key] =
          (balances[key] || 0) + balanceDelta;
      }
      return balances;
    }, {});

    const [billResult, invoiceResult, payrollResult] = await Promise.all([
      supabase
        .from("supplier_bills")
        .select("id, supplier_id, document_type, currency, bill_date, total_amount"),
      supabase
        .from("customer_invoices")
        .select("id, customer_id, currency, total_amount, status")
        .eq("status", "open"),
      supabase
        .from("payroll_entries")
        .select("employee_id, net_pay, payroll_runs!inner(status)")
        .eq("payroll_runs.status", "processed"),
    ]);
    if (billResult.error) throw billResult.error;
    if (invoiceResult.error) throw invoiceResult.error;
    if (payrollResult.error) throw payrollResult.error;

    const billBalanceDetails = await getSupplierBillBalanceDetails(
      billResult.data || [],
    );
    for (const [groupKey, amount] of billBalanceDetails.linkedPaymentApplications) {
      const supplierId = groupKey.split(":")[0];
      const key = `supplier:${supplierId}`;
      partyBalances[key] = (partyBalances[key] || 0) + amount;
    }
    const bills = billBalanceDetails.bills;
    const invoices = await withCustomerInvoiceBalances(
      invoiceResult.data || [],
    );
    for (const bill of bills) {
      const key = `supplier:${bill.supplier_id}`;
      partyBalances[key] =
        (partyBalances[key] || 0) +
        Number(bill.open_balance || 0);
    }
    for (const invoice of invoices) {
      const key = `customer:${invoice.customer_id}`;
      partyBalances[key] =
        (partyBalances[key] || 0) + Number(invoice.open_balance || 0);
    }
    for (const payrollEntry of payrollResult.data || []) {
      const key = `employee:${payrollEntry.employee_id}`;
      partyBalances[key] =
        (partyBalances[key] || 0) + Number(payrollEntry.net_pay || 0);
    }

    return res.json({
      suppliers:
        showAllParties ||
        supplierAccess.allowed ||
        supplierBillAccess.allowed ||
        chequeAccess.allowed
          ? (supplierResult.data || []).map((supplier) => ({
        ...supplier,
        balance: partyBalances[`supplier:${supplier.id}`] || 0,
      }))
          : [],
      customers:
        showAllParties || customerAccess.allowed
          ? (customerResult.data || []).map((customer) => ({
        ...customer,
        balance: partyBalances[`customer:${customer.id}`] || 0,
      }))
          : [],
      employees:
        showAllParties || chequeAccess.allowed
          ? (employeeResult.data || []).map((employee) => ({
        id: employee.id,
        name:
          employee.users?.name ||
          `${employee.first_name} ${employee.last_name}`.trim(),
        is_active: true,
        balance: partyBalances[`employee:${employee.id}`] || 0,
      }))
          : [],
    });
  } catch (error) {
    console.error("Journal party lookup error:", error);
    return res
      .status(500)
      .json({ message: error?.message || "Unable to load journal party lookups" });
  }
});

router.get("/api/journal", async (req, res) => {
  try {
    if (req.query?.id !== undefined) {
      const entryId = Number(req.query.id);
      if (!Number.isSafeInteger(entryId) || entryId < 1)
        return res.status(400).json({ message: "Invalid journal entry ID" });

      const { data: entrySummary, error: summaryError } = await supabase
        .from("journal_entries")
        .select("source")
        .eq("id", entryId)
        .maybeSingle();
      if (summaryError) throw summaryError;
      if (!entrySummary)
        return res.status(404).json({ message: "Journal entry not found" });
      const { allowed } = await canUseAccounting(
        req,
        permissionForJournalSource(entrySummary.source),
      );
      if (!allowed)
        return res.status(403).json({ message: "Transaction permission required" });

      const { data: entry, error: entryError } = await supabase
        .from("journal_entries")
        .select(
          "id, entry_date, reference, description, source, status, supplier_bill_id, customer_invoice_id, journal_lines(id, account, debit, credit, memo, supplier_id, customer_id, employee_id), payment_records(id, payment_type, payment_number, payment_date, payee, bank_account, cash_bank_account_id, amount, memo, settlement_type, customer_id, supplier_id, currency, payment_allocations(id, amount, customer_invoice_id, supplier_bill_id, customer_invoice:customer_invoices(id, invoice_number, currency, invoice_date, total_amount), supplier_bill:supplier_bills(id, reference, currency, document_type, bill_date, due_date, total_amount)))",
        )
        .eq("id", entryId)
        .maybeSingle();
      if (entryError) throw entryError;
      if (!entry)
        return res.status(404).json({ message: "Journal entry not found" });
      return res.json({ entry });
    }

    const { allowed } = await canUseAccounting(req, "journal_entries");
    if (!allowed)
      return res.status(403).json({ message: "Journal permission required" });
    const status = String(req.query?.status || "");
    if (status && !["draft", "posted"].includes(status)) {
      return res.status(400).json({ message: "Invalid journal status" });
    }
    const limitValue = req.query?.limit;
    const limit =
      limitValue === undefined
        ? null
        : /^\d+$/.test(String(limitValue))
          ? Number(limitValue)
          : NaN;
    if (limit !== null && (!Number.isInteger(limit) || limit < 1 || limit > 100)) {
      return res.status(400).json({ message: "Invalid journal entry limit" });
    }

    let query = supabase
      .from("journal_entries")
      .select(
        "id, entry_date, reference, description, source, status, created_at, journal_lines(id, account, debit, credit, memo, supplier:suppliers(name), customer:customers(name), employee:employees(first_name, last_name, users(name))), payment_records(id, payment_type, payment_number, payee, amount, bank_account)",
      )
      .order("entry_date", { ascending: false })
      .order("id", { ascending: false });
    if (status) query = query.eq("status", status);
    if (limit !== null) query = query.limit(limit);
    const { data, error } = await query;
    if (error) throw error;
    return res.json({ entries: data || [] });
  } catch (error) {
    console.error("Journal lookup error:", error);
    return res
      .status(500)
      .json({ message: error?.message || "Unable to load journal entries" });
  }
});

router.post("/api/journal", async (req, res) => {
  try {
    const { currentUser, allowed } = await canUseAccounting(
      req,
      "journal_entries",
      "create",
    );
    if (!allowed)
      return res.status(403).json({ message: "Journal permission required" });
    const entryDate = String(req.body?.entryDate || "").trim();
    const description = String(req.body?.description || "").trim();
    const reference = String(req.body?.reference || "").trim() || null;
    const lines = Array.isArray(req.body?.lines) ? req.body.lines : [];
    const hasInvalidParty = lines.some((line) => {
      const partyType = String(line.partyType || "").trim();
      const partyId = line.partyId;
      if (
        !partyType &&
        (partyId === undefined || partyId === null || partyId === "")
      ) {
        return false;
      }
      return (
        !["supplier", "customer", "employee"].includes(partyType) ||
        !Number.isSafeInteger(Number(partyId)) ||
        Number(partyId) <= 0
      );
    });
    if (hasInvalidParty)
      return res.status(400).json({ message: "Select a valid supplier, customer, or employee" });

    const selectedPartyIds = Object.fromEntries(
      ["supplier", "customer", "employee"].map((partyType) => [
        partyType,
        [
          ...new Set(
            lines
              .filter((line) => line.partyType === partyType)
              .map((line) => Number(line.partyId)),
          ),
        ],
      ]),
    );
    const partyNames = new Map();
    for (const [partyType, table] of [
      ["supplier", "suppliers"],
      ["customer", "customers"],
      ["employee", "employees"],
    ]) {
      const ids = selectedPartyIds[partyType];
      if (!ids.length) continue;
      const selection =
        partyType === "employee"
          ? "id, first_name, last_name, users(name)"
          : "id, name";
      const { data, error } = await supabase
        .from(table)
        .select(selection)
        .in("id", ids);
      if (error) throw error;
      for (const party of data || []) {
        const name =
          party.name ||
          party.users?.name ||
          `${party.first_name || ""} ${party.last_name || ""}`.trim();
        partyNames.set(`${partyType}:${party.id}`, name);
      }
    }

    if (
      lines.some(
        (line) =>
          line.partyType &&
          !partyNames.get(`${line.partyType}:${Number(line.partyId)}`),
      )
    ) {
      return res.status(400).json({ message: "One or more selected parties could not be found" });
    }

    const normalizedLines = lines.map((line) => ({
      account: line.partyType
        ? `${line.partyType[0].toUpperCase()}${line.partyType.slice(1)}: ${partyNames.get(`${line.partyType}:${Number(line.partyId)}`)}`
        : String(line.account || "").trim(),
      debit: Number(line.debit || 0),
      credit: Number(line.credit || 0),
      memo: String(line.memo || "").trim() || null,
      supplier_id:
        line.partyType === "supplier" ? Number(line.partyId) : null,
      customer_id:
        line.partyType === "customer" ? Number(line.partyId) : null,
      employee_id:
        line.partyType === "employee" ? Number(line.partyId) : null,
    }));
    const debitTotal = normalizedLines.reduce(
      (sum, line) => sum + line.debit,
      0,
    );
    const creditTotal = normalizedLines.reduce(
      (sum, line) => sum + line.credit,
      0,
    );
    if (
      !entryDate ||
      !description ||
      normalizedLines.length < 2 ||
      normalizedLines.some(
        (line) =>
          !line.account ||
          line.debit < 0 ||
          line.credit < 0 ||
          (line.debit > 0 && line.credit > 0) ||
          (line.debit === 0 && line.credit === 0),
      )
    ) {
      return res
        .status(400)
        .json({
          message: "Date, description, and valid journal lines are required",
        });
    }
    if (Math.abs(debitTotal - creditTotal) > 0.005)
      return res
        .status(400)
        .json({ message: "Debits and credits must balance" });
    const { data: entry, error: entryError } = await supabase
      .from("journal_entries")
      .insert({
        entry_date: entryDate,
        reference,
        description,
        source: "manual",
        created_by: currentUser.id,
      })
      .select("id")
      .single();
    if (entryError) throw entryError;
    const { error: linesError } = await supabase
      .from("journal_lines")
      .insert(
        normalizedLines.map((line) => ({
          ...line,
          journal_entry_id: entry.id,
        })),
      );
    if (linesError) throw linesError;
    return res.status(201).json({ entryId: entry.id });
  } catch (error) {
    console.error("Journal creation error:", error);
    return res
      .status(500)
      .json({ message: error?.message || "Unable to save journal entry" });
  }
});

router.patch("/api/journal", async (req, res) => {
  try {
    const entryId = Number(req.query?.id);
    if (!Number.isSafeInteger(entryId) || entryId < 1)
      return res.status(400).json({ message: "Invalid journal entry ID" });
    const { data: entrySummary, error: summaryError } = await supabase
      .from("journal_entries")
      .select("source")
      .eq("id", entryId)
      .maybeSingle();
    if (summaryError) throw summaryError;
    if (!entrySummary)
      return res.status(404).json({ message: "Journal entry not found" });
    const { currentUser, allowed } = await canUseAccounting(
      req,
      permissionForJournalSource(entrySummary.source),
      "update",
    );
    if (!allowed)
      return res.status(403).json({ message: "Transaction update permission required" });
    if (["cheque", "cash", "bank_transfer"].includes(entrySummary.source)) {
      const { data: linkedPayments, error: linkedPaymentsError } = await supabase
        .from("payment_records")
        .select("id")
        .eq("journal_entry_id", entryId);
      if (linkedPaymentsError) throw linkedPaymentsError;
      const paymentIds = (linkedPayments || []).map((payment) => payment.id);
      if (paymentIds.length) {
        const { data: linkedAssets, error: linkedAssetsError } = await supabase
          .from("fixed_assets")
          .select("id")
          .in("purchase_payment_record_id", paymentIds)
          .limit(1);
        if (linkedAssetsError) throw linkedAssetsError;
        if (linkedAssets?.length) {
          return res.status(409).json({
            message: "This cheque contains a registered fixed asset and cannot be edited; use a correcting transaction",
          });
        }
      }
    }
    const entryDate = String(req.body?.entryDate || "").trim();
    const description = String(req.body?.description || "").trim();
    const reference = String(req.body?.reference || "").trim();
    const lines = Array.isArray(req.body?.lines) ? req.body.lines : [];
    const rawAllocations = Array.isArray(req.body?.allocations)
      ? req.body.allocations
      : [];
    const rawPayment =
      req.body?.payment && typeof req.body.payment === "object"
        ? req.body.payment
        : {};
    const parsedEntryDate = new Date(`${entryDate}T00:00:00.000Z`);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(entryDate) ||
      Number.isNaN(parsedEntryDate.getTime()) ||
      parsedEntryDate.toISOString().slice(0, 10) !== entryDate ||
      !description
    )
      return res.status(400).json({ message: "Enter a valid date and description" });

    const normalizedLines = lines.map((line) => {
      const debit = Number(line.debit || 0);
      const credit = Number(line.credit || 0);
      const partyIds = ["supplier_id", "customer_id", "employee_id"].map(
        (key) => line[key] === "" || line[key] === undefined || line[key] === null
          ? null
          : Number(line[key]),
      );
      if (
        !String(line.account || "").trim() ||
        !Number.isFinite(debit) ||
        !Number.isFinite(credit) ||
        debit < 0 ||
        credit < 0 ||
        Math.abs(debit * 100 - Math.round(debit * 100)) > 0.00001 ||
        Math.abs(credit * 100 - Math.round(credit * 100)) > 0.00001 ||
        (debit > 0 && credit > 0) ||
        (debit === 0 && credit === 0) ||
        partyIds.filter((id) => id !== null).length > 1 ||
        partyIds.some((id) => id !== null && (!Number.isSafeInteger(id) || id < 1))
      ) {
        return null;
      }
      return {
        account: String(line.account).trim(),
        debit,
        credit,
        memo: String(line.memo || "").trim() || null,
        supplier_id: partyIds[0],
        customer_id: partyIds[1],
        employee_id: partyIds[2],
      };
    });
    if (normalizedLines.some((line) => line === null))
      return res.status(400).json({ message: "One or more journal lines are invalid" });

    if (lines.length && lines.length < 2)
      return res.status(400).json({ message: "At least two journal lines are required" });
    if (normalizedLines.length) {
      const debitTotal = normalizedLines.reduce((sum, line) => sum + line.debit, 0);
      const creditTotal = normalizedLines.reduce((sum, line) => sum + line.credit, 0);
      if (Math.abs(debitTotal - creditTotal) > 0.005)
        return res.status(400).json({ message: "Debits and credits must balance" });
    }

    if (
      rawPayment.paymentType !== undefined &&
      !["cheque", "cash", "bank_transfer"].includes(rawPayment.paymentType)
    ) {
      return res.status(400).json({ message: "Select cheque, cash, or bank transfer" });
    }
    if (
      rawPayment.payee !== undefined &&
      (!String(rawPayment.payee).trim() || String(rawPayment.payee).trim().length > 200)
    ) {
      return res.status(400).json({ message: "Enter a valid payee name" });
    }
    if (
      rawPayment.memo !== undefined &&
      String(rawPayment.memo).trim().length > 5000
    ) {
      return res.status(400).json({ message: "Payment memo is too long" });
    }
    const allocations = rawAllocations.map((allocation) => ({
      documentId: Number(allocation?.documentId),
      amount: Number(allocation?.amount),
    }));
    if (
      allocations.length > 100 ||
      allocations.some(
        (allocation) =>
          !Number.isSafeInteger(allocation.documentId) ||
          allocation.documentId < 1 ||
          !Number.isFinite(allocation.amount) ||
          allocation.amount <= 0 ||
          Math.round(allocation.amount * 100) !== allocation.amount * 100,
      ) ||
      new Set(allocations.map((allocation) => allocation.documentId)).size !==
        allocations.length
    ) {
      return res.status(400).json({ message: "One or more payment allocations are invalid" });
    }

    const actorName = await getAccountingActorName(currentUser);
    const { error } = await supabase.rpc("update_user_entered_journal_entry", {
      p_entry_id: entryId,
      p_payload: {
        entryDate,
        reference: reference || null,
        description,
        lines: normalizedLines,
        payment: {
          paymentType: rawPayment.paymentType,
          payee: String(rawPayment.payee || "").trim(),
          memo: String(rawPayment.memo || "").trim(),
        },
        allocations,
      },
      p_actor_id: currentUser.id,
      p_actor_name: actorName,
      p_page: String(req.body?.page || "").trim().slice(0, 200) || "Ledger report",
    });
    if (error) throw error;
    return res.json({ message: "Journal entry updated" });
  } catch (error) {
    console.error("Journal update error:", error);
    return res
      .status(getJournalMutationErrorStatus(error))
      .json({ message: error?.message || "Unable to update journal entry" });
  }
});

router.delete("/api/journal", async (req, res) => {
  try {
    const { currentUser, allowed } = await canUseAccounting(
      req,
      "journal_entries",
      "delete",
    );
    if (!allowed)
      return res.status(403).json({ message: "Journal permission required" });
    const entryId = Number(req.query?.id);
    if (!Number.isSafeInteger(entryId) || entryId < 1)
      return res.status(400).json({ message: "Invalid journal entry ID" });

    const actorName = await getAccountingActorName(currentUser);
    const { error } = await supabase.rpc("void_manual_journal_entry", {
      p_entry_id: entryId,
      p_actor_id: currentUser.id,
      p_actor_name: actorName,
      p_page: String(req.body?.page || "").trim().slice(0, 200) || "Ledger report",
    });
    if (error) throw error;
    return res.json({ message: "Journal entry voided" });
  } catch (error) {
    console.error("Journal void error:", error);
    return res
      .status(getJournalMutationErrorStatus(error))
      .json({ message: error?.message || "Unable to void journal entry" });
  }
});

router.get("/api/audit-trail", async (req, res) => {
  try {
    const { allowed } = await canUseAccounting(req, "audit_trail");
    if (!allowed)
      return res.status(403).json({ message: "Audit trail permission required" });
    const { data, error } = await supabase
      .from("accounting_audit_trail")
      .select(
        "id, actor_name, action, entry_id, page, previous_values, new_values, created_at",
      )
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw error;
    return res.json({ events: data || [] });
  } catch (error) {
    console.error("Accounting audit trail lookup error:", error);
    return res
      .status(500)
      .json({ message: error?.message || "Unable to load the audit trail" });
  }
});

router.post("/api/payments", async (req, res) => {
  let insertedEntryId = null;
  let insertedPaymentId = null;
  try {
    const { currentUser, allowed } = await canUseAccounting(req);
    if (!allowed)
      return res.status(403).json({ message: "Payment permission required" });
    const paymentType = String(req.body?.paymentType || "").trim();
    const payee = String(req.body?.payee || "").trim();
    const paymentDate = String(req.body?.paymentDate || "").trim();
    const supplierId =
      req.body?.supplierId === null || req.body?.supplierId === undefined
        ? null
        : Number(req.body.supplierId);
    const cashBankAccountId = Number(req.body?.cashBankAccountId);
    const amount = Number(req.body?.amount || 0);
    const lines = Array.isArray(req.body?.lines) ? req.body.lines : [];
    if (
      !["cheque", "cash", "bank_transfer"].includes(paymentType) ||
      !payee ||
      !paymentDate ||
      !Number.isInteger(cashBankAccountId) ||
      cashBankAccountId <= 0 ||
      amount <= 0 ||
      !lines.length
    )
      return res
        .status(400)
        .json({
          message:
            "Payment type, date, payee, cash or bank account, amount, and account lines are required",
        });
    if (
      supplierId !== null &&
      (!Number.isSafeInteger(supplierId) || supplierId <= 0)
    )
      return res.status(400).json({ message: "Select a valid supplier" });
    let supplier = null;
    if (supplierId !== null) {
      const { data, error } = await supabase
        .from("suppliers")
        .select("id, name")
        .eq("id", supplierId)
        .maybeSingle();
      if (error) throw error;
      if (!data || data.name !== payee)
        return res.status(400).json({
          message: "The selected supplier does not match the payment payee",
        });
      supplier = data;
    }
    const { data: cashBankAccount, error: cashBankAccountError } =
      await supabase
        .from("cash_bank_accounts")
        .select(
          "id, account_name, ledger_accounts!inner(code, name, account_type, is_active)",
        )
        .eq("id", cashBankAccountId)
        .eq("is_active", true)
        .maybeSingle();
    if (cashBankAccountError) throw cashBankAccountError;
    if (
      !cashBankAccount ||
      cashBankAccount.ledger_accounts.account_type !== "asset" ||
      !cashBankAccount.ledger_accounts.is_active
    )
      return res
        .status(400)
        .json({ message: "Select an active cash or bank account" });
    const linkedBankAccount = `${cashBankAccount.ledger_accounts.code} - ${cashBankAccount.ledger_accounts.name}`;
    const normalizedLines = lines.map((line) => ({
      account: String(line.account || "").trim(),
      debit: Number(line.amount || 0),
      credit: 0,
      memo: String(line.memo || "").trim() || null,
      fixedAsset:
        line.fixedAsset && typeof line.fixedAsset === "object"
          ? {
              assetCode: String(line.fixedAsset.assetCode || "").trim(),
              name: String(line.fixedAsset.name || "").trim(),
              category: String(line.fixedAsset.category || "").trim(),
              salvageValue: Number(line.fixedAsset.salvageValue || 0),
              usefulLifeMonths: Number(line.fixedAsset.usefulLifeMonths),
            }
          : null,
    }));
    if (normalizedLines.some((line) => !line.account || line.debit <= 0))
      return res
        .status(400)
        .json({ message: "Every payment line needs an account and amount" });
    const { data: ledgerAccounts, error: ledgerAccountsError } = await supabase
      .from("ledger_accounts")
      .select("id, code, name, account_type, group_ledger")
      .eq("is_active", true);
    if (ledgerAccountsError) throw ledgerAccountsError;
    const ledgerAccountByName = new Map(
      (ledgerAccounts || []).map((account) => [
        `${account.code} - ${account.name}`,
        account,
      ]),
    );
    if (normalizedLines.some((line) => !ledgerAccountByName.has(line.account)))
      return res.status(400).json({
        message: "Every payment line must use an active ledger account",
      });
    const fixedAssetLines = [];
    for (const line of normalizedLines) {
      const account = ledgerAccountByName.get(line.account);
      if (
        account?.account_type !== "asset" ||
        account.group_ledger?.toLowerCase() !== "fixed assets"
      ) {
        if (line.fixedAsset) {
          return res.status(400).json({
            message: "Only Fixed Assets ledger lines can create fixed asset register entries",
          });
        }
        continue;
      }
      const asset = line.fixedAsset;
      if (
        !asset ||
        !asset.assetCode ||
        asset.assetCode.length > 50 ||
        !asset.name ||
        asset.name.length > 200 ||
        !asset.category ||
        asset.category.length > 100 ||
        !Number.isInteger(asset.usefulLifeMonths) ||
        asset.usefulLifeMonths < 1 ||
        !Number.isFinite(asset.salvageValue) ||
        asset.salvageValue < 0 ||
        asset.salvageValue > line.debit ||
        !isValidDateOnly(paymentDate)
      ) {
        return res.status(400).json({
          message: "Enter asset code, name, category, useful life, purchase date, and a valid salvage value for each Fixed Assets cheque line",
        });
      }
      fixedAssetLines.push({ line, account, asset });
    }
    const lineTotal = normalizedLines.reduce(
      (sum, line) => sum + line.debit,
      0,
    );
    if (Math.abs(lineTotal - amount) > 0.005)
      return res
        .status(400)
        .json({ message: "Payment lines must equal the payment amount" });
    const { data: entry, error: entryError } = await supabase
      .from("journal_entries")
      .insert({
        entry_date: paymentDate,
        reference: req.body?.paymentNumber || null,
        description: `${paymentType} payment to ${payee}`,
        source: paymentType,
        created_by: currentUser.id,
      })
      .select("id")
      .single();
    if (entryError) throw entryError;
    insertedEntryId = entry.id;
    const { error: linesError } = await supabase
      .from("journal_lines")
      .insert([
        ...normalizedLines.map((line) => ({
          account: line.account,
          debit: line.debit,
          credit: line.credit,
          memo: line.memo,
          journal_entry_id: entry.id,
          supplier_id:
            supplier &&
            ledgerAccountByName.get(line.account)?.account_type === "liability" &&
            ledgerAccountByName.get(line.account)?.group_ledger ===
              "Account Payable"
              ? supplier.id
              : null,
        })),
        {
          journal_entry_id: entry.id,
          account: linkedBankAccount,
          debit: 0,
          credit: amount,
          memo: req.body?.memo || null,
        },
      ]);
    if (linesError) throw linesError;
    const { data: payment, error: paymentError } = await supabase
      .from("payment_records")
      .insert({
        journal_entry_id: entry.id,
        payment_type: paymentType,
        payment_number: req.body?.paymentNumber || null,
        payment_date: paymentDate,
        payee,
        bank_account: linkedBankAccount,
        cash_bank_account_id: cashBankAccountId,
        supplier_id: supplier?.id || null,
        amount,
        memo: req.body?.memo || null,
        created_by: currentUser.id,
      })
      .select("id")
      .single();
    if (paymentError) throw paymentError;
    insertedPaymentId = payment.id;
    if (fixedAssetLines.length) {
      const { error: fixedAssetError } = await supabase.from("fixed_assets").insert(
        fixedAssetLines.map(({ line, account, asset }) => ({
          ledger_account_id: account.id,
          purchase_payment_record_id: payment.id,
          asset_code: asset.assetCode,
          name: asset.name,
          category: asset.category,
          purchase_date: paymentDate,
          purchase_cost: line.debit,
          salvage_value: asset.salvageValue,
          useful_life_months: asset.usefulLifeMonths,
          status: "active",
          description: line.memo,
          created_by: currentUser.id,
        })),
      );
      if (fixedAssetError) throw fixedAssetError;
    }
    return res.status(201).json({ paymentId: payment.id, entryId: entry.id });
  } catch (error) {
    if (insertedPaymentId) {
      const { error: paymentCleanupError } = await supabase
        .from("payment_records")
        .delete()
        .eq("id", insertedPaymentId);
      if (paymentCleanupError)
        console.error("Payment cleanup error:", paymentCleanupError);
    }
    if (insertedEntryId) {
      const { error: entryCleanupError } = await supabase
        .from("journal_entries")
        .delete()
        .eq("id", insertedEntryId);
      if (entryCleanupError)
        console.error("Payment journal cleanup error:", entryCleanupError);
    }
    console.error("Payment creation error:", error);
    return res
      .status(error?.code === "23505" ? 409 : 500)
      .json({ message: error?.message || "Unable to save payment" });
  }
});

const updateEmployee = async (req, res) => {
  try {
    const { currentUser, allowed } = await canUsePermission(
      req,
      "employee_management",
    );
    if (!currentUser)
      return res.status(401).json({ message: "Authentication required" });
    if (!allowed)
      return res
        .status(403)
        .json({ message: "Employee management update permission required" });

    const id = Number(req.params.id ?? req.body?.id);
    const firstName = String(req.body?.firstName || "").trim();
    const lastName = String(req.body?.lastName || "").trim();
    const dateOfBirth = String(req.body?.dateOfBirth || "").trim();
    const sex = String(req.body?.sex || "")
      .trim()
      .toLowerCase();
    const departmentId = Number(req.body?.departmentId);
    const basicPay = Number(req.body?.basicPay);
    const allowance = Number(req.body?.allowance || 0);

    if (
      !Number.isInteger(id) ||
      !firstName ||
      !lastName ||
      !dateOfBirth ||
      !sex ||
      !Number.isInteger(departmentId) ||
      !Number.isFinite(basicPay) ||
      !Number.isFinite(allowance)
    ) {
      return res
        .status(400)
        .json({
          message:
            "First name, last name, date of birth, sex, department, and basic pay are required",
        });
    }
    if (basicPay < 0 || allowance < 0)
      return res
        .status(400)
        .json({ message: "Basic pay and allowance cannot be negative" });
    if (!["female", "male"].includes(sex))
      return res
        .status(400)
        .json({ message: "Invalid sex. Use female or male." });

    const { data: existingEmployee, error: lookupError } = await supabase
      .from("employees")
      .select("id, user_id")
      .eq("id", id)
      .maybeSingle();
    if (lookupError) throw lookupError;
    if (!existingEmployee)
      return res.status(404).json({ message: "Employee not found" });

    const { data: department, error: departmentError } = await supabase
      .from("departments")
      .select("id")
      .eq("id", departmentId)
      .maybeSingle();
    if (departmentError) throw departmentError;
    if (!department)
      return res
        .status(400)
        .json({ message: "Selected department does not exist" });

    const { data: employee, error: employeeError } = await supabase
      .from("employees")
      .update({
        first_name: firstName,
        last_name: lastName,
        date_of_birth: dateOfBirth,
        sex,
        qualification: req.body?.qualification?.trim() || null,
        tin_no: req.body?.tinNo?.trim() || null,
        ssni_no: req.body?.ssniNo?.trim() || null,
        position: req.body?.position?.trim() || null,
        department_id: departmentId,
        basic_pay: basicPay,
        allowance,
        bank_name: req.body?.bankName?.trim() || null,
        account_name: req.body?.accountName?.trim() || null,
        is_active: req.body?.isActive !== false,
        ...(req.body?.profileImage
          ? { profile_image: req.body.profileImage }
          : {}),
      })
      .eq("id", id)
      .select()
      .single();
    if (employeeError) throw employeeError;

    if (existingEmployee.user_id) {
      const email = normalizeEmail(req.body?.email);
      const userUpdate = { name: `${firstName} ${lastName}`.trim() };
      if (email) userUpdate.email = email;
      if (req.body?.password)
        userUpdate.password = await bcrypt.hash(String(req.body.password), 10);
      const { error: userError } = await supabase
        .from("users")
        .update(userUpdate)
        .eq("id", existingEmployee.user_id);
      if (userError) throw userError;
    }

    return res.json({ employee });
  } catch (error) {
    console.error("Employee update error:", error);
    return res
      .status(500)
      .json({ message: error?.message || "Unable to update employee" });
  }
};

router.put("/api/employees/:id", updateEmployee);
router.put("/api/employees", updateEmployee);

router.get("/api/departments", async (req, res) => {
  try {
    const currentUser = authenticate(req);
    if (!currentUser)
      return res.status(401).json({ message: "Authentication required" });
    if (!(await hasUserPermission(req)))
      return res
        .status(403)
        .json({ message: "Department permission required" });

    const { data, error } = await supabase
      .from("departments")
      .select("id, name, description, created_at")
      .order("name");
    if (error) throw error;
    return res.json({ departments: data || [] });
  } catch (error) {
    console.error("Departments lookup error:", error);
    return res.status(500).json({ message: "Unable to load departments" });
  }
});

router.post("/api/departments", async (req, res) => {
  try {
    const currentUser = authenticate(req);
    if (!currentUser)
      return res.status(401).json({ message: "Authentication required" });
    if (!(await hasUserPermission(req)))
      return res
        .status(403)
        .json({ message: "Department permission required" });

    const name = String(req.body?.name || "").trim();
    const description = String(req.body?.description || "").trim();
    if (!name)
      return res.status(400).json({ message: "Department name is required" });
    if (name.length > 100)
      return res
        .status(400)
        .json({ message: "Department name must be 100 characters or fewer" });

    const { data, error } = await supabase
      .from("departments")
      .insert({
        name,
        description: description || null,
        created_by: currentUser.id,
      })
      .select("id, name, description, created_at")
      .single();
    if (error) {
      if (error.code === "23505")
        return res
          .status(409)
          .json({ message: "A department with that name already exists" });
      throw error;
    }
    return res.status(201).json({ department: data });
  } catch (error) {
    console.error("Department creation error:", error);
    return res.status(500).json({ message: "Unable to create department" });
  }
});
// ...existing code...

router.put(["/api/departments/:id", "/api/departments"], async (req, res) => {
  try {
    const currentUser = authenticate(req);

    if (!currentUser) {
      return res.status(401).json({ message: "Authentication required" });
    }

    if (!(await hasUserPermission(req))) {
      return res
        .status(403)
        .json({ message: "Department permission required" });
    }

    const id = Number(req.params.id ?? req.body?.id);
    const name = String(req.body?.name || "").trim();
    const description = String(req.body?.description || "").trim();

    if (!Number.isInteger(id)) {
      return res.status(400).json({ message: "Invalid department ID" });
    }

    if (!name) {
      return res.status(400).json({ message: "Department name is required" });
    }

    if (name.length > 100) {
      return res
        .status(400)
        .json({ message: "Department name must be 100 characters or fewer" });
    }

    const { data, error } = await supabase
      .from("departments")
      .update({
        name,
        description: description || null,
      })
      .eq("id", id)
      .select("id, name, description, created_at")
      .single();

    if (error) {
      if (error.code === "PGRST116") {
        return res.status(404).json({ message: "Department not found" });
      }

      if (error.code === "23505") {
        return res
          .status(409)
          .json({ message: "A department with that name already exists" });
      }

      throw error;
    }

    return res.json({
      message: "Department updated successfully",
      department: data,
    });
  } catch (error) {
    console.error("Department update error:", error);
    return res.status(500).json({ message: "Unable to update department" });
  }
});

router.delete(["/api/departments/:id", "/api/departments"], async (req, res) => {
  try {
    const currentUser = authenticate(req);

    if (!currentUser) {
      return res.status(401).json({ message: "Authentication required" });
    }

    if (!(await hasUserPermission(req))) {
      return res
        .status(403)
        .json({ message: "Department permission required" });
    }

    const id = Number(req.params.id ?? req.query.id ?? req.body?.id);

    if (!Number.isInteger(id)) {
      return res.status(400).json({ message: "Invalid department ID" });
    }

    const { data, error } = await supabase
      .from("departments")
      .delete()
      .eq("id", id)
      .select("id")
      .maybeSingle();

    if (error) throw error;

    if (!data) {
      return res.status(404).json({ message: "Department not found" });
    }

    return res.json({ message: "Department deleted successfully" });
  } catch (error) {
    console.error("Department deletion error:", error);
    return res.status(500).json({ message: "Unable to delete department" });
  }
});

// Remove these incorrect lines:
// router.put("/:id", updateDepartment);
// router.delete("/:id", deleteDepartment);

// ...existing code...

router.put("/api/users/:userId/permissions", async (req, res) => {
  try {
    const currentUser = authenticate(req);
    if (!currentUser || req.companyRole !== "admin")
      return res.status(403).json({ message: "Admin access required" });
    const userId = Number(req.params.userId);
    if (!Number.isSafeInteger(userId) || userId < 1)
      return res.status(400).json({ message: "Invalid user ID" });
    const { data: membership, error: membershipError } = await supabase
      .from("company_memberships")
      .select("user_id")
      .eq("company_id", currentUser.companyId)
      .eq("user_id", userId)
      .eq("is_active", true)
      .maybeSingle();
    if (membershipError) throw membershipError;
    if (!membership)
      return res.status(404).json({ message: "Employee is not a member of this company" });

    const actions = {};
    for (const [key] of permissionModules) {
      const submitted = req.body?.actions?.[key];
      if (submitted === undefined) {
        const enabled =
          key === "dashboard"
            ? req.body?.dashboard !== false
            : req.body?.[key] === true;
        actions[key] = getLegacyActions(key, enabled);
        continue;
      }
      if (
        !submitted ||
        typeof submitted !== "object" ||
        permissionActions.some(
          (action) => typeof submitted[action] !== "boolean",
        )
      ) {
        return res.status(400).json({
          message: `Invalid ${key} action permissions`,
        });
      }
      if (
        !submitted.view &&
        permissionActions.some(
          (action) => action !== "view" && submitted[action],
        )
      ) {
        return res.status(400).json({
          message: `View permission is required for ${key} changes`,
        });
      }
      if (
        viewOnlyModules.has(key) &&
        permissionActions.some(
          (action) => action !== "view" && submitted[action],
        )
      ) {
        return res.status(400).json({
          message: `${key} only supports view permission`,
        });
      }
      actions[key] = Object.fromEntries(
        permissionActions.map((action) => [action, submitted[action]]),
      );
    }

    const columnPermissions = Object.fromEntries(
      permissionModules.map(([key, column]) => [column, actions[key].view]),
    );

    const { data, error } = await supabase
      .from("employee_permissions")
      .upsert({
        user_id: userId,
        ...columnPermissions,
        action_permissions: actions,
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) {
      return res.status(500).json({ message: error.message });
    }

    return res.json({
      permissions: {
        ...Object.fromEntries(
          permissionModules.map(([key, column]) => [key, data[column]]),
        ),
        actions: getActionPermissions(data),
      },
    });
  } catch (error) {
    console.error("Permission update error:", error);
    return res.status(500).json({ message: "Unable to update permissions" });
  }
});

export { router as adminRouter };
