"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useReducer, type ReactNode } from "react";
import { IconCalendar, IconHome, IconTicket, IconUser } from "@/components/icons";
import { cx } from "@/components/ui";
import { readProfile } from "@/lib/local-identity";
import type { TicketState } from "@/lib/public-types";

/* ------------------------------------------------------------ app context */

export type CustomerFeatures = { queue: boolean; bookings: boolean };

type AppContext = { slug: string; features: CustomerFeatures };

const Ctx = createContext<AppContext>({ slug: "", features: { queue: true, bookings: true } });

/** Feature switches come from the salon layout (server) so screens can hide what the salon has turned off. */
export function CustomerAppProvider({
  slug,
  features,
  children,
}: AppContext & { children: ReactNode }) {
  return <Ctx.Provider value={{ slug, features }}>{children}</Ctx.Provider>;
}

export function useCustomerApp() {
  return useContext(Ctx);
}

/* ------------------------------------------------- shared active-ticket poll */

type TicketStore = {
  ticket: TicketState | null;
  ready: boolean;
  timer: number | null;
  busy: boolean;
  again: boolean;
  listeners: Set<() => void>;
};

const stores = new Map<string, TicketStore>();

function storeFor(slug: string): TicketStore {
  let s = stores.get(slug);
  if (!s) {
    s = { ticket: null, ready: false, timer: null, busy: false, again: false, listeners: new Set() };
    stores.set(slug, s);
  }
  return s;
}

async function refreshTicket(slug: string) {
  const s = storeFor(slug);
  // One request at a time. A refresh asked for meanwhile (say, after joining)
  // runs once the current one finishes, so it still sees the latest ticket.
  if (s.busy) {
    s.again = true;
    return;
  }
  s.busy = true;
  try {
    do {
      s.again = false;
      await loadTicket(slug, s);
    } while (s.again);
  } finally {
    s.busy = false;
  }
}

async function loadTicket(slug: string, s: TicketStore) {
  const token = readProfile(slug).ticket;
  if (!token) {
    s.ticket = null;
  } else {
    try {
      const res = await fetch(`/api/public/${slug}/queue/${token}`, { cache: "no-store" });
      if (res.ok) {
        const json = (await res.json()) as TicketState;
        s.ticket = json.active ? json : null;
      }
    } catch {
      /* keep the last known state */
    }
  }
  s.ready = true;
  for (const fn of s.listeners) fn();
}

/**
 * The ticket this phone holds, if it is still active. One poll per salon is
 * shared by every screen that asks (home banner, tab bar).
 */
export function useActiveTicket(slug: string) {
  const [, rerender] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    const s = storeFor(slug);
    s.listeners.add(rerender);
    if (s.timer === null) {
      void refreshTicket(slug);
      // Paused while the page is hidden; refreshed as soon as it is shown again.
      s.timer = window.setInterval(() => {
        if (document.visibilityState !== "hidden") void refreshTicket(slug);
      }, 15000);
    } else {
      rerender();
    }
    const onVisible = () => {
      if (document.visibilityState === "visible") void refreshTicket(slug);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      s.listeners.delete(rerender);
      if (s.listeners.size === 0 && s.timer !== null) {
        window.clearInterval(s.timer);
        s.timer = null;
      }
    };
  }, [slug]);

  const s = stores.get(slug);
  return {
    ticket: s?.ticket ?? null,
    ready: s?.ready ?? false,
    refresh: () => refreshTicket(slug),
  };
}

/* ---------------------------------------------------------------- tab bar */

/** Join and book are focused, single-task flows with their own action bar, so the tab bar steps aside. */
export function tabBarVisible(pathname: string | null, slug: string): boolean {
  if (!pathname) return false;
  const base = `/s/${slug}`;
  return pathname !== `${base}/join` && pathname !== `${base}/book`;
}

export function AppTabBar() {
  const { slug, features } = useCustomerApp();
  const pathname = usePathname();
  const { ticket, refresh } = useActiveTicket(slug);

  // A join or leave on another screen changes the stored ticket.
  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  if (!tabBarVisible(pathname, slug)) return null;

  const base = `/s/${slug}`;
  const entry = ticket?.entry;
  const tabs = [
    {
      key: "home",
      label: "Home",
      href: base,
      icon: IconHome,
      active: pathname === base,
      show: true,
    },
    {
      key: "queue",
      label: entry ? (entry.status === "serving" ? "In chair" : `#${entry.position}`) : "Queue",
      href: entry ? `${base}/q/${entry.token}` : `${base}/join`,
      icon: IconTicket,
      active: Boolean(pathname?.startsWith(`${base}/q/`)),
      show: features.queue || Boolean(entry),
      live: Boolean(entry),
    },
    {
      key: "book",
      label: "Book",
      href: `${base}/book`,
      icon: IconCalendar,
      active: Boolean(pathname?.startsWith(`${base}/b/`)),
      show: features.bookings,
    },
    {
      key: "me",
      label: "My visits",
      href: `${base}/me`,
      icon: IconUser,
      active: pathname === `${base}/me`,
      show: true,
    },
  ].filter((t) => t.show);

  return (
    <nav
      aria-label="Main"
      className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/92 backdrop-blur-xl"
    >
      <div
        className="mx-auto grid max-w-xl px-2"
        style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))`, height: "var(--tabbar-h)" }}
      >
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <Link
              key={t.key}
              href={t.href}
              aria-current={t.active ? "page" : undefined}
              className={cx(
                "tap flex flex-col items-center justify-center gap-1 rounded-xl text-[11.5px] font-semibold",
                t.active ? "text-[var(--brand-text)]" : "text-muted hover:text-ink-2",
              )}
            >
              <span
                className={cx(
                  "relative grid h-8 w-14 place-items-center rounded-full transition-colors",
                  t.active && "bg-[var(--brand-tint-2)]",
                )}
              >
                <Icon width={21} height={21} strokeWidth={t.active ? 2 : 1.7} aria-hidden="true" />
                {t.live ? (
                  <span className="absolute right-3 top-1 flex h-2 w-2">
                    <span className="live-ring absolute inline-flex h-full w-full rounded-full bg-[var(--brand)]" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--brand)] ring-2 ring-surface" />
                  </span>
                ) : null}
              </span>
              <span className="num leading-none">{t.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
