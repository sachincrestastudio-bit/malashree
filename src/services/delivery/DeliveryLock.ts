import { randomUUID } from "node:crypto";
import { connectToDatabase } from "@/database/mongoose";
import { Order } from "@/models/Order";

export async function withDeliveryLock<T>(orderId: string, run: () => Promise<T>): Promise<T> {
  await connectToDatabase();
  const token = randomUUID();
  const lock = await Order.updateOne(
    {
      _id: orderId,
      deletedAt: null,
      $or: [{ "deliveryLock.token": null }, { "deliveryLock.expiresAt": { $lte: new Date() } }],
    },
    { $set: { deliveryLock: { token, expiresAt: new Date(Date.now() + 120_000) } } },
  );
  if (!lock.matchedCount) throw new Error("Delivery is being updated. Refresh and try again.");

  try {
    return await run();
  } finally {
    await Order.updateOne({ _id: orderId, "deliveryLock.token": token }, { $unset: { deliveryLock: 1 } });
  }
}
