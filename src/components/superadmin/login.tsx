"use client";

import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { inMemoryPersistence, setPersistence, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { IconScissors } from "@/components/icons";
import { Labeled, Spinner } from "@/components/ui";
import { authRequestHeaders } from "@/lib/auth-client";
import { getFirebaseClientAuth } from "@/lib/firebase/client";

const subscribe = () => () => {};

function message(error: unknown): string {
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  if (["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found"].includes(code)) return "That email and password don't match a superadmin account.";
  if (code === "auth/too-many-requests") return "Too many attempts. Please try again later.";
  if (code === "auth/network-request-failed") return "Could not connect. Check your connection and try again.";
  if (code.startsWith("auth/")) return "Could not sign in. Please try again.";
  return error instanceof Error ? error.message : "Could not sign in. Please try again.";
}

export function SuperadminLogin() {
  const router = useRouter();
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const input = e.currentTarget.elements.namedItem("password") as HTMLInputElement;
    const password = input.value;
    input.value = "";
    setBusy(true);
    setError(null);
    const auth = getFirebaseClientAuth();
    try {
      await setPersistence(auth, inMemoryPersistence);
      const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
      const response = await fetch("/api/superadmin/auth", {
        method: "POST",
        credentials: "same-origin",
        headers: await authRequestHeaders(),
        body: JSON.stringify({ action: "login", idToken: await credential.user.getIdToken() }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Could not sign in.");
      router.push("/superadmin");
      router.refresh();
    } catch (err) {
      setError(message(err));
      setBusy(false);
    } finally {
      // The HttpOnly superadmin cookie is the only persistent signed-in state.
      await signOut(auth).catch(() => undefined);
    }
  };

  return (
    <main className="grid min-h-dvh place-items-center bg-ink px-5 py-10">
      <div className="w-full max-w-sm rounded-2xl bg-surface p-7 shadow-xl">
        <div className="flex items-center gap-2.5">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-clay text-white">
            <IconScissors width={16} height={16} />
          </span>
          <span>
            <span className="block text-[15px] font-semibold leading-none tracking-[-0.02em]">HairQ</span>
            <span className="block text-[10.5px] uppercase tracking-[0.12em] text-faint">Superadmin</span>
          </span>
        </div>
        <h1 className="mt-6 text-[22px] font-semibold tracking-[-0.03em]">Superadmin sign in</h1>
        <p className="mt-1 text-[13px] text-muted">Restricted to authorized HairQ administrators.</p>
        <form onSubmit={submit} className="mt-5 space-y-3">
          <Labeled label="Email">
            <input className="field" type="email" required autoComplete="username" disabled={!hydrated} value={email} onChange={(e) => setEmail(e.target.value)} />
          </Labeled>
          <Labeled label="Password">
            <input className="field" type="password" name="password" required autoComplete="current-password" disabled={!hydrated} />
          </Labeled>
          {error ? <p className="rounded-lg border border-[#f0d7d5] bg-rose-soft px-3.5 py-2.5 text-[13px] text-rose">{error}</p> : null}
          <button className="btn btn-primary btn-lg w-full" disabled={busy || !hydrated}>
            {busy ? <Spinner /> : null}
            Sign in
          </button>
        </form>
      </div>
    </main>
  );
}
