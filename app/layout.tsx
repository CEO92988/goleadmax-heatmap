import type { Metadata } from "next";
import localFont from "next/font/local";
import { ThemeProvider } from "@/components/theme-provider";
import "./globals.css";

const interTight = localFont({
  variable: "--font-inter-tight",
  src: [
    { path: "../public/fonts/heatmap/InterTight-Medium.ttf", weight: "400 500" },
    { path: "../public/fonts/heatmap/InterTight-SemiBold.ttf", weight: "600" },
    { path: "../public/fonts/heatmap/InterTight-Bold.ttf", weight: "700" },
  ],
});

export const metadata: Metadata = {
  title: "HeatmapSEO",
  icons: { icon: "/icon.svg" },
  description: "Local SEO heatmaps: see where a business ranks on Google Maps, block by block.",
  // Nothing in the app belongs in a search engine. The X-Robots-Tag header (next.config.ts) says so too.
  robots: { index: false, follow: false },
  // The app has its own light and dark themes. This stops the Dark Reader extension recolouring them.
  other: { "darkreader-lock": "true" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning: next-themes sets data-theme before React hydrates.
    <html lang="en" suppressHydrationWarning className={`${interTight.variable} antialiased`}>
      <body className="min-h-screen">
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
