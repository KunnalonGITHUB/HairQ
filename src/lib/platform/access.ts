import "server-only";
import { getFirebaseFirestore } from "../firebase/admin";
import { decode } from "../firestore/store";
import { cleanFeatureList, featureLabel, featuresForOwnerApi, type FeatureKey } from "./features";
import {
  evaluateSubscription,
  type EffectiveStatus,
  type SalonAdminStatus,
  type Subscription,
  type SubscriptionView,
} from "./subscription";

/**
 * Superadmin-controlled data lives in its own top-level collections, so the
 * salon documents and tenant data HairQ already uses are never rewritten:
 *   platformSalons/{salonId}  subscription, admin status, disabled features
 *   platformAdmins/{uid}      superadmin allowlist
 *   platformPayments/{auto}   subscription payments (revenue)
 *   _meta/platform            launchedAt: salons created after it get a 7-day trial
 */
export const PLATFORM_SALONS = "platformSalons";
export const PLATFORM_ADMINS = "platformAdmins";
export const PLATFORM_PAYMENTS = "platformPayments";
export const PLATFORM_META = "_meta/platform";

export type PlatformRecord = {
  salonId: number;
  adminStatus: SalonAdminStatus;
  subscription: Subscription | null;
  disabledFeatures: FeatureKey[];
  exists: boolean;
};

export type SalonAccess = SubscriptionView & { disabledFeatures: FeatureKey[] };

function asDate(value: unknown): Date | null {
  return value instanceof Date && Number.isFinite(value.getTime()) ? value : null;
}

/** Reads stored subscription data defensively; malformed data counts as no plan. */
export function parseSubscription(raw: unknown): Subscription | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  const startAt = asDate(data.startAt);
  const expiresAt = asDate(data.expiresAt);
  if (!startAt || !expiresAt) return null;
  if (data.plan !== "trial" && data.plan !== "paid") return null;
  if (data.state !== "active" && data.state !== "paused" && data.state !== "cancelled") return null;
  return {
    plan: data.plan,
    months: typeof data.months === "number" ? data.months : null,
    state: data.state,
    startAt,
    expiresAt,
    pausedAt: asDate(data.pausedAt),
    remainingMs: typeof data.remainingMs === "number" ? data.remainingMs : null,
    cancelledAt: asDate(data.cancelledAt),
  };
}

export function parsePlatformRecord(salonId: number, raw: Record<string, unknown> | undefined | null): PlatformRecord {
  const data = raw ? decode<Record<string, unknown>>(raw) : null;
  const status = data?.adminStatus;
  return {
    salonId,
    adminStatus: status === "deactivated" || status === "removed" ? status : "active",
    subscription: parseSubscription(data?.subscription),
    disabledFeatures: cleanFeatureList(data?.disabledFeatures),
    exists: Boolean(data),
  };
}

export async function readPlatformRecord(salonId: number): Promise<PlatformRecord> {
  const snapshot = await getFirebaseFirestore().doc(`${PLATFORM_SALONS}/${salonId}`).get();
  return parsePlatformRecord(salonId, snapshot.exists ? snapshot.data() : null);
}

let launchCache: { value: Date | null; at: number } | null = null;

/** When the panel launched. Null until a superadmin first signs in. */
export async function platformLaunchedAt(): Promise<Date | null> {
  if (launchCache && (launchCache.value || Date.now() - launchCache.at < 60_000)) return launchCache.value;
  const snapshot = await getFirebaseFirestore().doc(PLATFORM_META).get();
  const data = snapshot.exists ? decode<Record<string, unknown>>(snapshot.data()) : null;
  const value = asDate(data?.launchedAt);
  launchCache = { value, at: Date.now() };
  return value;
}

export function rememberLaunch(value: Date) {
  launchCache = { value, at: Date.now() };
}

// A salon's signup date never changes, so it is read once per server process.
const createdAtCache = new Map<number, Date>();
async function salonCreatedAt(salonId: number): Promise<Date | null> {
  const cached = createdAtCache.get(salonId);
  if (cached) return cached;
  const snapshot = await getFirebaseFirestore().doc(`salons/${salonId}`).get();
  if (!snapshot.exists) return null;
  const value = asDate(decode<Record<string, unknown>>(snapshot.data())?.createdAt);
  if (value) createdAtCache.set(salonId, value);
  return value;
}

export function accessFromRecord(record: PlatformRecord, createdAt: Date | null, launchedAt: Date | null, now = new Date()): SalonAccess {
  return {
    ...evaluateSubscription({ adminStatus: record.adminStatus, stored: record.subscription, salonCreatedAt: createdAt, launchedAt, now }),
    disabledFeatures: record.disabledFeatures,
  };
}

/** Current subscription status and switched-off features for a salon. */
export async function getSalonAccess(salonId: number, knownCreatedAt?: Date | null): Promise<SalonAccess> {
  // Started alongside the platform record (usually cached); only used, and its errors only surface, without a stored plan.
  const launch = platformLaunchedAt().then((value) => ({ value }), (error: unknown) => ({ error }));
  const record = await readPlatformRecord(salonId);
  let launchedAt: Date | null = null;
  if (!record.subscription) {
    const result = await launch;
    if ("error" in result) throw result.error;
    launchedAt = result.value;
  }
  // The signup date only matters for the automatic trial.
  const createdAt = !record.subscription && launchedAt ? (knownCreatedAt ?? (await salonCreatedAt(salonId))) : null;
  return accessFromRecord(record, createdAt, launchedAt);
}

const OWNER_MESSAGES: Partial<Record<EffectiveStatus, string>> = {
  expired: "Your HairQ subscription has expired. Contact HairQ to renew and restore access.",
  paused: "Your HairQ subscription is paused. Contact HairQ to resume it.",
  cancelled: "Your HairQ subscription has been cancelled. Contact HairQ to restart it.",
  deactivated: "This salon account has been deactivated. Contact HairQ for help.",
  removed: "This salon account has been removed. Contact HairQ for help.",
};

export function ownerStatusMessage(status: EffectiveStatus): string {
  return OWNER_MESSAGES[status] ?? "Your salon doesn't have access right now. Contact HairQ.";
}

export type AccessDenial = { status: 403; code: "subscription_inactive" | "feature_disabled"; message: string };

/** Subscription and feature check for owner-console API requests. */
export async function ownerApiDenial(salonId: number, request: Request | undefined): Promise<AccessDenial | null> {
  const access = await getSalonAccess(salonId);
  if (!access.allowed) return { status: 403, code: "subscription_inactive", message: ownerStatusMessage(access.status) };
  if (!request || !access.disabledFeatures.length) return null;
  const needed = featuresForOwnerApi(new URL(request.url).pathname, request.method);
  if (needed.length && needed.every((key) => access.disabledFeatures.includes(key))) {
    return {
      status: 403,
      code: "feature_disabled",
      message: `${featureLabel(needed[0])} isn't included in your HairQ plan. Contact HairQ to turn it on.`,
    };
  }
  return null;
}

const PUBLIC_MESSAGES: Partial<Record<FeatureKey, string>> = {
  live_queue: "This salon isn't taking online queue check-ins right now.",
  bookings: "This salon isn't taking online appointments right now.",
  push_notifications: "Notifications aren't available for this salon right now.",
  website: "This salon's website isn't available right now.",
};

/** The customer-facing message for a feature, given the salon's access, or null when allowed. */
export function featureDenialFor(access: SalonAccess, feature: FeatureKey): string | null {
  if (access.allowed && !access.disabledFeatures.includes(feature)) return null;
  return PUBLIC_MESSAGES[feature] ?? "This isn't available for this salon right now.";
}

/** Message to show a customer when a feature can't be used, or null when allowed. */
export async function publicFeatureDenial(salon: { id: number; createdAt?: Date | null }, feature: FeatureKey): Promise<string | null> {
  return featureDenialFor(await getSalonAccess(salon.id, salon.createdAt ?? null), feature);
}

/** Used by background delivery (web push). Read failures keep existing behaviour. */
export async function featureEnabledForSalon(salonId: number, feature: FeatureKey): Promise<boolean> {
  try {
    const access = await getSalonAccess(salonId);
    return access.allowed && !access.disabledFeatures.includes(feature);
  } catch {
    return true;
  }
}
