import "server-only";
import { cache } from "react";
import { getPageSessionUser } from "./auth";
import { featureDenialFor, getSalonAccess } from "./platform/access";
import type { FeatureKey } from "./platform/features";
import { getSalonById, getSalonBySlug } from "./salon-data";

/*
 * Per-request memos for server components. A page load renders metadata, the
 * viewport, layouts and the page separately; each used to repeat the same
 * Firestore and Auth lookups. React's cache() shares one result per request
 * (and never across requests), so data is exactly as fresh as before.
 */
export const pageSalonBySlug = cache(getSalonBySlug);
export const pageSalonById = cache(getSalonById);
export const pageSessionUser = cache(getPageSessionUser);
const salonAccess = cache((salonId: number, createdAtMs: number | null) =>
  getSalonAccess(salonId, createdAtMs === null ? null : new Date(createdAtMs)),
);
export function pageSalonAccess(salonId: number, createdAt?: Date | null) {
  return salonAccess(salonId, createdAt ? createdAt.getTime() : null);
}
/** Same as publicFeatureDenial, sharing one access lookup across the page. */
export async function pageFeatureDenial(salon: { id: number; createdAt?: Date | null }, feature: FeatureKey) {
  return featureDenialFor(await pageSalonAccess(salon.id, salon.createdAt ?? null), feature);
}
