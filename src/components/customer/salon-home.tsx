"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useActiveTicket, useCustomerApp } from "@/components/customer/app-shell";
import { SalonMark, SalonTopBar } from "@/components/customer/chrome";
import { GetAppButton } from "@/components/customer/get-app";
import {
  Avatar,
  directionsUrl,
  instagramUrl,
  money,
  SectionHeader,
  shareLink,
  whatsappUrl,
} from "@/components/customer/kit";
import { HomeSkeleton } from "@/components/customer/skeletons";
import {
  IconCalendar,
  IconCamera,
  IconChevronDown,
  IconChevronRight,
  IconClock,
  IconMail,
  IconMapPin,
  IconMessage,
  IconNavigation,
  IconPhone,
  IconScissors,
  IconShare,
  IconTag,
} from "@/components/icons";
import { cx, usePoll } from "@/components/ui";
import { readProfile } from "@/lib/local-identity";
import type { PublicState } from "@/lib/public-types";
import { formatSalonTime, relativeSalonDay, salonWeekday } from "@/lib/salon-time";
import { DAY_NAMES, humanDuration, minutesToLabel, toMinutes } from "@/lib/time";

type UpcomingBooking = {
  token: string;
  scheduledAt: string;
  durationMin: number;
  status: string;
  serviceName: string;
  staffName: string | null;
};

/** The appointment this phone last booked, while it is still ahead. */
function useUpcomingBooking(slug: string) {
  const [booking, setBooking] = useState<UpcomingBooking | null>(null);
  useEffect(() => {
    const token = readProfile(slug).booking;
    if (!token) return;
    let alive = true;
    fetch(`/api/public/${slug}/book/${token}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { booking?: Omit<UpcomingBooking, "token"> & { token?: string } } | null) => {
        if (!alive || !d?.booking) return;
        const b = d.booking;
        const ends = new Date(b.scheduledAt).getTime() + b.durationMin * 60000;
        if (["cancelled", "completed", "no_show"].includes(b.status) || ends < Date.now()) return;
        setBooking({ ...b, token });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [slug]);
  return booking;
}

function hoursLabel(h: PublicState["hours"][number]) {
  if (h.isClosed) return "Closed";
  return `${minutesToLabel(toMinutes(h.openTime) ?? 0)} – ${minutesToLabel(toMinutes(h.closeTime) ?? 0)}`;
}

export function SalonHome({ slug }: { slug: string }) {
  const { data, error } = usePoll<PublicState>(`/api/public/${slug}`, 6000);
  const { features } = useCustomerApp();
  const { ticket } = useActiveTicket(slug);
  const upcoming = useUpcomingBooking(slug);
  const [category, setCategory] = useState<string | null>(null);
  const [showHours, setShowHours] = useState(false);

  const grouped = useMemo(() => {
    if (!data) return [];
    const map = new Map<string, PublicState["services"]>();
    for (const s of data.services) {
      const list = map.get(s.category) ?? [];
      list.push(s);
      map.set(s.category, list);
    }
    return [...map.entries()];
  }, [data]);

  if (!data) {
    return (
      <>
        <HomeSkeleton />
        {error ? <p className="mx-auto max-w-xl px-4 pt-4 text-center text-[13.5px] text-muted">{error}</p> : null}
      </>
    );
  }

  const { salon, queue } = data;
  const closedForQueue = !data.open || queue.status !== "open";
  const queueBlocked = closedForQueue || queue.full || !features.queue;
  const canBook = features.bookings;

  const queueMessage = !features.queue
    ? {
        head: "Online check-in is unavailable",
        sub: canBook ? "You can still book an appointment." : "Please call or visit the salon.",
      }
    : !data.open
      ? { head: "We're closed right now", sub: data.openLabel }
      : queue.status === "paused"
        ? { head: "Queue is paused", sub: "We'll start taking people again shortly." }
        : queue.status === "closed"
          ? { head: "Live queue is closed", sub: "You can still book a slot for later." }
          : queue.full
            ? { head: "Queue is full", sub: "Book a later slot and skip the wait." }
            : null;

  const queueChip = !features.queue
    ? { label: "Unavailable", cls: "bg-white/10 text-white/70" }
    : queue.status === "open" && data.open
      ? queue.full
        ? { label: "Full", cls: "bg-[#f3c969]/15 text-[#f3d58e]" }
        : { label: "Open", cls: "bg-[#7FC6A6]/15 text-[#9FD9BF]" }
      : queue.status === "paused" && data.open
        ? { label: "Paused", cls: "bg-[#f3c969]/15 text-[#f3d58e]" }
        : { label: "Closed", cls: "bg-white/10 text-white/70" };

  const primary = !queueBlocked
    ? { href: `/s/${slug}/join`, label: "Join the queue" }
    : canBook
      ? { href: `/s/${slug}/book`, label: "Book a slot" }
      : salon.phone
        ? { href: `tel:${salon.phone}`, label: "Call the salon" }
        : null;
  const secondary = !queueBlocked
    ? canBook
      ? { href: `/s/${slug}/book`, label: "Book for later" }
      : null
    : canBook && salon.phone
      ? { href: `tel:${salon.phone}`, label: "Call the salon" }
      : null;

  const serviceTarget = !queueBlocked ? "join" : canBook ? "book" : null;
  const directions = directionsUrl(salon);
  const whatsapp = whatsappUrl(salon.whatsapp);
  const instagram = instagramUrl(salon.instagram);
  const todayIdx = salonWeekday(new Date(data.now));
  const today = data.hours.find((h) => h.dayOfWeek === todayIdx);
  const visibleGroups = category ? grouped.filter(([c]) => c === category) : grouped;

  const quickActions = [
    salon.phone && { key: "call", label: "Call", href: `tel:${salon.phone}`, icon: IconPhone, external: false },
    directions && { key: "map", label: "Directions", href: directions, icon: IconNavigation, external: true },
    whatsapp && { key: "wa", label: "WhatsApp", href: whatsapp, icon: IconMessage, external: true },
  ].filter(Boolean) as { key: string; label: string; href: string; icon: typeof IconPhone; external: boolean }[];

  return (
    <>
      <SalonTopBar
        slug={slug}
        name={salon.name}
        logoUrl={salon.logoUrl}
        openLabel={data.openLabel}
        open={data.open}
        revealAfterId="salon-hero"
      />

      <main className="mx-auto max-w-xl px-4">
        {/* ------------------------------------------------------- hero */}
        <section className="rise pt-1">
          <div className="relative h-36 overflow-hidden rounded-[24px] bg-[var(--brand)] sm:h-44">
            {salon.heroImageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={salon.heroImageUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
            ) : (
              <div
                aria-hidden="true"
                className="absolute inset-0"
                style={{
                  background:
                    "radial-gradient(120% 140% at 100% 0%, color-mix(in oklab, var(--brand) 55%, #fff) 0%, transparent 55%), linear-gradient(135deg, var(--brand), color-mix(in oklab, var(--brand) 62%, #000))",
                }}
              />
            )}
            <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-transparent" />
            <div className="absolute right-3 top-3">
              <GetAppButton slug={slug} salonName={salon.name} variant="overlay" />
            </div>
          </div>

          <div className="-mt-9 px-1">
            <SalonMark
              name={salon.name}
              logoUrl={salon.logoUrl}
              size={72}
              className="relative shadow-[0_8px_20px_-10px_rgba(25,20,17,.5)] ring-4 ring-paper"
            />
            <div id="salon-hero" className="mt-3">
              <h1 className="text-[26px] font-semibold leading-[1.12] tracking-[-0.025em] text-ink">{salon.name}</h1>
              {salon.tagline ? (
                <p className="mt-1 text-[15px] leading-snug text-muted">{salon.tagline}</p>
              ) : null}
              <p className="mt-2.5 inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1 text-[13px] font-medium text-ink-2">
                <span className="relative flex h-2 w-2">
                  {data.open ? <span className="live-ring absolute inline-flex h-full w-full rounded-full bg-pine" /> : null}
                  <span className={cx("relative inline-flex h-2 w-2 rounded-full", data.open ? "bg-pine" : "bg-faint")} />
                </span>
                {data.openLabel}
              </p>
            </div>
          </div>

          <div
            className="mt-4 grid gap-2"
            style={{ gridTemplateColumns: `repeat(${quickActions.length + 1}, minmax(0, 1fr))` }}
          >
            {quickActions.map((a) => {
              const Icon = a.icon;
              return (
                <a
                  key={a.key}
                  href={a.href}
                  target={a.external ? "_blank" : undefined}
                  rel={a.external ? "noreferrer" : undefined}
                  className="tap flex flex-col items-center gap-1.5 rounded-2xl border border-line bg-surface py-3 text-[12.5px] font-medium text-ink-2 hover:border-line-2"
                >
                  <Icon width={20} height={20} className="text-[var(--brand-text)]" aria-hidden="true" />
                  {a.label}
                </a>
              );
            })}
            <button
              type="button"
              onClick={() =>
                shareLink(salon.name, salon.tagline ?? `Join the live queue at ${salon.name}`, `${window.location.origin}/s/${slug}`)
              }
              className="tap flex flex-col items-center gap-1.5 rounded-2xl border border-line bg-surface py-3 text-[12.5px] font-medium text-ink-2 hover:border-line-2"
            >
              <IconShare width={20} height={20} className="text-[var(--brand-text)]" aria-hidden="true" />
              Share
            </button>
          </div>
        </section>

        {/* ------------------------------------------- your visit today */}
        {ticket?.entry || upcoming ? (
          <section className="mt-5 space-y-2.5" aria-label="Your visit">
            {ticket?.entry ? (
              <Link
                href={`/s/${slug}/q/${ticket.entry.token}`}
                className="tap rise flex items-center gap-3.5 rounded-[20px] border border-[var(--brand-edge)] bg-[var(--brand-tint)] p-4"
              >
                <span className="relative grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[var(--brand)] text-[var(--brand-fg)]">
                  <span className="live-ring absolute inset-0 rounded-full bg-[var(--brand)]" aria-hidden="true" />
                  <span className="num relative text-[15px] font-bold">
                    {ticket.entry.status === "serving" ? (
                      <IconScissors width={18} height={18} />
                    ) : (
                      `#${ticket.entry.position}`
                    )}
                  </span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold leading-snug text-[var(--brand-text)]">
                    {ticket.entry.status === "serving"
                      ? "You're in the chair"
                      : `You're #${ticket.entry.position} in the queue`}
                  </span>
                  <span className="block truncate text-[13px] text-ink-2">
                    {ticket.entry.serviceName} · around {ticket.entry.turnLabel}
                  </span>
                </span>
                <IconChevronRight width={18} height={18} className="shrink-0 text-[var(--brand-text)]" />
              </Link>
            ) : null}
            {upcoming ? (
              <Link
                href={`/s/${slug}/b/${upcoming.token}`}
                className="tap card flex items-center gap-3.5 p-4 hover:border-line-2"
              >
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[var(--brand-tint-2)] text-[var(--brand-text)]">
                  <IconCalendar width={20} height={20} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[12.5px] font-medium text-muted">Upcoming appointment</span>
                  <span className="block text-[15px] font-semibold leading-snug">
                    {relativeSalonDay(new Date(upcoming.scheduledAt))} · {formatSalonTime(new Date(upcoming.scheduledAt))}
                  </span>
                  <span className="block truncate text-[13px] text-muted">
                    {upcoming.serviceName}
                    {upcoming.staffName ? ` with ${upcoming.staffName}` : ""}
                  </span>
                </span>
                <IconChevronRight width={18} height={18} className="shrink-0 text-faint" />
              </Link>
            ) : null}
          </section>
        ) : null}

        {/* ------------------------------------------------- live queue */}
        <section className="mt-5 overflow-hidden rounded-[24px] bg-ink text-white shadow-[var(--shadow-float)]" aria-label="Live queue">
          <div className="px-5 pb-5 pt-4">
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 text-[13px] font-semibold text-white/80">
                <span className="relative flex h-2 w-2">
                  {queueChip.label === "Open" ? (
                    <span className="live-ring absolute inline-flex h-full w-full rounded-full bg-[#7FC6A6]" />
                  ) : null}
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-[#7FC6A6]" />
                </span>
                Live queue
              </span>
              <span className={cx("rounded-full px-2.5 py-1 text-[12px] font-semibold", queueChip.cls)}>
                {queueChip.label}
              </span>
            </div>

            {queueMessage ? (
              <div className="mt-4">
                <p className="text-[22px] font-semibold leading-tight tracking-[-0.02em]">{queueMessage.head}</p>
                <p className="mt-1 text-[14px] text-white/65">{queueMessage.sub}</p>
              </div>
            ) : (
              <>
                <div className="mt-4 grid grid-cols-2 gap-2.5">
                  <div className="rounded-2xl bg-white/[0.06] px-4 py-3.5">
                    <p className="num text-[34px] font-semibold leading-none tracking-[-0.03em]">{queue.waiting}</p>
                    <p className="mt-2 text-[13px] text-white/60">
                      {queue.waiting === 1 ? "person waiting" : "people waiting"}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-white/[0.06] px-4 py-3.5">
                    <p className="num text-[22px] font-semibold leading-[1.1] tracking-[-0.02em] [min-height:34px] flex items-end">
                      {queue.waiting === 0 && queue.serving === 0
                        ? "No wait"
                        : `~${humanDuration(queue.nextOpeningInMin)}`}
                    </p>
                    <p className="mt-2 text-[13px] text-white/60">
                      {queue.waiting === 0 && queue.serving === 0
                        ? "Walk right in"
                        : `Next chair ~${queue.nextOpeningLabel}`}
                    </p>
                  </div>
                </div>
                <p className="mt-3 flex items-center gap-1.5 text-[13px] text-white/55">
                  <IconScissors width={14} height={14} aria-hidden="true" />
                  {queue.chairCount} {queue.chairCount === 1 ? "chair" : "chairs"} working
                  {queue.serving > 0 ? ` · ${queue.serving} in the chair` : ""}
                </p>

                {queue.preview.length > 0 || queue.inChair.length > 0 ? (
                  <div className="no-scrollbar -mx-5 mt-3 flex gap-1.5 overflow-x-auto px-5">
                    {queue.inChair.map((p, i) => (
                      <span
                        key={`chair-${i}`}
                        className="flex shrink-0 items-center gap-1.5 rounded-full border border-[#7FC6A6]/25 bg-[#7FC6A6]/10 px-3 py-1.5 text-[12.5px] text-[#9FD9BF]"
                      >
                        <IconScissors width={12} height={12} aria-hidden="true" />
                        {p.serviceName}
                      </span>
                    ))}
                    {queue.preview.map((p) => (
                      <span
                        key={p.position}
                        className="num flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[12.5px] text-white/70"
                      >
                        <span className="font-semibold text-white/45">{p.position}</span>
                        {p.serviceName} · {p.durationMin}m
                      </span>
                    ))}
                  </div>
                ) : null}
              </>
            )}
          </div>

          {primary || secondary ? (
            <div className="grid gap-2 px-4 pb-4">
              {primary ? (
                <Link href={primary.href} className="btn btn-brand btn-lg w-full">
                  {primary.label}
                </Link>
              ) : null}
              {secondary ? (
                <Link
                  href={secondary.href}
                  className="btn btn-lg w-full bg-white/[0.08] text-white hover:bg-white/[0.14]"
                >
                  {secondary.label}
                </Link>
              ) : null}
            </div>
          ) : null}
        </section>

        {/* ----------------------------------------------------- offers */}
        {data.offers.length > 0 ? (
          <section className="mt-8">
            <SectionHeader title="Offers" />
            <div className="snap-row no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
              {data.offers.map((o) => (
                <div
                  key={o.id}
                  className="flex w-[78%] max-w-[300px] shrink-0 gap-3 rounded-[20px] border border-[var(--brand-edge)] bg-[var(--brand-tint)] p-4"
                >
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--brand)] text-[var(--brand-fg)]">
                    <IconTag width={18} height={18} aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    {o.badge ? (
                      <span className="text-[11.5px] font-bold uppercase tracking-[0.08em] text-[var(--brand-text)]">
                        {o.badge}
                      </span>
                    ) : null}
                    <span className="block text-[15px] font-semibold leading-snug">{o.title}</span>
                    {o.description ? (
                      <span className="mt-1 block text-[13px] leading-snug text-ink-2">{o.description}</span>
                    ) : null}
                  </span>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {/* --------------------------------------------------- services */}
        {data.services.length > 0 ? (
          <section className="mt-8">
            <SectionHeader
              title="Services"
              hint={
                serviceTarget === "join"
                  ? "Tap a service to join the queue"
                  : serviceTarget === "book"
                    ? "Tap a service to book a time"
                    : undefined
              }
            />
            {grouped.length > 1 ? (
              <div className="no-scrollbar -mx-4 mb-3 flex gap-2 overflow-x-auto px-4" role="tablist" aria-label="Service categories">
                {[null, ...grouped.map(([c]) => c)].map((c) => (
                  <button
                    key={c ?? "all"}
                    role="tab"
                    aria-selected={category === c}
                    onClick={() => setCategory(c)}
                    className={cx(
                      "tap h-9 shrink-0 rounded-full border px-4 text-[13.5px] font-medium",
                      category === c
                        ? "border-ink bg-ink text-white"
                        : "border-line bg-surface text-ink-2 hover:border-line-2",
                    )}
                  >
                    {c ?? "All"}
                  </button>
                ))}
              </div>
            ) : null}
            <div className="space-y-5">
              {visibleGroups.map(([cat, list]) => (
                <div key={cat}>
                  {grouped.length > 1 && !category ? (
                    <p className="mb-2 px-1 text-[13px] font-semibold text-muted">{cat}</p>
                  ) : null}
                  <div className="card overflow-hidden">
                    {list.map((s, i) => {
                      const body = (
                        <>
                          <span className="min-w-0 flex-1">
                            <span className="block text-[15px] font-medium leading-snug text-ink">{s.name}</span>
                            <span className="mt-0.5 flex items-center gap-1 text-[13px] text-muted">
                              <IconClock width={13} height={13} aria-hidden="true" />
                              <span className="num">{s.durationMin} min</span>
                            </span>
                            {s.description ? (
                              <span className="mt-1 line-clamp-2 block text-[13px] leading-snug text-muted">
                                {s.description}
                              </span>
                            ) : null}
                          </span>
                          <span className="num shrink-0 text-[15px] font-semibold">{money(s.price, salon.currency)}</span>
                          {serviceTarget ? (
                            <IconChevronRight width={17} height={17} className="shrink-0 text-faint" aria-hidden="true" />
                          ) : null}
                        </>
                      );
                      const cls = cx("flex items-center gap-3 px-4 py-3.5", i > 0 && "border-t border-line");
                      return serviceTarget ? (
                        <Link
                          key={s.id}
                          href={`/s/${slug}/${serviceTarget}?service=${s.id}`}
                          className={cx(cls, "transition-colors hover:bg-paper-2 active:bg-paper-2")}
                        >
                          {body}
                        </Link>
                      ) : (
                        <div key={s.id} className={cls}>
                          {body}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {/* ------------------------------------------------------- team */}
        {data.staff.length > 0 ? (
          <section className="mt-8">
            <SectionHeader title="Our team" />
            <div className="snap-row no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
              {data.staff.map((m) => (
                <div key={m.id} className="card flex w-[136px] shrink-0 flex-col items-center px-3 py-4 text-center">
                  <Avatar name={m.name} src={m.photoUrl} size={60} />
                  <p className="mt-2.5 w-full truncate text-[14px] font-semibold">{m.name}</p>
                  <p className="w-full truncate text-[12.5px] text-muted">{m.role}</p>
                  <p
                    className={cx(
                      "mt-2 inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[12px] font-medium",
                      m.onShift ? "bg-pine-soft text-pine" : "bg-paper text-muted",
                    )}
                  >
                    <span className={cx("h-1.5 w-1.5 rounded-full", m.onShift ? "bg-pine" : "bg-faint")} />
                    {m.onShift ? "On shift" : "Off today"}
                  </p>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {/* --------------------------------------------- visit & hours */}
        <section className="mt-8">
          <SectionHeader title="Visit us" />
          <div className="card overflow-hidden">
            {salon.about ? (
              <p className="border-b border-line px-4 py-4 text-[14px] leading-relaxed text-ink-2">{salon.about}</p>
            ) : null}

            <button
              type="button"
              onClick={() => setShowHours((v) => !v)}
              aria-expanded={showHours}
              className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-paper-2"
            >
              <IconClock width={19} height={19} className="shrink-0 text-muted" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-[14.5px] font-medium">{data.openLabel}</span>
                {today ? (
                  <span className="num block text-[13px] text-muted">Today · {hoursLabel(today)}</span>
                ) : null}
              </span>
              <IconChevronDown
                width={18}
                height={18}
                className={cx("shrink-0 text-faint transition-transform", showHours && "rotate-180")}
                aria-hidden="true"
              />
            </button>
            {showHours ? (
              <div className="border-t border-line bg-paper-2/60 px-4 py-2">
                {data.hours.map((h) => {
                  const isToday = todayIdx === h.dayOfWeek;
                  return (
                    <div key={h.dayOfWeek} className="flex items-center justify-between py-1.5 text-[14px]">
                      <span className={cx(isToday ? "font-semibold text-ink" : "text-ink-2")}>
                        {DAY_NAMES[h.dayOfWeek]}
                        {isToday ? <span className="ml-2 text-[12px] font-medium text-[var(--brand-text)]">Today</span> : null}
                      </span>
                      <span className={cx("num", h.isClosed ? "text-faint" : isToday ? "font-semibold" : "text-ink-2")}>
                        {hoursLabel(h)}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : null}

            {salon.address ? (
              <ContactRow
                href={directions}
                external
                icon={<IconMapPin width={19} height={19} />}
                title={salon.address}
                hint={directions ? "Get directions" : undefined}
              />
            ) : null}
            {salon.phone ? (
              <ContactRow href={`tel:${salon.phone}`} icon={<IconPhone width={19} height={19} />} title={salon.phone} hint="Call" />
            ) : null}
            {whatsapp ? (
              <ContactRow href={whatsapp} external icon={<IconMessage width={19} height={19} />} title="WhatsApp" hint="Message the salon" />
            ) : null}
            {instagram ? (
              <ContactRow
                href={instagram}
                external
                icon={<IconCamera width={19} height={19} />}
                title="Instagram"
                hint={salon.instagram?.startsWith("http") ? "See our latest work" : salon.instagram ?? undefined}
              />
            ) : null}
            {salon.email ? (
              <ContactRow href={`mailto:${salon.email}`} icon={<IconMail width={19} height={19} />} title={salon.email} hint="Email" />
            ) : null}
          </div>
        </section>

        <div className="app-bottom-space" />
      </main>
    </>
  );
}

function ContactRow({
  href,
  external,
  icon,
  title,
  hint,
}: {
  href: string | null;
  external?: boolean;
  icon: ReactNode;
  title: string;
  hint?: string;
}) {
  const inner = (
    <>
      <span className="shrink-0 text-muted" aria-hidden="true">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14.5px] font-medium leading-snug">{title}</span>
        {hint ? <span className="block text-[13px] text-muted">{hint}</span> : null}
      </span>
      {href ? <IconChevronRight width={17} height={17} className="shrink-0 text-faint" aria-hidden="true" /> : null}
    </>
  );
  const cls = "flex items-center gap-3 border-t border-line px-4 py-3.5";
  if (!href) return <div className={cls}>{inner}</div>;
  return (
    <a
      href={href}
      target={external ? "_blank" : undefined}
      rel={external ? "noreferrer" : undefined}
      className={cx(cls, "transition-colors hover:bg-paper-2 active:bg-paper-2")}
    >
      {inner}
    </a>
  );
}
