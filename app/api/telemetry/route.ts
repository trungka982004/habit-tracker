import { NextResponse } from "next/server";
import { getCurrentUser, isSameOriginRequest, apiError } from "@/lib/auth";
import { readJsonBody } from "@/lib/http";
import { logSafeEvent } from "@/lib/observability";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const events = new Set(["client.sync_failed", "client.notification_failed"]);
const codes = new Set(["network", "server", "permission", "schedule"]);

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return apiError("FORBIDDEN", "Request origin is not allowed.", 403);
  const user = await getCurrentUser().catch(() => null);
  if (!user) return apiError("UNAUTHORIZED", "Sign in to report app errors.", 401);
  const parsed = await readJsonBody(request, 1024);
  if ("error" in parsed || !parsed.value || typeof parsed.value !== "object" || Array.isArray(parsed.value)) return apiError("VALIDATION_ERROR", "Telemetry event is invalid.", 400);
  const body = parsed.value as Record<string, unknown>;
  if (Object.keys(body).length !== 2 || typeof body.event !== "string" || typeof body.code !== "string" || !events.has(body.event) || !codes.has(body.code)) return apiError("VALIDATION_ERROR", "Telemetry event is invalid.", 400);
  logSafeEvent(body.event, body.code);
  return NextResponse.json({ accepted: true }, { status: 202 });
}
