import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { loader as login } from "~/routes/auth/login/page";
import { action as logout } from "~/routes/auth/logout";
import { loader as oidcStart } from "~/routes/auth/oidc-start";
import { action as dns } from "~/routes/dns/overview";
import { action as syncAgent } from "~/routes/settings/agent";
import { createRouterContext } from "~/server/context";
import { authSessions } from "~/server/db/schema";

import { createTestApp, statusOf, type TestApp } from "../../support/app";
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
    await expect(app.ctx.auth.identify(app.request("/", { as: cookie }))).rejects.toThrow(
      "Session not found",
    );
    expect(await readFile(configPath, "utf-8")).toBe(headscaleYaml);
  }

  // Hovering a link prefetches its data. Signing out then would leave the click
  // that follows with no session, which fails instead of going to sign-in.
  test("is refused, but not yet signed out, when a link is only prefetched", async () => {
    const { cookie } = await app.signInWithApiKey();
    const result = (await app.call(guardedLoaders[0].module.loader!, guardedLoaders[0].path, {
      as: cookie,
      headers: { "Sec-Purpose": "prefetch" },
      params: { id: "1" },
    })) as Response;

    expect(result.headers.get("Location")).toMatch(/^\/login/);
    expect(result.headers.get("Set-Cookie")).toBeNull();
    expect(await app.ctx.db.select().from(authSessions)).toContainEqual(
      expect.objectContaining({ kind: "api_key" }),
    );
  });

  // Loaders for one page share a request, and React Router adds the base path
  // to each redirect it's handed.
  test("gives each loader on a request its own redirect", async () => {
    const { cookie } = await app.signInWithApiKey();
    const request = app.request("/dns", { as: cookie });
    const refusal = () => app.ctx.auth.require(request).catch((error: Response) => error);

    const [first, second] = (await Promise.all([refusal(), refusal()])) as Response[];
    first.headers.set("Location", "/admin/login");

    expect(second.headers.get("Location")).toBe("/login");
  });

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

// Forms that would each change something if they got through.
const dnsYaml = (recordsPath: string) => `dns:
  extra_records_path: ${recordsPath}
  base_domain: tailnet.example.com
  magic_dns: true
  override_local_dns: false
  nameservers:
    global:
      - 1.1.1.1
      - 9.9.9.9
  search_domains:
    - one.example.com
    - two.example.com
oidc:
  issuer: https://issuer.example.com
  allowed_domains:
    - example.com
`;
const records = JSON.stringify([{ name: "old.example.com", type: "A", value: "100.64.0.2" }]);

const changes: Record<string, Record<string, string>> = {
  toggle_magic: { enabled: "false" },
  override_dns: { enabled: "true" },
  add_ns: { nameserver: "8.8.8.8" },
  remove_ns: { nameserver: "9.9.9.9" },
  move_ns: { nameserver: "9.9.9.9", direction: "up" },
  add_domain: { domain: "added.example.com" },
  remove_domain: { domain: "one.example.com" },
  move_domain: { domain: "two.example.com", direction: "up" },
  add_record: { type: "A", name: "new.example.com", value: "100.64.0.3" },
  remove_record: { type: "A", name: "old.example.com", value: "100.64.0.2" },
  add: { type: "domain", value: "added.example.com" },
  remove: { type: "domain", value: "example.com" },
};

const formFor = (intent = "") => ({ ...form, ...changes[intent], intent });

// What an action told the user, however it answered.
function messageOf(result: unknown) {
  const { data } = result as { data?: any };
  return data?.errors?.form ?? data?.refused ?? data;
}

const UNREACHABLE = "Can't reach Headscale, so nothing was changed. Try again once it's back.";

// Nothing listens on port 1. The other is a proxy that can't reach Headscale.
describe.for(["a refused connection", "a proxy's 503"])(
  "with Headscale unreachable through %s",
  (kind) => {
    let app: TestApp;
    let configPath: string;
    let recordsPath: string;
    let yaml: string;

    const server = createServer((_, response) => {
      response.statusCode = 503;
      response.end("<html>Service Unavailable</html>");
    });

    beforeAll(async () => {
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const port = kind === "a proxy's 503" ? (server.address() as AddressInfo).port : 1;
      recordsPath = await tempFile("records.json", records);
      yaml = dnsYaml(recordsPath);
      configPath = await tempFile("config.yaml", yaml);
      app = await createTestApp({
        headscale: { url: `http://127.0.0.1:${port}`, apiKey: "unused" },
        config: {
          headscale: { config_path: configPath, dns_records_path: recordsPath },
          server: { proxy_auth: { enabled: true } },
        },
      });
    });

    afterAll(async () => {
      await app?.dispose();
      server.closeAllConnections();
      server.close();
    });

    async function expectUnchanged() {
      expect(await readFile(configPath, "utf-8")).toBe(yaml);
      expect(await readFile(recordsPath, "utf-8")).toBe(records);
    }

    const isSignedIn = async (cookie: string) =>
      (await app.ctx.auth.identify(app.request("/", { as: cookie }))).kind === "api_key";

    // Signing out is the one action that has to keep working.
    const changing = actions.filter((entry) => entry.file !== "routes/auth/logout.ts");

    test.for(changing.map((entry) => [label(entry), entry] as const))(
      "an API key session is refused by the %s action",
      async ([, entry]) => {
        const { cookie } = await app.signInWithApiKey();

        const result = await app.call(entry.module.action!, entry.path, {
          as: cookie,
          params: { id: "1" },
          form: formFor(entry.intent),
        });

        expect(messageOf(result)).toBe(UNREACHABLE);
        expect(statusOf(result)).toBe(503);
        await expectUnchanged();
        expect(await isSignedIn(cookie)).toBe(true);
      },
    );

    test.for(guardedLoaders.map((entry) => [label(entry), entry] as const))(
      "an API key session stays signed in on the %s loader",
      async ([, entry]) => {
        const { cookie } = await app.signInWithApiKey();

        const result = await app.call(entry.module.loader!, entry.path, {
          as: cookie,
          params: { id: "1" },
        });

        expect(messageOf(result)).not.toBe(UNREACHABLE);
        if (result instanceof Response) {
          expect(result.headers.get("Location") ?? "").not.toMatch(/^\/login/);
        }
        expect(await isSignedIn(cookie)).toBe(true);
      },
    );

    test("an API key session can sign out", async () => {
      const { cookie } = await app.signInWithApiKey();

      await app.call(logout, "/logout", { as: cookie, form: {} });

      await expect(isSignedIn(cookie)).rejects.toThrow("Session not found");
    });

    test("an SSO session can still change DNS", async () => {
      const { cookie } = await app.signIn("owner");

      const result = await app.call(dns, "/dns", { as: cookie, form: formFor("add_domain") });

      expect(result).toMatchObject({ ok: true });
      expect(await readFile(configPath, "utf-8")).toContain("added.example.com");
      await writeFile(configPath, yaml);
      await app.ctx.hs.patch([
        { path: "dns.search_domains", value: ["one.example.com", "two.example.com"] },
      ]);
    });

    test("a proxy session can still change DNS", async () => {
      // The first account is the owner, who may change anything.
      await app.ctx.auth.findOrCreateUser("proxy:alex");
      const request = app.request("/dns", {
        form: { ...formFor("add_domain"), domain: "proxy.example.com" },
        headers: { "Remote-User": "alex" },
      });
      app.ctx.auth.registerRequestClientAddress(request, "127.0.0.1");
      await app.ctx.auth.reassignUser(
        (await app.ctx.auth.listUsers()).find((user) => user.sub === "proxy:alex")!.id,
        "admin",
      );

      const result = await dns({ request, context: createRouterContext(app.ctx) } as never);

      expect(result).toMatchObject({ ok: true });
      expect(await readFile(configPath, "utf-8")).toContain("proxy.example.com");
    });
  },
);

describe("an ended session", () => {
  let app: TestApp;
  let keyStatus = 200;

  const server = createServer((request, response) => {
    response.statusCode = request.url === "/api/v1/apikey" ? keyStatus : 200;
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ version: "v0.29.8", message: "something broke" }));
  });

  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    app = await createTestApp({ headscale: { url, apiKey: "unused" } });
  });

  afterAll(async () => {
    await app?.dispose();
    server.closeAllConnections();
    server.close();
  });

  const ended = {
    missing: async () => undefined,
    expired: async () =>
      (await app.ctx.auth.createApiKeySession("unused", "API key", -1000)).split(";")[0],
    removed: async () => {
      const { cookie } = await app.signInWithApiKey();
      await app.ctx.auth.destroySession(app.request("/", { as: cookie }));
      return cookie;
    },
    unreadable: async () => "_hp_auth=not-a-session",
  };
  const kinds = Object.keys(ended) as (keyof typeof ended)[];

  // Signing out has nothing to end, so it just goes to sign-in too.
  const handlers = [
    ...guardedLoaders.map((entry) => [`${label(entry)} loader`, entry, "loader"] as const),
    ...actions.map((entry) => [`${label(entry)} action`, entry, "action"] as const),
  ];

  test.for(handlers)("goes to sign-in from the %s", async ([, entry, handler]) => {
    for (const kind of kinds) {
      const result = await app.call(entry.module[handler]!, entry.path, {
        as: await ended[kind](),
        params: { id: "1" },
        form: handler === "action" ? formFor(entry.intent) : undefined,
      });

      expect(result, kind).toBeInstanceOf(Response);
      // Nobody sees the live stream, so it mustn't set off single sign-on.
      const signIn = entry.file === "routes/util/live.ts" ? "/login?s=logout" : "/login";
      expect((result as Response).headers.get("Location"), kind).toBe(signIn);
    }
  });

  test.for(kinds)("%s still gets the sign-in page, not a redirect to it", async (kind) => {
    const result = await app.call(login, "/login", { as: await ended[kind]() });

    expect(result).not.toBeInstanceOf(Response);
    expect(result).toHaveProperty("isApiKeyLoginEnabled", true);
  });

  test.for(kinds)("%s is not sent in circles by /oidc/start", async (kind) => {
    const result = await app.call(oidcStart, "/oidc/start", { as: await ended[kind]() });

    // Single sign-on isn't set up here, so getting this far is an error.
    expect(statusOf(result)).toBe(501);
  });

  test.for([
    ["/login", login],
    ["/oidc/start", oidcStart],
  ] as const)("with a refused key has its cookie dropped by %s", async ([path, loader]) => {
    const { cookie } = await app.signInWithApiKey();
    keyStatus = 401;
    const result = (await app.call(loader, path, { as: cookie })) as Response;
    keyStatus = 200;

    expect(result.headers.get("Location")).toBe("/login");
    expect(result.headers.get("Set-Cookie")).toContain("Expires=Thu, 01 Jan 1970");
  });

  test.for([
    ["/login", login, 429],
    ["/login", login, 500],
    ["/oidc/start", oidcStart, 500],
  ] as const)("isn't assumed by %s, whose key check failed", async ([path, loader, status]) => {
    const { cookie } = await app.signInWithApiKey();
    keyStatus = status;
    const result = (await app.call(loader, path, { as: cookie })) as Response;
    keyStatus = 200;

    expect(result.headers.get("Location")).toBe("/machines");
    expect(result.headers.get("Set-Cookie")).toBeNull();
  });

  // The message, and whether to start single sign-on, are in the query.
  test.for(["?s=logout", "?s=error_not_allowed"])(
    "with a refused key keeps %s on the way to sign-in",
    async (search) => {
      const { cookie } = await app.signInWithApiKey();
      keyStatus = 401;
      const result = (await app.call(login, "/login", { as: cookie, search })) as Response;
      keyStatus = 200;

      expect(result.headers.get("Location")).toBe(`/login${search}`);
      expect(result.headers.get("Set-Cookie")).toContain("Expires=Thu, 01 Jan 1970");

      // The same cookie again doesn't redirect a second time.
      expect(await app.call(login, "/login", { as: cookie, search })).toMatchObject({
        urlState: search.slice("?s=".length),
      });
    },
  );

  // Headscale answers 401, so a 403 comes from a proxy in front of it.
  test("can still sign in when a proxy forbids the key check", async () => {
    const { cookie } = await app.signInWithApiKey();
    keyStatus = 403;
    const page = await app.call(login, "/login", { as: cookie });
    const sso = await app.call(oidcStart, "/oidc/start", { as: cookie });
    keyStatus = 200;

    expect(page).toHaveProperty("isApiKeyLoginEnabled", true);
    // Single sign-on isn't set up here, so getting this far is an error.
    expect(statusOf(sso)).toBe(501);
  });

  test.for([
    [429, "Headscale is getting too many requests. Wait a few seconds and try again."],
    [500, "Something broke"],
  ] as const)(
    "isn't what Sync now reports when the key check gets a %i",
    async ([status, message]) => {
      const { cookie } = await app.signInWithApiKey();
      keyStatus = status;
      const result = await app.call(syncAgent, "/settings/agent", { as: cookie, form: {} });
      keyStatus = 200;

      expect(messageOf(result)).toBe(message);
      // An error status also keeps the page from reloading into the same failure.
      expect(statusOf(result)).toBe(status);
    },
  );
});
