// Grants HairQ superadmin access to an email address.
//
//   node --env-file=.env.local scripts/create-superadmin.mjs admin@example.com "Admin Name"
//
// Uses the same server credentials as the app (FIREBASE_PROJECT_ID,
// FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY). If the Firebase Auth account
// does not exist yet it is created, with SUPERADMIN_PASSWORD when set or a
// generated password printed once. Use --revoke to remove access.
import { randomBytes } from "node:crypto";
import { cert, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, Timestamp } from "firebase-admin/firestore";

const args = process.argv.slice(2);
const revoke = args.includes("--revoke");
const [emailArg, ...nameParts] = args.filter((arg) => arg !== "--revoke");
const email = (emailArg ?? "").trim().toLowerCase();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Usage: node --env-file=.env.local scripts/create-superadmin.mjs <email> ["Full name"] [--revoke]');
  process.exit(1);
}
const name = nameParts.join(" ").trim() || email;

const clean = (value) => (value ?? "").trim().replace(/^(['"])([\s\S]*)\1$/, "$2");
const projectId = clean(process.env.FIREBASE_PROJECT_ID);
const app = process.env.FIRESTORE_EMULATOR_HOST
  ? initializeApp({ projectId })
  : initializeApp({
      credential: cert({
        projectId,
        clientEmail: clean(process.env.FIREBASE_CLIENT_EMAIL),
        privateKey: clean(process.env.FIREBASE_PRIVATE_KEY).replace(/\\n/g, "\n"),
      }),
      projectId,
    });
const auth = getAuth(app);
const db = getFirestore(app);

let user = await auth.getUserByEmail(email).catch(() => null);

if (revoke) {
  if (!user) throw new Error("No account with that email.");
  await db.doc(`platformAdmins/${user.uid}`).set({ active: false, updatedAt: Timestamp.now() }, { merge: true });
  await auth.revokeRefreshTokens(user.uid);
  console.log(`Superadmin access revoked for ${email}.`);
  process.exit(0);
}

let generated = null;
if (!user) {
  const password = process.env.SUPERADMIN_PASSWORD || (generated = randomBytes(12).toString("base64url"));
  user = await auth.createUser({ email, password, displayName: name, emailVerified: true });
  console.log(`Created Firebase Auth account for ${email}.`);
}
const owner = await db.doc(`users/${user.uid}`).get();
if (owner.exists) {
  console.warn("Note: this account is also a salon console user. A separate email for superadmin is recommended.");
}
const now = Timestamp.now();
await db.doc(`platformAdmins/${user.uid}`).set({ uid: user.uid, email, name, active: true, createdAt: now, updatedAt: now });
// Salons created from now on get the automatic 7-day trial.
const meta = db.doc("_meta/platform");
if (!(await meta.get()).data()?.launchedAt) await meta.set({ launchedAt: now }, { merge: true });

console.log(`${email} is now a HairQ superadmin. Sign in at /superadmin/login.`);
if (generated) console.log(`Temporary password (shown once): ${generated}`);
