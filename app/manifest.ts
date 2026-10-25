import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/", name: "Habitual", short_name: "Habitual", description: "Build routines, one small check-in at a time.",
    start_url: "/", scope: "/", display: "standalone", orientation: "portrait-primary",
    background_color: "#f4f4ed", theme_color: "#273329",
    icons: [
      { src: "/icons/icon-192.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icons/icon-512.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icons/icon-512.svg", sizes: "any", type: "image/svg+xml", purpose: "maskable" },
    ],
  };
}
