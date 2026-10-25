import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

const cookieName = "habitual_session";
const sessionLifetimeSeconds = 60 * 60 * 24 * 7;

export interface AuthenticatedUser { id: string; email: string; name: string }

function sessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) throw new Error("SESSION_SECRET must contain at least 32 bytes.");
  return secret;
}

export function assertSessionReady(): void { sessionSecret(); }

function sign(value: string): string { return createHmac("sha256", sessionSecret()).update(value).digest("base64url"); }

export async function createSession(user: AuthenticatedUser): Promise<void> {
  const payload = Buffer.from(JSON.stringify({
    sub: user.id, email: user.email, name: user.name,
    exp: Math.floor(Date.now() / 1000) + sessionLifetimeSeconds,
    nonce: randomBytes(16).toString("base64url"),
  })).toString("base64url");
  const jar = await cookies();
  jar.set(cookieName, `${payload}.${sign(payload)}`, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/",
    maxAge: sessionLifetimeSeconds,
  });
}

export async function clearSession(): Promise<void> {
  const jar = await cookies();
  jar.set(cookieName, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 0 });
}

export async function getCurrentUser(): Promise<AuthenticatedUser | null> {
  const token = (await cookies()).get(cookieName)?.value;
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, signature] = parts;
  let expected: Buffer;
  let received: Buffer;
  try {
    expected = Buffer.from(sign(payload), "base64url");
    received = Buffer.from(signature, "base64url");
  } catch { return null; }
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<string, unknown>;
    if (typeof claims.sub !== "string" || !/^[a-f\d]{24}$/i.test(claims.sub) || typeof claims.exp !== "number" || claims.exp <= Math.floor(Date.now() / 1000) || typeof claims.nonce !== "string" || typeof claims.email !== "string" || typeof claims.name !== "string") return null;
    return { id: claims.sub, email: claims.email, name: claims.name };
  } catch { return null; }
}

export function isSameOriginRequest(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try { return new URL(origin).host === new URL(request.url).host; } catch { return false; }
}

export function apiError(code: string, message: string, status: number) {
  return Response.json({ success: false, error: { code, message } }, { status });
}
