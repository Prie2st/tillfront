import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The Stellar SDK expects Node's `global`; point it at globalThis in the browser.
export default defineConfig({
  plugins: [react()],
  define: { global: "globalThis" },
  server: {
    port: 5173,
    // API_PORT: where apps/server listens (its PORT), 8787 by default.
    proxy: { "/api": `http://localhost:${process.env.API_PORT ?? 8787}` },
  },
});
