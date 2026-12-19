import { requestJson } from "@/lib/api-helpers";
import { serviceRepository, queueRepository } from "@/lib/firestore/repositories";
import { and, eq, inArray } from "@/lib/firestore/query";

import { queueEntries, services } from "@/lib/firestore/fields";
import { fail, guarded, num, ok, str, validPhone } from "@/lib/api-helpers";
import { newToken } from "@/lib/auth";
import {
  getHours,
  getSalonBySlug,
  loadLiveQueue,
  nextQueuePosition,
  openStatus,
  upsertCustomer,
} from "@/lib/salon-data";
import { syncQueueNotifications } from "@/lib/queue-actions";
import { publicFeatureDenial } from "@/lib/platform/access";

export async function POST(request: Request, ctx: { params: Promise<{ slug: string }> }) {
  return guarded(async () => {
    const { slug } = await ctx.params;
    const salon = await getSalonBySlug(slug);
    if (!salon) return fail("We couldn't find that salon link.", 404);
    const unavailable = await publicFeatureDenial(salon, "live_queue");
    if (unavailable) return fail(unavailable, 403);

    if (salon.queueStatus === "paused") {
      return fail("The queue is paused right now. Please try again in a few minutes or book a slot.", 409);
    }
    if (salon.queueStatus === "closed") {
      return fail("The live queue is closed. You can still book an appointment for later.", 409);
    }

    const hours = await getHours(salon.id);
    if (!openStatus(hours).open) {
      return fail("The salon is closed at the moment. Book a slot and we'll keep it for you.", 409);
    }

    const body = (await requestJson(request).catch(() => ({}))) as Record<string, unknown>;
    const name = str(body.name);
    const phone = str(body.phone);
    const serviceId = num(body.serviceId);
    const staffId = num(body.staffId);

    if (!name) return fail("Please tell us your name.");
    if (!validPhone(phone)) return fail("Please enter a valid phone number.");
    if (!serviceId) return fail("Choose the service you'd like.");

    const svcRows = await serviceRepository.find(salon.id, { where: and(eq(services.id, serviceId), eq(services.salonId, salon.id), eq(services.active, true)), limit: 1 });
    const service = svcRows[0];
    if (!service) return fail("That service isn't available right now.");

    const live = await loadLiveQueue(salon.id);
    if (live.waiting.length >= salon.maxQueueSize) {
      return fail("The queue is full for now. Try booking a later slot instead.", 409);
    }

    const customer = await upsertCustomer({
      salonId: salon.id,
      name,
      phone,
      source: "queue",
      preferredStaffId: staffId,
    });

    const existing = await queueRepository.find(salon.id, { select: { token: queueEntries.token }, where: and(
          eq(queueEntries.salonId, salon.id),
          eq(queueEntries.customerId, customer.id),
          inArray(queueEntries.status, ["waiting", "serving"]),
        ), limit: 1 });
    if (existing[0]) {
      // A phone number alone must not hand out someone's ticket (it can cancel
      // their place). Only the device that already holds this ticket gets it back.
      // Returning an error also discards the customer upsert above.
      if (str(body.ticket) !== existing[0].token) {
        return fail(
          "This phone number is already in the queue. Open your ticket on the phone you joined with, or ask the front desk.",
          409,
        );
      }
      return ok({ token: existing[0].token, customerId: customer.id, alreadyInQueue: true });
    }

    const position = await nextQueuePosition(salon.id);
    const [entry] = await queueRepository.create(salon.id, {
        salonId: salon.id,
        customerId: customer.id,
        serviceId: service.id,
        staffId: staffId ?? null,
        token: newToken(10),
        durationMin: service.durationMin,
        servicePrice: service.price,
        source: "online",
        notes: str(body.notes) || null,
        position,
      });

    await syncQueueNotifications(salon.id, salon.name, salon.slug);
    return ok({ token: entry.token, customerId: customer.id }, 201);
  });
}
