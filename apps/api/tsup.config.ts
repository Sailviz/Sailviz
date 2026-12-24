import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/server.ts"],
  platform: "node",
  target: "node22",
  format: ["cjs"],
  bundle: true,
  splitting: false,
  clean: true,
  // @trackable/contract is a private git package, so the server can't install it.
  noExternal: [/^@sailviz\//, "@trackable/contract"],
  external: ["@prisma/client", "prisma"],
});
