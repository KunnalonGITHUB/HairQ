import { createSalonOwner, listAdminSalons } from "@/lib/platform/admin-data";
import { ok, readBody, withSuperadmin } from "@/lib/platform/superadmin-route";

export async function GET(request: Request) {
  return withSuperadmin(async () => ok({ salons: await listAdminSalons() }), request);
}

/** Adds a new salon owner with their salon workspace and optional plan. */
export async function POST(request: Request) {
  return withSuperadmin(async (admin) => ok(await createSalonOwner(await readBody(request), admin), 201), request);
}
