/* Loading placeholders for the customer app. No hooks, so server pages can render them too. */

function Bar({ className }: { className: string }) {
  return <div className={`skeleton ${className}`} />;
}

export function TopBarSkeleton() {
  return (
    <div className="pt-safe sticky top-0 z-40 border-b border-line bg-paper/90">
      <div className="mx-auto flex h-14 max-w-xl items-center gap-3 px-4">
        <Bar className="h-9 w-9 rounded-full" />
        <Bar className="h-4 w-32" />
      </div>
    </div>
  );
}

export function HomeSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <TopBarSkeleton />
      <div className="mx-auto max-w-xl px-4 pt-4">
        <Bar className="h-32 w-full rounded-[24px]" />
        <Bar className="mt-4 h-6 w-48" />
        <Bar className="mt-2 h-4 w-64" />
        <Bar className="mt-6 h-60 w-full rounded-[24px]" />
        <Bar className="mt-8 h-5 w-28" />
        <Bar className="mt-3 h-44 w-full rounded-[20px]" />
      </div>
    </div>
  );
}

export function FlowSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <TopBarSkeleton />
      <div className="mx-auto max-w-xl px-4 pt-6">
        <Bar className="h-7 w-56" />
        <Bar className="mt-2 h-4 w-72 max-w-full" />
        <Bar className="mt-6 h-12 w-full rounded-2xl" />
        <Bar className="mt-8 h-5 w-36" />
        <div className="mt-3 space-y-2">
          <Bar className="h-[68px] w-full rounded-2xl" />
          <Bar className="h-[68px] w-full rounded-2xl" />
          <Bar className="h-[68px] w-full rounded-2xl" />
        </div>
      </div>
    </div>
  );
}

export function TicketSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <TopBarSkeleton />
      <div className="mx-auto max-w-xl px-4 pt-4">
        <Bar className="h-80 w-full rounded-[24px]" />
        <Bar className="mt-4 h-40 w-full rounded-[20px]" />
        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <Bar className="h-12 rounded-xl" />
          <Bar className="h-12 rounded-xl" />
        </div>
      </div>
    </div>
  );
}
