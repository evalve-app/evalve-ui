import { Agent as HttpAgent } from "node:http";
import { Agent as HttpsAgent } from "node:https";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// In development the browser talks only to Vite (http://localhost:5173).
// Vite forwards every /api request to the Kitaru server, and every /evalve
// request to the Evalve backend: on the same host by default, or at EVALVE_URL,
// such as a backend on http://localhost:8100. The browser sees one origin, the
// same way Caddy serves the built app in production.
export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  // Only the dev server needs KITARU_URL. A build and the tests do not, and on
  // AWS Caddy sends /api to the Kitaru server on the same host. No fallback:
  // each `evalve up` can make a server with a new address.
  const kitaruUrl = env.KITARU_URL ?? "";
  if (command === "serve" && !process.env.VITEST && !kitaruUrl) {
    throw new Error("Set KITARU_URL in .env.local to your Kitaru server, such as https://<hostname> from `evalve up`. See .env.example.");
  }
  const evalveUrl = env.EVALVE_URL || kitaruUrl;
  // Without an agent, Vite's proxy closes the connection after each request,
  // so every request pays a new TLS handshake (about 1 s to the AWS server).
  // A keep-alive agent reuses open connections. EVALVE_URL can be plain http.
  const keepAlive = (url: string) => url.startsWith("https:") ? new HttpsAgent({ keepAlive: true }) : new HttpAgent({ keepAlive: true });

  return {
    plugins: [react()],
    server: {
      port: 5173,
      proxy: {
        "/api": { target: kitaruUrl, changeOrigin: true, secure: true, agent: keepAlive(kitaruUrl) },
        "/evalve": { target: evalveUrl, changeOrigin: true, secure: true, agent: keepAlive(evalveUrl) },
      },
    },
    // Agent worktrees live in .claude/worktrees. Each one holds a copy of the
    // tests, so `npm test` in the main checkout must not collect them.
    test: {
      exclude: ["**/node_modules/**", "**/dist/**", ".claude/**"],
    },
  };
});
