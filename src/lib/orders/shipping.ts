// Shipping total from weight and per-gram rate.
export function shippingFromRate(weight: number, rate: number): number {
  return weight > 0 && rate > 0 ? Math.round(weight * rate) : 0;
}

// Per-gram rate implied by a shipping total and weight.
export function rateFromShipping(shipping: number, weight: number): number {
  return weight > 0 && shipping > 0 ? shipping / weight : 0;
}

// Rate display text without trailing noise.
export function formatRate(rate: number): string {
  return rate > 0 ? String(Math.round(rate * 100) / 100) : "";
}
