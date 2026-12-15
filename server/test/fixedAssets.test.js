import test from "node:test";
import assert from "node:assert/strict";
import { calculateAssetDepreciation } from "../lib/fixedAssets.js";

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
