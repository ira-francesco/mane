// The shape of the strands, from a line to what the model was given.

/** Of all the strands together, where they leave the line. */
const TOTAL_WIDTH = 17;
const MIN_WIDTH = 1.5;

/**
 * The width of each strand: its share of the text given, and nothing else. It
 * must not look like a measure of the influence, which is not known.
 */
export function strandWidths(tokens: readonly (number | null)[]): number[] {
  const total = tokens.reduce<number>((sum, one) => sum + (one ?? 0), 0);
  return tokens.map((one) =>
    total === 0 || one === null
      ? MIN_WIDTH
      : Math.max(MIN_WIDTH, (one / total) * TOTAL_WIDTH),
  );
}

/** A curve that leaves and arrives flat. */
export function strandPath(from: number, to: number, width: number): string {
  const y = (value: number) => value.toFixed(1);
  return `M0 ${y(from)}C${y(width * 0.55)} ${y(from)} ${y(width * 0.45)} ${y(to)} ${y(width)} ${y(to)}`;
}
