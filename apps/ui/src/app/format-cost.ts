/** A cost in dollars. Small ones are never rounded down to nothing. */
export function formatCost(usd: number): string {
  if (usd === 0) return "$0";
  return usd < 0.0001 ? "< $0.0001" : `$${usd.toFixed(4)}`;
}
