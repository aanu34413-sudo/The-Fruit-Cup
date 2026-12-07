export function computeBagTotals(items: ReadonlyArray<{ unitPricePaise: number; quantity: number }>) {
  let itemCount = 0;
  let subtotalPaise = 0;
  for (const item of items) {
    itemCount += item.quantity;
    subtotalPaise += item.unitPricePaise * item.quantity;
  }
  return { itemCount, subtotalPaise };
}
