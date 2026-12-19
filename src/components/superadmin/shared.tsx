"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { authRequestHeaders } from "@/lib/auth-client";
import { cx, Labeled, Modal, Spinner, toast } from "@/components/ui";
import { FEATURES, type FeatureKey } from "@/lib/platform/features";
import { MAX_MONTHS, STATUS_LABELS, type EffectiveStatus } from "@/lib/platform/subscription";

/* ------------------------------------------------------------------ types */

export type AdminSalon = {
  id: number;
  name: string;
  slug: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  createdAt: string | null;
  owner: { uid: string; name: string; email: string; active: boolean } | null;
  adminStatus: "active" | "deactivated" | "removed";
  status: EffectiveStatus;
  allowed: boolean;
  plan: "trial" | "paid" | null;
  months: number | null;
  startAt: string | null;
  expiresAt: string | null;
  remainingDays: number | null;
  implicitTrial: boolean;
  enabledFeatures: FeatureKey[];
  disabledFeatures: FeatureKey[];
};

export type Payment = { id: string; salonId: number; amount: number; currency: string; kind: string; detail: string; at: string | null; by: string | null };

export type SalonDetail = {
  salon: AdminSalon;
  settings: { queueStatus: string | null; acceptingBookings: boolean | null };
  team: { uid: string; name: string; email: string; role: string; active: boolean }[];
  counts: Record<string, number | null>;
  payments: Payment[];
};

/* -------------------------------------------------------------------- api */

export async function adminApi<T = unknown>(url: string, method = "GET", body?: unknown): Promise<T> {
  const mutation = !["GET", "HEAD"].includes(method);
  const response = await fetch(url, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    headers: mutation ? await authRequestHeaders() : undefined,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await response.json().catch(() => ({}));
  if (response.status === 401 && typeof window !== "undefined") {
    window.location.href = "/superadmin/login";
  }
  if (!response.ok) throw new Error((json as { error?: string }).error ?? "Something went wrong. Please try again.");
  return json as T;
}

export function useAdminData<T>(url: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const alive = useRef(true);
  const reload = useCallback(async () => {
    try {
      const json = await adminApi<T>(url);
      if (alive.current) {
        setData(json);
        setError(null);
      }
    } catch (err) {
      if (alive.current) setError(err instanceof Error ? err.message : "Could not load.");
    } finally {
      if (alive.current) setLoading(false);
    }
  }, [url]);
  useEffect(() => {
    alive.current = true;
    adminApi<T>(url)
      .then((json) => {
        if (!alive.current) return;
        setData(json);
        setError(null);
      })
      .catch((err) => alive.current && setError(err instanceof Error ? err.message : "Could not load."))
      .finally(() => alive.current && setLoading(false));
    return () => {
      alive.current = false;
    };
  }, [url]);
  return { data, setData, error, loading, reload };
}

/* ------------------------------------------------------------- formatting */

export function formatDate(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
}

export function formatMoney(amount: number): string {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(amount);
}

export function planLabel(salon: Pick<AdminSalon, "plan" | "months" | "implicitTrial">): string {
  if (salon.plan === "trial") return salon.implicitTrial ? "Signup trial (7 days)" : "Free trial (7 days)";
  if (salon.plan === "paid") return `${salon.months ?? "?"} month${salon.months === 1 ? "" : "s"}`;
  return "—";
}

export function remainingLabel(salon: Pick<AdminSalon, "status" | "remainingDays">): string {
  if (salon.remainingDays === null) return salon.status === "legacy" ? "Unlimited" : "—";
  if (salon.status === "paused") return `${salon.remainingDays} days (frozen)`;
  return `${salon.remainingDays} day${salon.remainingDays === 1 ? "" : "s"}`;
}

const CHIP: Record<EffectiveStatus, string> = {
  legacy: "chip-done",
  trial: "chip-info",
  active: "chip-serving",
  paused: "chip-waiting",
  expired: "chip-cancelled",
  cancelled: "chip-cancelled",
  deactivated: "chip-cancelled",
  removed: "chip-done",
};

export function StatusBadge({ status }: { status: EffectiveStatus }) {
  return <span className={cx("chip", CHIP[status])}>{STATUS_LABELS[status]}</span>;
}

export const STATUS_FILTERS: { value: "all" | EffectiveStatus; label: string }[] = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "trial", label: "Trial" },
  { value: "expired", label: "Expired" },
  { value: "paused", label: "Paused" },
  { value: "cancelled", label: "Cancelled" },
  { value: "legacy", label: "No plan" },
  { value: "deactivated", label: "Deactivated" },
  { value: "removed", label: "Removed" },
];

export function matchesSearch(salon: AdminSalon, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const digits = q.replace(/\D/g, "");
  const haystack = [salon.name, salon.slug, salon.owner?.name, salon.owner?.email, salon.email, salon.address]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return haystack.includes(q) || (digits.length >= 3 && (salon.phone ?? "").replace(/\D/g, "").includes(digits));
}

export function PageTitle({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.03em]">{title}</h1>
        {subtitle ? <p className="mt-1 text-[13.5px] text-muted">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function ErrorNote({ message }: { message: string | null }) {
  if (!message) return null;
  return <p className="rounded-lg border border-[#f0d7d5] bg-rose-soft px-3.5 py-2.5 text-[13px] text-rose">{message}</p>;
}

/* ------------------------------------------------------ subscription form */

export type PlanFormValue = { plan: "trial" | "paid"; months: number; amount: string };

export function PlanFields({ value, onChange }: { value: PlanFormValue; onChange: (next: PlanFormValue) => void }) {
  return (
    <div className="space-y-3">
      <Labeled label="Plan">
        <select
          className="field"
          value={value.plan === "trial" ? "trial" : String(value.months)}
          onChange={(e) =>
            onChange(e.target.value === "trial" ? { ...value, plan: "trial" } : { ...value, plan: "paid", months: Number(e.target.value) })
          }
        >
          <option value="trial">7-day free trial</option>
          {Array.from({ length: MAX_MONTHS }, (_, i) => i + 1).map((m) => (
            <option key={m} value={m}>
              {m} month{m === 1 ? "" : "s"}
            </option>
          ))}
        </select>
      </Labeled>
      {value.plan === "paid" ? (
        <Labeled label="Amount received (₹)" hint="Recorded as revenue. Leave 0 if not paid yet.">
          <input className="field" inputMode="numeric" value={value.amount} onChange={(e) => onChange({ ...value, amount: e.target.value.replace(/[^\d]/g, "") })} />
        </Labeled>
      ) : null}
    </div>
  );
}

type ActionKind = "assign" | "change" | "extend";

/** Modal for assigning, changing or extending a salon's subscription. */
export function SubscriptionModal({
  salon,
  kind,
  onClose,
  onDone,
}: {
  salon: AdminSalon;
  kind: ActionKind | null;
  onClose: () => void;
  onDone: (detail: SalonDetail) => void;
}) {
  const [plan, setPlan] = useState<PlanFormValue>({ plan: "paid", months: 1, amount: "" });
  const [extend, setExtend] = useState({ unit: "months" as "days" | "months", value: 1, amount: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!kind) return;
    setBusy(true);
    setError(null);
    try {
      const body =
        kind === "extend"
          ? { action: "extend", unit: extend.unit, value: extend.value, amount: Number(extend.amount || 0) }
          : { action: kind, plan: plan.plan, months: plan.months, amount: Number(plan.amount || 0) };
      const detail = await adminApi<SalonDetail>(`/api/superadmin/salons/${salon.id}`, "PATCH", body);
      toast(kind === "extend" ? "Subscription extended" : "Subscription saved");
      onDone(detail);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  };

  const titles: Record<ActionKind, string> = {
    assign: "Assign subscription",
    change: "Change subscription",
    extend: "Extend subscription",
  };
  const descriptions: Record<ActionKind, string> = {
    assign: "Starts today.",
    change: "Replaces the current plan with a new term starting today.",
    extend: salon.status === "paused" ? "Adds to the frozen time; it starts counting on resume." : "Adds time to the current expiry date (or from today if expired).",
  };

  return (
    <Modal
      open={kind !== null}
      onClose={onClose}
      title={kind ? `${titles[kind]} · ${salon.name}` : ""}
      description={kind ? descriptions[kind] : undefined}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={submit} disabled={busy}>
            {busy ? <Spinner /> : null}
            Save
          </button>
        </>
      }
    >
      <div className="space-y-3">
        {kind === "extend" ? (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Labeled label="Add">
                <input
                  className="field"
                  inputMode="numeric"
                  value={extend.value}
                  onChange={(e) => setExtend({ ...extend, value: Number(e.target.value.replace(/[^\d]/g, "")) || 0 })}
                />
              </Labeled>
              <Labeled label="Unit">
                <select className="field" value={extend.unit} onChange={(e) => setExtend({ ...extend, unit: e.target.value as "days" | "months" })}>
                  <option value="days">Days</option>
                  <option value="months">Months</option>
                </select>
              </Labeled>
            </div>
            <Labeled label="Amount received (₹)" hint="Recorded as revenue. Leave 0 for a free extension.">
              <input className="field" inputMode="numeric" value={extend.amount} onChange={(e) => setExtend({ ...extend, amount: e.target.value.replace(/[^\d]/g, "") })} />
            </Labeled>
          </>
        ) : (
          <PlanFields value={plan} onChange={setPlan} />
        )}
        <ErrorNote message={error} />
      </div>
    </Modal>
  );
}

/** Pause / resume / cancel with confirmation for destructive steps. */
export async function quickAction(salonId: number, action: "pause" | "resume" | "cancel" | "deactivate" | "reactivate" | "remove" | "restore"): Promise<SalonDetail | null> {
  const confirmations: Partial<Record<typeof action, string>> = {
    cancel: "Cancel this subscription? The salon loses access immediately.",
    deactivate: "Deactivate this salon? The owner and their customers lose access until you reactivate it.",
    remove: "Remove this salon owner? Their sign-in is disabled and the salon is closed. All data is kept and can be restored.",
  };
  const question = confirmations[action];
  if (question && !window.confirm(question)) return null;
  try {
    const detail = await adminApi<SalonDetail>(`/api/superadmin/salons/${salonId}`, "PATCH", { action });
    const done: Record<typeof action, string> = {
      pause: "Subscription paused — remaining days saved",
      resume: "Subscription resumed",
      cancel: "Subscription cancelled",
      deactivate: "Salon deactivated",
      reactivate: "Salon reactivated",
      remove: "Salon owner removed",
      restore: "Salon owner restored",
    };
    toast(done[action]);
    return detail;
  } catch (err) {
    toast(err instanceof Error ? err.message : "Could not update.", "err");
    return null;
  }
}

export function FeatureSwitch({ on, busy, onToggle, label }: { on: boolean; busy?: boolean; onToggle: () => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={busy}
      onClick={onToggle}
      className={cx(
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50",
        on ? "bg-pine" : "bg-line-2",
      )}
    >
      <span className={cx("inline-block h-4 w-4 rounded-full bg-white shadow transition-transform", on ? "translate-x-[18px]" : "translate-x-0.5")} />
    </button>
  );
}

export { FEATURES };
