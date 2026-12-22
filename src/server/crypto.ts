import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { crowdHome } from "./db.ts";

export function secret(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/** Letters and digits that are hard to mix up when read aloud. */
export function shortCode(groups = 2): string {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const part = () => Array.from(randomBytes(4), (byte) => alphabet[byte % alphabet.length]).join("");
  return Array.from({ length: groups }, part).join("-");
}

/** For random secrets only. Passwords go through `hashPassword`. */
export function digest(value: string): string {
  return createHash("sha256").update(value).digest("base64url");
}

export function same(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

const COST = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize("NFKC"), salt, 32, COST, (error, key) => (error ? reject(error) : resolve(key)));
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString("base64url")}$${(await derive(password, salt)).toString("base64url")}`;
}

export async function checkPassword(password: string, stored: string): Promise<boolean> {
  const [kind, salt, key] = stored.split("$");
  if (kind !== "scrypt" || !salt || !key) return false;
  const derived = await derive(password, Buffer.from(salt, "base64url"));
  return same(derived.toString("base64url"), key);
}

/** Encrypts tokens at rest. The key is a file next to the database, or CROWD_SECRET. */
function masterKey(): Buffer {
  const fromEnv = process.env.CROWD_SECRET?.trim();
  if (fromEnv) return createHash("sha256").update(fromEnv).digest();
  const file = path.join(crowdHome(), "secret.key");
  if (!existsSync(file)) writeFileSync(file, `${secret()}\n`, { mode: 0o600, flag: "wx" });
  return createHash("sha256").update(readFileSync(file, "utf8").trim()).digest();
}

export function seal(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", masterKey(), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), body].map((part) => part.toString("base64url")).join(".");
}

export function unseal(sealed: string): string | null {
  try {
    const [iv, tag, body] = sealed.split(".").map((part) => Buffer.from(part, "base64url"));
    const decipher = createDecipheriv("aes-256-gcm", masterKey(), iv!);
    decipher.setAuthTag(tag!);
    return Buffer.concat([decipher.update(body!), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
