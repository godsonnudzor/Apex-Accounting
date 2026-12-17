export const calculateInventoryRegisterBalance = (movements, asOfDate) => {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(String(asOfDate || "")) ||
    Number.isNaN(new Date(`${asOfDate}T00:00:00.000Z`).valueOf())
  ) {
    throw new Error("Inventory report date must be valid");
  }

  const value = movements.reduce((total, movement) => {
    const createdAt = new Date(movement.created_at);
    if (Number.isNaN(createdAt.valueOf())) {
      throw new Error("Inventory movement dates must be valid");
    }
    if (createdAt.toISOString().slice(0, 10) > asOfDate) return total;
    return total + Number(movement.value_change || 0);
  }, 0);

  return Number(value.toFixed(2));
};
