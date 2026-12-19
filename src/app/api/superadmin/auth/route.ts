import { fail, guarded, ok, str } from "@/lib/api-helpers";
import { assertAuthMutation } from "@/lib/auth-csrf";
import { createSuperadminSession, destroySuperadminSession } from "@/lib/platform/superadmin-auth";

/** Superadmin sign-in and sign-out. CSRF tokens come from GET /api/auth. */
export async function POST(request: Request) {
  return guarded(async () => {
    await assertAuthMutation(request);
    const raw = await request.json().catch(() => null);
    const body = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
    const action = str(body.action);
    if (action === "logout") {
      await destroySuperadminSession();
      return ok({ ok: true });
    }
    if (action !== "login") return fail("Unknown action.");
    const admin = await createSuperadminSession(str(body.idToken));
    return ok({ ok: true, name: admin.name });
  }, false);
}
