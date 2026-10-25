import { createHash } from "node:crypto";
import type { Db } from "mongodb";

const windowMs = 15 * 60 * 1000;
const attemptLimit = 8;

function getRateKey(request: Request, identity: string): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const userAgent = request.headers.get("user-agent")?.slice(0, 160) || "unknown";
  const bucket = Math.floor(Date.now() / windowMs);
  return createHash("sha256").update(`${forwarded}:${userAgent}:${identity}:${bucket}`).digest("hex");
}

export async function recordAuthAttempt(database: Db, request: Request, identity: string): Promise<boolean> {
  const key = getRateKey(request, identity);
  const expiresAt = new Date((Math.floor(Date.now() / windowMs) + 1) * windowMs);
  const collection = database.collection<{ key: string; count: number; expiresAt: Date }>("authRateLimits");
  try {
    const attempt = await collection.findOneAndUpdate(
      { key },
      { $inc: { count: 1 }, $setOnInsert: { key, expiresAt } },
      { upsert: true, returnDocument: "after" },
    );
    return (attempt?.count ?? 0) <= attemptLimit;
  } catch (error) {
    if (!(error && typeof error === "object" && "code" in error && error.code === 11000)) throw error;
    const attempt = await collection.findOneAndUpdate({ key }, { $inc: { count: 1 } }, { returnDocument: "after" });
    return (attempt?.count ?? attemptLimit + 1) <= attemptLimit;
  }
}

export async function clearAuthAttempts(database: Db, request: Request, identity: string): Promise<void> {
  const collection = database.collection("authRateLimits");
  const prefix = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const userAgent = request.headers.get("user-agent")?.slice(0, 160) || "unknown";
  const bucket = Math.floor(Date.now() / windowMs);
  const key = createHash("sha256").update(`${prefix}:${userAgent}:${identity}:${bucket}`).digest("hex");
  await collection.deleteOne({ key });
}
