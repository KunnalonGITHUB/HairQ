import { FlowSkeleton } from "@/components/customer/skeletons";

/* Shown the moment a customer screen is opened, while the server prepares it. */
export default function Loading() {
  return <FlowSkeleton />;
}
