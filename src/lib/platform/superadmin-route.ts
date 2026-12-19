import "server-only";
import { fail, ok } from "../api-helpers";
import { assertAuthMutation } from "../auth-csrf";
import { FirebaseAccessError } from "../firebase/auth";
import { FirebaseConfigurationError } from "../firebase/admin-env";
import { AdminInputError } from "./admin-data";
import { getSuperadmin, type SuperadminUser } from "./superadmin-auth";

/**
 * Wraps every /api/superadmin route: a valid superadmin session, an active
 * platformAdmins entry and, for changes, the same-origin CSRF proof HairQ
 * already uses for owner requests.
 */
export async function withSuperadmin(fn: (admin: SuperadminUser) => Promise<Response>, request: Request): Promise<Response> {
  try {
    await assertAuthMutation(request);
    const admin = await getSuperadmin();
    if (!admin) return fail("Your superadmin session has expired. Please sign in again.", 401);
    return await fn(admin);
  } catch (error) {
    if (error instanceof AdminInputError) return fail(error.message, error.status);
    if (error instanceof FirebaseAccessError) return fail(error.message, error.status);
    if (error instanceof FirebaseConfigurationError) {
      console.error(`[hairq] superadmin route: ${error.message}`);
      return fail("The server's Firebase configuration is incomplete.", 500);
    }
    console.error("[hairq] superadmin route error", error instanceof Error ? error.name : "UnknownError");
    return fail("Something went wrong on our side. Please try again.", 500);
  }
}

export async function readBody(request: Request): Promise<Record<string, unknown>> {
  const raw = await request.json().catch(() => null);
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
}

export { ok, fail };
