"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/actions/user";
import { Order } from "@/models/Order";
import { withDeliveryLock } from "@/services/delivery/DeliveryLock";
import { ShadowfaxService, SHADOWFAX_BOOKING_UNKNOWN } from "@/services/delivery/ShadowfaxService";

export async function manageShadowfaxAction(
  orderId: string,
  operation: "dispatch" | "sync" | "verify" | "confirm_missing",
  externalId?: string,
) {
  const admin = await getCurrentUser();
  if (admin?.role !== "admin") return { error: "Admin access is required." };

  try {
    if (operation === "dispatch") {
      await ShadowfaxService.dispatch(orderId);
    } else {
      await withDeliveryLock(orderId, async () => {
        if (operation === "sync" || operation === "verify") {
          await ShadowfaxService.sync(orderId, operation === "verify" ? externalId : undefined);
          await ShadowfaxService.notifyReady(orderId);
          return;
        }
        if (operation !== "confirm_missing") throw new Error("Unknown delivery action.");

        const result = await Order.updateOne(
          { _id: orderId, "shadowfax.orderId": null, "shadowfax.status": SHADOWFAX_BOOKING_UNKNOWN },
          {
            $set: { "shadowfax.status": "FAILED", "shadowfax.error": "Admin confirmed no Shadowfax booking." },
            $push: { timeline: {
              status: "delivery_booking_checked",
              time: new Date(),
              updatedBy: admin.id,
              role: "admin",
              remarks: "Admin confirmed no active Shadowfax booking.",
            } },
          },
        );
        if (!result.matchedCount) throw new Error("The Shadowfax booking has already been resolved.");
      });
    }
    revalidatePath(`/orders/${orderId}/track`);
    return { success: true };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Shadowfax action failed." };
  } finally {
    revalidatePath("/admin/orders");
  }
}
