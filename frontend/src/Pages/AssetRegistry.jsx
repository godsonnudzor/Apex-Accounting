import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getApiUrl, readApiResponse, useAuth } from "../context/auth";
import ReportDropdown from "../components/ReportDropdown";

const today = new Date().toISOString().slice(0, 10);
const emptyAsset = {
  assetCode: "",
  name: "",
  category: "",
  purchaseDate: today,
  purchaseCost: "",
  salvageValue: "0",
  usefulLifeMonths: "",
  status: "active",
  disposalDate: "",
  description: "",
};

const money = (value) =>
  `GHC ${Number(value || 0).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const apiResult = async (response, fallback) => {
  const result = await readApiResponse(response);
  if (!response.ok) throw new Error(result.message || fallback);
  return result;
};

export default function AssetRegistry() {
  const { hasPermission } = useAuth();
  const canViewChart = hasPermission("ledgerAccounts");
  const [asOfDate, setAsOfDate] = useState(today);
  const [assets, setAssets] = useState([]);
  const [totals, setTotals] = useState({
    purchaseCost: 0,
    accumulatedDepreciation: 0,
    netBookValue: 0,
  });
  const [form, setForm] = useState(emptyAsset);
  const [editingId, setEditingId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const canCreate = hasPermission("assets", "create");
  const canUpdate = hasPermission("assets", "update");
  const canDelete = hasPermission("assets", "delete");
  const editingAsset = assets.find((asset) => String(asset.id) === String(editingId));
  const purchaseFieldsLocked = Boolean(
    editingAsset?.purchase_supplier_bill_id ||
      editingAsset?.purchase_supplier_bill_line_id ||
      editingAsset?.purchase_payment_record_id,
  );

  const loadAssets = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const query = new URLSearchParams({ asOf: asOfDate });
      const result = await apiResult(
        await fetch(`${getApiUrl("/api/assets")}?${query}`, {
          credentials: "include",
        }),
        "Unable to load fixed assets",
      );
      setAssets(result.assets || []);
      setTotals(
        result.totals || {
          purchaseCost: 0,
          accumulatedDepreciation: 0,
          netBookValue: 0,
        },
      );
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [asOfDate]);

  useEffect(() => {
    loadAssets();
  }, [loadAssets]);

  const resetForm = () => {
    setForm({ ...emptyAsset, purchaseDate: today });
    setEditingId(null);
  };

  const saveAsset = async (event) => {
    event.preventDefault();
    setError("");
    setNotice("");
    setSaving(true);
    try {
      const result = await apiResult(
        await fetch(
          getApiUrl(editingId ? `/api/assets/${editingId}` : "/api/assets"),
          {
            method: editingId ? "PATCH" : "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(form),
          },
        ),
        "Unable to save fixed asset",
      );
      setNotice(editingId ? "Asset updated." : "Asset registered.");
      resetForm();
      await loadAssets();
      return result;
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  };

  const editAsset = (asset) => {
    setEditingId(asset.id);
    setForm({
      assetCode: asset.asset_code,
      name: asset.name,
      category: asset.category,
      purchaseDate: asset.purchase_date,
      purchaseCost: String(asset.purchase_cost),
      salvageValue: String(asset.salvage_value),
      usefulLifeMonths: String(asset.useful_life_months),
      status: asset.status,
      disposalDate: asset.disposal_date || "",
      description: asset.description || "",
    });
    setError("");
  };

  const deleteAsset = async (asset) => {
    if (!window.confirm(`Delete asset ${asset.asset_code} - ${asset.name}?`)) return;
    setError("");
    setNotice("");
    try {
      await apiResult(
        await fetch(getApiUrl(`/api/assets/${asset.id}`), {
          method: "DELETE",
          credentials: "include",
        }),
        "Unable to delete fixed asset",
      );
      setNotice("Asset deleted.");
      if (editingId === asset.id) resetForm();
      await loadAssets();
    } catch (deleteError) {
      setError(deleteError.message);
    }
  };

  return (
    <main className="min-h-screen bg-slate-100 p-4 md:p-8">
      <div className="mx-auto max-w-7xl">
        <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wider text-teal-700">
              Reports · Fixed assets
            </p>
            <h1 className="mt-1 text-3xl font-bold text-slate-900">
              Fixed asset register
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              Cheque and supplier-bill purchases post to the shared Fixed Assets ledger and link here for straight-line depreciation tracking.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            {canViewChart ? (
              <Link
                to="/chart-of-accounts"
                className="rounded border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Chart of accounts
              </Link>
            ) : null}
            <label className="flex flex-col gap-1 text-sm font-semibold text-slate-700">
              Depreciation as of
              <input
                type="date"
                value={asOfDate}
                onChange={(event) => setAsOfDate(event.target.value)}
                className="rounded border border-slate-300 bg-white px-3 py-2"
              />
            </label>
            <ReportDropdown currentPath="/asset-registry" />
          </div>
        </header>

        {error ? (
          <p className="mb-4 rounded bg-red-50 px-4 py-3 text-red-700" role="alert">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p className="mb-4 rounded bg-emerald-50 px-4 py-3 text-emerald-700" role="status">
            {notice}
          </p>
        ) : null}

        {canCreate || (editingId && canUpdate) ? (
          <form
            className="mb-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
            onSubmit={saveAsset}
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">
                {editingId ? "Edit asset" : "Register asset"}
              </h2>
              {editingId ? (
                <button type="button" className="text-sm text-slate-600" onClick={resetForm}>
                  Cancel edit
                </button>
              ) : null}
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              {purchaseFieldsLocked ? (
                <p className="text-sm text-amber-800 md:col-span-3">
                  Purchase date and cost are controlled by the linked cheque or supplier bill.
                </p>
              ) : null}
              {[
                ["Asset code", "assetCode", "text"],
                ["Asset name", "name", "text"],
                ["Category", "category", "text"],
                ["Purchase date", "purchaseDate", "date"],
                ["Purchase cost", "purchaseCost", "number"],
                ["Salvage value", "salvageValue", "number"],
                ["Useful life (months)", "usefulLifeMonths", "number"],
              ].map(([label, key, type]) => (
                <label key={key} className="flex flex-col gap-1 text-sm font-medium text-slate-700">
                  {label}
                  <input
                    type={type}
                    value={form[key]}
                    min={type === "number" ? "0" : undefined}
                    step={key === "usefulLifeMonths" ? "1" : type === "number" ? "0.01" : undefined}
                    required={key !== "salvageValue"}
                    disabled={
                      purchaseFieldsLocked &&
                      ["purchaseDate", "purchaseCost"].includes(key)
                    }
                    onChange={(event) =>
                      setForm((current) => ({ ...current, [key]: event.target.value }))
                    }
                    className="rounded border border-slate-300 px-3 py-2"
                  />
                </label>
              ))}
              <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
                Status
                <select
                  value={form.status}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      status: event.target.value,
                      disposalDate: event.target.value === "active" ? "" : current.disposalDate,
                    }))
                  }
                  className="rounded border border-slate-300 px-3 py-2"
                >
                  <option value="active">Active</option>
                  <option value="disposed">Disposed</option>
                </select>
              </label>
              {form.status === "disposed" ? (
                <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
                  Disposal date
                  <input
                    type="date"
                    value={form.disposalDate}
                    min={form.purchaseDate}
                    required
                    onChange={(event) =>
                      setForm((current) => ({ ...current, disposalDate: event.target.value }))
                    }
                    className="rounded border border-slate-300 px-3 py-2"
                  />
                </label>
              ) : null}
              <label className="flex flex-col gap-1 text-sm font-medium text-slate-700 md:col-span-3">
                Description
                <textarea
                  rows="2"
                  value={form.description}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, description: event.target.value }))
                  }
                  className="rounded border border-slate-300 px-3 py-2"
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={saving}
              className="mt-4 rounded bg-teal-700 px-4 py-2 font-semibold text-white disabled:opacity-60"
            >
              {saving ? "Saving..." : editingId ? "Save changes" : "Register asset"}
            </button>
          </form>
        ) : null}

        <section className="mb-5 grid gap-3 md:grid-cols-3" aria-label="Asset totals">
          {[
            ["Purchase cost", totals.purchaseCost],
            ["Accumulated depreciation", totals.accumulatedDepreciation],
            ["Net book value", totals.netBookValue],
          ].map(([label, value]) => (
            <article key={label} className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-sm text-slate-500">{label}</p>
              <strong className="mt-1 block text-xl text-slate-900">{money(value)}</strong>
            </article>
          ))}
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  {[
                    "Code / Asset",
                    "Category",
                    "Ledger account",
                    "Purchase source",
                    "Purchase date",
                    "Cost",
                    "Monthly depreciation",
                    "Accumulated depreciation",
                    "Net book value",
                    "Status",
                    "Actions",
                  ].map((heading) => (
                    <th key={heading} className="whitespace-nowrap px-3 py-3">{heading}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {assets.map((asset) => (
                  <tr key={asset.id} className="border-t border-slate-100">
                    <td className="px-3 py-3">
                      <strong>{asset.asset_code}</strong>
                      <span className="block text-slate-600">{asset.name}</span>
                    </td>
                    <td className="px-3 py-3">{asset.category}</td>
                    <td className="px-3 py-3">
                      {asset.ledger_account ? (
                        canViewChart ? (
                          <Link to="/chart-of-accounts" className="text-teal-700 hover:underline">
                            {asset.ledger_account.code} · {asset.ledger_account.name}
                          </Link>
                        ) : (
                          `${asset.ledger_account.code} · ${asset.ledger_account.name}`
                        )
                      ) : (
                        <span className="text-slate-500">Unposted legacy asset</span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      {asset.purchase_supplier_bill_id
                        ? `Supplier bill #${asset.purchase_supplier_bill_id}${asset.purchase_supplier_bill_line_id ? ` / line #${asset.purchase_supplier_bill_line_id}` : ""}`
                        : asset.purchase_payment_record_id
                          ? `Cheque/payment #${asset.purchase_payment_record_id}`
                          : "Manual / opening"}
                    </td>
                    <td className="px-3 py-3">{asset.purchase_date}</td>
                    <td className="px-3 py-3">{money(asset.purchase_cost)}</td>
                    <td className="px-3 py-3">{money(asset.monthlyDepreciation)}</td>
                    <td className="px-3 py-3">{money(asset.accumulatedDepreciation)}</td>
                    <td className="px-3 py-3 font-semibold">{money(asset.netBookValue)}</td>
                    <td className="px-3 py-3 capitalize">{asset.status}</td>
                    <td className="whitespace-nowrap px-3 py-3">
                      {canUpdate ? (
                        <button
                          type="button"
                          className="mr-3 text-teal-700 hover:underline"
                          onClick={() => editAsset(asset)}
                        >
                          Edit
                        </button>
                      ) : null}
                      {canDelete &&
                      !asset.purchase_supplier_bill_id &&
                      !asset.purchase_supplier_bill_line_id &&
                      !asset.purchase_payment_record_id ? (
                        <button
                          type="button"
                          className="text-red-700 hover:underline"
                          onClick={() => deleteAsset(asset)}
                        >
                          Delete
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
                {!loading && assets.length === 0 ? (
                  <tr>
                    <td colSpan="11" className="px-4 py-8 text-center text-slate-500">
                      No fixed assets are registered for this company.
                    </td>
                  </tr>
                ) : null}
                {loading ? (
                  <tr>
                    <td colSpan="11" className="px-4 py-8 text-center text-slate-500">
                      Loading fixed assets...
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
          <p className="border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
            Straight-line depreciation is calculated monthly from the purchase date, capped at useful life and salvage value.
          </p>
        </section>
      </div>
    </main>
  );
}
