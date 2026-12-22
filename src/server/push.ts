import { generateVAPIDKeys, sendNotification } from "web-push";
import { all, run, saveSetting, setting } from "./db.ts";

/** Makes the server's push identity on first use. Browsers need the public half to subscribe. */
export function pushKeys(): { publicKey: string; privateKey: string } {
  const publicKey = setting("push.public");
  const privateKey = setting("push.private");
  if (publicKey && privateKey) return { publicKey, privateKey };
  const made = generateVAPIDKeys();
  saveSetting("push.public", made.publicKey);
  saveSetting("push.private", made.privateKey);
  return made;
}

export interface Notice {
  title: string;
  body: string;
  /** Path to open, e.g. "/a/agt_123". */
  url: string;
  /** A newer notice with the same tag replaces the older one. */
  tag: string;
}

export function notify(personId: string, notice: Notice): void {
  const targets = all<{ endpoint: string; keys: string }>("select endpoint, keys from push where person_id = ?", personId);
  if (targets.length === 0) return;
  const { publicKey, privateKey } = pushKeys();
  const options = {
    TTL: 60 * 60,
    timeout: 10_000,
    // Push services want to know who sends: the public address of this server, if it has one.
    vapidDetails: { subject: process.env.CROWD_URL?.startsWith("https://") ? new URL(process.env.CROWD_URL).origin : "https://example.com", publicKey, privateKey },
  };
  for (const target of targets) {
    sendNotification({ endpoint: target.endpoint, keys: JSON.parse(target.keys) as { p256dh: string; auth: string } }, JSON.stringify(notice), options).catch((error: { statusCode?: number }) => {
      // The browser unsubscribed or the app was removed.
      if (error.statusCode === 404 || error.statusCode === 410) run("delete from push where endpoint = ?", target.endpoint);
      else console.error("push:", error.statusCode ?? error);
    });
  }
}
