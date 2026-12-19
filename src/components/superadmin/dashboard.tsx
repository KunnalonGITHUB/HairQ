"use client";

import Link from "next/link";
import { Panel, StatTile } from "@/components/owner/shell";
import { ErrorNote, PageTitle, StatusBadge, formatDate, formatMoney, planLabel, remainingLabel, useAdminData, type AdminSalon } from "./shared";

type Summary = {
  totals: Record<"salons" | "active" | "trial" | "expired" | "paused" | "cancelled" | "deactivated" | "legacy" | "removed", number>;
  revenue: { total: number; thisMonth: number; payments: number };
  recent: AdminSalon[];
  expiringSoon: AdminSalon[];
};

export function SuperadminDashboard() {
  const { data, error, loading } = useAdminData<Summary>("/api/superadmin/summary");
  const t = data?.totals;
  return (
    <>
      <PageTitle
        title="Dashboard"
        subtitle="Salons, subscriptions and revenue across HairQ."
        actions={
          <Link href="/superadmin/salons?add=1" className="btn btn-primary">
            Add salon owner
          </Link>
        }
      />
      <ErrorNote message={error} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatTile label="Total salons" value={loading ? "…" : (t?.salons ?? 0)} sub={t && t.legacy ? `${t.legacy} without a plan` : undefined} />
        <StatTile label="Active" value={loading ? "…" : (t?.active ?? 0)} accent="pine" sub="Paid subscriptions" />
        <StatTile label="Free trials" value={loading ? "…" : (t?.trial ?? 0)} accent="clay" />
        <StatTile label="Expired" value={loading ? "…" : (t?.expired ?? 0)} sub={t && t.cancelled ? `${t.cancelled} cancelled` : undefined} />
        <StatTile label="Paused" value={loading ? "…" : (t?.paused ?? 0)} accent="amber" />
        <StatTile
          label="Total revenue"
          value={loading ? "…" : formatMoney(data?.revenue.total ?? 0)}
          sub={data ? `${formatMoney(data.revenue.thisMonth)} this month` : undefined}
        />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Panel title="Expiring within 7 days" flush>
          <SalonList rows={data?.expiringSoon ?? []} empty={loading ? "Loading…" : "Nothing expiring this week."} showExpiry />
        </Panel>
        <Panel title="Recently registered" action={<Link href="/superadmin/salons" className="text-[12.5px] text-muted hover:text-ink">View all</Link>} flush>
          <SalonList rows={data?.recent ?? []} empty={loading ? "Loading…" : "No salons yet."} />
        </Panel>
      </div>
    </>
  );
}

function SalonList({ rows, empty, showExpiry }: { rows: AdminSalon[]; empty: string; showExpiry?: boolean }) {
  if (!rows.length) return <p className="px-4 py-6 text-[13px] text-muted">{empty}</p>;
  return (
    <ul className="divide-y divide-line">
      {rows.map((salon) => (
        <li key={salon.id}>
          <Link href={`/superadmin/salons/${salon.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-black/[0.02]">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13.5px] font-medium">{salon.name}</p>
              <p className="truncate text-[12px] text-muted">
                {salon.owner?.name ?? "No owner"} · {showExpiry ? `${planLabel(salon)} · ends ${formatDate(salon.expiresAt)}` : `joined ${formatDate(salon.createdAt)}`}
              </p>
            </div>
            <div className="text-right">
              <StatusBadge status={salon.status} />
              {showExpiry ? <p className="num mt-1 text-[11.5px] text-muted">{remainingLabel(salon)} left</p> : null}
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
