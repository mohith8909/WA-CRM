import Image from "next/image";
import { cn } from "@/lib/utils";

/**
 * The Brandtom & Brandter logo (hexagon head + wordmark), the same files as
 * the company website. White lettering on dark mode, ink lettering on light.
 */
export function BrandLogo({ className }: { className?: string }) {
  return (
    <span className={cn("mx-auto block", className)}>
      <Image
        src="/brand/logo-on-dark.webp"
        alt="Brandtom & Brandter"
        width={560}
        height={178}
        priority
        className="hidden h-auto w-full dark:block"
      />
      <Image
        src="/brand/logo-on-light.webp"
        alt="Brandtom & Brandter"
        width={560}
        height={178}
        priority
        className="block h-auto w-full dark:hidden"
      />
    </span>
  );
}
