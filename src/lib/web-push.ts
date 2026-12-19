import "server-only";
import { pushSubscriptionRepository } from "@/lib/firestore/repositories";
import { featureEnabledForSalon } from "@/lib/platform/access";
import { createECDH } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import webpush, { type PushSubscription as WebPushSubscription } from "web-push";
import { eq, inArray } from "@/lib/firestore/query";

import { pushSubscriptions } from "@/lib/firestore/fields";
import { afterCommit, inTransaction } from "./firestore/store";

/**
 * Real Web Push delivery.
 *
 * The notifications table remains the in-app feed (unchanged). This module is
 * the transport that actually wakes a device up when the PWA is closed.
 */

export type PushPayload = {
  title: string;
  body: string;
  url?: string | null;
  tag?: string;
  type?: "queue" | "booking" | "marketing";
  icon?: string | null;
  badge?: string | null;
  renotify?: boolean;
  requireInteraction?: boolean;
};

let configured: boolean | null = null;
let keys: { publicKey: string; privateKey: string } | null = null;

const KEYFILE = path.join(process.cwd(), ".vapid.json");
const DEFAULT_SUBJECT = "mailto:push@hairq.app";

/** Dashboard values sometimes keep surrounding whitespace or quotes. */
function cleanEnv(value: string | undefined): string {
  return (value ?? "").trim().replace(/^(['"])([\s\S]*)\1$/, "$2").trim();
}

/** Browsers compare keys as unpadded URL-safe base64; send exactly that form. */
function base64Url(value: string): string {
  return value.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * True when the public key really belongs to the private key. A mismatched
 * pair lets browsers subscribe but makes every push service reject delivery,
 * which looks like "notifications only appear inside the app".
 */
function isMatchingPair(publicKey: string, privateKey: string): boolean {
  try {
    const ecdh = createECDH("prime256v1");
    ecdh.setPrivateKey(Buffer.from(privateKey, "base64url"));
    return ecdh.getPublicKey().toString("base64url") === publicKey;
  } catch {
    return false;
  }
}

function usablePair(publicKey: string, privateKey: string, source: string) {
  const pair = { publicKey: base64Url(publicKey), privateKey: base64Url(privateKey) };
  if (isMatchingPair(pair.publicKey, pair.privateKey)) return pair;
  console.error(`[hairq:push] Web Push disabled: the VAPID public and private keys from ${source} are not a matching pair.`);
  return null;
}

/** web-push needs a mailto: or https: contact; a bare email address is accepted and fixed. */
function vapidSubject(): string {
  const raw = cleanEnv(process.env.VAPID_SUBJECT);
  if (!raw) return DEFAULT_SUBJECT;
  if (/^(mailto:|https:\/\/)/i.test(raw)) return raw;
  if (/^[^\s@:]+@[^\s@]+$/.test(raw)) return `mailto:${raw}`;
  console.warn("[hairq:push] VAPID_SUBJECT must be mailto:you@example.com or an https:// URL; using the default contact.");
  return DEFAULT_SUBJECT;
}

/**
 * Resolves the VAPID keypair.
 *
 * Priority: environment variables (operator-managed secrets) → a locally
 * persisted keyfile → a freshly generated pair written to that keyfile.
 * The fallback means push keeps working even if the environment is
 * re-provisioned without the keys.
 */
function resolveKeys(): { publicKey: string; privateKey: string } | null {
  if (keys) return keys;

  const envPublic = cleanEnv(process.env.VAPID_PUBLIC_KEY);
  const envPrivate = cleanEnv(process.env.VAPID_PRIVATE_KEY);
  if (envPublic && envPrivate) {
    keys = usablePair(envPublic, envPrivate, "VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY");
    return keys;
  }

  // Serverless deployments cannot safely persist or share generated keypairs.
  // Missing production keys disable transport while keeping the in-app feed.
  if (process.env.NODE_ENV === "production") {
    console.error("[hairq:push] Web Push disabled: set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY in the deployment environment.");
    return null;
  }

  try {
    if (fs.existsSync(KEYFILE)) {
      const parsed = JSON.parse(fs.readFileSync(KEYFILE, "utf8")) as {
        publicKey?: string;
        privateKey?: string;
      };
      if (parsed.publicKey && parsed.privateKey) {
        keys = usablePair(parsed.publicKey, parsed.privateKey, ".vapid.json");
        return keys;
      }
    }
  } catch {
    /* fall through and regenerate */
  }

  try {
    const generated = webpush.generateVAPIDKeys();
    fs.writeFileSync(KEYFILE, JSON.stringify(generated), { mode: 0o600 });
    console.warn(
      "[hairq:push] VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY not set — generated a local keypair at .vapid.json",
    );
    keys = generated;
    return keys;
  } catch (err) {
    console.error("[hairq:push] unable to provision VAPID keys", err);
    return null;
  }
}

export function pushPublicKey(): string | null {
  return resolveKeys()?.publicKey ?? null;
}

/** True only when a usable VAPID keypair is present. */
export function pushConfigured(): boolean {
  if (configured !== null) return configured;
  const pair = resolveKeys();
  const subject = vapidSubject();
  if (!pair) {
    configured = false;
    return configured;
  }
  try {
    webpush.setVapidDetails(subject, pair.publicKey, pair.privateKey);
    configured = true;
  } catch (err) {
    console.error("[hairq:push] invalid VAPID configuration", err);
    configured = false;
  }
  return configured;
}

type SubRow = {
  id: number;
  endpoint: string | null;
  p256dh: string | null;
  auth: string | null;
};

function toWebPushSubscription(row: SubRow): WebPushSubscription | null {
  if (!row.endpoint || !row.p256dh || !row.auth) return null;
  return {
    endpoint: row.endpoint,
    keys: { p256dh: row.p256dh, auth: row.auth },
  };
}

async function markInvalid(salonId: number, id: number) {
  await pushSubscriptionRepository.update(salonId, eq(pushSubscriptions.id, id), { invalidAt: new Date(), endpoint: null, p256dh: null, auth: null });
}

/**
 * Sends one payload to every stored subscription for the given customers.
 * Dead endpoints (404/410) are cleared so the client re-subscribes next visit.
 */
export async function sendPushToCustomers(
  salonId: number,
  customerIds: number[],
  payload: PushPayload,
): Promise<{ sent: number; failed: number; skipped: number }> {
  const result = { sent: 0, failed: 0, skipped: 0 };
  if (inTransaction()) {
    await afterCommit(() => sendPushToCustomers(salonId, customerIds, payload));
    return result;
  }
  if (customerIds.length === 0) return result;
  // Superadmin Panel: no delivery while push is switched off or the plan is inactive.
  if (!(await featureEnabledForSalon(salonId, "push_notifications"))) {
    return { ...result, skipped: customerIds.length };
  }
  if (!pushConfigured()) {
    // Not an error for the operator: the in-app feed still works.
    return { ...result, skipped: customerIds.length };
  }

  const rows = await pushSubscriptionRepository.find(salonId, { select: {
      id: pushSubscriptions.id,
      endpoint: pushSubscriptions.endpoint,
      p256dh: pushSubscriptions.p256dh,
      auth: pushSubscriptions.auth,
      invalidAt: pushSubscriptions.invalidAt,
      permission: pushSubscriptions.permission,
      queueOptIn: pushSubscriptions.queueOptIn,
      bookingOptIn: pushSubscriptions.bookingOptIn,
      marketingOptIn: pushSubscriptions.marketingOptIn,
    }, where: inArray(pushSubscriptions.customerId, customerIds) });

  const body = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url ?? "/",
    tag: payload.tag,
    type: payload.type ?? "queue",
    icon: payload.icon ?? undefined,
    badge: payload.badge ?? undefined,
    renotify: payload.renotify ?? true,
    requireInteraction: payload.requireInteraction ?? false,
    timestamp: Date.now(),
  });

  const jobs = rows.map(async (row) => {
    const optedIn = payload.type === "marketing" ? row.marketingOptIn : payload.type === "booking" ? row.bookingOptIn : row.queueOptIn;
    if (!optedIn || row.permission !== "granted" || row.invalidAt) {
      result.skipped += 1;
      return;
    }
    const sub = toWebPushSubscription(row);
    if (!sub) {
      result.skipped += 1;
      return;
    }
    try {
      await webpush.sendNotification(sub, body, {
        TTL: payload.type === "marketing" ? 60 * 60 * 24 : 60 * 30,
        urgency: payload.type === "marketing" ? "normal" : "high",
      });
      result.sent += 1;
      await pushSubscriptionRepository.update(salonId, eq(pushSubscriptions.id, row.id), { lastPushAt: new Date(), invalidAt: null });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      const reason = String((err as { body?: unknown }).body ?? "").slice(0, 160);
      // 404/410: the subscription is gone. 403 "credentials do not correspond":
      // it was created with a different VAPID key. Either way, clearing it makes
      // the customer's browser subscribe again on their next visit.
      const staleKey = status === 403 && /correspond|mismatch/i.test(reason);
      if (status === 404 || status === 410 || staleKey) {
        await markInvalid(salonId, row.id);
      } else {
        console.error("[hairq:push] delivery failed", status, reason);
      }
      result.failed += 1;
    }
  });

  await Promise.allSettled(jobs);
  return result;
}
