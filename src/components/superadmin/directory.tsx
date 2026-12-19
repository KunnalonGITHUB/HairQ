"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { IconSearch } from "@/components/icons";
import { cx, Labeled, Modal, Spinner, toast } from "@/components/ui";
import {
  ErrorNote,
  PageTitle,
  PlanFields,
  STATUS_FILTERS,
  StatusBadge,
  SubscriptionModal,
  adminApi,
  formatDate,
  matchesSearch,
  planLabel,
  quickAction,
  remainingLabel,
  useAdminData,
  type AdminSalon,
  type PlanFormValue,
  type SalonDetail,
} from "./shared";
import { FEATURES } from "@/lib/platform/features";

type Filter = (typeof STATUS_FILTERS)[number]["value"];

export function useSalonList() {
  const result = useAdminData<{ salons: AdminSalon[] }>("/api/superadmin/salons");
  const replace = (detail: SalonDetail) =>
    result.setData((prev) => (prev ? { salons: prev.salons.map((row) => (row.id === detail.salon.id ? detail.salon : row)) } : prev));
  return { ...result, replace };
}

export function SearchAndFilter({
  query,
  setQuery,
  filter,
  setFilter,
  rows,
}: {
  query: string;
  setQuery: (q: string) => void;
  filter: Filter;
  setFilter: (f: Filter) => void;
  rows: AdminSalon[];
}) {
  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of rows) map.set(row.status, (map.get(row.status) ?? 0) + 1);
    return map;
  }, [rows]);
  return (
    <div className="mb-4 space-y-3">
      <label className="relative block">
        <IconSearch width={15} height={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
        <input
          className="field pl-9"
          placeholder="Search salon, owner name, email or phone"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <div className="flex flex-wrap gap-1.5">
        {STATUS_FILTERS.map((option) => {
          const count = option.value === "all" ? rows.filter((r) => r.status !== "removed").length : (counts.get(option.value) ?? 0);
          return (
            <button
              key={option.value}
              onClick={() => setFilter(option.value)}
              className={cx(
                "rounded-full border px-3 py-1 text-[12.5px] font-medium transition-colors",
                filter === option.value ? "border-ink bg-ink text-white" : "border-line bg-surface text-ink-2 hover:border-line-2",
              )}
            >
              {option.label} <span className="num opacity-60">{count}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function applyFilter(rows: AdminSalon[], query: string, filter: Filter) {
  return rows.filter((row) => (filter === "all" ? row.status !== "removed" : row.status === filter) && matchesSearch(row, query));
}

export function SalonDirectory() {
  const params = useSearchParams();
  const router = useRouter();
  const { data, error, loading, reload, replace } = useSalonList();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [modal, setModal] = useState<{ salon: AdminSalon; kind: "assign" | "change" | "extend" } | null>(null);
  const adding = params.get("add") === "1";
  const rows = applyFilter(data?.salons ?? [], query, filter);

  const quick = async (salon: AdminSalon, action: "pause" | "resume") => {
    const detail = await quickAction(salon.id, action);
    if (detail) replace(detail);
  };

  return (
    <>
      <PageTitle
        title="Salon directory"
        subtitle="Every registered salon, its owner, subscription and features."
        actions={
          <button className="btn btn-primary" onClick={() => router.push("/superadmin/salons?add=1")}>
            Add salon owner
          </button>
        }
      />
      <SearchAndFilter query={query} setQuery={setQuery} filter={filter} setFilter={setFilter} rows={data?.salons ?? []} />
      <ErrorNote message={error} />

      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full min-w-[860px] text-left text-[13px]">
          <thead className="border-b border-line text-[11px] uppercase tracking-[0.08em] text-muted">
            <tr>
              <th className="px-4 py-2.5 font-semibold">Salon</th>
              <th className="px-4 py-2.5 font-semibold">Owner</th>
              <th className="px-4 py-2.5 font-semibold">Status</th>
              <th className="px-4 py-2.5 font-semibold">Plan</th>
              <th className="px-4 py-2.5 font-semibold">Expires</th>
              <th className="px-4 py-2.5 font-semibold">Features</th>
              <th className="px-4 py-2.5 text-right font-semibold">Quick actions</th>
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
              rows.map((salon) => (
                <tr key={salon.id} className="align-top">
                  <td className="px-4 py-3">
                    <Link href={`/superadmin/salons/${salon.id}`} className="font-medium hover:text-clay">
                      {salon.name}
                    </Link>
                    <p className="text-[12px] text-muted">/s/{salon.slug} · {salon.phone ?? "no phone"}</p>
                  </td>
                  <td className="px-4 py-3">
                    <p>{salon.owner?.name ?? "—"}</p>
                    <p className="text-[12px] text-muted">{salon.owner?.email ?? salon.email ?? ""}</p>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={salon.status} />
                  </td>
                  <td className="px-4 py-3">{planLabel(salon)}</td>
                  <td className="px-4 py-3">
                    <p>{formatDate(salon.expiresAt)}</p>
                    <p className="num text-[12px] text-muted">{remainingLabel(salon)}</p>
                  </td>
                  <td className="px-4 py-3">
                    <p className="num">
                      {salon.enabledFeatures.length}/{FEATURES.length} on
                    </p>
                    {salon.disabledFeatures.length ? (
                      <p className="text-[12px] text-muted">Off: {salon.disabledFeatures.map((key) => FEATURES.find((f) => f.key === key)?.label).join(", ")}</p>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {salon.status === "removed" ? null : !salon.plan || salon.status === "cancelled" ? (
                        <button className="btn btn-quiet btn-sm" onClick={() => setModal({ salon, kind: "assign" })}>
                          Assign
                        </button>
                      ) : (
                        <>
                          <button className="btn btn-quiet btn-sm" onClick={() => setModal({ salon, kind: "extend" })}>
                            Extend
                          </button>
                          {salon.status === "paused" ? (
                            <button className="btn btn-quiet btn-sm" onClick={() => quick(salon, "resume")}>
                              Resume
                            </button>
                          ) : salon.status === "active" || salon.status === "trial" ? (
                            <button className="btn btn-quiet btn-sm" onClick={() => quick(salon, "pause")}>
                              Pause
                            </button>
                          ) : null}
                        </>
                      )}
                      <Link href={`/superadmin/salons/${salon.id}`} className="btn btn-ghost btn-sm">
                        Manage
                      </Link>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {modal ? (
        <SubscriptionModal salon={modal.salon} kind={modal.kind} onClose={() => setModal(null)} onDone={replace} />
      ) : null}
      <AddOwnerModal
        open={adding}
        onClose={() => router.push("/superadmin/salons")}
        onCreated={(id) => {
          reload();
          router.push(`/superadmin/salons/${id}`);
        }}
      />
    </>
  );
}

function AddOwnerModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (salonId: number) => void }) {
  const [form, setForm] = useState({ salonName: "", ownerName: "", email: "", phone: "", city: "", password: "" });
  const [plan, setPlan] = useState<PlanFormValue & { none: boolean }>({ plan: "trial", months: 1, amount: "", none: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await adminApi<{ salonId: number }>("/api/superadmin/salons", "POST", {
        ...form,
        plan: plan.none ? "none" : plan.plan,
        months: plan.months,
        amount: Number(plan.amount || 0),
      });
      toast("Salon owner created. Share the email and temporary password with them.");
      setForm({ salonName: "", ownerName: "", email: "", phone: "", city: "", password: "" });
      onCreated(result.salonId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the salon owner.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add salon owner"
      description="Creates the owner's sign-in and a ready-to-use salon workspace with starter services, staff and hours."
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose} type="button">
            Cancel
          </button>
          <button className="btn btn-primary" form="add-owner" disabled={busy}>
            {busy ? <Spinner /> : null}
            Create salon owner
          </button>
        </>
      }
    >
      <form id="add-owner" onSubmit={submit} className="space-y-3">
        <Labeled label="Salon name">
          <input className="field" required value={form.salonName} onChange={set("salonName")} />
        </Labeled>
        <Labeled label="Owner name">
          <input className="field" required value={form.ownerName} onChange={set("ownerName")} />
        </Labeled>
        <div className="grid grid-cols-2 gap-3">
          <Labeled label="Email">
            <input className="field" type="email" required value={form.email} onChange={set("email")} autoComplete="off" />
          </Labeled>
          <Labeled label="Phone">
            <input className="field" inputMode="tel" value={form.phone} onChange={set("phone")} />
          </Labeled>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Labeled label="City">
            <input className="field" value={form.city} onChange={set("city")} />
          </Labeled>
          <Labeled label="Temporary password" hint="At least 8 characters.">
            <input className="field" type="text" required minLength={8} value={form.password} onChange={set("password")} autoComplete="new-password" />
          </Labeled>
        </div>
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={!plan.none} onChange={(e) => setPlan({ ...plan, none: !e.target.checked })} />
          Assign a subscription now
        </label>
        {!plan.none ? <PlanFields value={plan} onChange={(next) => setPlan({ ...plan, ...next })} /> : <p className="text-[12.5px] text-muted">Without a plan, the salon gets the automatic 7-day signup trial.</p>}
        <ErrorNote message={error} />
      </form>
    </Modal>
  );
}
