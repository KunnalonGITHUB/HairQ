import { adminSalonDetail, applyAdminAction } from "@/lib/platform/admin-data";
import { fail, ok, readBody, withSuperadmin } from "@/lib/platform/superadmin-route";

type Ctx = { params: Promise<{ id: string }> };

async function salonId(ctx: Ctx): Promise<number | null> {
  const { id } = await ctx.params;
  const value = Number(id);
  return /^\d+$/.test(id) && Number.isSafeInteger(value) && value > 0 ? value : null;
}

export async function GET(request: Request, ctx: Ctx) {
  return withSuperadmin(async () => {
    const id = await salonId(ctx);
    if (!id) return fail("Salon not found.", 404);
    const detail = await adminSalonDetail(id);
    return detail ? ok(detail) : fail("Salon not found.", 404);
  }, request);
}

/** Subscription, feature and account actions for one salon. */
export async function PATCH(request: Request, ctx: Ctx) {
  return withSuperadmin(async (admin) => {
    const id = await salonId(ctx);
    if (!id) return fail("Salon not found.", 404);
    return ok(await applyAdminAction(id, await readBody(request), admin));
  }, request);
}
