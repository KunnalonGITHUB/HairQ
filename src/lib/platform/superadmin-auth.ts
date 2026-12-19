import "server-only";
import { cookies } from "next/headers";
import { Timestamp } from "firebase-admin/firestore";
import type { DecodedIdToken } from "firebase-admin/auth";
import { getFirebaseAdminAuth, getFirebaseFirestore } from "../firebase/admin";
import { FirebaseAccessError, verifyFirebaseIdToken } from "../firebase/auth";
import { assertDocumentId } from "../firebase/repositories/paths";
import { claimedUid, requireRecentSignIn } from "../auth";
import { PLATFORM_ADMINS, PLATFORM_META, platformLaunchedAt, rememberLaunch } from "./access";

/**
 * Superadmin sessions are separate from salon-owner sessions: a different
 * cookie, a shorter lifetime, and authorization only through an active
 * document in platformAdmins/{uid}. Salon owner accounts can never pass.
 */
export const SUPERADMIN_COOKIE = "hq_superadmin_session";
const SESSION_MS = 8 * 60 * 60 * 1000;

export type SuperadminUser = { uid: string; email: string; name: string };

async function readAdminRecord(uid: string) {
  assertDocumentId(uid);
  return getFirebaseFirestore().doc(`${PLATFORM_ADMINS}/${uid}`).get();
}
async function authorizedSuperadmin(uid: string, email: string | undefined, record?: ReturnType<typeof readAdminRecord>): Promise<SuperadminUser> {
  const snapshot = await (record ?? readAdminRecord(uid));
  const data = snapshot.exists ? snapshot.data() : null;
  const storedEmail = typeof data?.email === "string" ? data.email.trim().toLowerCase() : "";
  if (!data || data.uid !== uid || data.active !== true || !storedEmail || storedEmail !== (email ?? "").toLowerCase()) {
    throw new FirebaseAccessError("This account is not authorized for the HairQ superadmin panel.", 403);
  }
  return { uid, email: storedEmail, name: typeof data.name === "string" && data.name.trim() ? data.name.trim() : storedEmail };
}

/** Records the launch date once, so only salons created from now on get the automatic trial. */
export async function ensurePlatformLaunched(): Promise<void> {
  if (await platformLaunchedAt()) return;
  const db = getFirebaseFirestore();
  const ref = db.doc(PLATFORM_META);
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (snapshot.exists && snapshot.data()?.launchedAt) return;
    transaction.set(ref, { launchedAt: Timestamp.now() });
  });
  const stored = (await ref.get()).data()?.launchedAt;
  if (stored instanceof Timestamp) rememberLaunch(stored.toDate());
}

export async function createSuperadminSession(idToken: string): Promise<SuperadminUser> {
  const token = await verifyFirebaseIdToken(idToken);
  requireRecentSignIn(token);
  const account = await getFirebaseAdminAuth().getUser(token.uid).catch(() => null);
  if (!account || account.disabled) throw new FirebaseAccessError("This account is not authorized for the HairQ superadmin panel.", 403);
  const user = await authorizedSuperadmin(token.uid, account.email);
  const value = await getFirebaseAdminAuth().createSessionCookie(idToken, { expiresIn: SESSION_MS });
  (await cookies()).set(SUPERADMIN_COOKIE, value, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: SESSION_MS / 1000,
  });
  await ensurePlatformLaunched();
  return user;
}

function invalidCredential(error: unknown): boolean {
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  return code.startsWith("auth/");
}

async function verifiedToken(): Promise<DecodedIdToken | null> {
  const value = (await cookies()).get(SUPERADMIN_COOKIE)?.value;
  if (!value) return null;
  try {
    return await getFirebaseAdminAuth().verifySessionCookie(value, true);
  } catch (error) {
    if (invalidCredential(error)) return null;
    throw error;
  }
}

/** The signed-in superadmin, re-checked against the allowlist on every request. */
export async function getSuperadmin(): Promise<SuperadminUser | null> {
  // Read the allowlist entry while the cookie is verified; it is used only
  // once verification succeeds for that same uid.
  const value = (await cookies()).get(SUPERADMIN_COOKIE)?.value;
  const claimed = value ? claimedUid(value) : null;
  const early = claimed ? readAdminRecord(claimed) : null;
  early?.catch(() => {});
  const token = await verifiedToken();
  if (!token) return null;
  try {
    return await authorizedSuperadmin(token.uid, token.email, early && token.uid === claimed ? early : undefined);
  } catch (error) {
    if (error instanceof FirebaseAccessError) return null;
    throw error;
  }
}

export async function destroySuperadminSession(): Promise<void> {
  const jar = await cookies();
  try {
    const token = await verifiedToken();
    if (token) await getFirebaseAdminAuth().revokeRefreshTokens(token.uid);
  } finally {
    jar.delete(SUPERADMIN_COOKIE);
  }
}
