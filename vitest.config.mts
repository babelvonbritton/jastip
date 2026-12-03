import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["tests/**/*.test.{ts,tsx}"],
    // jsdom lacks <dialog> showModal/close — tests/setup.ts polyfills
    // them (tests only; real browsers implement both).
    setupFiles: ["./tests/setup.ts"],
  },
});
