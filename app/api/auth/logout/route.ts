import { NextResponse } from "next/server";
import { apiError, clearSession, isSameOriginRequest } from "@/lib/auth";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return apiError("FORBIDDEN", "Request origin is not allowed.", 403);
  await clearSession();
  return NextResponse.json({ success: true });
}
