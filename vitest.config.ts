import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["app/**/*.test.ts"],
    setupFiles: ["./vitest.setup.ts"],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // Top-Up Lock and Signup Lock (Dec 6 2026) default on in production; older tests run with them off and
    // app/site/promos/unlock.integration.test.ts turns them on.
    env: { SITE_TOPUP_LOCK: "off", SITE_SIGNUP_LOCK: "off", SITE_PASS_FIRST_MONTH_PCT: "0" },
  },
});
