import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { expect, test } from "vitest";

import AuthKeyRow from "~/routes/settings/auth-keys/auth-key-row";
import type { PreAuthKey, User } from "~/types";

const DAY = 86_400_000;

function rowFor(days: number) {
  const now = Date.now();
  const authKey = {
    id: "1",
    key: "hskey-auth-example",
    aclTags: [] as string[],
    createdAt: new Date(now).toISOString(),
    expiration: new Date(now + days * DAY).toISOString(),
    expired: false,
  } as PreAuthKey & { expired: boolean };
  const user = { id: "1", name: "alex" } as User;
  const row = createElement(AuthKeyRow, { authKey, user });
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => createElement("table", null, createElement("tbody", null, row)),
    },
  ]);
  return renderToStaticMarkup(createElement(Stub));
}

// Headplane saves "Never expires" as 1,000 years.
test("an auth key created to never expire says so", () => {
  const row = rowFor(365_000);

  expect(row).toContain("Never");
  expect(row).not.toContain("years");
});

test("an auth key with a distant expiry still shows it", () => {
  expect(rowFor(36_500)).toContain("in 100 years");
});
