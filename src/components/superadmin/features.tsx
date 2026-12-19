"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "@/components/ui";
import { FEATURES, type FeatureKey } from "@/lib/platform/features";
import { ErrorNote, FeatureSwitch, PageTitle, adminApi, type SalonDetail } from "./shared";
import { SearchAndFilter, applyFilter, useSalonList } from "./directory";

/** Per-salon ON/OFF switches for every HairQ feature. */
export function FeatureMatrix() {
  const { data, error, loading, replace } = useSalonList();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Parameters<typeof applyFilter>[2]>("all");
  const [busy, setBusy] = useState<string | null>(null);
  const rows = applyFilter(data?.salons ?? [], query, filter);

  const toggle = async (salonId: number, feature: FeatureKey, enabled: boolean) => {
    const key = `${salonId}:${feature}`;
    setBusy(key);
    try {
      replace(await adminApi<SalonDetail>(`/api/superadmin/salons/${salonId}`, "PATCH", { action: "toggleFeature", feature, enabled }));
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not update.", "err");
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PageTitle
        title="Feature access"
        subtitle="Features found in the HairQ codebase. Switching one off hides it in the owner console and blocks its APIs and customer pages for that salon."
      />
      <details className="mb-4 rounded-xl border border-line bg-surface px-4 py-3 text-[13px]">
        <summary className="cursor-pointer font-medium">What each feature covers</summary>
        <ul className="mt-3 space-y-2">
          {FEATURES.map((feature) => (
            <li key={feature.key}>
              <span className="font-medium">{feature.label}</span> — {feature.description}
              <span className="block text-[12px] text-muted">{feature.surfaces.join(" · ")}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[12px] text-muted">Dashboard, Services, Salon Settings and the customer app home are core and always on.</p>
      </details>
      <SearchAndFilter query={query} setQuery={setQuery} filter={filter} setFilter={setFilter} rows={data?.salons ?? []} />
      <ErrorNote message={error} />
      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full min-w-[980px] text-left text-[12.5px]">
          <thead className="border-b border-line text-[11px] text-muted">
            <tr>
              <th className="sticky left-0 bg-surface px-4 py-2.5 font-semibold uppercase tracking-[0.08em]">Salon</th>
              {FEATURES.map((feature) => (
                <th key={feature.key} className="px-2 py-2.5 text-center font-semibold" title={feature.description}>
                  {feature.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {loading ? (
              <tr>
                <td colSpan={FEATURES.length + 1} className="px-4 py-8 text-center text-muted">
                  Loading…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={FEATURES.length + 1} className="px-4 py-8 text-center text-muted">
                  No salons match.
                </td>
              </tr>
            ) : (
              rows.map((salon) => (
                <tr key={salon.id}>
                  <td className="sticky left-0 bg-surface px-4 py-2.5">
                    <Link href={`/superadmin/salons/${salon.id}`} className="font-medium hover:text-clay">
                      {salon.name}
                    </Link>
                  </td>
                  {FEATURES.map((feature) => {
                    const on = !salon.disabledFeatures.includes(feature.key);
                    return (
                      <td key={feature.key} className="px-2 py-2.5 text-center">
                        <FeatureSwitch
                          on={on}
                          label={`${feature.label} for ${salon.name}`}
                          busy={busy === `${salon.id}:${feature.key}`}
                          onToggle={() => toggle(salon.id, feature.key, !on)}
                        />
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
