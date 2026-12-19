"use client";

import type { ReactNode } from "react";
import { cx, toast } from "@/components/ui";

/* Small building blocks shared by the customer app screens. Presentation only. */

export function money(amount: number, currency: string) {
  const symbol = currency === "INR" ? "₹" : currency === "USD" ? "$" : "";
  return `${symbol}${amount.toLocaleString("en-IN")}`;
}

export function initialsOf(name: string) {
  return (
    name
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase())
      .join("") || "•"
  );
}

/** Directions link: the salon's own maps link, else a map search for its address. */
export function directionsUrl(salon: { mapsUrl?: string | null; address?: string | null }): string | null {
  if (salon.mapsUrl) return salon.mapsUrl;
  if (salon.address) return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(salon.address)}`;
  return null;
}

export function whatsappUrl(number: string | null | undefined): string | null {
  const digits = (number ?? "").replace(/\D/g, "");
  return digits ? `https://wa.me/${digits}` : null;
}

export function instagramUrl(handle: string | null | undefined): string | null {
  const value = (handle ?? "").trim();
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  return `https://instagram.com/${value.replace(/^@/, "")}`;
}

/** Native share sheet where available, otherwise copy the link. */
export async function shareLink(title: string, text: string, url: string) {
  const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
  if (nav.share) {
    try {
      await nav.share({ title, text, url });
      return;
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast("Link copied.");
  } catch {
    toast("Couldn't share this link.", "err");
  }
}

export function SectionHeader({
  title,
  hint,
  action,
  id,
}: {
  title: string;
  hint?: ReactNode;
  action?: ReactNode;
  id?: string;
}) {
  return (
    <div id={id} className="mb-3 flex scroll-mt-24 items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-[17px] font-semibold leading-tight tracking-[-0.015em] text-ink">{title}</h2>
        {hint ? <p className="mt-0.5 text-[13px] leading-snug text-muted">{hint}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        "relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)] disabled:opacity-50",
        checked ? "bg-[var(--brand)]" : "bg-line-2",
      )}
    >
      <span
        className={cx(
          "absolute top-0.5 h-6 w-6 rounded-full bg-white shadow-[0_1px_3px_rgba(25,20,17,.25)] transition-transform duration-200",
          checked ? "translate-x-[22px]" : "translate-x-0.5",
        )}
      />
    </button>
  );
}

/** A labelled row with a switch, used for alert preferences. */
export function SwitchRow({
  title,
  hint,
  checked,
  onChange,
  icon,
}: {
  title: string;
  hint?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  icon?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 py-3">
      {icon ? (
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-paper text-ink-2" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <span className="min-w-0 flex-1">
        <span className="block text-[14.5px] font-medium leading-snug text-ink">{title}</span>
        {hint ? <span className="block text-[13px] leading-snug text-muted">{hint}</span> : null}
      </span>
      <Switch checked={checked} onChange={onChange} label={title} />
    </div>
  );
}

export function Avatar({
  name,
  src,
  size = 44,
  className,
}: {
  name: string;
  src?: string | null;
  size?: number;
  className?: string;
}) {
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        style={{ width: size, height: size }}
        className={cx("shrink-0 rounded-full object-cover", className)}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }}
      className={cx(
        "grid shrink-0 place-items-center rounded-full bg-[var(--brand-tint-2)] font-semibold text-[var(--brand-text)]",
        className,
      )}
    >
      {initialsOf(name)}
    </span>
  );
}

/** Notice card used for empty, blocked and error states. */
export function Notice({
  tone = "neutral",
  title,
  children,
  action,
  icon,
}: {
  tone?: "neutral" | "warn" | "error" | "brand";
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  const tones = {
    neutral: "border-line bg-surface",
    warn: "border-[#ecdcb8] bg-amber-soft",
    error: "border-[#f0d7d5] bg-rose-soft",
    brand: "border-[var(--brand-edge)] bg-[var(--brand-tint)]",
  } as const;
  const titleTone = {
    neutral: "text-ink",
    warn: "text-[#7d570f]",
    error: "text-rose",
    brand: "text-[var(--brand-text)]",
  } as const;
  return (
    <div className={cx("flex gap-3 rounded-2xl border p-4", tones[tone])} role={tone === "error" ? "alert" : undefined}>
      {icon ? <span className={cx("mt-0.5 shrink-0", titleTone[tone])}>{icon}</span> : null}
      <div className="min-w-0 flex-1">
        <p className={cx("text-[14.5px] font-semibold leading-snug", titleTone[tone])}>{title}</p>
        {children ? <div className="mt-1 text-[13.5px] leading-relaxed text-ink-2">{children}</div> : null}
        {action ? <div className="mt-3 flex flex-wrap gap-2">{action}</div> : null}
      </div>
    </div>
  );
}
