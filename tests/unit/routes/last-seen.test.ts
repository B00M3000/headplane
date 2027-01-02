import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { describe, expect, test } from "vitest";

import MachinePage from "~/routes/machines/machine";
import MachinesPage from "~/routes/machines/overview";
import UsersPage from "~/routes/users/overview";
import type { Machine } from "~/types";
import { mapNodes } from "~/utils/node-info";

const hourAgo = new Date(Date.now() - 3_600_000).toISOString();

function machine(lastSeen: unknown) {
  return {
    id: "1",
    givenName: "laptop",
    name: "laptop",
    nodeKey: "nodekey:1",
    ipAddresses: ["100.64.0.1"],
    online: false,
    lastSeen,
    expiry: "2999-01-01T00:00:00Z",
    createdAt: hourAgo,
    tags: [] as string[],
    approvedRoutes: [] as string[],
    availableRoutes: [] as string[],
    subnetRoutes: [] as string[],
  } as unknown as Machine;
}

function render(Page: unknown, loaderData: unknown) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () =>
        createElement(Page as ComponentType<{ loaderData: unknown }>, { loaderData }),
    },
  ]);
  return renderToStaticMarkup(createElement(Stub));
}

const user = {
  id: "1",
  name: "alex",
  createdAt: hourAgo,
  lastLoginAt: hourAgo,
  groups: [] as string[],
};
const pages: Record<string, (node: Machine) => string> = {
  "Machines list": (node) =>
    render(MachinesPage, { access: {}, populatedNodes: mapNodes([node]), users: [] }),
  "machine page": (node) =>
    render(MachinePage, { access: "none", node: mapNodes([node])[0], tags: [], users: [] }),
  "Users page, with an account": (node) =>
    render(UsersPage, {
      headplaneUsers: [{ ...user, sub: "alex", role: "member", machines: [node] }],
      headscaleUsersForLink: [],
      unlinkedHeadscaleUsers: [],
    }),
  "Users page, without an account": (node) =>
    render(UsersPage, {
      headplaneUsers: [],
      unlinkedHeadscaleUsers: [{ ...user, machines: [node] }],
    }),
};

describe.for(Object.entries(pages))("last seen on the %s", ([, page]) => {
  // Headscale leaves the time out, sends null, or sends Go's zero time.
  test.for([undefined, null, "0001-01-01T00:00:00Z"])("is never without a time (%s)", (none) => {
    expect(page(machine(none))).toContain(">Never<");
  });

  test("still shows a real time", () => {
    const html = page(machine(hourAgo));

    expect(html).not.toContain(">Never<");
    expect(html).toContain(new Date(hourAgo).toLocaleString());
  });
});
