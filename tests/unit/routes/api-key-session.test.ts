import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { describe, expect, test } from "vitest";

import { loader as layout } from "~/layout/app";
import ErrorPage from "~/layout/error-page";
import { action as logout } from "~/routes/auth/logout";
import { loader as users } from "~/routes/users/overview";
import { loader as live } from "~/routes/util/live";
import { authSessions } from "~/server/db/schema";

import { createTestApp, statusOf } from "../../support/app";

// A Headscale that answers every API key check with one status.
async function signedInTo(status: number) {
  const server = createServer((request, response) => {
    response.statusCode = request.url === "/api/v1/apikey" ? status : 200;
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ version: "v0.29.8" }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const app = await createTestApp({ headscale: { url, apiKey: "unused" } });
  const { cookie } = await app.signInWithApiKey();

  return {
    app,
    cookie,
    isSignedIn: async () => (await app.ctx.db.select().from(authSessions)).length === 1,
    async [Symbol.asyncDispose]() {
      await app.dispose();
      server.closeAllConnections();
      server.close();
    },
  };
}

const pages = [
  ["the users page", users, "/users"],
  ["the live events stream", live, "/events/live"],
  ["the app layout", layout, "/machines"],
] as const;

describe.for(pages)("an API key session on %s", ([, loader, path]) => {
  test("is signed out when Headscale refuses the key", async () => {
    await using session = await signedInTo(401);

    const result = (await session.app.call(loader, path, { as: session.cookie })) as Response;

    expect(result.headers.get("Location")).toMatch(/^\/login/);
    expect(await session.isSignedIn()).toBe(false);
  });

  // Headscale never answers 403 itself, but a proxy in front of it can.
  test.for([403, 500])("gets no data, and stays signed in, on a %i", async (status) => {
    await using session = await signedInTo(status);

    const result = await session.app.call(loader, path, { as: session.cookie });

    expect(statusOf(result)).toBeGreaterThanOrEqual(status);
    expect(await session.isSignedIn()).toBe(true);
  });
});

test("a session whose key can't be checked can still sign out", async () => {
  await using session = await signedInTo(500);

  await session.app.call(logout, "/logout", { as: session.cookie, form: {} });

  expect(await session.isSignedIn()).toBe(false);
});

test("the full-page error offers signing out on signed-in pages", () => {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => createElement(ErrorPage, { canSignOut: true, error: new Error("nope") }),
    },
  ]);

  const html = renderToStaticMarkup(createElement(Stub));

  expect(html).toContain('action="/logout"');
  expect(html).toContain("Sign out");
});
