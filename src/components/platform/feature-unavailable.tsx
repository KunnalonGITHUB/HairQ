import Link from "next/link";

/** Customer-facing notice when a salon's feature is switched off or its plan is inactive. */
export function FeatureUnavailable({ message, backHref }: { message: string; backHref?: string }) {
  return (
    <main className="mx-auto flex min-h-[70dvh] max-w-xl flex-col items-center justify-center px-6 py-16 text-center">
      <span className="grid h-16 w-16 place-items-center rounded-[20px] border border-line bg-surface text-faint shadow-sm">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5M12 8h.01" />
        </svg>
      </span>
      <h1 className="mt-5 text-[21px] font-semibold tracking-[-0.02em] text-ink">Not available right now</h1>
      <p className="mt-2 max-w-sm text-[15px] leading-relaxed text-muted">{message}</p>
      {backHref ? (
        <Link href={backHref} className="btn btn-quiet mt-7">
          Back to the salon
        </Link>
      ) : null}
    </main>
  );
}
