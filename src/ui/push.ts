"use client";
import { act, Problem } from "./api";
import { desktop, isQuiet, setQuiet } from "./desktop";

export type PushState = "on" | "off" | "blocked" | "unsupported" | "insecure" | "install";

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

export async function pushState(): Promise<PushState> {
  if (desktop()) return isQuiet() ? "off" : "on";
  if (!window.isSecureContext) return "insecure";
  // iPhones and iPads only offer this to apps on the home screen. An iPad says it is a Mac, but no Mac has a touch screen.
  const { userAgent, maxTouchPoints } = navigator;
  if ((/iPhone|iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) && !matchMedia("(display-mode: standalone)").matches) return "install";
  if (!supported()) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  try {
    const worker = await navigator.serviceWorker.getRegistration();
    return (await worker?.pushManager.getSubscription()) ? "on" : "off";
  } catch {
    // Private windows have all the parts, but refuse to use them.
    return "unsupported";
  }
}

export async function pushOn(): Promise<PushState> {
  if (desktop()) return setQuiet(false), pushState();
  if ((await Notification.requestPermission()) !== "granted") return pushState();
  const worker = await navigator.serviceWorker.ready;
  const { key } = await act("pushKey", {});
  const subscription = await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }).catch(() => {
    throw new Problem("This browser could not reach its notification service. Some browsers switch it off in their privacy settings.", "push");
  });
  const { endpoint, keys } = subscription.toJSON();
  await act("pushOn", { endpoint: endpoint!, keys: { p256dh: keys!.p256dh!, auth: keys!.auth! } });
  return "on";
}

export async function pushOff(): Promise<PushState> {
  if (desktop()) return setQuiet(true), pushState();
  const worker = await navigator.serviceWorker.getRegistration();
  const subscription = await worker?.pushManager.getSubscription();
  if (subscription) {
    await act("pushOff", { endpoint: subscription.endpoint });
    await subscription.unsubscribe();
  }
  return pushState();
}
