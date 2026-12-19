/* Shown inside the console shell the moment a page is opened, while the server prepares it. */
export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <div className="h-7 w-48 animate-pulse rounded-lg bg-line/40" />
      <div className="mt-2 h-4 w-72 max-w-full animate-pulse rounded bg-line/30" />
      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="h-24 animate-pulse rounded-xl bg-line/40" />
        ))}
      </div>
      <div className="mt-6 h-80 animate-pulse rounded-xl bg-line/40" />
    </div>
  );
}
