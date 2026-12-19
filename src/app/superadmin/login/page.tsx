import { redirect } from "next/navigation";
import { SuperadminLogin } from "@/components/superadmin/login";
import { getSuperadmin } from "@/lib/platform/superadmin-auth";

export const metadata = { title: "Superadmin sign in · HairQ", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function Page() {
  if (await getSuperadmin().catch(() => null)) redirect("/superadmin");
  return <SuperadminLogin />;
}
