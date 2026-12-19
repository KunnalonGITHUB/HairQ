import { adminSummary } from "@/lib/platform/admin-data";
import { ok, withSuperadmin } from "@/lib/platform/superadmin-route";

export async function GET(request: Request) {
  return withSuperadmin(async () => ok(await adminSummary()), request);
}
