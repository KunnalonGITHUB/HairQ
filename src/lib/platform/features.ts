/**
 * HairQ features a superadmin can switch on or off per salon.
 *
 * This catalogue was built by inspecting the existing codebase: each entry
 * lists the owner-console pages, owner APIs, customer pages and public APIs
 * that make up the feature. Core screens (Dashboard, Services, Salon Settings,
 * the customer app home and "My visits") are not listed because the rest of
 * HairQ depends on them. A salon has every feature unless one is switched off,
 * so features added here later default to ON for existing salons.
 *
 * Client-safe: no server imports.
 */
export type FeatureKey =
  | "live_queue"
  | "bookings"
  | "customers"
  | "campaigns"
  | "push_notifications"
  | "analytics"
  | "staff"
  | "website"
  | "qr_code";

export type FeatureDefinition = {
  key: FeatureKey;
  label: string;
  description: string;
  /** Where the feature lives, shown to the superadmin. */
  surfaces: string[];
  /** Owner console pages hidden from the menu and blocked when OFF. */
  ownerPages: string[];
};

export const FEATURES: readonly FeatureDefinition[] = [
  {
    key: "live_queue",
    label: "Live queue",
    description: "Walk-in digital queue: owner queue board and customers joining from their phone.",
    surfaces: ["/dashboard/queue", "/api/owner/queue", "/s/[slug]/join", "POST /api/public/[slug]/queue"],
    ownerPages: ["/dashboard/queue"],
  },
  {
    key: "bookings",
    label: "Online bookings",
    description: "Appointment booking: owner bookings board and customers booking time slots.",
    surfaces: ["/dashboard/bookings", "/api/owner/bookings", "/s/[slug]/book", "/api/public/[slug]/book"],
    ownerPages: ["/dashboard/bookings"],
  },
  {
    key: "customers",
    label: "Customer CRM",
    description: "Customer list, profiles, notes and adding or deleting customers.",
    surfaces: ["/dashboard/customers", "/api/owner/customers"],
    ownerPages: ["/dashboard/customers"],
  },
  {
    key: "campaigns",
    label: "Audience & campaigns",
    description: "Audience segments and the notification campaign composer.",
    surfaces: ["/dashboard/audience", "/dashboard/notifications", "/api/owner/campaigns"],
    ownerPages: ["/dashboard/audience", "/dashboard/notifications"],
  },
  {
    key: "push_notifications",
    label: "Push notifications",
    description: "Web push alerts to customers' phones (queue turn alerts, reminders, campaigns).",
    surfaces: ["POST /api/public/[slug]/notify", "web push delivery"],
    ownerPages: [],
  },
  {
    key: "analytics",
    label: "Analytics",
    description: "The analytics page with revenue, visits and trends.",
    surfaces: ["/dashboard/analytics"],
    ownerPages: ["/dashboard/analytics"],
  },
  {
    key: "staff",
    label: "Staff management",
    description: "Adding, editing and removing staff members and their services.",
    surfaces: ["/dashboard/staff", "POST/PATCH/DELETE /api/owner/staff"],
    ownerPages: ["/dashboard/staff"],
  },
  {
    key: "website",
    label: "Salon website",
    description: "The public salon website page.",
    surfaces: ["/site/[slug]"],
    ownerPages: [],
  },
  {
    key: "qr_code",
    label: "QR code",
    description: "Printable QR code for the customer link in Salon Settings.",
    surfaces: ["/api/owner/qr"],
    ownerPages: [],
  },
];

export const FEATURE_KEYS: readonly FeatureKey[] = FEATURES.map((feature) => feature.key);

export function isFeatureKey(value: unknown): value is FeatureKey {
  return typeof value === "string" && (FEATURE_KEYS as readonly string[]).includes(value);
}

export function featureLabel(key: FeatureKey): string {
  return FEATURES.find((feature) => feature.key === key)?.label ?? key;
}

/** Keeps only known feature keys, without duplicates. */
export function cleanFeatureList(input: unknown): FeatureKey[] {
  if (!Array.isArray(input)) return [];
  return FEATURE_KEYS.filter((key) => input.includes(key));
}

/** Owner console paths that are switched off. */
export function disabledOwnerPages(disabled: readonly FeatureKey[]): string[] {
  return FEATURES.filter((feature) => disabled.includes(feature.key)).flatMap((feature) => feature.ownerPages);
}

/** The feature whose page owns this pathname, if it is switched off. */
export function disabledFeatureForPath(pathname: string, disabled: readonly FeatureKey[]): FeatureDefinition | null {
  return (
    FEATURES.find(
      (feature) =>
        disabled.includes(feature.key) &&
        feature.ownerPages.some((page) => pathname === page || pathname.startsWith(page + "/")),
    ) ?? null
  );
}

/**
 * Features an owner API request needs. Access is allowed when ANY listed
 * feature is ON; an empty list means the endpoint is core.
 *
 * Shared reads stay open where another screen depends on them: the Services
 * screen reads the staff list, and the Audience screen reads customer segments.
 */
export function featuresForOwnerApi(pathname: string, method: string): FeatureKey[] {
  const read = ["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase());
  const under = (prefix: string) => pathname === prefix || pathname.startsWith(prefix + "/");
  if (under("/api/owner/queue")) return ["live_queue"];
  if (under("/api/owner/bookings")) return ["bookings"];
  if (under("/api/owner/campaigns")) return ["campaigns"];
  if (under("/api/owner/qr")) return ["qr_code"];
  if (under("/api/owner/staff")) return read ? [] : ["staff"];
  if (under("/api/owner/customers")) return read ? ["customers", "campaigns"] : ["customers"];
  return [];
}
