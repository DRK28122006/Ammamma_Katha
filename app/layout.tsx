import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ammamma Katha",
  description: "Grandmother-grandchild voice-note chat and Duolingo-style learning. Her stories. Your language. One chat.",
};

/* viewport-fit=cover lets the shell use the full phone display while
   env(safe-area-inset-*) in globals.css keeps chrome clear of the
   notch and home indicator. resizes-content makes dvh shrink with
   the on-screen keyboard so the composer stays visible.
   Zoom is left enabled for accessibility. */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: "#f7f8f2",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-paper text-ink antialiased">{children}</body>
    </html>
  );
}
