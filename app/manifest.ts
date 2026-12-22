import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Crowd Controll",
    short_name: "Crowd",
    description: "Coding agents that work side by side, on one board.",
    start_url: "/",
    display: "standalone",
    background_color: "#f3f3f4",
    theme_color: "#f3f3f4",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
