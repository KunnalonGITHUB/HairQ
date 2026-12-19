import "server-only";
import { Timestamp } from "firebase-admin/firestore";
import { getFirebaseAdminAuth, getFirebaseFirestore } from "../firebase/admin";
import { decode, encode } from "../firestore/store";
import { createSalonWorkspace } from "../onboarding";
import {
  PLATFORM_PAYMENTS,
  PLATFORM_SALONS,
  accessFromRecord,
  parsePlatformRecord,
  platformLaunchedAt,
  type PlatformRecord,
  type SalonAccess,
} from "./access";
import { FEATURE_KEYS, isFeatureKey, type FeatureKey } from "./features";
import {
  SubscriptionRuleError,
  assignPlan,
  cancelPlan,
  changePlan,
  extendPlan,
  governingSubscription,
  pausePlan,
  resumePlan,
  validMonths,
  type PlanChoice,
  type SalonAdminStatus,
  type Subscription,
} from "./subscription";
import type { SuperadminUser } from "./superadmin-auth";

export class AdminInputError extends Error {
  constructor(message: string, public readonly status = 400) {
    super(message);
    this.name = "AdminInputError";
  }
}

type SalonDoc = {
  id: number;
  name: string;
  slug: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  createdAt: Date | null;
  queueStatus: string | null;
  acceptingBookings: boolean | null;
};

type OwnerDoc = { uid: string; name: string; email: string; role: string; active: boolean; salonId: string | null };

export type AdminSalonRow = {
  id: number;
  name: string;
  slug: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  createdAt: string | null;
  owner: { uid: string; name: string; email: string; active: boolean } | null;
  adminStatus: SalonAdminStatus;
  status: SalonAccess["status"];
  allowed: boolean;
  plan: SalonAccess["plan"];
  months: number | null;
  startAt: string | null;
  expiresAt: string | null;
  remainingDays: number | null;
  implicitTrial: boolean;
  enabledFeatures: FeatureKey[];
  disabledFeatures: FeatureKey[];
};

const iso = (value: Date | null | undefined) => (value ? value.toISOString() : null);
const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);

function salonFrom(raw: Record<string, unknown>): SalonDoc | null {
  const data = decode<Record<string, unknown>>(raw);
  if (typeof data.id !== "number") return null;
  return {
    id: data.id,
    name: text(data.name) ?? `Salon ${data.id}`,
    slug: text(data.slug) ?? "",
    phone: text(data.phone),
    email: text(data.email),
    address: text(data.address),
    createdAt: data.createdAt instanceof Date ? data.createdAt : null,
    queueStatus: text(data.queueStatus),
    acceptingBookings: typeof data.acceptingBookings === "boolean" ? data.acceptingBookings : null,
  };
}

function ownerFrom(raw: Record<string, unknown>): OwnerDoc | null {
  if (typeof raw.uid !== "string") return null;
  return {
    uid: raw.uid,
    name: text(raw.name) ?? "",
    email: text(raw.email) ?? "",
    role: text(raw.role) ?? "",
    active: raw.active === true,
    salonId: typeof raw.salonId === "string" ? raw.salonId : null,
  };
}

function toRow(salon: SalonDoc, record: PlatformRecord, owner: OwnerDoc | null, launchedAt: Date | null, now: Date): AdminSalonRow {
  const access = accessFromRecord(record, salon.createdAt, launchedAt, now);
  return {
    id: salon.id,
    name: salon.name,
    slug: salon.slug,
    phone: salon.phone,
    email: salon.email,
    address: salon.address,
    createdAt: iso(salon.createdAt),
    owner: owner ? { uid: owner.uid, name: owner.name, email: owner.email, active: owner.active } : null,
    adminStatus: record.adminStatus,
    status: access.status,
    allowed: access.allowed,
    plan: access.plan,
    months: access.months,
    startAt: iso(access.startAt),
    expiresAt: iso(access.expiresAt),
    remainingDays: access.remainingDays,
    implicitTrial: access.implicitTrial,
    enabledFeatures: FEATURE_KEYS.filter((key) => !record.disabledFeatures.includes(key)),
    disabledFeatures: record.disabledFeatures,
  };
}

/** Every registered salon with its owner, subscription and features. */
export async function listAdminSalons(now = new Date()): Promise<AdminSalonRow[]> {
  const db = getFirebaseFirestore();
  const [salonSnap, ownerSnap, platformSnap, launchedAt] = await Promise.all([
    db.collection("salons").get(),
    db.collection("users").where("role", "==", "owner").get(),
    db.collection(PLATFORM_SALONS).get(),
    platformLaunchedAt(),
  ]);
  const owners = new Map<string, OwnerDoc>();
  for (const doc of ownerSnap.docs) {
    const owner = ownerFrom(doc.data());
    if (owner?.salonId && !owners.has(owner.salonId)) owners.set(owner.salonId, owner);
  }
  const records = new Map<number, Record<string, unknown>>();
  for (const doc of platformSnap.docs) records.set(Number(doc.id), doc.data());
  const rows: AdminSalonRow[] = [];
  for (const doc of salonSnap.docs) {
    const salon = salonFrom(doc.data());
    if (!salon || String(salon.id) !== doc.id) continue;
    rows.push(toRow(salon, parsePlatformRecord(salon.id, records.get(salon.id)), owners.get(String(salon.id)) ?? null, launchedAt, now));
  }
  return rows.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? "") || b.id - a.id);
}

export type PaymentRow = { id: string; salonId: number; amount: number; currency: string; kind: string; detail: string; at: string | null; by: string | null };

function paymentFrom(id: string, raw: Record<string, unknown>): PaymentRow {
  const data = decode<Record<string, unknown>>(raw);
  return {
    id,
    salonId: Number(data.salonId),
    amount: typeof data.amount === "number" ? data.amount : 0,
    currency: text(data.currency) ?? "INR",
    kind: text(data.kind) ?? "payment",
    detail: text(data.detail) ?? "",
    at: data.at instanceof Date ? data.at.toISOString() : null,
    by: text(data.byEmail),
  };
}

export async function adminSummary(now = new Date()) {
  const [rows, paymentSnap] = await Promise.all([listAdminSalons(now), getFirebaseFirestore().collection(PLATFORM_PAYMENTS).get()]);
  const payments = paymentSnap.docs.map((doc) => paymentFrom(doc.id, doc.data()));
  const visible = rows.filter((row) => row.status !== "removed");
  const count = (status: AdminSalonRow["status"]) => visible.filter((row) => row.status === status).length;
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  return {
    totals: {
      salons: visible.length,
      active: count("active"),
      trial: count("trial"),
      expired: count("expired"),
      paused: count("paused"),
      cancelled: count("cancelled"),
      deactivated: count("deactivated"),
      legacy: count("legacy"),
      removed: rows.length - visible.length,
    },
    revenue: {
      total: payments.reduce((sum, payment) => sum + payment.amount, 0),
      thisMonth: payments.filter((payment) => (payment.at ?? "") >= monthStart).reduce((sum, payment) => sum + payment.amount, 0),
      payments: payments.length,
    },
    recent: visible.slice(0, 6),
    expiringSoon: visible
      .filter((row) => (row.status === "active" || row.status === "trial") && row.remainingDays !== null && row.remainingDays <= 7)
      .sort((a, b) => (a.expiresAt ?? "").localeCompare(b.expiresAt ?? ""))
      .slice(0, 10),
  };
}

export async function adminSalonDetail(salonId: number, now = new Date()) {
  const db = getFirebaseFirestore();
  const [salonDoc, platformDoc, userSnap, paymentSnap, launchedAt] = await Promise.all([
    db.doc(`salons/${salonId}`).get(),
    db.doc(`${PLATFORM_SALONS}/${salonId}`).get(),
    db.collection("users").where("salonId", "==", String(salonId)).get(),
    db.collection(PLATFORM_PAYMENTS).where("salonId", "==", salonId).get(),
    platformLaunchedAt(),
  ]);
  const salon = salonDoc.exists ? salonFrom(salonDoc.data()!) : null;
  if (!salon) return null;
  const team = userSnap.docs.map((doc) => ownerFrom(doc.data())).filter((user): user is OwnerDoc => Boolean(user));
  const owner = team.find((user) => user.role === "owner") ?? null;
  const record = parsePlatformRecord(salonId, platformDoc.exists ? platformDoc.data() : null);
  const counts: Record<string, number | null> = {};
  await Promise.all(
    (["customers", "services", "staff", "bookings", "visits"] as const).map(async (name) => {
      try {
        const aggregate = await db.collection(`salons/${salonId}/${name}`).count().get();
        counts[name] = aggregate.data().count;
      } catch {
        counts[name] = null;
      }
    }),
  );
  return {
    salon: toRow(salon, record, owner, launchedAt, now),
    settings: { queueStatus: salon.queueStatus, acceptingBookings: salon.acceptingBookings },
    team: team.map((user) => ({ uid: user.uid, name: user.name, email: user.email, role: user.role, active: user.active })),
    counts,
    payments: paymentSnap.docs
      .map((doc) => paymentFrom(doc.id, doc.data()))
      .sort((a, b) => (b.at ?? "").localeCompare(a.at ?? "")),
  };
}

/* ------------------------------------------------------------- mutations */

function money(value: unknown): number {
  if (value === undefined || value === null || value === "") return 0;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0 || amount > 10_000_000) throw new AdminInputError("Enter a valid amount.");
  return Math.round(amount);
}

function planChoice(body: Record<string, unknown>): PlanChoice {
  if (body.plan === "trial") return { plan: "trial" };
  if (body.plan === "paid") {
    const months = Number(body.months);
    if (!validMonths(months)) throw new AdminInputError("Choose between 1 and 12 months.");
    return { plan: "paid", months };
  }
  throw new AdminInputError("Choose a 7-day trial or a paid plan.");
}

function storedRecord(record: PlatformRecord, by: SuperadminUser, now: Date) {
  return encode({
    salonId: record.salonId,
    adminStatus: record.adminStatus,
    subscription: record.subscription,
    disabledFeatures: record.disabledFeatures,
    updatedAt: now,
    updatedBy: by.email,
  }) as Record<string, unknown>;
}

type Payment = { amount: number; kind: string; detail: string };

/** Applies one superadmin action to a salon in a single transaction. */
export async function applyAdminAction(salonId: number, body: Record<string, unknown>, by: SuperadminUser) {
  const action = typeof body.action === "string" ? body.action : "";
  const db = getFirebaseFirestore();
  const ref = db.doc(`${PLATFORM_SALONS}/${salonId}`);
  const salonRef = db.doc(`salons/${salonId}`);
  const now = new Date();
  const launchedAt = await platformLaunchedAt();
  let ownerUids: string[] = [];

  await db.runTransaction(async (transaction) => {
    const [salonDoc, platformDoc] = await Promise.all([transaction.get(salonRef), transaction.get(ref)]);
    const salon = salonDoc.exists ? salonFrom(salonDoc.data()!) : null;
    if (!salon) throw new AdminInputError("Salon not found.", 404);
    const record = parsePlatformRecord(salonId, platformDoc.exists ? platformDoc.data() : null);
    // An automatic trial becomes a stored one before it is changed.
    const current: Subscription | null = governingSubscription(record.subscription, salon.createdAt, launchedAt).subscription;
    let payment: Payment | null = null;

    try {
      switch (action) {
        case "assign":
        case "change": {
          const choice = planChoice(body);
          record.subscription = action === "assign" ? assignPlan(choice, now) : changePlan(current, choice, now);
          const label = choice.plan === "trial" ? "7-day free trial" : `${choice.months}-month plan`;
          payment = { amount: choice.plan === "paid" ? money(body.amount) : 0, kind: action === "assign" ? "assigned" : "changed", detail: label };
          break;
        }
        case "pause":
          record.subscription = pausePlan(current, now);
          break;
        case "resume":
          record.subscription = resumePlan(current, now);
          break;
        case "cancel":
          record.subscription = cancelPlan(current, now);
          break;
        case "extend": {
          const unit = body.unit === "months" ? "months" : "days";
          const amountOf = Number(body.value);
          record.subscription = extendPlan(current, unit === "months" ? { months: amountOf } : { days: amountOf }, now);
          payment = { amount: money(body.amount), kind: "extended", detail: `+${amountOf} ${unit}` };
          break;
        }
        case "features": {
          if (!Array.isArray(body.disabledFeatures) || !body.disabledFeatures.every(isFeatureKey)) throw new AdminInputError("Unknown feature.");
          record.disabledFeatures = FEATURE_KEYS.filter((key) => (body.disabledFeatures as unknown[]).includes(key));
          break;
        }
        case "toggleFeature": {
          if (!isFeatureKey(body.feature)) throw new AdminInputError("Unknown feature.");
          const feature = body.feature;
          const others = record.disabledFeatures.filter((key) => key !== feature);
          record.disabledFeatures = body.enabled === true ? others : FEATURE_KEYS.filter((key) => key === feature || others.includes(key));
          break;
        }
        case "deactivate":
          if (record.adminStatus !== "active") throw new AdminInputError("This salon is not active.");
          record.adminStatus = "deactivated";
          break;
        case "reactivate":
        case "restore":
          if (record.adminStatus === "active") throw new AdminInputError("This salon is already active.");
          record.adminStatus = "active";
          break;
        case "remove":
          if (record.adminStatus === "removed") throw new AdminInputError("This salon owner is already removed.");
          record.adminStatus = "removed";
          break;
        default:
          throw new AdminInputError("Unknown action.");
      }
    } catch (error) {
      if (error instanceof SubscriptionRuleError) throw new AdminInputError(error.message, 409);
      throw error;
    }

    transaction.set(ref, storedRecord(record, by, now));
    if (payment) {
      transaction.set(db.collection(PLATFORM_PAYMENTS).doc(), {
        salonId,
        amount: payment.amount,
        currency: "INR",
        kind: payment.kind,
        detail: payment.detail,
        at: Timestamp.fromDate(now),
        byUid: by.uid,
        byEmail: by.email,
      });
    }
  });

  // Removing an owner also closes their sign-in; restoring opens it again.
  // Salon data and authorization documents are left untouched either way.
  if (action === "remove" || action === "restore") {
    const users = await db.collection("users").where("salonId", "==", String(salonId)).get();
    ownerUids = users.docs.map((doc) => String(doc.data().uid)).filter(Boolean);
    const auth = getFirebaseAdminAuth();
    await Promise.all(
      ownerUids.map(async (uid) => {
        await auth.updateUser(uid, { disabled: action === "remove" }).catch(() => undefined);
        if (action === "remove") await auth.revokeRefreshTokens(uid).catch(() => undefined);
      }),
    );
  }
  return adminSalonDetail(salonId);
}

/* ------------------------------------------------------------ new owners */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Creates the owner's sign-in account and a salon workspace through the same
 * onboarding HairQ's /signup uses, then records the chosen plan.
 */
export async function createSalonOwner(body: Record<string, unknown>, by: SuperadminUser) {
  const salonName = text(body.salonName);
  const ownerName = text(body.ownerName);
  const email = text(body.email)?.toLowerCase() ?? "";
  const password = typeof body.password === "string" ? body.password : "";
  const phone = text(body.phone) ?? undefined;
  const city = text(body.city) ?? undefined;
  if (!salonName) throw new AdminInputError("Enter the salon's name.");
  if (!ownerName) throw new AdminInputError("Enter the owner's name.");
  if (!EMAIL.test(email)) throw new AdminInputError("Enter a valid email address.");
  if (password.length < 8) throw new AdminInputError("Use a temporary password with at least 8 characters.");
  if (phone && phone.replace(/\D/g, "").length < 7) throw new AdminInputError("Enter a valid phone number.");
  const plan = body.plan === "none" ? null : planChoice(body);
  const amount = plan?.plan === "paid" ? money(body.amount) : 0;

  const auth = getFirebaseAdminAuth();
  let uid: string;
  try {
    uid = (await auth.createUser({ email, password, displayName: ownerName })).uid;
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
    if (code === "auth/email-already-exists") throw new AdminInputError("An account with this email already exists.", 409);
    if (code === "auth/invalid-password") throw new AdminInputError("Choose a stronger temporary password.");
    throw error;
  }

  let salonId: number;
  try {
    const salon = await createSalonWorkspace({ uid, email, salonName, ownerName, phone, city });
    salonId = salon.id;
  } catch (error) {
    // Don't leave a sign-in account without a salon behind.
    await auth.deleteUser(uid).catch(() => undefined);
    throw error;
  }

  if (plan) {
    const now = new Date();
    const db = getFirebaseFirestore();
    const record: PlatformRecord = { salonId, adminStatus: "active", subscription: assignPlan(plan, now), disabledFeatures: [], exists: false };
    const batch = db.batch();
    batch.set(db.doc(`${PLATFORM_SALONS}/${salonId}`), storedRecord(record, by, now));
    batch.set(db.collection(PLATFORM_PAYMENTS).doc(), {
      salonId,
      amount,
      currency: "INR",
      kind: "assigned",
      detail: plan.plan === "trial" ? "7-day free trial" : `${plan.months}-month plan`,
      at: Timestamp.fromDate(now),
      byUid: by.uid,
      byEmail: by.email,
    });
    await batch.commit();
  }
  return { salonId };
}
