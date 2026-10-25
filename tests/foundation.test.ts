import assert from "node:assert/strict";
import test from "node:test";
import { validateLogin, validateRegistration } from "../lib/auth-validation";
import { hashPassword, verifyPassword } from "../lib/password";
import { shouldApplyCompletion, userScopedFilter } from "../lib/sync-conflicts";

test("passwords are stored as salted scrypt hashes and verify without plaintext storage", async () => {
  const password = "habitual-test-passphrase";
  const first = await hashPassword(password);
  const second = await hashPassword(password);
  assert.match(first, /^scrypt\$/);
  assert.notEqual(first, second);
  assert.ok(await verifyPassword(password, first));
  assert.equal(await verifyPassword("incorrect-passphrase", first), false);
  assert.equal(first.includes(password), false);
});

test("registration and login reject malformed and unexpected credential fields", () => {
  assert.deepEqual(validateRegistration({ name: "  Alex Morgan  ", email: " ALEX@example.com ", password: "long-enough-password" }), {
    name: "Alex Morgan", email: "alex@example.com", password: "long-enough-password",
  });
  assert.equal(validateRegistration({ name: "Alex", email: "bad", password: "long-enough-password" }), null);
  assert.equal(validateRegistration({ name: "Alex", email: "alex@example.com", password: "short" }), null);
  assert.equal(validateLogin({ email: "alex@example.com", password: "pw", userId: "another-user" }), null);
  assert.deepEqual(validateLogin({ email: "alex@example.com", password: "pw" }), { email: "alex@example.com", password: "pw" });
});

test("database ownership scope cannot be overridden by request criteria", () => {
  assert.deepEqual(userScopedFilter("user-a", { workspaceId: "workspace-a", userId: "user-b" }), {
    workspaceId: "workspace-a", userId: "user-a",
  });
  assert.notDeepEqual(userScopedFilter("user-a"), userScopedFilter("user-b"));
});

test("same-date completion conflicts prefer newer timestamps with deterministic ties", () => {
  const earlier = { completed: true, updatedAt: new Date("2026-10-01T10:00:00Z") };
  assert.equal(shouldApplyCompletion(earlier, { completed: false, updatedAt: new Date("2026-10-01T11:00:00Z") }), true);
  assert.equal(shouldApplyCompletion(earlier, { completed: false, updatedAt: new Date("2026-10-01T09:00:00Z") }), false);
  assert.equal(shouldApplyCompletion({ completed: false, updatedAt: earlier.updatedAt }, earlier), true);
  assert.equal(shouldApplyCompletion(earlier, { completed: false, updatedAt: earlier.updatedAt }), false);
});

