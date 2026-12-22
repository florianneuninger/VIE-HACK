import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { needsSetup, personFor } from "@/src/server/auth";
import { cookieName } from "@/src/server/http";
import { Shell } from "@/src/ui/shell";

export default async function Layout({ children }: { children: ReactNode }) {
  const session = (await cookies()).get(cookieName((await headers()).get("host")))?.value ?? null;
  if (needsSetup() || !personFor(session)) redirect("/enter");
  return <Shell>{children}</Shell>;
}
