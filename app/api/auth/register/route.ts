import { ObjectId } from "mongodb";
import { NextResponse } from "next/server";
import { apiError, assertSessionReady, createSession, isSameOriginRequest } from "@/lib/auth";
import { hashPassword } from "@/lib/password";
import { getDatabase } from "@/lib/mongodb";
import { ensureDatabaseSchema } from "@/lib/schema";
import { claimLegacyData } from "@/lib/migrations";
import { validateRegistration } from "@/lib/auth-validation";
import { readJsonBody } from "@/lib/http";
import { clearAuthAttempts, recordAuthAttempt } from "@/lib/rate-limit";
import { logSafeEvent } from "@/lib/observability";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return apiError("FORBIDDEN", "Request origin is not allowed.", 403);
  const parsed = await readJsonBody(request, 16_384);
  if ("error" in parsed) return apiError("VALIDATION_ERROR", parsed.error === "BODY_TOO_LARGE" ? "Request body is too large." : "Request body must be valid JSON.", parsed.error === "BODY_TOO_LARGE" ? 413 : 400);
  const body = parsed.value;
  if (!body || typeof body !== "object" || Array.isArray(body)) return apiError("VALIDATION_ERROR", "Account details are required.", 400);
  const input = body as Record<string, unknown>;
  const credentials = validateRegistration(input);
  if (!credentials) {
    return apiError("VALIDATION_ERROR", "Enter a valid name and email, and use a password of 12–128 characters.", 400);
  }
  const { name, email, password } = credentials;
  try {
    assertSessionReady();
    const database = await getDatabase();
    await ensureDatabaseSchema(database);
    if (!await recordAuthAttempt(database, request, email)) { logSafeEvent("api.registration_failed", "rate_limited", "warn"); return apiError("RATE_LIMITED", "Too many account requests. Try again in 15 minutes.", 429); }
    const now = new Date();
    const userId = new ObjectId();
    try {
      await database.collection("users").insertOne({ _id: userId, email, normalizedEmail: email, name, passwordHash: await hashPassword(password), createdAt: now, updatedAt: now, version: 1 });
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === 11000) return apiError("CONFLICT", "An account with that email already exists.", 409);
      throw error;
    }
    try { await claimLegacyData(database, String(userId), email); }
    catch { logSafeEvent("api.registration_failed", "database"); }
    await clearAuthAttempts(database, request, email);
    await createSession({ id: String(userId), email, name });
    return NextResponse.json({ success: true, user: { id: String(userId), email, name } }, { status: 201 });
  } catch (error) {
    console.error("Registration error:", error);
    logSafeEvent("api.registration_failed", "database");
    return apiError("INTERNAL_ERROR", "Account creation could not be completed.", 500);
  }
}
