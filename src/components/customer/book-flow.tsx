"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCustomerApp } from "@/components/customer/app-shell";
import { SalonTopBar } from "@/components/customer/chrome";
import {
  ActionBar,
  AlertOptions,
  DetailsFields,
  FlowIntro,
  type FlowField,
  ServiceOptions,
  StaffOptions,
  Step,
} from "@/components/customer/flow-parts";
import { money, Notice } from "@/components/customer/kit";
import { FlowSkeleton } from "@/components/customer/skeletons";
import { IconCalendar, IconCheck } from "@/components/icons";
import { api, cx, Spinner, toast, usePoll } from "@/components/ui";
import { readProfile, writeProfile } from "@/lib/local-identity";
import { ensurePushSubscription, requestNotificationPermission } from "@/lib/push-client";
import { formatSalonDate, formatSalonTime, salonClock, salonDateKey } from "@/lib/salon-time";
import type { PublicState } from "@/lib/public-types";

type SlotsPayload = {
  days: { date: string; weekday: string; dayNum: number; month: string; closed: boolean }[];
  date: string;
  slots: { time: string; label: string; staffIds: number[]; available: boolean }[];
  service: { id: number; name: string; durationMin: number; price: number };
};

/** How often open booking screens re-check the shared slot availability. */
const SLOT_REFRESH_MS = 10000;

export function BookFlow({ slug }: { slug: string }) {
  const router = useRouter();
  const search = useSearchParams();
  const { data } = usePoll<PublicState>(`/api/public/${slug}`, 30000);

  const [serviceId, setServiceId] = useState<number | null>(null);
  const [staffId, setStaffId] = useState<number | null>(null);
  const [date, setDate] = useState<string | null>(null);
  const [slot, setSlot] = useState<string | null>(null);
  const [slotData, setSlotData] = useState<SlotsPayload | null>(null);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [notify, setNotify] = useState(true);
  const [offers, setOffers] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [invalid, setInvalid] = useState<FlowField>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const { features } = useCustomerApp();

  useEffect(() => {
    const profile = readProfile(slug);
    if (profile.name) setName(profile.name);
    if (profile.phone) setPhone(profile.phone);
    const preset = Number(search.get("service"));
    if (preset) setServiceId(preset);
  }, [slug, search]);

  useEffect(() => {
    if (!serviceId && data?.services.length) setServiceId(data.services[0].id);
  }, [data, serviceId]);

  // Latest values for the background refresh, which runs outside render.
  const dateRef = useRef<string | null>(null);
  const slotRef = useRef<string | null>(null);
  const busyRef = useRef(false);
  const loadingRef = useRef(false);
  const requestSeq = useRef(0);
  useEffect(() => {
    dateRef.current = date;
    slotRef.current = slot;
    busyRef.current = busy;
  }, [date, slot, busy]);

  /**
   * Loads slots from the server (the shared source of truth).
   * `silent` is the background refresh: no skeleton, and the current
   * selection is kept unless someone else has just booked it.
   */
  const loadSlots = useCallback(
    async (targetDate?: string, silent = false) => {
      if (!serviceId) return;
      // A visible load is already on its way; a background refresh would only race it.
      if (silent && (loadingRef.current || busyRef.current)) return;
      const seq = ++requestSeq.current;
      if (!silent) {
        loadingRef.current = true;
        setLoadingSlots(true);
      }
      try {
        const params = new URLSearchParams({ serviceId: String(serviceId) });
        if (staffId) params.set("staffId", String(staffId));
        if (targetDate) params.set("date", targetDate);
        const res = await fetch(`/api/public/${slug}/book?${params.toString()}`, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as SlotsPayload;
        // Ignore answers to requests that a newer one has replaced, and
        // background answers that land while the customer is confirming.
        if (seq !== requestSeq.current || (silent && busyRef.current)) return;
        setSlotData(json);
        setDate(json.date);
        if (!silent) {
          setSlot(null);
        } else if (
          slotRef.current &&
          !json.slots.some((s) => s.time === slotRef.current && s.available)
        ) {
          setSlot(null);
          toast("Someone just booked that time. Please pick another slot.", "err");
        }
      } catch {
        if (!silent) toast("Couldn't load available times. Check your connection.", "err");
      } finally {
        if (!silent && seq === requestSeq.current) {
          loadingRef.current = false;
          setLoadingSlots(false);
        }
      }
    },
    [serviceId, staffId, slug],
  );

  useEffect(() => {
    if (serviceId) loadSlots(date ?? undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serviceId, staffId]);

  // Keep slots in step with bookings made on other devices.
  useEffect(() => {
    if (!serviceId) return;
    const refresh = () => {
      if (document.visibilityState === "visible") loadSlots(dateRef.current ?? undefined, true);
    };
    const id = setInterval(refresh, SLOT_REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [serviceId, loadSlots]);

  const service = useMemo(
    () => data?.services.find((s) => s.id === serviceId) ?? null,
    [data, serviceId],
  );

  /** Shows the message, marks the field and brings it into view. */
  const fail = (field: FlowField, message: string) => {
    setError(message);
    setInvalid(field);
    if (field === "name") nameRef.current?.focus();
    else if (field === "phone") phoneRef.current?.focus();
    else if (field) document.getElementById(`step-${field}`)?.scrollIntoView({ behavior: "smooth" });
  };

  const submit = async () => {
    setError(null);
    setInvalid(null);
    if (!serviceId) return fail("service", "Choose a service.");
    if (!slot) return fail("slot", "Pick a time that works for you.");
    if (!name.trim()) return fail("name", "Please add your name.");
    if (phone.replace(/\D/g, "").length < 7) return fail("phone", "Please add a valid phone number.");

    // Ask for alerts while the tap still counts as a user gesture.
    if (notify || offers) requestNotificationPermission();
    setBusy(true);
    busyRef.current = true;
    try {
      const res = await api<{ token: string; customerId: number }>(`/api/public/${slug}/book`, {
        body: { name: name.trim(), phone: phone.trim(), serviceId, staffId, scheduledAt: slot },
      });
      writeProfile(slug, {
        name: name.trim(),
        phone: phone.trim(),
        customerId: res.customerId,
        booking: res.token,
      });
      if (notify || offers) {
        const push = await ensurePushSubscription(slug, res.customerId, {
          queueOptIn: notify,
          bookingOptIn: notify,
          marketingOptIn: offers,
        });
        if (!push.ok && push.status !== "dismissed") toast(push.message, "err");
      }
      router.push(`/s/${slug}/b/${res.token}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
      setBusy(false);
      loadSlots(date ?? undefined);
    }
  };

  if (!data) return <FlowSkeleton />;

  if (!data.salon.acceptingBookings) {
    return (
      <>
        <SalonTopBar
          slug={slug}
          name={data.salon.name}
          logoUrl={data.salon.logoUrl}
          back={{ href: `/s/${slug}`, label: "Back" }}
        />
        <main className="mx-auto flex max-w-xl flex-col items-center px-6 pb-16 pt-16 text-center">
          <span className="grid h-16 w-16 place-items-center rounded-[20px] bg-[var(--brand-tint-2)] text-[var(--brand-text)]">
            <IconCalendar width={28} height={28} />
          </span>
          <h1 className="mt-5 text-[22px] font-semibold tracking-[-0.02em]">Online booking is off right now</h1>
          <p className="mt-2 max-w-sm text-[15px] leading-relaxed text-muted">
            {data.salon.name} is only taking walk-ins today. Join the live queue when you arrive, or give the
            salon a call.
          </p>
          <div className="mt-6 flex w-full max-w-xs flex-col gap-2.5">
            {features.queue ? (
              <Link href={`/s/${slug}/join`} className="btn btn-brand btn-lg w-full">
                Join the live queue
              </Link>
            ) : null}
            {data.salon.phone ? (
              <a href={`tel:${data.salon.phone}`} className="btn btn-quiet btn-lg w-full">
                Call the salon
              </a>
            ) : null}
          </div>
        </main>
      </>
    );
  }

  const todayKey = salonDateKey(new Date());
  const tomorrowKey = salonDateKey(new Date(Date.now() + 86400000));
  const slotGroups = (() => {
    if (!slotData) return [];
    const parts: { label: string; slots: SlotsPayload["slots"] }[] = [
      { label: "Morning", slots: [] },
      { label: "Afternoon", slots: [] },
      { label: "Evening", slots: [] },
    ];
    for (const s of slotData.slots) {
      const hour = salonClock(new Date(s.time)).hour;
      parts[hour < 12 ? 0 : hour < 17 ? 1 : 2].slots.push(s);
    }
    return parts.filter((p) => p.slots.length > 0);
  })();
  const openCount = slotData?.slots.filter((s) => s.available).length ?? 0;
  const staffStep = data.staff.length > 0 ? 1 : 0;

  return (
    <>
      <SalonTopBar
        slug={slug}
        name={data.salon.name}
        logoUrl={data.salon.logoUrl}
        back={{ href: `/s/${slug}`, label: "Back" }}
      />
      <main className="mx-auto max-w-xl px-4">
        <FlowIntro title="Book an appointment" subtitle="Pick a time that suits you — we'll keep the chair free." />

        <Step n={1} title="Choose a service" id="step-service" invalid={invalid === "service"}>
          <ServiceOptions
            services={data.services}
            value={serviceId}
            onChange={setServiceId}
            currency={data.salon.currency}
            label="Service"
          />
        </Step>

        {data.staff.length > 0 ? (
          <Step n={2} title="Barber">
            <StaffOptions staff={data.staff} value={staffId} onChange={setStaffId} anyLabel="Anyone" label="Barber" />
          </Step>
        ) : null}

        <Step
          n={2 + staffStep}
          title="Date & time"
          id="step-slot"
          invalid={invalid === "slot"}
          hint={
            slotData && !loadingSlots
              ? openCount > 0
                ? `${openCount} ${openCount === 1 ? "time" : "times"} free on ${
                    date === todayKey ? "today" : date === tomorrowKey ? "tomorrow" : "this day"
                  }`
                : undefined
              : undefined
          }
        >
          <div role="radiogroup" aria-label="Date" className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
            {slotData
              ? slotData.days.map((d) => {
                  const selected = d.date === date;
                  return (
                    <button
                      key={d.date}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      disabled={d.closed}
                      onClick={() => loadSlots(d.date)}
                      className={cx(
                        "tap flex w-[64px] shrink-0 flex-col items-center rounded-2xl border py-2.5 text-center",
                        selected
                          ? "border-ink bg-ink text-white"
                          : d.closed
                            ? "cursor-not-allowed border-line bg-paper-2 text-faint"
                            : "border-line bg-surface text-ink hover:border-line-2",
                      )}
                    >
                      <span className={cx("text-[12px] font-medium", selected ? "text-white/70" : "text-muted")}>
                        {d.date === todayKey ? "Today" : d.weekday}
                      </span>
                      <span className="num text-[20px] font-semibold leading-tight">{d.dayNum}</span>
                      <span className={cx("text-[11.5px]", selected ? "text-white/60" : "text-faint")}>
                        {d.closed ? "Closed" : d.month}
                      </span>
                    </button>
                  );
                })
              : Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="skeleton h-[78px] w-[64px] shrink-0 rounded-2xl" />
                ))}
          </div>

          <div className="mt-5">
            {loadingSlots ? (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {Array.from({ length: 9 }).map((_, i) => (
                  <div key={i} className="skeleton h-12 rounded-xl" />
                ))}
              </div>
            ) : slotData && slotData.slots.length > 0 ? (
              <div className="space-y-5">
                {slotGroups.map((g) => (
                  <div key={g.label}>
                    <p className="mb-2 text-[13px] font-semibold text-muted">{g.label}</p>
                    <div role="radiogroup" aria-label={`${g.label} times`} className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                      {g.slots.map((s) =>
                        s.available ? (
                          <button
                            key={s.time}
                            type="button"
                            role="radio"
                            aria-checked={slot === s.time}
                            onClick={() => {
                              setSlot(s.time);
                              if (invalid === "slot") {
                                setInvalid(null);
                                setError(null);
                              }
                            }}
                            className={cx(
                              "tap num h-12 rounded-xl border text-[14.5px] font-semibold",
                              slot === s.time
                                ? "border-[var(--brand)] bg-[var(--brand)] text-[var(--brand-fg)] shadow-[0_6px_14px_-8px_var(--brand)]"
                                : "border-line bg-surface text-ink hover:border-[var(--brand-edge)]",
                            )}
                          >
                            {s.label}
                          </button>
                        ) : (
                          <button
                            key={s.time}
                            type="button"
                            disabled
                            aria-label={`${s.label}, booked`}
                            className="num flex h-12 cursor-not-allowed flex-col items-center justify-center rounded-xl border border-dashed border-line bg-paper-2 text-faint"
                          >
                            <span className="text-[13.5px] font-medium leading-tight line-through">{s.label}</span>
                            <span className="text-[11px] leading-tight">Booked</span>
                          </button>
                        ),
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <Notice title="No free slots on this day" icon={<IconCalendar width={20} height={20} />}>
                Try another date, or join the live queue when the salon is open.
              </Notice>
            )}
          </div>
        </Step>

        <Step n={3 + staffStep} title="Your details" invalid={invalid === "name" || invalid === "phone"}>
          <DetailsFields
            name={name}
            phone={phone}
            onName={(v) => {
              setName(v);
              if (invalid === "name") setInvalid(null);
            }}
            onPhone={(v) => {
              setPhone(v);
              if (invalid === "phone") setInvalid(null);
            }}
            invalid={invalid}
            nameRef={nameRef}
            phoneRef={phoneRef}
          />
          <AlertOptions
            notify={notify}
            onNotify={setNotify}
            notifyTitle="Remind me before my appointment"
            notifyHint="Booking confirmations and reminders."
            offers={offers}
            onOffers={setOffers}
            salonName={data.salon.name}
            offersHint="You can turn this off anytime."
          />
        </Step>

        <div className="app-bottom-space-lg" />
      </main>

      <ActionBar
        error={error}
        summary={
          slot && service ? (
            <>
              <p className="truncate text-[14px] font-semibold">
                {formatSalonDate(new Date(slot), { weekday: "short", day: "numeric", month: "short" })}
                {" · "}
                {formatSalonTime(new Date(slot))}
              </p>
              <p className="num truncate text-[12.5px] text-muted">
                {service.name} · {service.durationMin} min · {money(service.price, data.salon.currency)}
              </p>
            </>
          ) : (
            <p className="text-[13.5px] leading-snug text-muted">Select a time to continue</p>
          )
        }
      >
        <button className="btn btn-brand btn-lg shrink-0" onClick={submit} disabled={busy || !slot}>
          {busy ? <Spinner /> : <IconCheck width={16} height={16} />}
          {busy ? "Booking…" : "Confirm"}
        </button>
      </ActionBar>
    </>
  );
}
