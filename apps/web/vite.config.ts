import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The Stellar SDK expects Node's `global`; point it at globalThis in the browser.
export default defineConfig({
  plugins: [react()],
  define: { global: "globalThis" },
  server: {
    port: 5173,
    proxy: { "/api": "http://localhost:8787" },
  },
});
