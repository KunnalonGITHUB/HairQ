import { DashboardView } from "@/components/owner/dashboard-view";
import { pageSessionUser as getSessionUser } from "@/lib/page-data";

export default async function Page() {
  const user = await getSessionUser();
  return <DashboardView ownerName={user?.name ?? "there"} />;
}
