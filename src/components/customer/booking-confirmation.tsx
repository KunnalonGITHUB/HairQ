"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useCustomerApp } from "@/components/customer/app-shell";
import { SalonTopBar } from "@/components/customer/chrome";
import { directionsUrl } from "@/components/customer/kit";
import { TicketSkeleton } from "@/components/customer/skeletons";
import { IconCalendarPlus, IconCheck, IconNavigation, IconPhone, IconX } from "@/components/icons";
import { api, cx, Modal, Spinner, toast } from "@/components/ui";
import { formatSalonDate, formatSalonTime } from "@/lib/salon-time";

type Payload = {
  booking: {
    token: string;
    scheduledAt: string;
    durationMin: number;
    status: string;
    serviceName: string;
    servicePrice: number;
    customerName: string;
    staffName: string | null;
    notes: string | null;
  };
  salon: {
    name: string;
    slug: string;
    phone: string | null;
    whatsapp: string | null;
    address: string | null;
    mapsUrl: string | null;
    logoUrl: string | null;
  };
};

/** Builds an .ics calendar file for the appointment and hands it to the device. */
function addToCalendar(data: Payload) {
  const start = new Date(data.booking.scheduledAt);
  const end = new Date(start.getTime() + data.booking.durationMin * 60000);
  const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const esc = (v: string) => v.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/([,;])/g, "\\$1");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//HairQ//Appointment//EN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${data.booking.token}@hairq`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${esc(`${data.booking.serviceName} at ${data.salon.name}`)}`,
    data.salon.address ? `LOCATION:${esc(data.salon.address)}` : "",
    `DESCRIPTION:${esc(
      [
        data.booking.staffName ? `With ${data.booking.staffName}` : null,
        data.salon.phone ? `Salon: ${data.salon.phone}` : null,
        `${window.location.origin}/s/${data.salon.slug}/b/${data.booking.token}`,
      ]
        .filter(Boolean)
        .join("\n"),
    )}`,
    "BEGIN:VALARM",
    "TRIGGER:-PT1H",
    "ACTION:DISPLAY",
    `DESCRIPTION:${esc(`${data.booking.serviceName} at ${data.salon.name}`)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].filter(Boolean);
  const blob = new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${data.salon.name.replace(/[^\w]+/g, "-").toLowerCase()}-appointment.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function BookingConfirmation({ slug, token }: { slug: string; token: string }) {
  const { features } = useCustomerApp();
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showCancel, setShowCancel] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const res = await fetch(`/api/public/${slug}/book/${token}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "We couldn't find that appointment.");
      setData(json as Payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "We couldn't find that appointment.");
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, token]);

  if (error) {
    return (
      <main className="mx-auto flex max-w-xl flex-col items-center px-6 pt-24 text-center">
        <span className="grid h-16 w-16 place-items-center rounded-[20px] bg-paper-2 text-faint">
          <IconCalendarPlus width={28} height={28} />
        </span>
        <h1 className="mt-5 text-[20px] font-semibold tracking-[-0.02em]">{error}</h1>
        <Link href={`/s/${slug}`} className="btn btn-quiet btn-lg mt-6">
          Back to the salon
        </Link>
      </main>
    );
  }
  if (!data) return <TicketSkeleton />;

  const when = new Date(data.booking.scheduledAt);
  const status = data.booking.status;
  const cancelled = status === "cancelled";
  const completed = status === "completed";
  const ended = cancelled || completed || status === "no_show";
  const directions = directionsUrl(data.salon);

  const cancel = async () => {
    setBusy(true);
    try {
      await api(`/api/public/${slug}/book/${token}`, { method: "DELETE" });
      toast("Appointment cancelled.");
      setShowCancel(false);
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't cancel.", "err");
    } finally {
      setBusy(false);
    }
  };

  const head = cancelled
    ? { title: "Appointment cancelled", sub: "This slot has been released. You can book a new time whenever you like." }
    : completed
      ? { title: "Thanks for visiting", sub: `We hope you enjoyed your time at ${data.salon.name}.` }
      : status === "no_show"
        ? { title: "We missed you", sub: "This appointment has passed. Book a new time whenever you like." }
        : { title: "You're booked in", sub: `We've saved your chair at ${data.salon.name}.` };

  return (
    <>
      <SalonTopBar
        slug={slug}
        name={data.salon.name}
        logoUrl={data.salon.logoUrl}
        back={{ href: `/s/${slug}`, label: "Salon" }}
        title="Appointment"
      />
      <main className="mx-auto max-w-xl px-4">
        <section className="rise flex flex-col items-center pt-6 text-center">
          <span
            className={cx(
              "grid h-16 w-16 place-items-center rounded-[20px]",
              ended && !completed
                ? "bg-paper-2 text-muted"
                : "bg-[var(--brand)] text-[var(--brand-fg)] shadow-[0_10px_24px_-12px_var(--brand)]",
            )}
          >
            {cancelled ? <IconX width={28} height={28} strokeWidth={2.2} /> : <IconCheck width={30} height={30} strokeWidth={2.4} />}
          </span>
          <h2 className="mt-4 text-[24px] font-semibold tracking-[-0.025em]">{head.title}</h2>
          <p className="mt-1.5 max-w-sm text-[15px] leading-snug text-muted">{head.sub}</p>
        </section>

        {/* ------------------------------------------------ appointment card */}
        <section className={cx("card mt-6 overflow-hidden", ended && "opacity-70")}>
          <div className="flex items-center gap-4 px-5 py-5">
            <div className="flex w-[68px] shrink-0 flex-col items-center overflow-hidden rounded-2xl border border-line bg-surface text-center">
              <span className="w-full bg-[var(--brand)] py-1 text-[11.5px] font-bold uppercase tracking-[0.08em] text-[var(--brand-fg)]">
                {formatSalonDate(when, { month: "short" })}
              </span>
              <span className="num pt-1 text-[26px] font-semibold leading-none">{formatSalonDate(when, { day: "numeric" })}</span>
              <span className="pb-1.5 pt-0.5 text-[11.5px] font-medium text-muted">{formatSalonDate(when, { weekday: "short" })}</span>
            </div>
            <div className="min-w-0">
              <p className="text-[18px] font-semibold leading-snug tracking-[-0.015em]">
                {formatSalonDate(when, { weekday: "long", day: "numeric", month: "long" })}
              </p>
              <p className="num mt-0.5 text-[15px] text-ink-2">
                {formatSalonTime(when)} · {data.booking.durationMin} min
              </p>
              <StatusPill status={status} />
            </div>
          </div>
          <div className="border-t border-dashed border-line-2" />
          <Line label="Service" value={data.booking.serviceName} />
          <Line label="Barber" value={data.booking.staffName ?? "First one free"} />
          <Line label="Name" value={data.booking.customerName} />
          <Line label="Price" value={`₹${data.booking.servicePrice}`} last />
        </section>

        {!ended ? (
          <>
            <section className="mt-3 grid grid-cols-2 gap-2.5">
              <button type="button" onClick={() => addToCalendar(data)} className="btn btn-quiet btn-lg col-span-2">
                <IconCalendarPlus width={17} height={17} />
                Add to calendar
              </button>
              {directions ? (
                <a
                  href={directions}
                  target="_blank"
                  rel="noreferrer"
                  className={cx("btn btn-quiet btn-lg", !data.salon.phone && "col-span-2")}
                >
                  <IconNavigation width={17} height={17} />
                  Directions
                </a>
              ) : null}
              {data.salon.phone ? (
                <a href={`tel:${data.salon.phone}`} className={cx("btn btn-quiet btn-lg", !directions && "col-span-2")}>
                  <IconPhone width={17} height={17} />
                  Call salon
                </a>
              ) : null}
            </section>
            <div className="card mt-3 flex items-center justify-between gap-3 px-4 py-2">
              <p className="text-[14px] text-muted">Plans changed?</p>
              <button className="btn btn-sm bg-transparent text-rose hover:bg-rose-soft" onClick={() => setShowCancel(true)}>
                Cancel appointment
              </button>
            </div>
            <p className="mt-5 px-4 text-center text-[13px] leading-relaxed text-muted">
              Running late? Call the salon — we usually hold the chair for 10 minutes.
            </p>
          </>
        ) : features.bookings ? (
          <Link href={`/s/${slug}/book`} className="btn btn-brand btn-lg mt-5 w-full">
            {cancelled ? "Book a new time" : "Book again"}
          </Link>
        ) : null}

        <div className="app-bottom-space" />
      </main>

      <Modal
        open={showCancel}
        onClose={() => setShowCancel(false)}
        title="Cancel this appointment?"
        footer={
          <>
            <button className="btn btn-quiet" onClick={() => setShowCancel(false)}>
              Keep it
            </button>
            <button className="btn btn-danger" onClick={cancel} disabled={busy}>
              {busy ? <Spinner /> : null} Cancel appointment
            </button>
          </>
        }
      >
        <p className="text-[14.5px] leading-relaxed text-ink-2">
          Your {formatSalonTime(when)} slot on {formatSalonDate(when, { weekday: "long" })} will be released for other
          customers.
        </p>
      </Modal>
    </>
  );
}

function StatusPill({ status }: { status: string }) {
  const map: Record<string, { label: string; cls: string }> = {
    confirmed: { label: "Confirmed", cls: "bg-pine-soft text-pine" },
    arrived: { label: "Checked in", cls: "bg-pine-soft text-pine" },
    completed: { label: "Completed", cls: "bg-paper text-muted" },
    cancelled: { label: "Cancelled", cls: "bg-rose-soft text-rose" },
    no_show: { label: "Missed", cls: "bg-rose-soft text-rose" },
  };
  const s = map[status] ?? { label: "Booked", cls: "bg-pine-soft text-pine" };
  return <span className={cx("mt-2 inline-flex rounded-full px-2.5 py-0.5 text-[12px] font-semibold", s.cls)}>{s.label}</span>;
}

function Line({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return (
    <div className={cx("flex items-center justify-between gap-4 px-5 py-3.5 text-[14.5px]", !last && "border-b border-line")}>
      <span className="shrink-0 text-muted">{label}</span>
      <span className="min-w-0 truncate text-right font-medium">{value}</span>
    </div>
  );
}
