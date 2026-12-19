import { Suspense } from "react";
import { SalonDirectory } from "@/components/superadmin/directory";

export const metadata = { title: "Salon directory · HairQ Superadmin" };

export default function Page() {
  return (
    <Suspense fallback={<p className="text-[13px] text-muted">Loading…</p>}>
      <SalonDirectory />
    </Suspense>
  );
}
