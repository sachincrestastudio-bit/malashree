import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { ShadowfaxService } from "@/services/delivery/ShadowfaxService";

export async function POST(request: Request) {
  const secret = process.env.SHADOWFAX_WEBHOOK_SECRET;
  const provided = request.headers.get("x-shadowfax-webhook-secret");
  if (!secret || !provided) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const expected = Buffer.from(secret);
  const received = Buffer.from(provided);
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const update = await request.json().catch(() => null);
  if (!update || typeof update !== "object") {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }
  await ShadowfaxService.handleCallback(update);
  return NextResponse.json({ received: true });
}

export async function PUT(request: Request) {
  return POST(request);
}
