"use client";

import Link from "next/link";
import { useState } from "react";
import { Panel } from "@/components/owner/shell";
import { toast } from "@/components/ui";
import { FEATURES, type FeatureKey } from "@/lib/platform/features";
import {
  ErrorNote,
  FeatureSwitch,
  StatusBadge,
  SubscriptionModal,
  adminApi,
  formatDate,
  formatMoney,
  planLabel,
  quickAction,
  remainingLabel,
  useAdminData,
  type SalonDetail,
} from "./shared";

export function SalonDetailView({ id }: { id: number }) {
  const { data, setData, error, loading } = useAdminData<SalonDetail>(`/api/superadmin/salons/${id}`);
  const [modal, setModal] = useState<"assign" | "change" | "extend" | null>(null);
  const [busyFeature, setBusyFeature] = useState<FeatureKey | null>(null);

  if (loading) return <p className="text-[13px] text-muted">Loading…</p>;
  if (!data) return <ErrorNote message={error ?? "Salon not found."} />;
  const { salon } = data;
  const removed = salon.status === "removed";

  const run = async (action: Parameters<typeof quickAction>[1]) => {
    const detail = await quickAction(salon.id, action);
    if (detail) setData(detail);
  };

  const toggle = async (feature: FeatureKey, enabled: boolean) => {
    setBusyFeature(feature);
    try {
      const detail = await adminApi<SalonDetail>(`/api/superadmin/salons/${salon.id}`, "PATCH", { action: "toggleFeature", feature, enabled });
      setData(detail);
      toast(`${FEATURES.find((f) => f.key === feature)?.label} turned ${enabled ? "on" : "off"}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not update.", "err");
    } finally {
      setBusyFeature(null);
    }
  };

  const hasPlan = Boolean(salon.plan) && salon.status !== "cancelled";

  return (
    <>
      <Link href="/superadmin/salons" className="text-[12.5px] text-muted hover:text-ink">
        ← Salon directory
      </Link>
      <div className="mb-5 mt-2 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.03em]">{salon.name}</h1>
          <p className="mt-1 text-[13px] text-muted">
            <a href={`/s/${salon.slug}`} target="_blank" rel="noreferrer" className="hover:text-clay">
              /s/{salon.slug} ↗
            </a>{" "}
            · Salon #{salon.id} · joined {formatDate(salon.createdAt)}
          </p>
        </div>
        <StatusBadge status={salon.status} />
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <div className="space-y-5">
          <Panel title="Subscription">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-[13px] sm:grid-cols-3">
              <Item label="Status" value={<StatusBadge status={salon.status} />} />
              <Item label="Plan" value={planLabel(salon)} />
              <Item label="Remaining" value={remainingLabel(salon)} />
              <Item label="Start date" value={formatDate(salon.startAt)} />
              <Item label="Expiry date" value={salon.status === "paused" ? "Frozen while paused" : formatDate(salon.expiresAt)} />
              <Item label="Access" value={salon.allowed ? "Allowed" : "Restricted"} />
            </dl>
            {salon.status === "legacy" ? (
              <p className="mt-3 text-[12.5px] text-muted">This salon existed before the panel launched and keeps full access until a plan is assigned.</p>
            ) : null}
            {salon.implicitTrial ? <p className="mt-3 text-[12.5px] text-muted">Automatic 7-day trial from the signup date.</p> : null}
            {!removed ? (
              <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
                {!hasPlan ? (
                  <button className="btn btn-primary btn-sm" onClick={() => setModal("assign")}>
                    Assign subscription
                  </button>
                ) : (
                  <>
                    <button className="btn btn-primary btn-sm" onClick={() => setModal("extend")}>
                      Extend
                    </button>
                    <button className="btn btn-quiet btn-sm" onClick={() => setModal("change")}>
                      Change plan
                    </button>
                    {salon.status === "paused" ? (
                      <button className="btn btn-quiet btn-sm" onClick={() => run("resume")}>
                        Resume
                      </button>
                    ) : salon.status === "active" || salon.status === "trial" ? (
                      <button className="btn btn-quiet btn-sm" onClick={() => run("pause")}>
                        Pause
                      </button>
                    ) : null}
                    <button className="btn btn-ghost btn-sm text-rose" onClick={() => run("cancel")}>
                      Cancel subscription
                    </button>
                  </>
                )}
              </div>
            ) : null}
          </Panel>

          <Panel title="Feature access" flush>
            <ul className="divide-y divide-line">
              {FEATURES.map((feature) => {
                const on = !salon.disabledFeatures.includes(feature.key);
                return (
                  <li key={feature.key} className="flex items-start gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-[13.5px] font-medium">{feature.label}</p>
                      <p className="text-[12px] text-muted">{feature.description}</p>
                    </div>
                    <FeatureSwitch on={on} busy={busyFeature === feature.key} label={feature.label} onToggle={() => toggle(feature.key, !on)} />
                  </li>
                );
              })}
            </ul>
          </Panel>

          <Panel title="Payments & subscription history" flush>
            {data.payments.length ? (
              <ul className="divide-y divide-line">
                {data.payments.map((payment) => (
                  <li key={payment.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]">
                    <div>
                      <p className="capitalize">
                        {payment.kind} · {payment.detail}
                      </p>
                      <p className="text-[12px] text-muted">
                        {formatDate(payment.at)}
                        {payment.by ? ` · ${payment.by}` : ""}
                      </p>
                    </div>
                    <p className="num font-medium">{formatMoney(payment.amount)}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-5 text-[13px] text-muted">No subscription changes recorded yet.</p>
            )}
          </Panel>
        </div>

        <div className="space-y-5">
          <Panel title="Owner & contact">
            <dl className="space-y-2.5 text-[13px]">
              <Item label="Owner" value={salon.owner ? `${salon.owner.name}${salon.owner.active ? "" : " (inactive)"}` : "—"} />
              <Item label="Owner email" value={salon.owner?.email ?? "—"} />
              <Item label="Salon email" value={salon.email ?? "—"} />
              <Item label="Phone" value={salon.phone ?? "—"} />
              <Item label="Address" value={salon.address ?? "—"} />
            </dl>
          </Panel>

          <Panel title="At a glance">
            <dl className="grid grid-cols-2 gap-3 text-[13px]">
              {(["customers", "services", "staff", "bookings", "visits"] as const).map((key) => (
                <Item key={key} label={key[0].toUpperCase() + key.slice(1)} value={<span className="num">{data.counts[key] ?? "—"}</span>} />
              ))}
              <Item label="Live queue" value={data.settings.queueStatus ?? "—"} />
            </dl>
          </Panel>

          {data.team.length ? (
            <Panel title="Console accounts" flush>
              <ul className="divide-y divide-line">
                {data.team.map((member) => (
                  <li key={member.uid} className="px-4 py-2.5 text-[13px]">
                    <p className="font-medium">
                      {member.name} <span className="text-[12px] font-normal text-muted">· {member.role.replace("_", " ")}</span>
                    </p>
                    <p className="text-[12px] text-muted">{member.email}</p>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}

          <Panel title="Account">
            <p className="text-[12.5px] text-muted">
              Deactivating closes the owner console and the customer app until reactivated. Removing also disables the owner&apos;s sign-in. Salon data is
              always preserved.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {salon.adminStatus === "active" ? (
                <button className="btn btn-quiet btn-sm" onClick={() => run("deactivate")}>
                  Deactivate salon
                </button>
              ) : null}
              {salon.adminStatus === "deactivated" ? (
                <button className="btn btn-quiet btn-sm" onClick={() => run("reactivate")}>
                  Reactivate salon
                </button>
              ) : null}
              {salon.adminStatus !== "removed" ? (
                <button className="btn btn-danger btn-sm" onClick={() => run("remove")}>
                  Remove owner
                </button>
              ) : (
                <button className="btn btn-quiet btn-sm" onClick={() => run("restore")}>
                  Restore owner
                </button>
              )}
            </div>
          </Panel>
        </div>
      </div>

      <SubscriptionModal salon={salon} kind={modal} onClose={() => setModal(null)} onDone={setData} />
    </>
  );
}

function Item({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">{label}</dt>
      <dd className="mt-0.5">{value}</dd>
    </div>
  );
}
