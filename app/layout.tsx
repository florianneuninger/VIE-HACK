import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { THEME_SCRIPT } from "@/src/ui/theme-script";
import "./styles/base.css";
import "./styles/parts.css";
import "./styles/views.css";

export const metadata: Metadata = {
  title: "Crowd Controll",
  description: "Coding agents that work side by side, on one board.",
  applicationName: "Crowd Controll",
  appleWebApp: { capable: true, title: "Crowd", statusBarStyle: "default" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f3f3f4" },
    { media: "(prefers-color-scheme: dark)", color: "#141518" },
  ],
};

export default async function Layout({ children }: { children: ReactNode }) {
  // Made for this one request in proxy.ts.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
