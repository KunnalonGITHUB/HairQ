import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { OwnerShell } from "@/components/owner/shell";
import { FeatureGate, PlanLocked, PlanNotice } from "@/components/platform/owner-access";
import { pageSalonAccess as getSalonAccess, pageSessionUser as getSessionUser } from "@/lib/page-data";
import { ownerStatusMessage } from "@/lib/platform/access";
import { disabledOwnerPages } from "@/lib/platform/features";
import { STATUS_LABELS } from "@/lib/platform/subscription";

export const metadata = { title: "HairQ Owner Console" };

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  // Superadmin Panel: subscription status and per-salon feature switches.
  const access = await getSalonAccess(user.salonId);
  if (!access.allowed) {
    return (
      <PlanLocked
        title={`Subscription ${STATUS_LABELS[access.status].toLowerCase()}`}
        message={ownerStatusMessage(access.status)}
        salonName={user.salonName}
      />
    );
  }
  return (
    <OwnerShell
      user={{
        name: user.name,
        email: user.email,
        salonName: user.salonName,
        salonSlug: user.salonSlug,
      }}
      hiddenHrefs={disabledOwnerPages(access.disabledFeatures)}
    >
      <PlanNotice status={access.status} remainingDays={access.remainingDays} />
      <FeatureGate disabled={access.disabledFeatures}>{children}</FeatureGate>
    </OwnerShell>
  );
}
