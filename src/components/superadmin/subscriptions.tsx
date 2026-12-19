"use client";

import Link from "next/link";
import { useState } from "react";
import { ErrorNote, PageTitle, StatusBadge, SubscriptionModal, formatDate, planLabel, quickAction, remainingLabel, type AdminSalon } from "./shared";
import { SearchAndFilter, applyFilter, useSalonList } from "./directory";

type Kind = "assign" | "change" | "extend";

/** Subscription-focused view: dates, remaining days and every plan action. */
export function SubscriptionsView() {
  const { data, error, loading, replace } = useSalonList();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Parameters<typeof applyFilter>[2]>("all");
  const [modal, setModal] = useState<{ salon: AdminSalon; kind: Kind } | null>(null);
  const rows = applyFilter(data?.salons ?? [], query, filter).sort(
    (a, b) => (a.expiresAt ?? "9999").localeCompare(b.expiresAt ?? "9999") || a.name.localeCompare(b.name),
  );

  const run = async (salon: AdminSalon, action: "pause" | "resume" | "cancel") => {
    const detail = await quickAction(salon.id, action);
    if (detail) replace(detail);
  };

  return (
    <>
      <PageTitle title="Subscriptions" subtitle="Assign 1–12 month plans or a 7-day trial; pause, resume, extend, change or cancel. Access is restricted automatically on expiry." />
      <SearchAndFilter query={query} setQuery={setQuery} filter={filter} setFilter={setFilter} rows={data?.salons ?? []} />
      <ErrorNote message={error} />
      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full min-w-[900px] text-left text-[13px]">
          <thead className="border-b border-line text-[11px] uppercase tracking-[0.08em] text-muted">
            <tr>
              <th className="px-4 py-2.5 font-semibold">Salon</th>
              <th className="px-4 py-2.5 font-semibold">Status</th>
              <th className="px-4 py-2.5 font-semibold">Plan</th>
              <th className="px-4 py-2.5 font-semibold">Start</th>
              <th className="px-4 py-2.5 font-semibold">Expiry</th>
              <th className="px-4 py-2.5 font-semibold">Remaining</th>
              <th className="px-4 py-2.5 text-right font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {loading ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-muted">
                  Loading…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-muted">
                  No salons match.
                </td>
              </tr>
            ) : (
              rows.map((salon) => {
                const hasPlan = Boolean(salon.plan) && salon.status !== "cancelled";
                return (
                  <tr key={salon.id}>
                    <td className="px-4 py-3">
                      <Link href={`/superadmin/salons/${salon.id}`} className="font-medium hover:text-clay">
                        {salon.name}
                      </Link>
                      <p className="text-[12px] text-muted">{salon.owner?.name ?? "—"}</p>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={salon.status} />
                    </td>
                    <td className="px-4 py-3">{planLabel(salon)}</td>
                    <td className="px-4 py-3">{formatDate(salon.startAt)}</td>
                    <td className="px-4 py-3">{salon.status === "paused" ? "Frozen" : formatDate(salon.expiresAt)}</td>
                    <td className="num px-4 py-3">{remainingLabel(salon)}</td>
                    <td className="px-4 py-3">
                      {salon.status === "removed" ? null : (
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {!hasPlan ? (
                            <button className="btn btn-quiet btn-sm" onClick={() => setModal({ salon, kind: "assign" })}>
                              Assign
                            </button>
                          ) : (
                            <>
                              <button className="btn btn-quiet btn-sm" onClick={() => setModal({ salon, kind: "extend" })}>
                                Extend
                              </button>
                              <button className="btn btn-quiet btn-sm" onClick={() => setModal({ salon, kind: "change" })}>
                                Change
                              </button>
                              {salon.status === "paused" ? (
                                <button className="btn btn-quiet btn-sm" onClick={() => run(salon, "resume")}>
                                  Resume
                                </button>
                              ) : salon.status === "active" || salon.status === "trial" ? (
                                <button className="btn btn-quiet btn-sm" onClick={() => run(salon, "pause")}>
                                  Pause
                                </button>
                              ) : null}
                              <button className="btn btn-ghost btn-sm text-rose" onClick={() => run(salon, "cancel")}>
                                Cancel
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {modal ? <SubscriptionModal salon={modal.salon} kind={modal.kind} onClose={() => setModal(null)} onDone={replace} /> : null}
    </>
  );
}
