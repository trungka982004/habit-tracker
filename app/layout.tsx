import type { Metadata } from "next";
import "./globals.css";
import "./auth.css";
import "../styles.css";
import "../habit-filter.css";
import "../pages.css";
import "../schedule.css";
import "../workspaces.css";
import "../settings.css";
import "../profile-settings.css";
import "../check-states.css";
import "../motion.css";
import "../profile-menu.css";
import "../palette.css";
import "../typography.css";
import "../settings-pro.css";

export const metadata: Metadata = {
  title: "Habitual — Make every day count",
  description: "Small steps, repeated daily, lead to remarkable change.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Habitual", statusBarStyle: "default" },
  icons: { icon: [{ url: "/icons/icon-192.svg", type: "image/svg+xml", sizes: "any" }], apple: "/icons/icon-192.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
