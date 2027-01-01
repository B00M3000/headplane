import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { createTestApp, type TestApp } from "../../support/app";
import { label, type RouteEntry, routeHandlers } from "../../support/routes";
import { tempFile } from "../../support/temp";

// These serve no signed-in content: they're for signing in, take their own
// secret, or only redirect.
const NO_SESSION = new Set([
  "routes/util/healthz.ts",
  "routes/util/info.ts",
  "routes/util/color-scheme.ts",
  "routes/util/redirect.ts",
  "routes/settings/overview.tsx",
  "routes/auth/login/page.tsx",
  "routes/auth/oidc-start.ts",
  "routes/auth/oidc-callback.ts",
]);

const { loaders, actions } = await routeHandlers(NO_SESSION);
// The logout loader doesn't read the session, it only redirects.
const guardedLoaders = loaders.filter((entry) => entry.file !== "routes/auth/logout.ts");

// Valid enough that an unguarded handler would go on to write.
const form = {
  name: "renamed.example.com",
  enabled: "false",
  type: "domain",
  value: "added.example.com",
  record_name: "added.example.com",
  record_type: "A",
  record_value: "100.64.0.1",
  ns: "1.1.1.1",
  domain: "added.example.com",
};

const headscaleYaml = `dns:
  base_domain: tailnet.example.com
  magic_dns: true
  nameservers:
    global: []
oidc:
  issuer: https://issuer.example.com
  allowed_domains:
    - example.com
`;

describe("a session whose API key Headscale refuses", () => {
  let app: TestApp;
  let configPath: string;

  // Stands in for a Headscale that refuses this key on every request.
  const server = createServer((request, response) => {
    response.statusCode = request.url?.startsWith("/api/") ? 401 : 200;
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ version: "v0.29.8" }));
  });

  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    configPath = await tempFile("config.yaml", headscaleYaml);
    app = await createTestApp({
      headscale: {
        url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        apiKey: "unused",
      },
      config: { headscale: { config_path: configPath } },
    });
  });

  afterAll(async () => {
    await app?.dispose();
    server.closeAllConnections();
    server.close();
  });

  async function expectSignedOut(entry: RouteEntry, handler: "loader" | "action") {
    const { cookie } = await app.signInWithApiKey();
    const result = await app.call(entry.module[handler]!, entry.path, {
      as: cookie,
      params: { id: "1" },
      form: handler === "action" ? { ...form, intent: entry.intent ?? "" } : undefined,
    });

    expect(result).toBeInstanceOf(Response);
    const response = result as Response;
    expect(response.headers.get("Location")).toMatch(/^\/login/);
    expect(response.headers.get("Set-Cookie")).toContain("Expires=Thu, 01 Jan 1970");
    await expect(app.ctx.auth.require(app.request("/", { as: cookie }))).rejects.toThrow(
      "Session not found",
    );
    expect(await readFile(configPath, "utf-8")).toBe(headscaleYaml);
  }

  test.for(guardedLoaders.map((entry) => [label(entry), entry] as const))(
    "is signed out by the %s loader",
    async ([, entry]) => {
      await expectSignedOut(entry, "loader");
    },
  );

  test.for(actions.map((entry) => [label(entry), entry] as const))(
    "is signed out by the %s action",
    async ([, entry]) => {
      await expectSignedOut(entry, "action");
    },
  );
});
