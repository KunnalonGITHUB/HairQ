"use client";

import { useMemo, type ReactNode, type RefObject } from "react";
import { Avatar, money, SwitchRow } from "@/components/customer/kit";
import { IconBell, IconCheck, IconClock, IconTag, IconUsers } from "@/components/icons";
import { cx } from "@/components/ui";
import type { PublicService, PublicStaff } from "@/lib/public-types";

/* Shared pieces of the join-the-queue and book-an-appointment flows. Presentation only. */

export type FlowField = "service" | "slot" | "name" | "phone" | null;

export function FlowIntro({ title, subtitle, children }: { title: string; subtitle: string; children?: ReactNode }) {
  return (
    <div className="pt-5">
      <h1 className="text-[26px] font-semibold leading-[1.15] tracking-[-0.025em]">{title}</h1>
      <p className="mt-1.5 text-[15px] leading-snug text-muted">{subtitle}</p>
      {children}
    </div>
  );
}

export function Step({
  n,
  title,
  hint,
  id,
  invalid,
  children,
}: {
  n: number;
  title: string;
  hint?: ReactNode;
  id?: string;
  invalid?: boolean;
  children: ReactNode;
}) {
  return (
    <section id={id} className="mt-8 scroll-mt-20" aria-labelledby={id ? `${id}-title` : undefined}>
      <div className="mb-3 flex items-center gap-2.5">
        <span
          className={cx(
            "num grid h-6 w-6 shrink-0 place-items-center rounded-full text-[12.5px] font-bold",
            invalid ? "bg-rose text-white" : "bg-ink text-white",
          )}
          aria-hidden="true"
        >
          {n}
        </span>
        <h2 id={id ? `${id}-title` : undefined} className="text-[17px] font-semibold tracking-[-0.015em]">
          {title}
        </h2>
      </div>
      {hint ? <p className="-mt-1.5 mb-3 pl-[34px] text-[13px] leading-snug text-muted">{hint}</p> : null}
      {children}
    </section>
  );
}

export function ServiceOptions({
  services,
  value,
  onChange,
  currency,
  label,
}: {
  services: PublicService[];
  value: number | null;
  onChange: (id: number) => void;
  currency: string;
  label: string;
}) {
  const groups = useMemo(() => {
    const map = new Map<string, PublicService[]>();
    for (const s of services) map.set(s.category, [...(map.get(s.category) ?? []), s]);
    return [...map.entries()];
  }, [services]);

  return (
    <div role="radiogroup" aria-label={label} className="space-y-4">
      {groups.map(([category, list]) => (
        <div key={category}>
          {groups.length > 1 ? <p className="mb-2 px-1 text-[13px] font-semibold text-muted">{category}</p> : null}
          <div className="space-y-2">
            {list.map((s) => {
              const selected = value === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onChange(s.id)}
                  className={cx(
                    "tap flex w-full items-center gap-3 rounded-2xl border bg-surface px-4 py-3.5 text-left",
                    selected
                      ? "border-[var(--brand)] bg-[var(--brand-tint)] shadow-[0_0_0_1px_var(--brand)]"
                      : "border-line hover:border-line-2",
                  )}
                >
                  <span
                    className={cx(
                      "grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 transition-colors",
                      selected ? "border-[var(--brand)] bg-[var(--brand)] text-[var(--brand-fg)]" : "border-line-2",
                    )}
                    aria-hidden="true"
                  >
                    {selected ? <IconCheck width={13} height={13} strokeWidth={2.6} /> : null}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-medium leading-snug">{s.name}</span>
                    <span className="mt-0.5 flex items-center gap-1 text-[13px] text-muted">
                      <IconClock width={13} height={13} aria-hidden="true" />
                      <span className="num">{s.durationMin} min</span>
                    </span>
                  </span>
                  <span className="num shrink-0 text-[15px] font-semibold">{money(s.price, currency)}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

export function StaffOptions({
  staff,
  value,
  onChange,
  anyLabel,
  label,
}: {
  staff: PublicStaff[];
  value: number | null;
  onChange: (id: number | null) => void;
  anyLabel: string;
  label: string;
}) {
  const options: { id: number | null; name: string; role?: string; photoUrl?: string | null }[] = [
    { id: null, name: anyLabel },
    ...staff.map((m) => ({ id: m.id, name: m.name, role: m.role, photoUrl: m.photoUrl })),
  ];
  return (
    <div role="radiogroup" aria-label={label} className="no-scrollbar -mx-4 flex gap-2.5 overflow-x-auto px-4 pb-1">
      {options.map((o) => {
        const selected = value === o.id;
        return (
          <button
            key={o.id ?? "any"}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(o.id)}
            className={cx(
              "tap flex w-[96px] shrink-0 flex-col items-center rounded-2xl border bg-surface px-2 pb-3 pt-3.5 text-center",
              selected
                ? "border-[var(--brand)] bg-[var(--brand-tint)] shadow-[0_0_0_1px_var(--brand)]"
                : "border-line hover:border-line-2",
            )}
          >
            {o.id === null ? (
              <span className="grid h-12 w-12 place-items-center rounded-full bg-paper text-ink-2" aria-hidden="true">
                <IconUsers width={21} height={21} />
              </span>
            ) : (
              <Avatar name={o.name} src={o.photoUrl} size={48} />
            )}
            <span className="mt-2 w-full truncate text-[13.5px] font-semibold leading-tight">{o.name}</span>
            <span className="w-full truncate text-[12px] leading-tight text-muted">{o.role ?? "Fastest"}</span>
          </button>
        );
      })}
    </div>
  );
}

export function DetailsFields({
  name,
  phone,
  onName,
  onPhone,
  invalid,
  nameRef,
  phoneRef,
}: {
  name: string;
  phone: string;
  onName: (v: string) => void;
  onPhone: (v: string) => void;
  invalid: FlowField;
  nameRef: RefObject<HTMLInputElement | null>;
  phoneRef: RefObject<HTMLInputElement | null>;
}) {
  return (
    <div className="space-y-3.5">
      <div>
        <label htmlFor="cust-name" className="mb-1.5 block text-[13.5px] font-medium text-ink-2">
          Your name
        </label>
        <input
          id="cust-name"
          ref={nameRef}
          className="field"
          placeholder="e.g. Rahul Sharma"
          value={name}
          onChange={(e) => onName(e.target.value)}
          autoComplete="name"
          autoCapitalize="words"
          enterKeyHint="next"
          aria-invalid={invalid === "name" || undefined}
        />
      </div>
      <div>
        <label htmlFor="cust-phone" className="mb-1.5 block text-[13.5px] font-medium text-ink-2">
          Mobile number
        </label>
        <input
          id="cust-phone"
          ref={phoneRef}
          type="tel"
          className="field num"
          placeholder="e.g. 98765 43210"
          value={phone}
          onChange={(e) => onPhone(e.target.value)}
          inputMode="tel"
          autoComplete="tel"
          enterKeyHint="done"
          aria-invalid={invalid === "phone" || undefined}
          aria-describedby="cust-phone-hint"
        />
        <p id="cust-phone-hint" className="mt-1.5 text-[12.5px] text-muted">
          Used to find your visits and to reach you about this visit.
        </p>
      </div>
    </div>
  );
}

export function AlertOptions({
  notify,
  onNotify,
  notifyTitle,
  notifyHint,
  offers,
  onOffers,
  salonName,
  offersHint,
}: {
  notify: boolean;
  onNotify: (v: boolean) => void;
  notifyTitle: string;
  notifyHint: string;
  offers: boolean;
  onOffers: (v: boolean) => void;
  salonName: string;
  offersHint: string;
}) {
  return (
    <div className="card mt-4 divide-y divide-line px-4">
      <SwitchRow
        icon={<IconBell width={18} height={18} />}
        title={notifyTitle}
        hint={notifyHint}
        checked={notify}
        onChange={onNotify}
      />
      <SwitchRow
        icon={<IconTag width={18} height={18} />}
        title={`Offers from ${salonName}`}
        hint={offersHint}
        checked={offers}
        onChange={onOffers}
      />
    </div>
  );
}

/** Fixed bottom bar holding the flow's summary, any error and the main action. */
export function ActionBar({ summary, error, children }: { summary: ReactNode; error?: string | null; children: ReactNode }) {
  return (
    <div className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 backdrop-blur-xl">
      <div className="mx-auto max-w-xl px-4 pb-3 pt-3">
        {error ? (
          <p role="alert" className="rise mb-2.5 rounded-xl bg-rose-soft px-3.5 py-2.5 text-[13.5px] font-medium text-rose">
            {error}
          </p>
        ) : null}
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">{summary}</div>
          {children}
        </div>
      </div>
    </div>
  );
}
