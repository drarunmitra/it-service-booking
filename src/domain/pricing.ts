/** All money is integer paise. Never floats. */
export interface Item { quantity: number; unitPricePaise: number }
export interface Charge { pricePaise: number; travelFeePaise: number; items?: Item[] }

export function totalDuePaise(c: Charge): number {
  const items = (c.items ?? []).reduce((sum, i) => sum + i.quantity * i.unitPricePaise, 0);
  return c.pricePaise + c.travelFeePaise + items;
}

export function balancePaise(c: Charge, paidPaise: number): number {
  return Math.max(0, totalDuePaise(c) - paidPaise);
}

/** Display only: ₹1,234.50 (en-IN grouping). */
export function formatRupees(paise: number): string {
  const rupees = paise / 100;
  return "₹" + rupees.toLocaleString("en-IN", {
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
}
