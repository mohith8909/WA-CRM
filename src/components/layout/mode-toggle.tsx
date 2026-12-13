"use client";

import { Moon, Sun } from "lucide-react";
import { useTranslations } from "next-intl";

import { useTheme } from "@/hooks/use-theme";
import { cn } from "@/lib/utils";

/**
 * Light/dark switch. A pill track with a sun on the left and a moon on
 * the right; the thumb slides to the side that's on and carries that
 * icon. Click, Space or Enter flips it.
 *
 * It's a real switch to assistive tech (role="switch", aria-checked =
 * dark mode on), and the label names where a click takes you, so screen
 * readers hear what will happen. Motion is the app's one easing curve
 * and is turned off by the global reduced-motion rule.
 *
 * The 44×28 track sits inside a 40px-tall hit area to match the
 * header's other touch controls.
 */
export function ModeToggle({ className }: { className?: string }) {
  const t = useTranslations("ModeToggle");
  const tAppearance = useTranslations("Settings.appearance");
  const { mode, toggleMode } = useTheme();
  const dark = mode === "dark";
  const goingTo = dark ? "light" : "dark";
  const switchLabel = t("switchMode", { mode: tAppearance(`modes.${goingTo}`) });

  return (
    <button
      type="button"
      role="switch"
      aria-checked={dark}
      onClick={toggleMode}
      aria-label={switchLabel}
      title={switchLabel}
      className={cn(
        "group flex h-10 items-center rounded-full px-1 outline-none",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "relative flex h-7 w-[52px] items-center justify-between rounded-full border px-1.5 transition-colors duration-200 ease-[var(--ease-studio)]",
          "group-focus-visible:ring-2 group-focus-visible:ring-ring group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-background",
          dark ? "border-border bg-muted" : "border-border bg-muted/70",
        )}
      >
        {/* Track icons: the "off" side stays faintly visible as a hint. */}
        <Sun className="h-3.5 w-3.5 text-muted-foreground/70" strokeWidth={1.75} />
        <Moon className="h-3.5 w-3.5 text-muted-foreground/70" strokeWidth={1.75} />

        {/* Thumb */}
        <span
          className={cn(
            "absolute left-0.5 top-0.5 flex h-[22px] w-[22px] items-center justify-center rounded-full shadow-sm",
            "transition-[translate,scale,background-color] duration-300 ease-[var(--ease-studio)] group-active:scale-95",
            dark
              ? "translate-x-[24px] bg-foreground text-background"
              : "translate-x-0 bg-background text-foreground ring-1 ring-border",
          )}
        >
          {dark ? (
            <Moon className="h-3.5 w-3.5" strokeWidth={2} />
          ) : (
            <Sun className="h-3.5 w-3.5" strokeWidth={2} />
          )}
        </span>
      </span>
    </button>
  );
}
