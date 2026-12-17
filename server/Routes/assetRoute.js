import express from "express";
import jwt from "jsonwebtoken";
import { supabase } from "../lib/supabaseClient.js";
import { calculateAssetDepreciation } from "../lib/fixedAssets.js";

const router = express.Router();
const isDateOnly = (value) =>
  /^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) &&
  !Number.isNaN(new Date(`${value}T00:00:00.000Z`).valueOf()) &&
  new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value;

const normalizeAssetInput = (body) => {
  const assetCode = String(body?.assetCode || "").trim();
  const name = String(body?.name || "").trim();
  const category = String(body?.category || "").trim();
  const purchaseDate = String(body?.purchaseDate || "");
  const purchaseCost = Number(body?.purchaseCost);
  const salvageValue = Number(body?.salvageValue || 0);
  const usefulLifeMonths = Number(body?.usefulLifeMonths);
  const status = String(body?.status || "active");
  const disposalDate = String(body?.disposalDate || "") || null;
  const description = String(body?.description || "").trim() || null;

  if (
    !assetCode ||
    assetCode.length > 50 ||
    !name ||
    name.length > 200 ||
    !category ||
    category.length > 100 ||
    !isDateOnly(purchaseDate) ||
    !Number.isFinite(purchaseCost) ||
    purchaseCost <= 0 ||
    !Number.isFinite(salvageValue) ||
    salvageValue < 0 ||
    salvageValue > purchaseCost ||
    !Number.isInteger(usefulLifeMonths) ||
    usefulLifeMonths < 1 ||
    !["active", "disposed"].includes(status) ||
    (disposalDate && !isDateOnly(disposalDate)) ||
    (status === "disposed" && !disposalDate) ||
    (status === "active" && disposalDate) ||
    (disposalDate && disposalDate < purchaseDate)
  ) {
    throw new Error("Enter valid asset details, depreciation values, and disposal status");
  }

  return {
    asset_code: assetCode,
    name,
    category,
    purchase_date: purchaseDate,
    purchase_cost: purchaseCost,
    salvage_value: salvageValue,
    useful_life_months: usefulLifeMonths,
    status,
    disposal_date: disposalDate,
    description,
  };
};

const authenticatedUser = (req) => {
  const token = req.cookies?.token;
  if (!token) return null;
  try {
    return jwt.verify(token, process.env.JWT_SECRET || "secret_key_jwt");
  } catch {
    return null;
  }
};

const hasAssetPermission = async (req, action) => {
  const user = authenticatedUser(req);
  if (!user) return false;
  if (String(req.companyRole || user.role).toLowerCase() === "admin")
    return true;
  const { data, error } = await supabase
    .from("employee_permissions")
    .select("fixed_assets, action_permissions")
    .eq("company_id", user.companyId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) throw error;
  return (
    data?.fixed_assets === true &&
    data?.action_permissions?.assets?.[action] === true
  );
};

router.get("/api/assets", async (req, res) => {
  const currentUser = authenticatedUser(req);
  if (!currentUser)
    return res.status(401).json({ message: "Authentication required" });

  const asOfDate = String(req.query?.asOf || new Date().toISOString().slice(0, 10));
  if (!isDateOnly(asOfDate))
    return res.status(400).json({ message: "Enter a valid report date" });
  try {
    if (!(await hasAssetPermission(req, "view")))
      return res.status(403).json({ message: "Fixed asset permission required" });
    const { data, error } = await supabase
      .from("fixed_assets")
      .select(
        "id, asset_code, name, category, purchase_date, purchase_cost, salvage_value, useful_life_months, status, disposal_date, description, ledger_account_id, purchase_supplier_bill_id, purchase_supplier_bill_line_id, purchase_payment_record_id, ledger_account:ledger_accounts!fixed_assets_ledger_account_company_fk(id, code, name), created_at, updated_at",
      )
      .order("purchase_date", { ascending: false })
      .order("id", { ascending: false });
    if (error) throw error;

    const assets = (data || []).map((asset) => ({
      ...asset,
      ...calculateAssetDepreciation(asset, asOfDate),
    }));
    return res.json({
      asOfDate,
      assets,
      totals: assets.reduce(
        (totals, asset) => ({
          purchaseCost: totals.purchaseCost + Number(asset.purchase_cost),
          accumulatedDepreciation:
            totals.accumulatedDepreciation + asset.accumulatedDepreciation,
          netBookValue: totals.netBookValue + asset.netBookValue,
        }),
        { purchaseCost: 0, accumulatedDepreciation: 0, netBookValue: 0 },
      ),
    });
  } catch (error) {
    console.error("Fixed asset lookup error:", error);
    return res.status(500).json({ message: "Unable to load fixed assets" });
  }
});

router.post("/api/assets", async (req, res) => {
  const currentUser = authenticatedUser(req);
  if (!currentUser)
    return res.status(401).json({ message: "Authentication required" });
  try {
    if (!(await hasAssetPermission(req, "create")))
      return res.status(403).json({ message: "Fixed asset creation permission required" });
    const asset = normalizeAssetInput(req.body);
    const { data, error } = await supabase
      .from("fixed_assets")
      .insert({ ...asset, created_by: currentUser.id })
      .select()
      .single();
    if (error) {
      if (error.code === "23505")
        return res.status(409).json({ message: "An asset with this code already exists" });
      throw error;
    }
    return res.status(201).json({ asset: data });
  } catch (error) {
    if (error.message.startsWith("Enter valid asset details"))
      return res.status(400).json({ message: error.message });
    console.error("Fixed asset creation error:", error);
    return res.status(500).json({ message: "Unable to create fixed asset" });
  }
});

router.patch("/api/assets/:id", async (req, res) => {
  const currentUser = authenticatedUser(req);
  if (!currentUser)
    return res.status(401).json({ message: "Authentication required" });
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1)
    return res.status(400).json({ message: "Invalid asset ID" });
  try {
    if (!(await hasAssetPermission(req, "update")))
      return res.status(403).json({ message: "Fixed asset update permission required" });
    const asset = normalizeAssetInput(req.body);
    const { data: existingAsset, error: existingAssetError } = await supabase
      .from("fixed_assets")
      .select("purchase_date, purchase_cost, ledger_account_id, purchase_supplier_bill_id, purchase_supplier_bill_line_id, purchase_payment_record_id")
      .eq("id", id)
      .maybeSingle();
    if (existingAssetError) throw existingAssetError;
    if (!existingAsset)
      return res.status(404).json({ message: "Fixed asset not found" });
    if (
      (existingAsset.purchase_supplier_bill_id ||
        existingAsset.purchase_supplier_bill_line_id ||
        existingAsset.purchase_payment_record_id) &&
      (asset.purchase_date !== existingAsset.purchase_date ||
        Number(asset.purchase_cost) !== Number(existingAsset.purchase_cost))
    ) {
      return res.status(409).json({
        message: "Purchase date and cost are controlled by the linked purchase transaction",
      });
    }
    const { data, error } = await supabase
      .from("fixed_assets")
      .update({ ...asset, updated_at: new Date().toISOString() })
      .eq("id", id)
      .select()
      .maybeSingle();
    if (error) {
      if (error.code === "23505")
        return res.status(409).json({ message: "An asset with this code already exists" });
      throw error;
    }
    if (!data) return res.status(404).json({ message: "Fixed asset not found" });
    return res.json({ asset: data });
  } catch (error) {
    if (error.message.startsWith("Enter valid asset details"))
      return res.status(400).json({ message: error.message });
    console.error("Fixed asset update error:", error);
    return res.status(500).json({ message: "Unable to update fixed asset" });
  }
});

router.delete("/api/assets/:id", async (req, res) => {
  const currentUser = authenticatedUser(req);
  if (!currentUser)
    return res.status(401).json({ message: "Authentication required" });
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1)
    return res.status(400).json({ message: "Invalid asset ID" });
  try {
    if (!(await hasAssetPermission(req, "delete")))
      return res.status(403).json({ message: "Fixed asset delete permission required" });
    const { data: existingAsset, error: existingAssetError } = await supabase
      .from("fixed_assets")
      .select("purchase_supplier_bill_id, purchase_supplier_bill_line_id, purchase_payment_record_id")
      .eq("id", id)
      .maybeSingle();
    if (existingAssetError) throw existingAssetError;
    if (!existingAsset) return res.status(404).json({ message: "Fixed asset not found" });
    if (
      existingAsset.purchase_supplier_bill_id ||
      existingAsset.purchase_supplier_bill_line_id ||
      existingAsset.purchase_payment_record_id
    ) {
      return res.status(409).json({
        message: "Assets linked to purchase transactions cannot be deleted; dispose of the asset instead",
      });
    }
    const { data, error } = await supabase
      .from("fixed_assets")
      .delete()
      .eq("id", id)
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ message: "Fixed asset not found" });
    return res.json({ deleted: true });
  } catch (error) {
    console.error("Fixed asset deletion error:", error);
    return res.status(500).json({ message: "Unable to delete fixed asset" });
  }
});

export default router;
