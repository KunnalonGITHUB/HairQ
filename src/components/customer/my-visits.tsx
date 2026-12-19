"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useCustomerApp } from "@/components/customer/app-shell";
import { SalonTopBar } from "@/components/customer/chrome";
import { Avatar, Notice, SectionHeader, SwitchRow } from "@/components/customer/kit";
import {
  IconBell,
  IconBellOff,
  IconCalendar,
  IconChevronRight,
  IconScissors,
  IconTag,
  IconUser,
} from "@/components/icons";
import { api, cx, Spinner, toast } from "@/components/ui";
import { NotificationCard } from "@/components/notification-card";
import { readProfile, writeProfile } from "@/lib/local-identity";
import { ensurePushSubscription } from "@/lib/push-client";
import { sinceLabel } from "@/lib/time";
import { formatSalonDate, formatSalonTime, relativeSalonDay } from "@/lib/salon-time";

type Lookup = {
  customer: {
    id: number;
    name: string;
    phone: string;
    totalVisits: number;
    loyaltyPoints: number;
    lastVisitAt: string | null;
  };
  visits: { id: number; completedAt: string; amount: number; serviceName: string; staffName: string | null }[];
  upcoming: { token: string; scheduledAt: string; serviceName: string; staffName: string | null }[];
  activeQueue: { token: string; status: string } | null;
  subscription: {
    queueOptIn: boolean;
    bookingOptIn: boolean;
    marketingOptIn: boolean;
  } | null;
};

type Feed = {
  notifications: { id: number; title: string; body: string; type: string; deliveredAt: string; readAt: string | null }[];
  unread: number;
};

export function MyVisits({
  slug,
  salonName,
  salonLogoUrl,
}: {
  slug: string;
  salonName: string;
  salonLogoUrl?: string | null;
}) {
  const { features } = useCustomerApp();
  const [phone, setPhone] = useState("");
  const [data, setData] = useState<Lookup | null>(null);
  const [feed, setFeed] = useState<Feed | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [booting, setBooting] = useState(true);
  const [editing, setEditing] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("default");

  const lookup = useCallback(
    async (value: string) => {
      setBusy(true);
      setError(null);
      try {
        const res = await api<Lookup>(`/api/public/${slug}/lookup`, { body: { phone: value } });
        setData(res);
        setEditing(false);
        writeProfile(slug, { phone: value, name: res.customer.name, customerId: res.customer.id });
        const f = await fetch(`/api/public/${slug}/notify?customerId=${res.customer.id}`, {
          cache: "no-store",
        });
        setFeed((await f.json()) as Feed);
        await api(`/api/public/${slug}/notify`, {
          body: { action: "mark_read", customerId: res.customer.id },
        }).catch(() => undefined);
      } catch (err) {
        setData(null);
        setError(err instanceof Error ? err.message : "We couldn't find that number.");
      } finally {
        setBusy(false);
        setBooting(false);
      }
    },
    [slug],
  );

  useEffect(() => {
    const profile = readProfile(slug);
    if (profile.phone) {
      setPhone(profile.phone);
      lookup(profile.phone);
    } else {
      setBooting(false);
    }
  }, [slug, lookup]);

  useEffect(() => {
    setPermission(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
  }, [data]);

  // Arriving from the bell: bring the updates into view once they exist.
  useEffect(() => {
    if (feed && window.location.hash === "#updates") {
      document.getElementById("updates")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [feed]);

  const updatePrefs = async (patch: Record<string, boolean>) => {
    if (!data) return;
    const next = {
      queueOptIn: data.subscription?.queueOptIn ?? true,
      bookingOptIn: data.subscription?.bookingOptIn ?? true,
      marketingOptIn: data.subscription?.marketingOptIn ?? false,
      ...patch,
    };
    setData({ ...data, subscription: { ...next } });

    // Handles permission, service worker and the actual PushSubscription,
    // then persists preferences in one place.
    const push = await ensurePushSubscription(slug, data.customer.id, next);
    if (push.ok) {
      toast("Notification preferences saved.");
    } else if (push.status === "dismissed") {
      toast("Preferences saved. Alerts stay off until you allow notifications.");
    } else {
      toast(push.message, "err");
    }
    setPermission(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
  };

  const showForm = !data || editing;
  const anyAlertOn = Boolean(
    data?.subscription && (data.subscription.queueOptIn || data.subscription.bookingOptIn || data.subscription.marketingOptIn),
  );

  return (
    <>
      <SalonTopBar
        slug={slug}
        name={salonName}
        logoUrl={salonLogoUrl}
        back={{ href: `/s/${slug}`, label: "Salon" }}
        title="My visits"
      />
      <main className="mx-auto max-w-xl px-4">
        {booting ? (
          <div className="pt-4" aria-busy="true" aria-label="Loading">
            <div className="skeleton h-40 w-full rounded-[24px]" />
            <div className="skeleton mt-6 h-5 w-32" />
            <div className="skeleton mt-3 h-36 w-full rounded-[20px]" />
          </div>
        ) : null}

        {/* ---------------------------------------------------- lookup */}
        {!booting && showForm ? (
          <section className={cx("rise", data ? "mt-4" : "pt-8")}>
            {!data ? (
              <div className="mb-6 flex flex-col items-center text-center">
                <span className="grid h-16 w-16 place-items-center rounded-[20px] bg-[var(--brand-tint-2)] text-[var(--brand-text)]">
                  <IconUser width={28} height={28} />
                </span>
                <h2 className="mt-4 text-[22px] font-semibold tracking-[-0.02em]">Find your visits</h2>
                <p className="mt-1.5 max-w-xs text-[15px] leading-snug text-muted">
                  Enter the number you use at {salonName} to see bookings, history and updates.
                </p>
              </div>
            ) : null}
            <form
              className="card p-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (phone) lookup(phone);
              }}
            >
              <label htmlFor="lookup-phone" className="mb-1.5 block text-[13.5px] font-medium text-ink-2">
                Mobile number
              </label>
              <input
                id="lookup-phone"
                type="tel"
                className="field num"
                placeholder="e.g. 98765 43210"
                value={phone}
                inputMode="tel"
                autoComplete="tel"
                enterKeyHint="search"
                onChange={(e) => setPhone(e.target.value)}
              />
              <div className="mt-3 flex gap-2">
                {data ? (
                  <button type="button" className="btn btn-quiet btn-lg flex-1" onClick={() => setEditing(false)}>
                    Cancel
                  </button>
                ) : null}
                <button type="submit" className="btn btn-primary btn-lg flex-1" disabled={busy || !phone}>
                  {busy ? <Spinner /> : null} {data ? "Switch" : "Find my visits"}
                </button>
              </div>
            </form>

            {error ? (
              <div className="mt-4">
                <Notice
                  title={error}
                  action={
                    <Link href={`/s/${slug}`} className="btn btn-quiet btn-sm">
                      Go to salon
                    </Link>
                  }
                >
                  Join the live queue or book once and your history will show up here.
                </Notice>
              </div>
            ) : null}
          </section>
        ) : null}

        {!booting && data ? (
          <>
            {/* ------------------------------------------------ profile */}
            <section className="card rise mt-4 overflow-hidden">
              <div className="flex items-center gap-3.5 p-4">
                <Avatar name={data.customer.name} size={52} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[17px] font-semibold tracking-[-0.01em]">{data.customer.name}</p>
                  <p className="num truncate text-[14px] text-muted">{data.customer.phone}</p>
                </div>
                {!editing ? (
                  <button type="button" className="btn btn-ghost btn-sm shrink-0" onClick={() => setEditing(true)}>
                    Not you?
                  </button>
                ) : null}
              </div>
              <div className="grid grid-cols-3 divide-x divide-line border-t border-line">
                <Stat value={String(data.customer.totalVisits)} label={data.customer.totalVisits === 1 ? "visit" : "visits"} />
                <Stat value={String(data.customer.loyaltyPoints)} label="points" />
                <Stat
                  value={data.customer.lastVisitAt ? sinceLabel(new Date(data.customer.lastVisitAt)) : "—"}
                  label="last visit"
                  small
                />
              </div>
            </section>

            {data.activeQueue ? (
              <Link
                href={`/s/${slug}/q/${data.activeQueue.token}`}
                className="tap mt-3 flex items-center gap-3 rounded-[20px] border border-[var(--brand-edge)] bg-[var(--brand-tint)] px-4 py-3.5"
              >
                <span className="relative flex h-2.5 w-2.5 shrink-0">
                  <span className="live-ring absolute inline-flex h-full w-full rounded-full bg-[var(--brand)]" />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[var(--brand)]" />
                </span>
                <span className="flex-1 text-[15px] font-semibold text-[var(--brand-text)]">
                  You&apos;re in the live queue right now
                </span>
                <IconChevronRight width={18} height={18} className="text-[var(--brand-text)]" />
              </Link>
            ) : null}

            {/* ----------------------------------------------- upcoming */}
            <section className="mt-8">
              <SectionHeader
                title="Upcoming"
                action={
                  features.bookings ? (
                    <Link href={`/s/${slug}/book`} className="btn btn-sm bg-transparent text-[var(--brand-text)] hover:bg-[var(--brand-tint)]">
                      Book
                    </Link>
                  ) : undefined
                }
              />
              {data.upcoming.length > 0 ? (
                <div className="card overflow-hidden">
                  {data.upcoming.map((b, i) => (
                    <Link
                      key={b.token}
                      href={`/s/${slug}/b/${b.token}`}
                      className={cx(
                        "flex items-center gap-3.5 px-4 py-3.5 transition-colors hover:bg-paper-2",
                        i > 0 && "border-t border-line",
                      )}
                    >
                      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[var(--brand-tint-2)] text-[var(--brand-text)]">
                        <IconCalendar width={19} height={19} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[15px] font-semibold">
                          {relativeSalonDay(new Date(b.scheduledAt))} · {formatSalonTime(new Date(b.scheduledAt))}
                        </p>
                        <p className="truncate text-[13px] text-muted">
                          {b.serviceName}
                          {b.staffName ? ` · ${b.staffName}` : ""}
                        </p>
                      </div>
                      <IconChevronRight width={17} height={17} className="shrink-0 text-faint" />
                    </Link>
                  ))}
                </div>
              ) : (
                <div className="card px-4 py-5 text-center">
                  <p className="text-[14.5px] font-medium">No upcoming appointments</p>
                  <p className="mt-0.5 text-[13px] text-muted">Your next booking will show up here.</p>
                </div>
              )}
            </section>

            {/* ---------------------------------------------- alerts */}
            <section className="mt-8">
              <SectionHeader title="Notifications" hint="Choose what we can alert you about." />
              {permission === "denied" && anyAlertOn ? (
                <div className="mb-3">
                  <Notice tone="warn" title="Notifications are blocked" icon={<IconBellOff width={19} height={19} />}>
                    Allow notifications for this site in your browser or phone settings to receive alerts.
                  </Notice>
                </div>
              ) : null}
              <div className="card divide-y divide-line px-4">
                <SwitchRow
                  icon={<IconScissors width={18} height={18} />}
                  title="Queue updates"
                  hint="When your turn is close."
                  checked={data.subscription?.queueOptIn ?? false}
                  onChange={(v) => updatePrefs({ queueOptIn: v })}
                />
                <SwitchRow
                  icon={<IconCalendar width={18} height={18} />}
                  title="Booking reminders"
                  hint="Confirmations and changes."
                  checked={data.subscription?.bookingOptIn ?? false}
                  onChange={(v) => updatePrefs({ bookingOptIn: v })}
                />
                <SwitchRow
                  icon={<IconTag width={18} height={18} />}
                  title="Offers from the salon"
                  hint="Occasional discounts. Never spam."
                  checked={data.subscription?.marketingOptIn ?? false}
                  onChange={(v) => updatePrefs({ marketingOptIn: v })}
                />
              </div>
            </section>

            {/* --------------------------------------------- updates */}
            <section className="mt-8">
              <SectionHeader title="Recent updates" id="updates" />
              {feed && feed.notifications.length > 0 ? (
                <div className="space-y-2">
                  {feed.notifications.map((n) => (
                    <NotificationCard
                      key={n.id}
                      salonName={salonName}
                      logoUrl={salonLogoUrl}
                      iconUrl={`/s/${slug}/icon.svg`}
                      title={n.title}
                      body={n.body}
                      kind={n.type === "marketing" ? "marketing" : n.type === "booking" ? "booking" : "queue"}
                      time={n.deliveredAt}
                      showChevron={false}
                    />
                  ))}
                </div>
              ) : (
                <div className="card flex flex-col items-center px-4 py-7 text-center">
                  <span className="grid h-11 w-11 place-items-center rounded-full bg-paper text-faint">
                    <IconBell width={20} height={20} />
                  </span>
                  <p className="mt-3 text-[14.5px] font-medium">You&apos;re all caught up</p>
                  <p className="mt-0.5 text-[13px] text-muted">Queue alerts and messages from {salonName} appear here.</p>
                </div>
              )}
            </section>

            {/* --------------------------------------------- history */}
            <section className="mt-8">
              <SectionHeader title="Visit history" />
              {data.visits.length === 0 ? (
                <div className="card flex flex-col items-center px-4 py-7 text-center">
                  <span className="grid h-11 w-11 place-items-center rounded-full bg-paper text-faint">
                    <IconScissors width={20} height={20} />
                  </span>
                  <p className="mt-3 text-[14.5px] font-medium">No visits recorded yet</p>
                  <p className="mt-0.5 text-[13px] text-muted">Your past services will appear here after your first visit.</p>
                </div>
              ) : (
                <div className="card overflow-hidden">
                  {data.visits.map((v, i) => (
                    <div
                      key={v.id}
                      className={cx("flex items-center gap-3.5 px-4 py-3.5", i > 0 && "border-t border-line")}
                    >
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-paper text-muted">
                        <IconScissors width={17} height={17} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[15px] font-medium">{v.serviceName}</p>
                        <p className="truncate text-[13px] text-muted">
                          {formatSalonDate(new Date(v.completedAt), { day: "numeric", month: "short", year: "numeric" })}
                          {v.staffName ? ` · ${v.staffName}` : ""}
                        </p>
                      </div>
                      <span className="num shrink-0 text-[15px] font-semibold">₹{v.amount}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        ) : null}

        <div className="app-bottom-space" />
      </main>
    </>
  );
}

function Stat({ value, label, small }: { value: string; label: string; small?: boolean }) {
  return (
    <div className="px-3 py-3.5 text-center">
      <p className={cx("num truncate font-semibold leading-tight", small ? "pt-1 text-[14px]" : "text-[20px]")}>{value}</p>
      <p className="mt-0.5 text-[12.5px] text-muted">{label}</p>
    </div>
  );
}
