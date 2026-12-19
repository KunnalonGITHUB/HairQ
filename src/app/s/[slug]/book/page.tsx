import { Suspense } from "react";
import { FlowSkeleton } from "@/components/customer/skeletons";
import { BookFlow } from "@/components/customer/book-flow";
import { FeatureUnavailable } from "@/components/platform/feature-unavailable";
import { pageFeatureDenial, pageSalonBySlug as getSalonBySlug } from "@/lib/page-data";

export const metadata = { title: "Book an appointment" };

export default async function BookPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  // Superadmin Panel: the feature must be ON and the salon's plan active.
  const salon = await getSalonBySlug(slug);
  const unavailable = salon ? await pageFeatureDenial(salon, "bookings") : null;
  if (unavailable) return <FeatureUnavailable message={unavailable} backHref={`/s/${slug}`} />;
  return (
    <Suspense fallback={<FlowSkeleton />}>
      <BookFlow slug={slug} />
    </Suspense>
  );
}
