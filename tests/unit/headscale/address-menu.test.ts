import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "vitest";

import { addressesToCopy } from "~/components/address-menu";
import { loadHeadscaleConfig } from "~/server/headscale/config-loader";

// What the menu offers for a machine, given the contents of Headscale's config.
async function offered(contents: string) {
  const dir = await mkdtemp(join(tmpdir(), "headplane-address-menu-"));
  try {
    const path = join(dir, "config.yaml");
    await writeFile(path, contents);
    const config = await loadHeadscaleConfig(path);
    return addressesToCopy({
      name: "laptop",
      ipAddresses: ["fd7a:115c:a1e0::1", "100.64.0.1"],
      magic: config.getMagicDNSBaseDomain(),
      isMagicOff: config.isMagicDNSOff(),
    }).map(({ label, value }) => `${label}: ${value}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const IPS = ["IPv4: 100.64.0.1", "IPv6: fd7a:115c:a1e0::1"];

test("a machine's names come first with MagicDNS on", async () => {
  expect(await offered("dns: { magic_dns: true, base_domain: example.internal }")).toEqual([
    "Short name: laptop",
    "Full domain: laptop.example.internal",
    ...IPS,
  ]);
});

test("names that don't resolve are left out with MagicDNS off", async () => {
  expect(await offered("dns: { magic_dns: false, base_domain: example.internal }")).toEqual(IPS);
});

test("only the short name is offered when Headscale's config can't be read", async () => {
  expect(await offered("dns: { magic_dns: false")).toEqual(["Short name: laptop", ...IPS]);
});
