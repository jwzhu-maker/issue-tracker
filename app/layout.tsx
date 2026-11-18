import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Issue tracker · UAT workspace",
  description: "Report software issues, attach evidence, and track testing progress.",
  icons: { icon: "/favicon.svg" },
};

export default function RootLayout({children}: Readonly<{children: React.ReactNode}>) {
  return <html lang="en"><head><link rel="stylesheet" href="/tracker.css" /></head><body>{children}</body></html>;
}
