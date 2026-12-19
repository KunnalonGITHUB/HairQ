"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { tabBarVisible } from "@/components/customer/app-shell";
import { IconBell, IconChevronLeft, IconX } from "@/components/icons";
import { cx } from "@/components/ui";
import { readProfile } from "@/lib/local-identity";
import { ensureServiceWorker, healPushSubscription } from "@/lib/push-client";
import { isStandaloneDisplay, promptInstall, useInstallState } from "@/lib/pwa-install";

export function SalonMark({
  name,
  logoUrl,
  size = 40,
  className,
}: {
  name: string;
  logoUrl?: string | null;
  size?: number;
  className?: string;
}) {
  const label = name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
  const radius = Math.round(size * 0.28);
  if (logoUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={logoUrl}
        alt={name}
        style={{ width: size, height: size, borderRadius: radius }}
        className={cx("shrink-0 border border-line bg-surface object-cover", className)}
      />
    );
  }
  return (
    <span
      role="img"
      aria-label={name}
      style={{ width: size, height: size, borderRadius: radius, fontSize: size * 0.38 }}
      className={cx(
        "grid shrink-0 place-items-center bg-[var(--brand)] font-semibold tracking-tight text-[var(--brand-fg)]",
        className,
      )}
    >
      {label || "S"}
    </span>
  );
}

export function SalonTopBar({
  slug,
  name,
  logoUrl,
  openLabel,
  open,
  back,
  title,
  revealAfterId,
}: {
  slug: string;
  name: string;
  logoUrl?: string | null;
  openLabel?: string;
  open?: boolean;
  back?: { href: string; label: string };
  /** Screen title shown in the bar on inner screens. */
  title?: string;
  /** Home: keep the bar quiet until the element with this id scrolls away. */
  revealAfterId?: string;
}) {
  const [unread, setUnread] = useState(0);
  const [revealed, setRevealed] = useState(!revealAfterId);

  useEffect(() => {
    const profile = readProfile(slug);
    if (!profile.customerId) return;
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch(`/api/public/${slug}/notify?customerId=${profile.customerId}`, {
          cache: "no-store",
        });
        const json = (await res.json()) as { unread?: number };
        if (alive) setUnread(json.unread ?? 0);
      } catch {
        /* silent */
      }
    };
    load();
    // The badge only matters on screen; refresh as soon as the page is shown again.
    const id = setInterval(() => document.visibilityState !== "hidden" && load(), 20000);
    const onVisible = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [slug]);

  useEffect(() => {
    if (!revealAfterId) return;
    const target = document.getElementById(revealAfterId);
    if (!target || typeof IntersectionObserver === "undefined") {
      setRevealed(true);
      return;
    }
    const io = new IntersectionObserver(([e]) => setRevealed(!e.isIntersecting), {
      rootMargin: "-56px 0px 0px 0px",
    });
    io.observe(target);
    return () => io.disconnect();
  }, [revealAfterId]);

  return (
    <header
      className={cx(
        "pt-safe sticky top-0 z-40 transition-[background-color,border-color] duration-200",
        revealed ? "border-b border-line bg-paper/88 backdrop-blur-xl" : "border-b border-transparent bg-paper",
      )}
    >
      <div className="mx-auto flex h-14 max-w-xl items-center gap-2 px-2 sm:px-4">
        {back ? (
          <Link
            href={back.href}
            aria-label={back.label === "Back" ? "Back" : `Back to ${back.label.toLowerCase()}`}
            className="tap grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink hover:bg-black/5"
          >
            <IconChevronLeft width={22} height={22} strokeWidth={2} />
          </Link>
        ) : (
          <span className="w-2 shrink-0" />
        )}

        {title ? (
          <h1 className="min-w-0 flex-1 truncate text-[16px] font-semibold tracking-[-0.01em]">{title}</h1>
        ) : (
          <Link
            href={`/s/${slug}`}
            className={cx(
              "flex min-w-0 flex-1 items-center gap-2.5 transition-opacity duration-200",
              revealed ? "opacity-100" : "pointer-events-none opacity-0",
            )}
            aria-hidden={!revealed}
            tabIndex={revealed ? undefined : -1}
          >
            <SalonMark name={name} logoUrl={logoUrl} size={32} />
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-semibold leading-tight tracking-[-0.01em]">{name}</span>
              {openLabel ? (
                <span className="flex items-center gap-1.5 text-[12px] leading-tight text-muted">
                  <span className={cx("inline-block h-1.5 w-1.5 rounded-full", open ? "bg-pine" : "bg-faint")} />
                  <span className="truncate">{openLabel}</span>
                </span>
              ) : null}
            </span>
          </Link>
        )}

        <Link
          href={`/s/${slug}/me#updates`}
          className="tap relative ml-auto grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-black/5"
          aria-label={unread > 0 ? `Updates, ${unread} unread` : "Updates"}
        >
          <IconBell width={21} height={21} />
          {unread > 0 ? (
            <span
              className="num absolute right-1.5 top-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[var(--brand)] px-1 text-[10.5px] font-bold text-[var(--brand-fg)] ring-2 ring-paper"
              aria-hidden="true"
            >
              {unread > 9 ? "9+" : unread}
            </span>
          ) : null}
        </Link>
      </div>
    </header>
  );
}

/** `name` and `logoUrl` come from the server-rendered layout, so no extra request is needed. */
export function PwaBoot({ slug, name, logoUrl }: { slug: string; name: string; logoUrl: string | null }) {
  const { canPrompt, installed, iosManual } = useInstallState();
  const pathname = usePathname();
  const [show, setShow] = useState(false);

  // Service worker + push self-healing. Runs once per salon page load.
  useEffect(() => {
    let cancelled = false;

    (async () => {
      await ensureServiceWorker();
      if (cancelled) return;

      const profile = readProfile(slug);
      if (!profile.customerId) return;

      // Permission may have been granted long before push transport existed.
      // Verify a real subscription and quietly create one if it is missing.
      await healPushSubscription(slug, profile.customerId);

      if (isStandaloneDisplay()) {
        fetch(`/api/public/${slug}/notify`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "pwa_installed", customerId: profile.customerId }),
        }).catch(() => undefined);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [slug]);

  // Record the install once it actually happens.
  useEffect(() => {
    if (!installed) return;
    setShow(false);
    const profile = readProfile(slug);
    if (!profile.customerId) return;
    fetch(`/api/public/${slug}/notify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "pwa_installed", customerId: profile.customerId }),
    }).catch(() => undefined);
  }, [installed, slug]);

  // Subtle, delayed nudge — never an automatic prompt.
  useEffect(() => {
    if (installed) return;
    if (sessionStorage.getItem(`hairq:install:${slug}`)) return;
    const timer = setTimeout(() => setShow(true), 9000);
    return () => clearTimeout(timer);
  }, [installed, slug]);

  const dismiss = () => {
    sessionStorage.setItem(`hairq:install:${slug}`, "1");
    setShow(false);
  };

  // Never interrupt the join or booking flow; wait for a screen with the tab bar.
  if (!show || !name || installed || !tabBarVisible(pathname, slug)) return null;

  return (
    <div
      className="fixed inset-x-0 z-50 px-3"
      style={{ bottom: "calc(var(--tabbar-h) + env(safe-area-inset-bottom) + 10px)" }}
    >
      <div
        role="dialog"
        aria-label={`Add ${name} to your home screen`}
        className="sheet-in mx-auto flex max-w-xl items-start gap-3 rounded-[20px] border border-line bg-surface p-4 shadow-[var(--shadow-float)]"
      >
        <SalonMark name={name} logoUrl={logoUrl} size={44} />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold leading-snug">Get the {name} app</p>
          <p className="mt-0.5 text-[13px] leading-snug text-muted">
            One tap to the live queue, turn alerts and offers. No app store needed.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {canPrompt ? (
              <button
                className="btn btn-brand btn-sm"
                onClick={async () => {
                  await promptInstall();
                  dismiss();
                }}
              >
                Add to home screen
              </button>
            ) : (
              <span className="text-[13px] leading-snug text-ink-2">
                {iosManual ? (
                  <>
                    Tap <span className="font-semibold">Share</span>, then{" "}
                    <span className="font-semibold">Add to Home Screen</span>
                  </>
                ) : (
                  <>
                    Open your browser menu, then <span className="font-semibold">Add to Home screen</span>
                  </>
                )}
              </span>
            )}
            <button className="btn btn-ghost btn-sm" onClick={dismiss}>
              Not now
            </button>
          </div>
        </div>
        <button
          onClick={dismiss}
          aria-label="Dismiss"
          className="tap -mr-2 -mt-2 grid h-10 w-10 shrink-0 place-items-center rounded-full text-faint hover:bg-black/5 hover:text-ink"
        >
          <IconX width={17} height={17} />
        </button>
      </div>
    </div>
  );
}
