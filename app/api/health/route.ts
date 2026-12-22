import { VERSION } from "@/src/server/board";
import { createHash } from "node:crypto";
import { crowdHome, one } from "@/src/server/db";
import { failed, json } from "@/src/server/http";

export async function GET(): Promise<Response> {
  try {
    one("select 1");
    // Lets the start script recognise a server that already runs on the same data, without giving the folder away.
    return json({ ok: true, version: VERSION, home: createHash("sha256").update(crowdHome()).digest("hex").slice(0, 16) });
  } catch (error) {
    return failed(error);
  }
}
