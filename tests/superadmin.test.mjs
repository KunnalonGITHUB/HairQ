import assert from "node:assert/strict";
import { test } from "node:test";
import { fixture, harness, TestTimestamp } from "./support/firestore-harness.mjs";

const DAY = 24 * 60 * 60 * 1000;
const BASE = "https://hairq.example.invalid";
const rules = () => harness().load("src/lib/platform/subscription.ts");
const ts = (date) => TestTimestamp.fromDate(date);

function storePlatform(h, patch) {
  h.db.data.set("platformSalons/1", { salonId: 1, adminStatus: "active", subscription: null, disabledFeatures: [], ...patch });
}
function subscription(expiresAt, extra = {}) {
  return { plan: "paid", months: 1, state: "active", startAt: ts(new Date(Date.now() - 10 * DAY)), expiresAt: ts(expiresAt), pausedAt: null, remainingMs: null, cancelledAt: null, ...extra };
}
const json = async (response) => ({ status: response.status, body: await response.json() });

/* ------------------------------------------------------- subscription rules */

test("a paid plan runs 1-12 calendar months; a trial runs 7 days", () => {
  const { assignPlan, evaluateSubscription } = rules();
  const now = new Date("2030-01-31T06:00:00Z");
  assert.equal(assignPlan({ plan: "paid", months: 1 }, now).expiresAt.toISOString(), "2030-02-28T06:00:00.000Z");
  assert.equal(assignPlan({ plan: "paid", months: 12 }, now).expiresAt.toISOString(), "2031-01-31T06:00:00.000Z");
  assert.throws(() => assignPlan({ plan: "paid", months: 13 }, now), /between 1 and 12/);
  assert.throws(() => assignPlan({ plan: "paid", months: 0 }, now), /between 1 and 12/);
  const trial = assignPlan({ plan: "trial" }, now);
  assert.equal(trial.expiresAt.getTime() - now.getTime(), 7 * DAY);
  const view = evaluateSubscription({ adminStatus: "active", stored: trial, salonCreatedAt: null, launchedAt: null, now });
  assert.equal(view.status, "trial");
  assert.equal(view.remainingDays, 7);
  assert.equal(view.allowed, true);
});

test("pausing keeps the remaining days and resuming restores exactly that time", () => {
  const { assignPlan, pausePlan, resumePlan, evaluateSubscription } = rules();
  const start = new Date("2030-03-01T00:00:00Z");
  const sub = assignPlan({ plan: "paid", months: 1 }, start); // ends 2030-04-01
  const pausedAt = new Date("2030-03-21T00:00:00Z"); // 11 days left
  const paused = pausePlan(sub, pausedAt);
  const muchLater = new Date("2030-06-01T00:00:00Z");
  const view = evaluateSubscription({ adminStatus: "active", stored: paused, salonCreatedAt: null, launchedAt: null, now: muchLater });
  assert.equal(view.status, "paused");
  assert.equal(view.allowed, false, "a paused plan restricts access");
  assert.equal(view.remainingDays, 11, "days do not run down while paused");
  const resumed = resumePlan(paused, muchLater);
  assert.equal(resumed.expiresAt.toISOString(), "2030-06-12T00:00:00.000Z");
  assert.equal(evaluateSubscription({ adminStatus: "active", stored: resumed, salonCreatedAt: null, launchedAt: null, now: muchLater }).status, "active");
  assert.throws(() => resumePlan(resumed, muchLater), /Only a paused/);
});

test("extend adds to the expiry, to frozen time when paused, and restarts an expired plan from today", () => {
  const { assignPlan, pausePlan, extendPlan, cancelPlan } = rules();
  const start = new Date("2030-03-01T00:00:00Z");
  const sub = assignPlan({ plan: "paid", months: 1 }, start);
  assert.equal(extendPlan(sub, { days: 10 }, start).expiresAt.toISOString(), "2030-04-11T00:00:00.000Z");
  const paused = pausePlan(sub, new Date("2030-03-31T00:00:00Z")); // 1 day left
  assert.equal(extendPlan(paused, { days: 5 }, new Date("2030-05-01T00:00:00Z")).remainingMs, 6 * DAY);
  const late = new Date("2030-09-01T00:00:00Z");
  assert.equal(extendPlan(sub, { days: 3 }, late).expiresAt.toISOString(), "2030-09-04T00:00:00.000Z");
  assert.throws(() => extendPlan(cancelPlan(sub, start), { days: 3 }, late), /cancelled/);
});

test("status: expiry restricts access; legacy salons keep access; new signups get a 7-day trial", () => {
  const { assignPlan, evaluateSubscription } = rules();
  const now = new Date("2030-05-01T00:00:00Z");
  const expired = assignPlan({ plan: "paid", months: 1 }, new Date("2030-03-01T00:00:00Z"));
  assert.deepEqual(
    (({ status, allowed, remainingDays }) => ({ status, allowed, remainingDays }))(evaluateSubscription({ adminStatus: "active", stored: expired, salonCreatedAt: null, launchedAt: null, now })),
    { status: "expired", allowed: false, remainingDays: 0 },
  );
  const launchedAt = new Date("2030-04-01T00:00:00Z");
  const legacy = evaluateSubscription({ adminStatus: "active", stored: null, salonCreatedAt: new Date("2029-01-01"), launchedAt, now });
  assert.equal(legacy.status, "legacy");
  assert.equal(legacy.allowed, true);
  const fresh = evaluateSubscription({ adminStatus: "active", stored: null, salonCreatedAt: new Date("2030-04-28T00:00:00Z"), launchedAt, now });
  assert.equal(fresh.status, "trial");
  assert.equal(fresh.implicitTrial, true);
  assert.equal(fresh.remainingDays, 4);
  const lapsed = evaluateSubscription({ adminStatus: "active", stored: null, salonCreatedAt: new Date("2030-04-02T00:00:00Z"), launchedAt, now });
  assert.equal(lapsed.status, "expired");
  assert.equal(lapsed.allowed, false);
  const off = evaluateSubscription({ adminStatus: "deactivated", stored: null, salonCreatedAt: null, launchedAt: null, now });
  assert.equal(off.status, "deactivated");
  assert.equal(off.allowed, false);
});

/* ------------------------------------------------------------- enforcement */

test("salons without a platform record keep working exactly as before", async () => {
  const h = await fixture();
  const summary = h.load("src/app/api/owner/summary/route.ts");
  const queue = h.load("src/app/api/owner/queue/route.ts");
  assert.equal((await summary.GET(new Request(`${BASE}/api/owner/summary`))).status, 200);
  assert.equal((await queue.GET(new Request(`${BASE}/api/owner/queue`))).status, 200);
});

test("an expired subscription blocks every owner API", async () => {
  const h = await fixture();
  storePlatform(h, { subscription: subscription(new Date(Date.now() - DAY)) });
  const summary = h.load("src/app/api/owner/summary/route.ts");
  const result = await json(await summary.GET(new Request(`${BASE}/api/owner/summary`)));
  assert.equal(result.status, 403);
  assert.equal(result.body.code, "subscription_inactive");
  assert.match(result.body.error, /expired/);
});

test("a switched-off feature blocks only its own owner APIs", async () => {
  const h = await fixture();
  storePlatform(h, { subscription: subscription(new Date(Date.now() + 5 * DAY)), disabledFeatures: ["live_queue", "customers"] });
  const queue = h.load("src/app/api/owner/queue/route.ts");
  const summary = h.load("src/app/api/owner/summary/route.ts");
  const customers = h.load("src/app/api/owner/customers/route.ts");
  const services = h.load("src/app/api/owner/services/route.ts");
  const blocked = await json(await queue.GET(new Request(`${BASE}/api/owner/queue`)));
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.code, "feature_disabled");
  assert.equal((await summary.GET(new Request(`${BASE}/api/owner/summary`))).status, 200);
  assert.equal((await services.GET(new Request(`${BASE}/api/owner/services`))).status, 200);
  // The Audience screen still reads customer segments while campaigns are ON.
  assert.equal((await customers.GET(new Request(`${BASE}/api/owner/customers?segment=all`))).status, 200);
  const write = await customers.POST(new Request(`${BASE}/api/owner/customers`, { method: "POST", body: JSON.stringify({ name: "New", phone: "9876500000" }) }));
  assert.equal(write.status, 403);
});

test("customers can't join the queue or book when the feature is off; the plan check covers them too", async () => {
  const h = await fixture();
  const join = h.load("src/app/api/public/[slug]/queue/route.ts");
  const book = h.load("src/app/api/public/[slug]/book/route.ts");
  const ctx = { params: Promise.resolve({ slug: "test-salon" }) };
  const joinBody = JSON.stringify({ name: "Asha", phone: "98765 43210", serviceId: 1 });
  storePlatform(h, { disabledFeatures: ["live_queue", "bookings"] });
  const refused = await json(await join.POST(new Request(`${BASE}/api/public/test-salon/queue`, { method: "POST", body: joinBody }), ctx));
  assert.equal(refused.status, 403);
  assert.match(refused.body.error, /queue/);
  assert.equal((await book.GET(new Request(`${BASE}/api/public/test-salon/book?serviceId=1`), ctx)).status, 403);
  storePlatform(h, {});
  assert.equal((await join.POST(new Request(`${BASE}/api/public/test-salon/queue`, { method: "POST", body: joinBody }), ctx)).status, 201);
  storePlatform(h, { adminStatus: "deactivated" });
  const closed = await join.POST(new Request(`${BASE}/api/public/test-salon/queue`, { method: "POST", body: JSON.stringify({ name: "Ravi", phone: "98765 43219", serviceId: 1 }) }), ctx);
  assert.equal(closed.status, 403);
});

test("feature catalogue maps owner APIs to the right features", () => {
  const { featuresForOwnerApi, disabledFeatureForPath } = harness().load("src/lib/platform/features.ts");
  assert.deepEqual([...featuresForOwnerApi("/api/owner/queue/4", "PATCH")], ["live_queue"]);
  assert.deepEqual([...featuresForOwnerApi("/api/owner/staff", "GET")], []);
  assert.deepEqual([...featuresForOwnerApi("/api/owner/staff/2", "DELETE")], ["staff"]);
  assert.deepEqual([...featuresForOwnerApi("/api/owner/summary", "GET")], []);
  assert.deepEqual([...featuresForOwnerApi("/api/owner/salon", "PATCH")], []);
  assert.equal(disabledFeatureForPath("/dashboard/notifications", ["campaigns"])?.key, "campaigns");
  assert.equal(disabledFeatureForPath("/dashboard/queue-history", ["live_queue"]), null);
  assert.equal(disabledFeatureForPath("/dashboard", ["live_queue"]), null);
});
