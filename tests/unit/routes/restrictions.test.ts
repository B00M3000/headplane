import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { describe, expect, test } from "vitest";

import { restrictionAction } from "~/routes/settings/restrictions/actions";
import { loader } from "~/routes/settings/restrictions/overview";

import { createTestApp, statusOf } from "../../support/app";
import { tempFile } from "../../support/temp";

async function versionServer(version: string) {
  const server = createServer((_, response) => {
    response.setHeader("content-type", "application/json");
    response.setHeader("connection", "close");
    response.end(JSON.stringify({ version }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

async function loadPage(version: string, ...oidc: string[]) {
  const headscale = await versionServer(version);
  const lines = ["issuer: https://issuer.example.com", ...oidc].map((line) => `  ${line}`);
  const path = await tempFile("config.yaml", ["oidc:", ...lines, ""].join("\n"));
  await using app = await createTestApp({
    headscale: { url: headscale.url, apiKey: "unused" },
    config: { headscale: { config_path: path } },
  });

  const { cookie } = await app.signIn("owner");
  const page = await app.call(loader, "/settings/restrictions", { as: cookie });
  await headscale.close();
  return page;
}

describe("the restrictions page", () => {
  test.for<[string, boolean]>([
    ["v0.29.8", true],
    ["v0.30.0", false],
    ["dev", false],
  ])("on %s warns about allowed_emails: %s", async ([version, ignoresAllowedEmails]) => {
    const page = await loadPage(version, "allowed_emails:", "  - alice@example.com");

    expect(page).toMatchObject({ ignoresAllowedEmails });
  });

  test("names a list it can't read", async () => {
    const page = await loadPage("v0.30.0", "allowed_emails: alice@example.com");

    expect(page).toMatchObject({ malformedKeys: ["allowed_emails"] });
  });
});

// Nothing listens here, so the Headscale version stays unknown.
async function addUser(...oidc: string[]) {
  return addUserAt("http://127.0.0.1:1", oidc);
}

async function addUserAt(url: string, oidc: string[], beforeAdding?: () => Promise<void>) {
  const lines = ["issuer: https://issuer.example.com", ...oidc].map((line) => `  ${line}`);
  const path = await tempFile("config.yaml", ["oidc:", ...lines, ""].join("\n"));
  await using app = await createTestApp({
    headscale: { url, apiKey: "unused" },
    config: { headscale: { config_path: path } },
  });

  const { cookie } = await app.signIn("owner");
  await beforeAdding?.();
  const result = await app.call(restrictionAction, "/settings/restrictions", {
    as: cookie,
    form: { intent: "add", type: "user", value: "bob@example.com" },
  });

  return { status: statusOf(result), result, config: await readFile(path, "utf8") };
}

describe("adding an allowed user", () => {
  test.for<[string, string]>([
    ["allowed_users", "v0.29.8"],
    ["allowed_emails", "v0.30.0"],
  ])("keeps the %s key in the file", async ([key, version]) => {
    const headscale = await versionServer(version);
    const { status, config } = await addUserAt(headscale.url, [`${key}:`, "  - alice@example.com"]);
    await headscale.close();

    expect(status).toBe(200);
    expect(config).toContain(`  ${key}:\n    - alice@example.com\n    - bob@example.com\n`);
    expect(config.match(/allowed_/g)).toHaveLength(1);
  });

  test("is refused when neither key exists and the version is unknown", async () => {
    const { status, config } = await addUser();

    expect(status).toBe(503);
    expect(config).not.toContain("allowed_");
  });

  test("is refused for allowed_emails when the version can't be checked", async () => {
    const { status, config } = await addUser("allowed_emails: []");

    expect(status).toBe(503);
    expect(config).not.toContain("bob@example.com");
  });

  test("is refused when Headscale would ignore the key in the file", async () => {
    const headscale = await versionServer("v0.29.8");

    const { status, config } = await addUserAt(headscale.url, ["allowed_emails: []"]);
    await headscale.close();

    expect(status).toBe(400);
    expect(config).not.toContain("bob@example.com");
  });

  test("is refused when Headscale stops answering after its version was read", async () => {
    const headscale = await versionServer("v0.29.8");

    const { status, config } = await addUserAt(headscale.url, [], headscale.close);

    expect(status).toBe(503);
    expect(config).not.toContain("allowed_");
  });

  test.for<[string, string[]]>([
    ["has both keys", ["allowed_users: []", "allowed_emails: []"]],
    ["has a value that isn't a list", ["allowed_emails: alice@example.com"]],
  ])("is refused, changing nothing, when the file %s", async ([, oidc]) => {
    const { status, config } = await addUser(...oidc);

    expect(status).toBe(400);
    expect(config).not.toContain("bob@example.com");
  });
});
