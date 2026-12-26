import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ammamma Katha",
  description: "Grandmother-grandchild voice-note chat and Duolingo-style learning. Her stories. Your language. One chat.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-paper text-ink antialiased">{children}</body>
    </html>
  );
}
