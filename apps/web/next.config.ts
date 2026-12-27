import type { NextConfig } from "next";

const dev = process.env.NODE_ENV === "development";
const rpc = process.env.NEXT_PUBLIC_RPC_URL ?? "http://127.0.0.1:8899";
const api = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8787";
const origin = (url: string) => new URL(url).origin;
/** web3.js opens its subscription socket on the RPC port + 1 when a port is given. */
const ws = (() => {
  const u = new URL(rpc);
  u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
  if (u.port) u.port = String(Number(u.port) + 1);
  return u.origin;
})();

const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  `connect-src 'self' ${origin(rpc)} ${ws} ${origin(api)}${dev ? " ws:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

export default {
  transpilePackages: ["@dex/sdk"],
  poweredByHeader: false,
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: csp },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    },
  ],
} satisfies NextConfig;
