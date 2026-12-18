import type { Metadata } from "next";
import { Instrument_Sans } from "next/font/google";
import "./globals.css";

const instrumentSans = Instrument_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  variable: "--font-instrument-sans",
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
    <html lang="de" className={`${instrumentSans.variable} h-full antialiased`}>
      <body className="min-h-full bg-canvas font-sans font-normal text-ink">
        {children}
      </body>
    </html>
  );
}
