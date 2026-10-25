import { NextResponse } from "next/server";
import { getDatabase } from "@/lib/mongodb";
import { logSafeEvent } from "@/lib/observability";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!process.env.MONGODB_URI) {
    return NextResponse.json({ app: "ok", database: "not-configured" }, { status: 200 });
  }

  try {
    const database = await getDatabase();
    await database.command({ ping: 1 });
    return NextResponse.json({ app: "ok", database: "connected" });
  } catch {
    logSafeEvent("database.health_check_failed", "database");
    return NextResponse.json({ app: "ok", database: "unavailable" }, { status: 503 });
  }
}
