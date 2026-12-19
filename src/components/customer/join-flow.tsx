"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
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
import { Notice } from "@/components/customer/kit";
import { FlowSkeleton } from "@/components/customer/skeletons";
import { IconClock, IconInfo, IconScissors, IconUsers } from "@/components/icons";
import { api, Spinner, toast, usePoll } from "@/components/ui";
import { readProfile, writeProfile } from "@/lib/local-identity";
import { ensurePushSubscription, requestNotificationPermission } from "@/lib/push-client";
import type { PublicState } from "@/lib/public-types";
import { clockLabel, humanDuration } from "@/lib/time";

export function JoinFlow({ slug }: { slug: string }) {
  const router = useRouter();
  const search = useSearchParams();
  const { features } = useCustomerApp();
  const { data } = usePoll<PublicState>(`/api/public/${slug}`, 10000);

  const [serviceId, setServiceId] = useState<number | null>(null);
  const [staffId, setStaffId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [notify, setNotify] = useState(true);
  const [offers, setOffers] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [invalid, setInvalid] = useState<FlowField>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const profile = readProfile(slug);
    if (profile.name) setName(profile.name);
    if (profile.phone) setPhone(profile.phone);
    const preset = Number(search.get("service"));
    if (preset) setServiceId(preset);
  }, [slug, search]);

  const service = useMemo(
    () => data?.services.find((s) => s.id === serviceId) ?? null,
    [data, serviceId],
  );

  const eta = useMemo(() => {
    if (!data) return null;
    const mins = data.queue.nextOpeningInMin;
    const at = new Date(Date.now() + mins * 60000);
    return { mins, label: clockLabel(at) };
  }, [data]);

  if (!data) return <FlowSkeleton />;

  const blocked =
    !data.open || data.queue.status !== "open" || data.queue.full
      ? !data.open
        ? "The salon is closed right now."
        : data.queue.status === "paused"
          ? "The queue is paused for a few minutes."
          : data.queue.status === "closed"
            ? "The live queue is closed for today."
            : "The queue is full right now."
      : null;

  /** Shows the message, marks the field and brings it into view. */
  const fail = (field: FlowField, message: string) => {
    setError(message);
    setInvalid(field);
    if (field === "name") nameRef.current?.focus();
    else if (field === "phone") phoneRef.current?.focus();
    else if (field === "service") document.getElementById("step-service")?.scrollIntoView({ behavior: "smooth" });
  };

  const submit = async () => {
    setError(null);
    setInvalid(null);
    if (!serviceId) return fail("service", "Choose the service you'd like.");
    if (!name.trim()) return fail("name", "Please add your name.");
    if (phone.replace(/\D/g, "").length < 7) return fail("phone", "Please add a valid phone number.");

    // Ask for alerts while the tap still counts as a user gesture.
    if (notify || offers) requestNotificationPermission();
    setBusy(true);
    try {
      const res = await api<{ token: string; customerId?: number; alreadyInQueue?: boolean }>(
        `/api/public/${slug}/queue`,
        // The ticket this phone already holds, if any; the server only returns an
        // existing place in line to the device that owns it.
        { body: { name: name.trim(), phone: phone.trim(), serviceId, staffId, ticket: readProfile(slug).ticket ?? null } },
      );
      writeProfile(slug, {
        name: name.trim(),
        phone: phone.trim(),
        ticket: res.token,
        customerId: res.customerId,
      });

      if (res.customerId && (notify || offers)) {
        // Requests permission AND registers a real push subscription, so the
        // customer gets alerted even after closing the page.
        const push = await ensurePushSubscription(slug, res.customerId, {
          queueOptIn: notify,
          bookingOptIn: notify,
          marketingOptIn: offers,
        });
        if (!push.ok && push.status !== "dismissed") toast(push.message, "err");
      }

      if (res.alreadyInQueue) toast("You're already in the queue — here's your ticket.");
      router.push(`/s/${slug}/q/${res.token}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
      setBusy(false);
    }
  };

  const onShift = data.staff.filter((m) => m.onShift);
  const nothingWaiting = data.queue.waiting === 0 && data.queue.serving === 0;

  return (
    <>
      <SalonTopBar
        slug={slug}
        name={data.salon.name}
        logoUrl={data.salon.logoUrl}
        back={{ href: `/s/${slug}`, label: "Back" }}
      />
      <main className="mx-auto max-w-xl px-4">
        <FlowIntro title="Join the queue" subtitle="Takes about 20 seconds. We'll hold your place and keep you updated.">
          {!blocked ? (
            <div className="card mt-5 grid grid-cols-2 divide-x divide-line">
              <div className="flex items-center gap-3 px-4 py-3.5">
                <IconUsers width={20} height={20} className="shrink-0 text-[var(--brand-text)]" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="num text-[17px] font-semibold leading-tight">{data.queue.waiting}</p>
                  <p className="text-[12.5px] text-muted">waiting now</p>
                </div>
              </div>
              <div className="flex items-center gap-3 px-4 py-3.5">
                <IconClock width={20} height={20} className="shrink-0 text-[var(--brand-text)]" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="num truncate text-[17px] font-semibold leading-tight">
                    {nothingWaiting ? "No wait" : `~${humanDuration(data.queue.nextOpeningInMin)}`}
                  </p>
                  <p className="truncate text-[12.5px] text-muted">
                    {nothingWaiting ? "Walk right in" : `next chair ~${data.queue.nextOpeningLabel}`}
                  </p>
                </div>
              </div>
            </div>
          ) : null}
        </FlowIntro>

        {blocked ? (
          <div className="mt-5">
            <Notice
              tone="warn"
              title={blocked}
              icon={<IconInfo width={20} height={20} />}
              action={
                features.bookings ? (
                  <Link href={`/s/${slug}/book`} className="btn btn-primary btn-sm">
                    Book for later
                  </Link>
                ) : null
              }
            >
              {features.bookings
                ? "You can still book an appointment for a time that suits you."
                : "Please check back soon or call the salon."}
            </Notice>
          </div>
        ) : null}

        <Step n={1} title="Choose a service" id="step-service" invalid={invalid === "service"}>
          <ServiceOptions
            services={data.services}
            value={serviceId}
            onChange={(id) => {
              setServiceId(id);
              if (invalid === "service") {
                setInvalid(null);
                setError(null);
              }
            }}
            currency={data.salon.currency}
            label="Service"
          />
        </Step>

        {data.staff.length > 0 ? (
          <Step n={2} title="Preferred barber" hint="Picking a specific barber can mean a slightly longer wait.">
            <StaffOptions staff={onShift} value={staffId} onChange={setStaffId} anyLabel="Anyone free" label="Barber" />
          </Step>
        ) : null}

        <Step n={data.staff.length > 0 ? 3 : 2} title="Your details" invalid={invalid === "name" || invalid === "phone"}>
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
            notifyTitle="Tell me when my turn is close"
            notifyHint="Queue updates and booking reminders only."
            offers={offers}
            onOffers={setOffers}
            salonName={data.salon.name}
            offersHint="Occasional discounts. Separate from queue alerts."
          />
        </Step>

        <div className="app-bottom-space-lg" />
      </main>

      <ActionBar
        error={error}
        summary={
          service && eta ? (
            <>
              <p className="truncate text-[14px] font-semibold">
                {service.name} · {service.durationMin} min
              </p>
              <p className="num truncate text-[12.5px] text-muted">
                Turn around {eta.label} ({humanDuration(eta.mins)} wait)
              </p>
            </>
          ) : (
            <p className="flex items-center gap-1.5 text-[13.5px] leading-snug text-muted">
              <IconScissors width={15} height={15} className="shrink-0" aria-hidden="true" />
              Choose a service to see your turn
            </p>
          )
        }
      >
        <button className="btn btn-brand btn-lg shrink-0" onClick={submit} disabled={busy || Boolean(blocked)}>
          {busy ? <Spinner /> : null}
          {busy ? "Joining…" : "Join queue"}
        </button>
      </ActionBar>
    </>
  );
}
