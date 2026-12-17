import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateAssetDepreciation,
  calculateAssetRegisterBalance,
} from "../lib/fixedAssets.js";
import { calculateInventoryRegisterBalance } from "../lib/inventory.js";

const asset = {
  purchase_date: "2025-01-15",
  purchase_cost: 24000,
  salvage_value: 0,
  useful_life_months: 24,
  status: "active",
  disposal_date: null,
};

test("calculates straight-line depreciation and caps at useful life", () => {
  assert.deepEqual(calculateAssetDepreciation(asset, "2026-01-15"), {
    monthsDepreciated: 12,
    monthlyDepreciation: 1000,
    accumulatedDepreciation: 12000,
    netBookValue: 12000,
  });
  assert.equal(
    calculateAssetDepreciation(asset, "2028-01-15").netBookValue,
    0,
  );
});

test("does not depreciate before purchase and stops at disposal", () => {
  assert.equal(
    calculateAssetDepreciation(asset, "2025-01-14").accumulatedDepreciation,
    0,
  );
  assert.equal(
    calculateAssetDepreciation(
      { ...asset, status: "disposed", disposal_date: "2025-07-15" },
      "2026-01-15",
    ).monthsDepreciated,
    6,
  );
});

test("sums net book value for assets still held on the report date", () => {
  const disposedAsset = {
    ...asset,
    status: "disposed",
    disposal_date: "2025-07-15",
  };
  assert.equal(
    calculateAssetRegisterBalance([asset, disposedAsset], "2026-01-15"),
    12000,
  );
  assert.equal(
    calculateAssetRegisterBalance([disposedAsset], "2025-06-15"),
    19000,
  );
});

test("calculates inventory register value through the report date", () => {
  const movements = [
    { created_at: "2026-04-01T10:00:00.000Z", value_change: 1000 },
    { created_at: "2026-04-03T10:00:00.000Z", value_change: -275.25 },
    { created_at: "2026-05-01T10:00:00.000Z", value_change: 500 },
  ];

  assert.equal(
    calculateInventoryRegisterBalance(movements, "2026-04-30"),
    724.75,
  );
});
