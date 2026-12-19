"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { IconLogout, IconScissors } from "@/components/icons";
import { Spinner } from "@/components/ui";
import { logoutHairQ } from "@/lib/auth-client";
import { disabledFeatureForPath, type FeatureKey } from "@/lib/platform/features";

/** Replaces an owner page whose feature is switched off for this salon. */
export function FeatureGate({ disabled, children }: { disabled: FeatureKey[]; children: ReactNode }) {
  const pathname = usePathname();
  const feature = disabledFeatureForPath(pathname, disabled);
  if (!feature) return <>{children}</>;
  return (
    <div className="mx-auto max-w-lg py-16 text-center">
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-faint">Not in your plan</p>
      <h1 className="mt-2 text-[22px] font-semibold tracking-[-0.03em]">{feature.label} is turned off</h1>
      <p className="mt-2 text-[13.5px] text-muted">
        This feature isn&apos;t enabled for your salon. Contact HairQ if you&apos;d like it turned on.
      </p>
    </div>
  );
}

/** A slim notice while a trial or plan is close to ending. */
export function PlanNotice({ status, remainingDays }: { status: string; remainingDays: number | null }) {
  if (remainingDays === null || remainingDays > 7 || (status !== "trial" && status !== "active")) return null;
  const what = status === "trial" ? "Your free trial" : "Your HairQ subscription";
  const when = remainingDays <= 0 ? "ends today" : remainingDays === 1 ? "ends tomorrow" : `ends in ${remainingDays} days`;
  return (
    <div className="mb-4 rounded-lg border border-[#ecdcb8] bg-amber-soft px-3.5 py-2.5 text-[13px] text-amber">
      {what} {when}. Contact HairQ to keep your salon running without interruption.
    </div>
  );
}

/** Shown instead of the owner console when the salon's plan doesn't allow access. */
export function PlanLocked({ title, message, salonName }: { title: string; message: string; salonName: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const logout = async () => {
    setBusy(true);
    try {
      await logoutHairQ();
    } finally {
      router.push("/login");
      router.refresh();
    }
  };
  return (
    <main className="grid min-h-dvh place-items-center px-5">
      <div className="w-full max-w-md text-center">
        <span className="mx-auto grid h-10 w-10 place-items-center rounded-xl bg-ink text-white">
          <IconScissors width={18} height={18} />
        </span>
        <p className="mt-5 text-[12px] font-medium text-muted">{salonName}</p>
        <h1 className="mt-1 text-[24px] font-semibold tracking-[-0.03em]">{title}</h1>
        <p className="mt-2 text-[13.5px] leading-relaxed text-muted">{message}</p>
        <button className="btn btn-quiet mt-6" onClick={logout} disabled={busy}>
          {busy ? <Spinner /> : <IconLogout width={15} height={15} />}
          Sign out
        </button>
      </div>
    </main>
  );
}
