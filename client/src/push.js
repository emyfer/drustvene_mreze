import { api } from "./api";

export function pushSupported() {
  return (
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js")
      .catch((err) => console.error("SW registracija nije uspjela", err));
  });
}

function urlBase64ToUint8Array(base64) {
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function currentSubscription() {
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

const PROMPT_KEY = "push_prompt_dismissed";

export function isPushPromptDismissed() {
  try {
    return localStorage.getItem(PROMPT_KEY) === "1";
  } catch {
    return false;
  }
}

export function dismissPushPrompt() {
  try {
    localStorage.setItem(PROMPT_KEY, "1");
  } catch {
    // bez localStorage-a traka će se ponovno pojaviti, što nije kritično
  }
}

// 'unsupported' | 'denied' | 'on' | 'off'
export async function getPushState() {
  if (!pushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  const sub = await currentSubscription();
  if (!sub) return "off";
  // Provjeri da backend zna za ovu pretplatu (npr. nakon odjave ili drugog računa)
  const list = await api.get("/api/notifications/push-subscriptions");
  return list.some((s) => s.endpoint === sub.endpoint) ? "on" : "off";
}

export async function enablePush() {
  const permission = await Notification.requestPermission();
  if (permission !== "granted")
    throw new Error("Dopuštenje za obavijesti nije odobreno.");

  const { key } = await api.get("/api/notifications/push-public-key");
  const reg = await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ||
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(key),
    }));

  const { endpoint, keys } = sub.toJSON();
  await api.post("/api/notifications/push-subscriptions", {
    endpoint,
    p256dh: keys.p256dh,
    auth: keys.auth,
  });
}

export async function disablePush() {
  const sub = await currentSubscription();
  if (!sub) return;
  const list = await api.get("/api/notifications/push-subscriptions");
  const mine = list.find((s) => s.endpoint === sub.endpoint);
  if (mine)
    await api.delete(`/api/notifications/push-subscriptions/${mine.id}`);
  await sub.unsubscribe();
}
