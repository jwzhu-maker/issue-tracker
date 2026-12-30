import '../public/tracker.css';
import '../public/knowledge.css';
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Issue tracker",
  description: "Report software issues, attach evidence, and track testing progress.",
  icons: { icon: "/favicon.svg" },
};

export default function RootLayout({children}: Readonly<{children: React.ReactNode}>) {
  return <html lang="en"><body>{children}</body></html>;
}
