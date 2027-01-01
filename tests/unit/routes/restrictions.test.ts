import { readFile } from "node:fs/promises";

import { describe, expect, test } from "vitest";

import { restrictionAction } from "~/routes/settings/restrictions/actions";

import { createTestApp, statusOf } from "../../support/app";
import { tempFile } from "../../support/temp";

// Nothing listens here, so the Headscale version stays unknown.
async function addUser(...oidc: string[]) {
  const lines = ["issuer: https://issuer.example.com", ...oidc].map((line) => `  ${line}`);
  const path = await tempFile("config.yaml", ["oidc:", ...lines, ""].join("\n"));
  await using app = await createTestApp({
    headscale: { url: "http://127.0.0.1:1", apiKey: "unused" },
    config: { headscale: { config_path: path } },
  });

  const { cookie } = await app.signIn("owner");
  const result = await app.call(restrictionAction, "/settings/restrictions", {
    as: cookie,
    form: { intent: "add", type: "user", value: "bob@example.com" },
  });

  return { status: statusOf(result), result, config: await readFile(path, "utf8") };
}

describe("adding an allowed user", () => {
  test.for(["allowed_users", "allowed_emails"])("keeps the %s key in the file", async (key) => {
    const { status, config } = await addUser(`${key}:`, "  - alice@example.com");

    expect(status).toBe(200);
    expect(config).toContain(`  ${key}:\n    - alice@example.com\n    - bob@example.com\n`);
    expect(config.match(/allowed_/g)).toHaveLength(1);
  });

  test("is refused when neither key exists and the version is unknown", async () => {
    const { status, config } = await addUser();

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
