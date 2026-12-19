"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useCustomerApp } from "@/components/customer/app-shell";
import { SalonTopBar } from "@/components/customer/chrome";
import { directionsUrl, money } from "@/components/customer/kit";
import { TicketSkeleton } from "@/components/customer/skeletons";
import { IconBellOff, IconCheck, IconChevronRight, IconNavigation, IconPhone, IconScissors } from "@/components/icons";
import { api, cx, Modal, Spinner, toast, usePoll } from "@/components/ui";
import { peek } from "@/components/customer/notification-peek";
import { clearTicket, readProfile } from "@/lib/local-identity";
import { showLocalAlert } from "@/lib/push-client";
import { stageCopy } from "@/lib/queue-engine";
import type { PublicState, TicketState } from "@/lib/public-types";

const STAGES = [
  { key: "waiting", label: "In queue" },
  { key: "soon", label: "Almost" },
  { key: "next", label: "You're next" },
  { key: "serving", label: "In chair" },
] as const;

const STAGE_HEAD: Record<string, string> = {
  waiting: "You're in the queue",
  soon: "Your turn is getting closer",
  next: "You're next — head over now",
  serving: "You're in the chair",
};

export function TicketScreen({ slug, token }: { slug: string; token: string }) {
  const router = useRouter();
  const { data, error, refresh } = usePoll<TicketState>(`/api/public/${slug}/queue/${token}`, 5000, {
    // Keeps watching in a background tab: the turn alert below depends on it.
    background: true,
  });
  const [leaving, setLeaving] = useState(false);
  const [showLeave, setShowLeave] = useState(false);
  const [showChange, setShowChange] = useState(false);
  const [services, setServices] = useState<PublicState["services"]>([]);
  const lastStage = useRef<string | null>(null);
  const lastAhead = useRef<number | null>(null);
  const { features } = useCustomerApp();
  const [currency, setCurrency] = useState("INR");
  const [alertsOff, setAlertsOff] = useState(false);

  useEffect(() => {
    if (typeof Notification === "undefined") return;
    setAlertsOff(Notification.permission !== "granted");
  }, []);

  useEffect(() => {
    fetch(`/api/public/${slug}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d: PublicState) => {
        setServices(d.services);
        if (d.salon?.currency) setCurrency(d.salon.currency);
      })
      .catch(() => undefined);
  }, [slug]);

  // Local notification when the customer's stage advances.
  useEffect(() => {
    const entry = data?.entry;
    if (!entry) return;
    const stage = entry.stage;
    if (lastStage.current && lastStage.current !== stage && stage !== "waiting") {
      const copy = stageCopy(stage, data.salon.name, entry.ahead, entry.waitMin);
      // In-app presentation mirrors the native notification design.
      peek({
        salonName: data.salon.name,
        logoUrl: data.salon.logoUrl,
        iconUrl: `/s/${slug}/icon.svg`,
        title: copy.title,
        body: copy.body,
        kind: "queue",
      });
      // System notification via the service worker (Android rejects `new Notification()`).
      void showLocalAlert(copy.title, {
        body: copy.body,
        icon: data.salon.logoUrl || `/s/${slug}/icon.svg`,
        badge: `/s/${slug}/icon.svg`,
        tag: `hairq-${token}`,
        data: { url: `/s/${slug}/q/${token}`, type: "queue" },
      });
    }
    lastStage.current = stage;
    lastAhead.current = entry.ahead;
  }, [data, slug, token]);

  const leave = async () => {
    setLeaving(true);
    try {
      await api(`/api/public/${slug}/queue/${token}`, { method: "DELETE" });
      clearTicket(slug);
      toast("You've left the queue.");
      router.push(`/s/${slug}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't leave the queue.", "err");
      setLeaving(false);
      setShowLeave(false);
    }
  };

  const changeService = async (serviceId: number) => {
    try {
      await api(`/api/public/${slug}/queue/${token}`, { method: "PATCH", body: { serviceId } });
      toast("Service updated — your estimate has been recalculated.");
      setShowChange(false);
      refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't change the service.", "err");
    }
  };

  if (!data) {
    if (error) {
      return (
        <main className="mx-auto max-w-xl px-6 py-24 text-center">
          <p className="text-[16px] font-semibold">{error}</p>
          <Link href={`/s/${slug}`} className="btn btn-quiet mt-6">
            Back to the salon
          </Link>
        </main>
      );
    }
    return <TicketSkeleton />;
  }

  const directions = directionsUrl(data.salon);

  if (!data.active || !data.entry) {
    const done = data.status === "completed";
    return (
      <>
        <SalonTopBar
          slug={slug}
          name={data.salon.name}
          logoUrl={data.salon.logoUrl}
          back={{ href: `/s/${slug}`, label: "Back" }}
          title="Your ticket"
        />
        <main className="mx-auto flex max-w-xl flex-col items-center px-6 pt-16 text-center">
          <span
            className={cx(
              "grid h-16 w-16 place-items-center rounded-[20px]",
              done ? "bg-[var(--brand)] text-[var(--brand-fg)]" : "bg-[var(--brand-tint-2)] text-[var(--brand-text)]",
            )}
          >
            {done ? <IconCheck width={28} height={28} strokeWidth={2.2} /> : <IconScissors width={26} height={26} />}
          </span>
          <h2 className="mt-5 text-[23px] font-semibold tracking-[-0.02em]">
            {done ? "Thanks for coming in" : "You're no longer in the queue"}
          </h2>
          <p className="mt-2 max-w-xs text-[15px] leading-relaxed text-muted">
            {done
              ? `We hope you liked the ${data.serviceName?.toLowerCase() ?? "service"}. Book your next visit in a tap.`
              : "Your place was released. You can join again whenever you're ready."}
          </p>
          <div className="mt-7 flex w-full max-w-xs flex-col gap-2.5">
            {features.bookings ? (
              <Link href={`/s/${slug}/book`} className="btn btn-brand btn-lg w-full">
                Book next visit
              </Link>
            ) : null}
            {!done && features.queue ? (
              <Link href={`/s/${slug}/join`} className="btn btn-quiet btn-lg w-full">
                Join the queue again
              </Link>
            ) : null}
            <Link href={`/s/${slug}`} className="btn btn-ghost btn-lg w-full">
              Salon home
            </Link>
          </div>
          <div className="app-bottom-space" />
        </main>
      </>
    );
  }

  const entry = data.entry;
  const serving = entry.status === "serving";
  const stageIdx = Math.max(0, STAGES.findIndex((s) => s.key === entry.stage));
  const queueInfo = data.queue?.status === "open" ? data.queue : null;

  return (
    <>
      <SalonTopBar
        slug={slug}
        name={data.salon.name}
        logoUrl={data.salon.logoUrl}
        back={{ href: `/s/${slug}`, label: "Salon" }}
        title="Your ticket"
      />

      <main className="mx-auto max-w-xl px-4">
        {/* ------------------------------------------------- ticket card */}
        <section className="rise mt-3 overflow-hidden rounded-[24px] bg-ink text-white shadow-[var(--shadow-float)]" aria-live="polite">
          <div className="px-5 pb-5 pt-4">
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 text-[13px] font-semibold text-white/80">
                <span className="relative flex h-2 w-2">
                  <span className="live-ring absolute inline-flex h-full w-full rounded-full bg-[#7FC6A6]" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-[#7FC6A6]" />
                </span>
                {STAGE_HEAD[entry.stage] ?? STAGE_HEAD.waiting}
              </span>
              <span className="text-[12px] text-white/45">Updates live</span>
            </div>

            {serving ? (
              <div className="mt-5 flex items-center gap-4">
                <span className="grid h-16 w-16 shrink-0 place-items-center rounded-[20px] bg-[var(--brand)] text-[var(--brand-fg)]">
                  <IconScissors width={28} height={28} />
                </span>
                <div>
                  <p className="text-[28px] font-semibold leading-tight tracking-[-0.03em]">It&apos;s your turn</p>
                  <p className="mt-1 text-[14px] text-white/65">
                    {entry.staffName ? `${entry.staffName} is with you now.` : "Your barber is with you now."}
                  </p>
                </div>
              </div>
            ) : (
              <div className="mt-4 flex items-end justify-between gap-4">
                <div>
                  <p className="text-[13px] text-white/55">Your place</p>
                  <p className="num text-[64px] font-semibold leading-[0.95] tracking-[-0.045em]">#{entry.position}</p>
                </div>
                <div className="pb-1.5 text-right">
                  <p className="text-[15px] font-semibold leading-tight">
                    {entry.ahead === 0
                      ? "You're next in line"
                      : `${entry.ahead} ${entry.ahead === 1 ? "customer" : "customers"} ahead`}
                  </p>
                  <p className="num mt-1 text-[13px] text-white/60">Est. wait {entry.waitLabel}</p>
                </div>
              </div>
            )}

            {/* Stage tracker */}
            <ol className="mt-5 grid grid-cols-4 gap-1.5" aria-label="Progress">
              {STAGES.map((s, i) => {
                const reached = i <= stageIdx;
                const current = i === stageIdx;
                return (
                  <li key={s.key} aria-current={current ? "step" : undefined}>
                    <span
                      className={cx(
                        "block h-1.5 rounded-full transition-colors duration-500",
                        reached ? "bg-[var(--brand)]" : "bg-white/12",
                      )}
                    />
                    <span
                      className={cx(
                        "mt-1.5 block truncate text-[11.5px] font-medium",
                        current ? "text-white" : reached ? "text-white/60" : "text-white/35",
                      )}
                    >
                      {s.label}
                    </span>
                  </li>
                );
              })}
            </ol>

            {!serving ? (
              <>
                <div className="mt-4 flex items-center justify-between rounded-2xl bg-white/[0.06] px-4 py-3.5">
                  <span className="text-[13.5px] text-white/60">Estimated turn</span>
                  <span className="num text-[17px] font-semibold">Around {entry.turnLabel}</span>
                </div>
                <p className="mt-2.5 text-[12.5px] leading-snug text-white/45">
                  Estimates move with the chair — we&apos;ll update this automatically if things run early or late.
                </p>
              </>
            ) : null}
          </div>
        </section>

        {alertsOff && !serving ? (
          <Link
            href={`/s/${slug}/me`}
            className="tap mt-3 flex items-center gap-3 rounded-2xl border border-[#ecdcb8] bg-amber-soft px-4 py-3"
          >
            <IconBellOff width={19} height={19} className="shrink-0 text-[#7d570f]" aria-hidden="true" />
            <span className="min-w-0 flex-1 text-[13.5px] leading-snug text-ink-2">
              <span className="font-semibold text-[#7d570f]">Turn alerts are off.</span> Keep this page open, or turn
              on alerts.
            </span>
            <IconChevronRight width={17} height={17} className="shrink-0 text-[#7d570f]" aria-hidden="true" />
          </Link>
        ) : null}

        {/* ----------------------------------------------------- details */}
        <section className="card mt-4 overflow-hidden" aria-label="Ticket details">
          <Row label="Service" value={`${entry.serviceName} · ${entry.durationMin} min`} />
          <Row label="Barber" value={entry.staffName ?? "First one free"} />
          <Row label="Name" value={entry.customerName} />
          <Row
            label="Salon"
            value={
              queueInfo
                ? `Open · ${queueInfo.chairCount} ${queueInfo.chairCount === 1 ? "chair" : "chairs"} working`
                : "Queue paused"
            }
            last
          />
        </section>

        {/* ----------------------------------------------------- actions */}
        {data.salon.phone || directions ? (
          <section className="mt-3 grid grid-cols-2 gap-2.5">
            {data.salon.phone ? (
              <a href={`tel:${data.salon.phone}`} className="btn btn-quiet btn-lg">
                <IconPhone width={17} height={17} />
                Call salon
              </a>
            ) : null}
            {directions ? (
              <a href={directions} target="_blank" rel="noreferrer" className="btn btn-quiet btn-lg">
                <IconNavigation width={17} height={17} />
                Directions
              </a>
            ) : null}
          </section>
        ) : null}

        {!serving ? (
          <section className="card mt-3 divide-y divide-line overflow-hidden">
            {data.salon.allowServiceChange ? (
              <button
                className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-paper-2"
                onClick={() => setShowChange(true)}
              >
                <IconScissors width={18} height={18} className="shrink-0 text-muted" aria-hidden="true" />
                <span className="flex-1 text-[14.5px] font-medium">Change service</span>
                <IconChevronRight width={17} height={17} className="text-faint" aria-hidden="true" />
              </button>
            ) : null}
            <button
              className="flex w-full items-center gap-3 px-4 py-3.5 text-left text-rose transition-colors hover:bg-rose-soft"
              onClick={() => setShowLeave(true)}
            >
              <span className="flex-1 text-[14.5px] font-medium">Leave queue</span>
              <IconChevronRight width={17} height={17} className="opacity-60" aria-hidden="true" />
            </button>
          </section>
        ) : null}

        <p className="mt-5 px-4 text-center text-[13px] leading-relaxed text-muted">
          Your place is saved on this phone.{" "}
          <Link href={`/s/${slug}/me#updates`} className="font-medium text-ink-2 underline underline-offset-2">
            See your updates
          </Link>
        </p>
        <div className="app-bottom-space" />
      </main>

      <Modal
        open={showLeave}
        onClose={() => setShowLeave(false)}
        title="Leave the queue?"
        description="Your place will be given to the next customer."
        footer={
          <>
            <button className="btn btn-quiet" onClick={() => setShowLeave(false)}>
              Stay in queue
            </button>
            <button className="btn btn-danger" onClick={leave} disabled={leaving}>
              {leaving ? <Spinner /> : null} Leave queue
            </button>
          </>
        }
      >
        <p className="text-[14.5px] leading-relaxed text-ink-2">
          You&apos;re currently #{entry.position} with an estimated turn around {entry.turnLabel}. If you rejoin
          later you&apos;ll start at the back of the line.
        </p>
      </Modal>

      <Modal
        open={showChange}
        onClose={() => setShowChange(false)}
        title="Change your service"
        description="Your estimated turn will be recalculated instantly."
      >
        <div className="space-y-2">
          {services.map((s) => {
            const current = s.id === entry.serviceId;
            return (
              <button
                key={s.id}
                onClick={() => changeService(s.id)}
                aria-current={current || undefined}
                className={cx(
                  "tap flex w-full items-center gap-3 rounded-2xl border px-4 py-3.5 text-left",
                  current
                    ? "border-[var(--brand)] bg-[var(--brand-tint)] shadow-[0_0_0_1px_var(--brand)]"
                    : "border-line hover:bg-paper-2",
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-medium">{s.name}</span>
                  <span className="num block text-[13px] text-muted">
                    {s.durationMin} min{current ? " · current" : ""}
                  </span>
                </span>
                <span className="num text-[15px] font-semibold">{money(s.price, currency)}</span>
              </button>
            );
          })}
        </div>
      </Modal>
    </>
  );
}

function Row({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return (
    <div className={cx("flex items-center justify-between gap-4 px-4 py-3.5 text-[14.5px]", !last && "border-b border-line")}>
      <span className="shrink-0 text-muted">{label}</span>
      <span className="min-w-0 truncate text-right font-medium">{value}</span>
    </div>
  );
}
