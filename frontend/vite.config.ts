import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  // Vercel sets VERCEL=1 while it builds; the "How the data gets here" card reads this.
  define: { "import.meta.env.VITE_HOSTING": JSON.stringify(process.env.VERCEL ? "vercel" : "aws") },
  server: {
    // Locally the API runs under uvicorn; in AWS, CloudFront routes /api/* to API Gateway,
    // so the browser always calls same-origin /api and no CORS setup is needed.
    proxy: { "/api": "http://localhost:8000" },
  },
  build: {
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("maplibre-gl")) return "map";
          if (id.includes("recharts") || id.includes("d3-")) return "charts";
        },
      },
    },
  },
});
