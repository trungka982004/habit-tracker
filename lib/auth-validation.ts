export function validateRegistration(input: Record<string, unknown>): { name: string; email: string; password: string } | null {
  if (Object.keys(input).some((key) => !["name", "email", "password"].includes(key))) return null;
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  const password = typeof input.password === "string" ? input.password : "";
  if (name.length < 1 || name.length > 80 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || password.length < 12 || password.length > 128) return null;
  return { name, email, password };
}

export function validateLogin(input: Record<string, unknown>): { email: string; password: string } | null {
  if (Object.keys(input).some((key) => !["email", "password"].includes(key))) return null;
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  const password = typeof input.password === "string" ? input.password : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || password.length < 1 || password.length > 128) return null;
  return { email, password };
}
