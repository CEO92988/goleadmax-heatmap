"use client";

import { usePathname } from "next/navigation";
import { reportTheme } from "@/lib/branding/assets";
import { ThemeProvider as NextThemes } from "next-themes";

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const report = reportTheme(usePathname());
  const key = report ? "report-theme" : "theme";
  return (
    <NextThemes key={key} storageKey={key} attribute="data-theme" defaultTheme={report ? "dark" : "system"} enableSystem disableTransitionOnChange>
      {children}
    </NextThemes>
  );
}
