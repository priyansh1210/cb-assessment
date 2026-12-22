import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import vercel from "./vercel.json" with { type: "json" };

const proxy = { "/api": "http://127.0.0.1:8000" };
// The local preview sends the same security headers as the live site, so tests catch a header that breaks the page.
const headers = Object.fromEntries(vercel.headers[0].headers.map(({ key, value }) => [key, value]));

export default defineConfig({ plugins: [react()], server: { proxy }, preview: { proxy, headers } });
