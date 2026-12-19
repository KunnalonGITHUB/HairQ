import { notFound } from "next/navigation";
import { SalonDetailView } from "@/components/superadmin/salon-detail";

export const metadata = { title: "Salon · HairQ Superadmin" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  return <SalonDetailView id={Number(id)} />;
}
