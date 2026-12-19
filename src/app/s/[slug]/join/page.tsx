import { Suspense } from "react";
import { FlowSkeleton } from "@/components/customer/skeletons";
import { JoinFlow } from "@/components/customer/join-flow";
import { FeatureUnavailable } from "@/components/platform/feature-unavailable";
import { pageFeatureDenial, pageSalonBySlug as getSalonBySlug } from "@/lib/page-data";

export const metadata = { title: "Join the queue" };

export default async function JoinPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  // Superadmin Panel: the feature must be ON and the salon's plan active.
  const salon = await getSalonBySlug(slug);
  const unavailable = salon ? await pageFeatureDenial(salon, "live_queue") : null;
  if (unavailable) return <FeatureUnavailable message={unavailable} backHref={`/s/${slug}`} />;
  return (
    <Suspense fallback={<FlowSkeleton />}>
      <JoinFlow slug={slug} />
    </Suspense>
  );
}
