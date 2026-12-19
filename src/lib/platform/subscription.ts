/**
 * Subscription rules for the Superadmin Panel. Pure functions with no I/O, so
 * they can be shared by the server, the panel UI and tests.
 *
 * Statuses:
 * - legacy      salon existed before the panel launched and has no plan: full access
 * - trial       7-day free trial running
 * - active      paid plan running
 * - paused      time frozen; remaining days are kept and restored on resume
 * - expired     plan or trial has run out
 * - cancelled   ended by a superadmin
 * - deactivated salon switched off by a superadmin (plan is kept as it was)
 * - removed     salon owner removed; data is preserved but access is closed
 */
export const DAY_MS = 24 * 60 * 60 * 1000;
export const TRIAL_DAYS = 7;
export const MAX_MONTHS = 12;

export type PlanKind = "trial" | "paid";
export type SubscriptionState = "active" | "paused" | "cancelled";
export type SalonAdminStatus = "active" | "deactivated" | "removed";
export type EffectiveStatus =
  | "legacy"
  | "trial"
  | "active"
  | "paused"
  | "expired"
  | "cancelled"
  | "deactivated"
  | "removed";

export type Subscription = {
  plan: PlanKind;
  /** Months bought for a paid plan; null for a trial. */
  months: number | null;
  state: SubscriptionState;
  startAt: Date;
  expiresAt: Date;
  pausedAt: Date | null;
  /** Time left when paused, restored on resume. */
  remainingMs: number | null;
  cancelledAt: Date | null;
};

export type SubscriptionView = {
  status: EffectiveStatus;
  /** Whether the salon may use HairQ right now. */
  allowed: boolean;
  plan: PlanKind | null;
  months: number | null;
  startAt: Date | null;
  expiresAt: Date | null;
  remainingDays: number | null;
  /** True when the trial comes from the signup date, not a stored plan. */
  implicitTrial: boolean;
};

export class SubscriptionRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SubscriptionRuleError";
  }
}

export const STATUS_LABELS: Record<EffectiveStatus, string> = {
  legacy: "No plan (legacy)",
  trial: "Free trial",
  active: "Active",
  paused: "Paused",
  expired: "Expired",
  cancelled: "Cancelled",
  deactivated: "Deactivated",
  removed: "Removed",
};

/** Adds calendar months, clamping to the last day of shorter months. */
export function addMonths(date: Date, months: number): Date {
  const result = new Date(date.getTime());
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

export function remainingDays(expiresAt: Date, now: Date): number {
  return Math.max(0, Math.ceil((expiresAt.getTime() - now.getTime()) / DAY_MS));
}

/** The trial a salon created after launch gets automatically. */
export function implicitTrial(salonCreatedAt: Date): Subscription {
  return {
    plan: "trial",
    months: null,
    state: "active",
    startAt: salonCreatedAt,
    expiresAt: new Date(salonCreatedAt.getTime() + TRIAL_DAYS * DAY_MS),
    pausedAt: null,
    remainingMs: null,
    cancelledAt: null,
  };
}

/**
 * The subscription that applies: the stored one, or the automatic trial for
 * a salon created after the panel launched. Null means a legacy salon.
 */
export function governingSubscription(
  stored: Subscription | null,
  salonCreatedAt: Date | null,
  launchedAt: Date | null,
): { subscription: Subscription | null; implicit: boolean } {
  if (stored) return { subscription: stored, implicit: false };
  if (launchedAt && salonCreatedAt && salonCreatedAt.getTime() >= launchedAt.getTime()) {
    return { subscription: implicitTrial(salonCreatedAt), implicit: true };
  }
  return { subscription: null, implicit: false };
}

export function evaluateSubscription(input: {
  adminStatus: SalonAdminStatus;
  stored: Subscription | null;
  salonCreatedAt: Date | null;
  launchedAt: Date | null;
  now: Date;
}): SubscriptionView {
  const { subscription: sub, implicit } = governingSubscription(input.stored, input.salonCreatedAt, input.launchedAt);
  const now = input.now;
  let status: EffectiveStatus;
  let days: number | null = null;
  if (!sub) status = "legacy";
  else if (sub.state === "cancelled") status = "cancelled";
  else if (sub.state === "paused") {
    status = "paused";
    days = Math.max(0, Math.ceil((sub.remainingMs ?? 0) / DAY_MS));
  } else if (now.getTime() < sub.expiresAt.getTime()) {
    status = sub.plan === "trial" ? "trial" : "active";
    days = remainingDays(sub.expiresAt, now);
  } else {
    status = "expired";
    days = 0;
  }
  if (input.adminStatus === "deactivated") status = "deactivated";
  if (input.adminStatus === "removed") status = "removed";
  return {
    status,
    allowed: status === "legacy" || status === "trial" || status === "active",
    plan: sub?.plan ?? null,
    months: sub?.months ?? null,
    startAt: sub?.startAt ?? null,
    expiresAt: sub?.expiresAt ?? null,
    remainingDays: days,
    implicitTrial: implicit,
  };
}

export type PlanChoice = { plan: "trial" } | { plan: "paid"; months: number };

export function validMonths(months: unknown): months is number {
  return typeof months === "number" && Number.isInteger(months) && months >= 1 && months <= MAX_MONTHS;
}

/** A fresh term starting now: 1-12 paid months or a 7-day trial. */
export function assignPlan(choice: PlanChoice, now: Date): Subscription {
  if (choice.plan === "paid" && !validMonths(choice.months)) {
    throw new SubscriptionRuleError(`Choose between 1 and ${MAX_MONTHS} months.`);
  }
  return {
    plan: choice.plan,
    months: choice.plan === "paid" ? choice.months : null,
    state: "active",
    startAt: now,
    expiresAt: choice.plan === "trial" ? new Date(now.getTime() + TRIAL_DAYS * DAY_MS) : addMonths(now, choice.months),
    pausedAt: null,
    remainingMs: null,
    cancelledAt: null,
  };
}

function requireSubscription(sub: Subscription | null): Subscription {
  if (!sub) throw new SubscriptionRuleError("This salon has no subscription yet. Assign one first.");
  return sub;
}

/** Freezes the remaining time so it can be restored on resume. */
export function pausePlan(current: Subscription | null, now: Date): Subscription {
  const sub = requireSubscription(current);
  if (sub.state === "paused") throw new SubscriptionRuleError("This subscription is already paused.");
  if (sub.state === "cancelled") throw new SubscriptionRuleError("A cancelled subscription can't be paused.");
  const left = sub.expiresAt.getTime() - now.getTime();
  if (left <= 0) throw new SubscriptionRuleError("This subscription has already expired. Extend or assign a new one.");
  return { ...sub, state: "paused", pausedAt: now, remainingMs: left };
}

/** Restarts the clock with exactly the time that was left when paused. */
export function resumePlan(current: Subscription | null, now: Date): Subscription {
  const sub = requireSubscription(current);
  if (sub.state !== "paused") throw new SubscriptionRuleError("Only a paused subscription can be resumed.");
  return {
    ...sub,
    state: "active",
    expiresAt: new Date(now.getTime() + Math.max(0, sub.remainingMs ?? 0)),
    pausedAt: null,
    remainingMs: null,
  };
}

export function cancelPlan(current: Subscription | null, now: Date): Subscription {
  const sub = requireSubscription(current);
  if (sub.state === "cancelled") throw new SubscriptionRuleError("This subscription is already cancelled.");
  return { ...sub, state: "cancelled", cancelledAt: now, pausedAt: null, remainingMs: null };
}

export type ExtendBy = { days: number } | { months: number };

/**
 * Adds time. A paused plan gains frozen time; an expired plan restarts from
 * today; a running plan extends from its current expiry.
 */
export function extendPlan(current: Subscription | null, by: ExtendBy, now: Date): Subscription {
  const sub = requireSubscription(current);
  if (sub.state === "cancelled") throw new SubscriptionRuleError("This subscription is cancelled. Assign a new plan instead.");
  if ("days" in by) {
    if (!Number.isInteger(by.days) || by.days < 1 || by.days > 366) throw new SubscriptionRuleError("Extend by 1 to 366 days.");
  } else if (!validMonths(by.months)) {
    throw new SubscriptionRuleError(`Extend by 1 to ${MAX_MONTHS} months.`);
  }
  const add = (from: Date) => ("days" in by ? new Date(from.getTime() + by.days * DAY_MS) : addMonths(from, by.months));
  if (sub.state === "paused") {
    const frozen = Math.max(0, sub.remainingMs ?? 0);
    const added = add(now).getTime() - now.getTime();
    const months = "months" in by && sub.plan === "paid" ? (sub.months ?? 0) + by.months : sub.months;
    return { ...sub, remainingMs: frozen + added, months };
  }
  const base = sub.expiresAt.getTime() > now.getTime() ? sub.expiresAt : now;
  const months = "months" in by && sub.plan === "paid" ? (sub.months ?? 0) + by.months : sub.months;
  return { ...sub, expiresAt: add(base), months };
}

/** Replaces the current plan with a new term that starts now. */
export function changePlan(current: Subscription | null, choice: PlanChoice, now: Date): Subscription {
  requireSubscription(current);
  return assignPlan(choice, now);
}
