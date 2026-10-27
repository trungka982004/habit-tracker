import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import PWAControls from "./pwa-controls";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  try {
    if (!await getCurrentUser()) redirect("/login");
  } catch { redirect("/login"); }
  return (
    <main className="habitual-host">
      <PWAControls />
      <iframe className="habitual-frame" src="/legacy/index.html?v=14" title="Habitual habit tracker" />
    </main>
  );
}
