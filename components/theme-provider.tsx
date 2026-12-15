"use client";

import { usePathname } from "next/navigation";
import { reportTheme } from "@/lib/branding/assets";
import { ThemeProvider as NextThemes } from "next-themes";

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  // All signed-in routes share one provider, including prospect reports.
  const publicShare = reportTheme(usePathname());
  const key = publicShare ? "report-theme" : "theme";
  return (
    <NextThemes key={key} storageKey={key} attribute="data-theme" defaultTheme={publicShare ? "dark" : "system"} enableSystem disableTransitionOnChange>
      {children}
    </NextThemes>
  );
}
