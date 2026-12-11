import { cn } from "@/lib/utils";

/**
 * The studio swatch chip — a small colour sample like a printed
 * Pantone chip. It's the one place stage colours appear (unslop
 * signature), so a stage reads the same on the board, the dashboard
 * and the inbox.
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
        "inline-block h-3 w-2.5 shrink-0 rounded-[2px] shadow-[inset_0_-3px_0_rgb(255_255_255/0.22),inset_0_0_0_1px_rgb(0_0_0/0.18)]",
        className,
      )}
      style={{ backgroundColor: color ?? "var(--chart-2)" }}
    />
  );
}
