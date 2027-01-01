import { expect, test } from "vitest";

import { loader as live } from "~/routes/util/live";

import { createTestApp } from "../../support/app";

test("the live events stream sends a request without a session to sign-in, without starting SSO", async () => {
  await using app = await createTestApp({
    headscale: { url: "http://127.0.0.1:1", apiKey: "unused" },
  });

  const result = (await app.call(live, "/events/live")) as Response;

  expect(result.headers.get("Location")).toBe("/login?s=logout");
});
