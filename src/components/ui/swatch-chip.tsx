import { cn } from "@/lib/utils";

/**
 * The swatch chip: a small hexagon in a stage's or tag's colour, like a
 * cell of the Brandtom & Brandter logo. It's the one place stage colours
 * appear, so a stage reads the same on the board, the dashboard and the inbox.
 */
export function SwatchChip({
  color,
  className,
}: {
  color: string | null | undefined;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "hex inline-block h-3 w-2.6 shrink-0",
        className,
      )}
      style={{ backgroundColor: color ?? "var(--chart-2)" }}
    />
  );
}
