import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import AuthForm from "./form";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  let user = null;
  try { user = await getCurrentUser(); } catch { /* Configuration errors are surfaced when a user submits the form. */ }
  if (user) redirect("/");
  return <AuthForm />;
}
