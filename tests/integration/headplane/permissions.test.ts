import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { machineAction } from "~/routes/machines/machine-actions";
import type { Role } from "~/server/web/roles";

import { createTailnet, type Tailnet } from "../../harness/tailnet";
import { statusOf, type TestApp } from "../../support/app";
import { label, type RouteEntry, routeHandlers } from "../../support/routes";

// Everything else needs a signed-in user with dashboard access.
const PUBLIC = new Set([
  "routes/util/healthz.ts",
  "routes/util/info.ts",
  "routes/util/color-scheme.ts",
  "routes/util/redirect.ts",
  "routes/auth/login/page.tsx",
  "routes/auth/logout.ts",
  "routes/auth/oidc-start.ts",
  "routes/auth/oidc-callback.ts",
  "routes/auth/link.tsx",
  "routes/home.tsx",
]);

// Members get only access flags or change notifications from these.
const MEMBER_VISIBLE = new Set([
  "layout/app.tsx",
  "routes/settings/layout.tsx",
  "routes/util/live.ts",
]);

// Read-only roles manage their own auth keys and may refresh the agent.
const SELF_SERVICE = new Set([
  "routes/settings/auth-keys/overview.tsx",
  "routes/settings/agent.tsx",
]);

const { loaders, actions } = await routeHandlers(PUBLIC);

describe("route permissions", () => {
  let tailnet: Tailnet;
  let app: TestApp;
  let form: Record<string, string>;
  const cookies = new Map<Role, string>();

  beforeAll(async () => {
    // Headscale only accepts tags the policy declares.
    tailnet = await createTailnet({
      policy: {
        tagOwners: { "tag:web": [] },
        acls: [{ action: "accept", src: ["*"], dst: ["*:*"] }],
      },
    });
    app = await tailnet.headplane();

    for (const role of ["owner", "member", "viewer", "auditor"] as const) {
      cookies.set(role, (await app.signIn(role)).cookie);
    }

    // Valid enough for every intent, so checks inside handlers run too. The
    // machine belongs to a Headscale user none of the test users are.
    const other = await tailnet.user("someone-else@");
    const node = await tailnet.node({ name: "theirs", user: other.name, routes: ["10.0.0.0/24"] });
    form = {
      node_id: node.id,
      user_id: other.id,
      headscale_user_id: other.id,
      name: "renamed",
      tags: "tag:web",
      routes: "10.0.0.0/24",
      enabled: "true",
      disable_expiry: "true",
      expiry: "30",
    };
  });

  afterAll(async () => {
    await tailnet?.dispose();
  });

  function callAction(entry: RouteEntry, as?: string) {
    return app.call(entry.module.action!, entry.path, {
      as,
      form: { ...form, ...(entry.intent ? { intent: entry.intent } : {}) },
      params: { id: form.node_id },
    });
  }

  test("every guarded route is covered", () => {
    expect(loaders.length).toBeGreaterThan(5);
    expect(actions.filter((entry) => entry.intent).length).toBeGreaterThan(10);
  });

  test.for(loaders.map((entry) => [label(entry), entry] as const))(
    "%s loader turns away signed-out users and members",
    async ([, entry]) => {
      const callers = MEMBER_VISIBLE.has(entry.file) ? [undefined] : [undefined, "member" as const];
      for (const role of callers) {
        const result = await app.call(entry.module.loader!, entry.path, {
          as: role && cookies.get(role),
          params: { id: form.node_id },
        });

        expect(statusOf(result), role ?? "signed out").not.toBe(200);
      }
    },
  );

  test.for(actions.map((entry) => [label(entry), entry] as const))(
    "%s is refused to signed-out users and read-only roles",
    async ([, entry]) => {
      const readOnly: Role[] = SELF_SERVICE.has(entry.file)
        ? ["member"]
        : ["member", "viewer", "auditor"];

      expect(statusOf(await callAction(entry)), "signed out").not.toBe(200);
      for (const role of readOnly) {
        expect(statusOf(await callAction(entry, cookies.get(role))), role).toBe(403);
      }
    },
  );

  // Signs in as a role linked to its own Headscale user, with one machine.
  async function nodeOwner(role: Role, name: string) {
    const { cookie, userId } = await app.signIn(role);
    const user = await tailnet.user(`${name}@`);
    expect(await app.ctx.auth.linkHeadscaleUser(userId, user.id)).toBe(true);
    const node = await tailnet.node({ name, user: user.name, routes: ["10.0.1.0/24"] });

    const act = async (intent: string) =>
      statusOf(
        await app.call(machineAction, "/machines", {
          as: cookie,
          form: { ...form, intent, node_id: node.id, user_id: user.id },
        }),
      );

    return { node, act };
  }

  test("a viewer only renames, expires and deletes their own untagged machine", async () => {
    const { act } = await nodeOwner("viewer", "viewer-own");
    for (const intent of ["update_tags", "update_routes", "reassign", "toggle_expiry"]) {
      expect(await act(intent), intent).toBe(403);
    }

    expect(await act("rename")).toBe(200);
    expect(await act("expire")).toBe(200);
    expect(await act("delete")).toBe(302);
  });

  test("a tagged machine isn't managed by the user who registered it", async () => {
    const { node, act } = await nodeOwner("viewer", "viewer-tagged");
    await app.api.nodes.setTags(node.id, ["tag:web"]);

    for (const intent of ["rename", "expire", "delete"]) {
      expect(await act(intent), intent).toBe(403);
    }
  });

  test("a member can't manage their own machine", async () => {
    const { act } = await nodeOwner("member", "member-own");
    for (const intent of machineAction.intents) {
      expect(await act(intent), intent).toBe(403);
    }
  });

  test.for(actions.map((entry) => [label(entry), entry] as const))(
    "%s is open to the owner",
    async ([, entry]) => {
      expect(statusOf(await callAction(entry, cookies.get("owner")))).not.toBe(403);
    },
  );
});
