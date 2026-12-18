import type { Metadata } from "next";
import { Instrument_Sans, Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const instrumentSans = Instrument_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  variable: "--font-instrument-sans",
  display: "swap",
});

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-inter",
  display: "swap",
});

const mono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Control Plane · Imploa AI",
  description:
    "Coding-Agent Control Plane für Imploa AI. VIE HACK 2026 — Florian Neuninger und Alex.",
  icons: { icon: "/brand/imploa-icon.svg" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="de" className={`${instrumentSans.variable} ${inter.variable} ${mono.variable} h-full antialiased`}>
      <body className="min-h-full bg-canvas font-sans font-normal text-ink">
        {children}
      </body>
    </html>
  );
}
