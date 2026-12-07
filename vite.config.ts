import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
  // libbitsub resolves its WASM file relative to its own module URL. Pre-bundling moves that
  // module into .vite/deps, so the relative URL lands on index.html instead of the binary.
  optimizeDeps: {
    exclude: ["libbitsub"],
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  envPrefix: ["VITE_", "TAURI_ENV_"],
  build: {
    target: "chrome110",
    minify: "esbuild",
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (
            id.includes("@radix-ui") ||
            id.includes("framer-motion") ||
            id.includes("lucide-react")
          ) {
            return "ui";
          }
          // Keep chat dependencies here too. A separate chat chunk creates a circular
          // chat → vendor → chat initialization and prevents React from starting in release builds.
          return "vendor";
        },
      },
    },
  },
});
