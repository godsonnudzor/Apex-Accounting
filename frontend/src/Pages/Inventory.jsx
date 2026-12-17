import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { getApiUrl, readApiResponse, useAuth } from "../context/auth";

const initialItem = { sku: "", name: "", unit: "" };
const initialMovement = {
  itemId: "",
  movementType: "receipt",
  quantity: "",
  unitCost: "",
  notes: "",
};
const movementLabels = {
  receipt: "Receipt",
  issue: "Issue",
  adjustment_in: "Adjustment in",
  adjustment_out: "Adjustment out",
};
const formatNumber = (value, digits = 2) =>
  Number(value || 0).toLocaleString(undefined, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
const formatMoney = (value) => `GHC ${formatNumber(value)}`;

function Inventory() {
  const { hasPermission } = useAuth();
  const [items, setItems] = useState([]);
  const [movements, setMovements] = useState([]);
  const [totals, setTotals] = useState({ quantity: 0, value: 0 });
  const [itemForm, setItemForm] = useState(initialItem);
  const [movementForm, setMovementForm] = useState(initialMovement);
  const [loading, setLoading] = useState(true);
  const [savingItem, setSavingItem] = useState(false);
  const [savingMovement, setSavingMovement] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const canCreate = hasPermission("ledgerAccounts", "create");
  const selectedItem = items.find(
    (item) => String(item.id) === movementForm.itemId,
  );
  const needsUnitCost = ["receipt", "adjustment_in"].includes(
    movementForm.movementType,
  );
  const movementQuantity = Number(movementForm.quantity);
  const movementValue = useMemo(() => {
    if (!selectedItem || !Number.isFinite(movementQuantity) || movementQuantity <= 0) {
      return 0;
    }
    const cost = needsUnitCost
      ? Number(movementForm.unitCost)
      : Number(selectedItem.average_cost);
    return movementQuantity * (Number.isFinite(cost) ? cost : 0);
  }, [movementForm.unitCost, movementQuantity, needsUnitCost, selectedItem]);

  const loadInventory = async () => {
    const response = await fetch(getApiUrl("/api/inventory"), {
      credentials: "include",
    });
    const result = await readApiResponse(response);
    if (!response.ok) {
      throw new Error(result.message || "Unable to load inventory");
    }
    setItems(result.items || []);
    setMovements(result.movements || []);
    setTotals(result.totals || { quantity: 0, value: 0 });
    setMovementForm((current) => ({
      ...current,
      itemId: (result.items || []).some(
        (item) => String(item.id) === current.itemId,
      )
        ? current.itemId
        : String(result.items?.[0]?.id || ""),
    }));
  };

  useEffect(() => {
    let active = true;
    fetch(getApiUrl("/api/inventory"), { credentials: "include" })
      .then(async (response) => {
        const result = await readApiResponse(response);
        if (!response.ok) {
          throw new Error(result.message || "Unable to load inventory");
        }
        return result;
      })
      .then((result) => {
        if (!active) return;
        setItems(result.items || []);
        setMovements(result.movements || []);
        setTotals(result.totals || { quantity: 0, value: 0 });
        setMovementForm((current) => ({
          ...current,
          itemId: String(result.items?.[0]?.id || ""),
        }));
      })
      .catch((loadError) => {
        if (active) setError(loadError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const saveItem = async (event) => {
    event.preventDefault();
    setError("");
    setNotice("");
    setSavingItem(true);
    try {
      const response = await fetch(
        getApiUrl("/api/inventory?resource=items"),
        {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(itemForm),
        },
      );
      const result = await readApiResponse(response);
      if (!response.ok) {
        throw new Error(result.message || "Unable to create stock item");
      }
      setItemForm(initialItem);
      await loadInventory();
      setMovementForm((current) => ({
        ...current,
        itemId: String(result.item.id),
      }));
      setNotice(`Stock item "${result.item.name}" created.`);
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSavingItem(false);
    }
  };

  const saveMovement = async (event) => {
    event.preventDefault();
    setError("");
    setNotice("");
    setSavingMovement(true);
    try {
      const response = await fetch(
        getApiUrl("/api/inventory?resource=movements"),
        {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(movementForm),
        },
      );
      const result = await readApiResponse(response);
      if (!response.ok) {
        throw new Error(result.message || "Unable to record stock movement");
      }
      setMovementForm((current) => ({
        ...initialMovement,
        itemId: current.itemId,
        movementType: current.movementType,
      }));
      await loadInventory();
      setNotice(
        `${movementLabels[result.movement.movement_type]} recorded for ${result.item.name}.`,
      );
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSavingMovement(false);
    }
  };

  const itemById = useMemo(
    () => new Map(items.map((item) => [String(item.id), item])),
    [items],
  );

  return (
    <main className="min-h-screen bg-slate-100 p-4 text-slate-800 sm:p-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-teal-700">
                File · Current Assets
              </p>
              <h1 className="mt-1 text-2xl font-bold">Stock inventory</h1>
              <p className="mt-2 text-sm text-slate-500">
                One company-wide stock location. Stock is valued using moving
                weighted average and recorded in this register without journal
                entries.
              </p>
            </div>
            <Link
              to="/chart-of-accounts"
              className="rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Chart of Accounts
            </Link>
          </div>
        </header>

        {error ? (
          <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">
            {notice}
          </p>
        ) : null}

        <section className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-sm text-slate-500">Active stock items</p>
            <p className="mt-2 text-2xl font-bold">{items.length}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-sm text-slate-500">Inventory value</p>
            <p className="mt-2 text-2xl font-bold">{formatMoney(totals.value)}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-sm text-slate-500">Recent movements</p>
            <p className="mt-2 text-2xl font-bold">{movements.length}</p>
          </div>
        </section>

        {canCreate ? (
          <section className="grid gap-6 lg:grid-cols-2">
            <form
              onSubmit={saveItem}
              className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div>
                <h2 className="text-lg font-semibold">Add stock item</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Create an item before entering its stock movements.
                </p>
              </div>
              <label className="block text-sm font-medium">
                Item code
                <input
                  required
                  maxLength={50}
                  value={itemForm.sku}
                  onChange={(event) =>
                    setItemForm((current) => ({ ...current, sku: event.target.value }))
                  }
                  className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="block text-sm font-medium">
                Item name
                <input
                  required
                  maxLength={200}
                  value={itemForm.name}
                  onChange={(event) =>
                    setItemForm((current) => ({ ...current, name: event.target.value }))
                  }
                  className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="block text-sm font-medium">
                Unit
                <input
                  required
                  maxLength={30}
                  placeholder="each, box, kg"
                  value={itemForm.unit}
                  onChange={(event) =>
                    setItemForm((current) => ({ ...current, unit: event.target.value }))
                  }
                  className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2"
                />
              </label>
              <button
                type="submit"
                disabled={savingItem}
                className="rounded-md bg-teal-700 px-5 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
              >
                {savingItem ? "Saving…" : "Add item"}
              </button>
            </form>

            <form
              onSubmit={saveMovement}
              className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div>
                <h2 className="text-lg font-semibold">Record stock movement</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Issues and stock-outs use the current weighted-average cost.
                </p>
              </div>
              <label className="block text-sm font-medium">
                Stock item
                <select
                  required
                  value={movementForm.itemId}
                  onChange={(event) =>
                    setMovementForm((current) => ({ ...current, itemId: event.target.value }))
                  }
                  disabled={!items.length}
                  className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2"
                >
                  <option value="">Select an item</option>
                  {items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.sku} · {item.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-medium">
                Movement
                <select
                  value={movementForm.movementType}
                  onChange={(event) =>
                    setMovementForm((current) => ({
                      ...current,
                      movementType: event.target.value,
                      unitCost: "",
                    }))
                  }
                  className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2"
                >
                  {Object.entries(movementLabels).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm font-medium">
                  Quantity
                  <input
                    required
                    type="number"
                    min="0.001"
                    step="0.001"
                    value={movementForm.quantity}
                    onChange={(event) =>
                      setMovementForm((current) => ({ ...current, quantity: event.target.value }))
                    }
                    className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2"
                  />
                </label>
                {needsUnitCost ? (
                  <label className="block text-sm font-medium">
                    Unit cost
                    <input
                      required
                      type="number"
                      min="0"
                      step="0.0001"
                      value={movementForm.unitCost}
                      onChange={(event) =>
                        setMovementForm((current) => ({
                          ...current,
                          unitCost: event.target.value,
                        }))
                      }
                      className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2"
                    />
                  </label>
                ) : (
                  <div className="text-sm">
                    <span className="font-medium">Weighted-average unit cost</span>
                    <p className="mt-2 text-slate-600">
                      {formatMoney(selectedItem?.average_cost)}
                    </p>
                  </div>
                )}
              </div>
              <label className="block text-sm font-medium">
                Notes
                <input
                  maxLength={500}
                  value={movementForm.notes}
                  onChange={(event) =>
                    setMovementForm((current) => ({ ...current, notes: event.target.value }))
                  }
                  className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2"
                />
              </label>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-slate-600">
                  Indicative movement value: <strong>{formatMoney(movementValue)}</strong>
                </p>
                <button
                  type="submit"
                  disabled={savingMovement || !items.length}
                  className="rounded-md bg-teal-700 px-5 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
                >
                  {savingMovement ? "Saving…" : "Record movement"}
                </button>
              </div>
            </form>
          </section>
        ) : (
          <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">
            You can view inventory, but do not have permission to change stock items or movements.
          </p>
        )}

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="text-lg font-semibold">Stock register</h2>
          </div>
          {loading ? (
            <p className="p-6 text-sm text-slate-500">Loading inventory…</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Code</th>
                    <th className="px-4 py-3">Item</th>
                    <th className="px-4 py-3">Unit</th>
                    <th className="px-4 py-3 text-right">On hand</th>
                    <th className="px-4 py-3 text-right">Average cost</th>
                    <th className="px-4 py-3 text-right">Value</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id} className="border-t border-slate-100">
                      <td className="px-4 py-3 font-semibold">{item.sku}</td>
                      <td className="px-4 py-3">{item.name}</td>
                      <td className="px-4 py-3">{item.unit}</td>
                      <td className="px-4 py-3 text-right">{formatNumber(item.quantity_on_hand, 3)}</td>
                      <td className="px-4 py-3 text-right">{formatMoney(item.average_cost)}</td>
                      <td className="px-4 py-3 text-right">{formatMoney(item.inventory_value)}</td>
                    </tr>
                  ))}
                  {!items.length ? (
                    <tr>
                      <td colSpan="6" className="px-4 py-8 text-center text-slate-500">
                        No stock items have been created.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="text-lg font-semibold">Recent movements</h2>
            <p className="mt-1 text-sm text-slate-500">Showing the latest 100 register movements.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Item</th>
                  <th className="px-4 py-3">Movement</th>
                  <th className="px-4 py-3 text-right">Quantity</th>
                  <th className="px-4 py-3 text-right">Unit cost</th>
                  <th className="px-4 py-3">Notes</th>
                </tr>
              </thead>
              <tbody>
                {movements.map((movement) => {
                  const item = itemById.get(String(movement.item_id));
                  return (
                    <tr key={movement.id} className="border-t border-slate-100">
                      <td className="whitespace-nowrap px-4 py-3">
                        {new Date(movement.created_at).toLocaleString()}
                      </td>
                      <td className="px-4 py-3">
                        {item ? `${item.sku} · ${item.name}` : `Item #${movement.item_id}`}
                      </td>
                      <td className="px-4 py-3">{movementLabels[movement.movement_type] || movement.movement_type}</td>
                      <td className="px-4 py-3 text-right">
                        {formatNumber(movement.quantity_change, 3)}
                      </td>
                      <td className="px-4 py-3 text-right">{formatMoney(movement.unit_cost)}</td>
                      <td className="px-4 py-3">{movement.notes || "—"}</td>
                    </tr>
                  );
                })}
                {!movements.length ? (
                  <tr>
                    <td colSpan="6" className="px-4 py-8 text-center text-slate-500">
                      No stock movements have been recorded.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}

export default Inventory;
