const parseDate = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== value
    ? null
    : parsed;
};

const completedMonths = (start, end) => {
  if (end < start) return 0;
  let months =
    (end.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    end.getUTCMonth() -
    start.getUTCMonth();
  if (end.getUTCDate() < start.getUTCDate()) months -= 1;
  return Math.max(0, months);
};

export const calculateAssetDepreciation = (asset, asOfDate) => {
  const asOf = parseDate(asOfDate);
  const purchaseDate = parseDate(asset.purchase_date);
  const disposalDate = asset.disposal_date
    ? parseDate(asset.disposal_date)
    : null;
  if (!asOf || !purchaseDate || (asset.disposal_date && !disposalDate)) {
    throw new Error("Asset dates must be valid calendar dates");
  }

  const cost = Number(asset.purchase_cost);
  const salvage = Number(asset.salvage_value || 0);
  const lifeMonths = Number(asset.useful_life_months);
  if (
    !Number.isFinite(cost) ||
    !Number.isFinite(salvage) ||
    !Number.isInteger(lifeMonths) ||
    lifeMonths <= 0 ||
    cost <= 0 ||
    salvage < 0 ||
    salvage > cost
  ) {
    throw new Error("Asset depreciation values are invalid");
  }

  const depreciationEnd =
    disposalDate && disposalDate < asOf ? disposalDate : asOf;
  const elapsedMonths = Math.min(
    lifeMonths,
    completedMonths(purchaseDate, depreciationEnd),
  );
  const depreciableCost = cost - salvage;
  const monthlyDepreciation = depreciableCost / lifeMonths;
  const accumulatedDepreciation = Math.min(
    depreciableCost,
    monthlyDepreciation * elapsedMonths,
  );

  return {
    monthsDepreciated: elapsedMonths,
    monthlyDepreciation: Number(monthlyDepreciation.toFixed(2)),
    accumulatedDepreciation: Number(accumulatedDepreciation.toFixed(2)),
    netBookValue: Number((cost - accumulatedDepreciation).toFixed(2)),
  };
};

export const calculateAssetRegisterBalance = (assets, asOfDate) => {
  const netBookValue = assets.reduce((total, asset) => {
    if (
      asset.status === "disposed" &&
      asset.disposal_date &&
      asset.disposal_date <= asOfDate
    ) {
      return total;
    }
    return total + calculateAssetDepreciation(asset, asOfDate).netBookValue;
  }, 0);

  return Number(netBookValue.toFixed(2));
};
