import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { SuperadminShell } from "@/components/superadmin/shell";
import { getSuperadmin } from "@/lib/platform/superadmin-auth";

export const metadata = { title: "HairQ Superadmin", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** Only active entries in platformAdmins/{uid} get past this point. */
export default async function SuperadminLayout({ children }: { children: ReactNode }) {
  const admin = await getSuperadmin();
  if (!admin) redirect("/superadmin/login");
  return <SuperadminShell admin={{ name: admin.name, email: admin.email }}>{children}</SuperadminShell>;
}
