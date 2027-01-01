import { describe, expect, test } from "vitest";

import { capabilitiesFor } from "~/server/headscale/api/capabilities";
import { parseServerVersion } from "~/server/headscale/api/server-version";
import {
  parseEmailVerifiedClaim,
  parseGroupsClaim,
  type RestrictionClaims,
  type SignInRestrictions,
  signInRefusal,
  requiresVerifiedEmail,
} from "~/server/oidc/restrictions";

const none: SignInRestrictions = {
  allowedDomains: [],
  allowedGroups: [],
  allowedUsers: [],
  allowedEmails: [],
  malformedKeys: [],
  requireVerifiedEmail: true,
};

const alice: RestrictionClaims = {
  email: "alice@example.com",
  emailVerified: true,
  groups: ["staff"],
};

const allowed = (restrictions: Partial<SignInRestrictions>, claims: Partial<RestrictionClaims>) =>
  signInRefusal({ ...none, ...restrictions }, { ...alice, ...claims }) === undefined;

describe("sign-in restrictions", () => {
  test("empty lists allow anyone, verified or not", () => {
    expect(allowed({}, { email: undefined, emailVerified: false, groups: [] })).toBe(true);
  });

  test("domains match exactly on what follows the last @", () => {
    const domains = { allowedDomains: ["example.com"] };

    expect(allowed(domains, {})).toBe(true);
    expect(allowed(domains, { email: "alice@sub.example.com" })).toBe(false);
    expect(allowed(domains, { email: "alice@EXAMPLE.com" })).toBe(false);
    expect(allowed(domains, { email: "alice@evil.com@example.com" })).toBe(true);
    expect(allowed(domains, { email: "example.com" })).toBe(false);
    expect(allowed(domains, { email: undefined })).toBe(false);
  });

  test("users match the whole email exactly", () => {
    const users = { allowedUsers: ["alice@example.com"] };

    expect(allowed(users, {})).toBe(true);
    expect(allowed(users, { email: "Alice@example.com" })).toBe(false);
    expect(allowed(users, { email: undefined })).toBe(false);
  });

  test("the 0.30 email list restricts like the old user list", () => {
    const emails = { allowedEmails: ["alice@example.com"] };

    expect(allowed(emails, {})).toBe(true);
    expect(allowed(emails, { email: "mallory@example.com" })).toBe(false);
    expect(allowed(emails, { emailVerified: false })).toBe(false);
  });

  test("a list Headplane can't read refuses everyone", () => {
    expect(allowed({ malformedKeys: ["allowed_emails"] }, {})).toBe(false);
  });

  test("groups need one exact match, and no claim means no groups", () => {
    const groups = { allowedGroups: ["admins", "staff"] };

    expect(allowed(groups, {})).toBe(true);
    expect(allowed(groups, { groups: ["Staff"] })).toBe(false);
    expect(allowed(groups, { groups: [] })).toBe(false);
  });

  test("an unverified email fails email checks only when verification is required", () => {
    const unverified = { emailVerified: false };

    expect(allowed({ allowedDomains: ["example.com"] }, unverified)).toBe(false);
    expect(allowed({ allowedUsers: ["alice@example.com"] }, unverified)).toBe(false);
    expect(allowed({ allowedGroups: ["staff"] }, unverified)).toBe(true);
    expect(
      allowed({ allowedDomains: ["example.com"], requireVerifiedEmail: false }, unverified),
    ).toBe(true);
  });

  test("every set list has to pass", () => {
    const all = { allowedDomains: ["example.com"], allowedGroups: ["admins"] };

    expect(allowed(all, {})).toBe(false);
    expect(allowed(all, { groups: ["admins"] })).toBe(true);
  });
});

describe("restriction claims", () => {
  test("a single group sent as a string counts as one group", () => {
    expect(parseGroupsClaim("staff")).toEqual(["staff"]);
    expect(parseGroupsClaim(["staff", 7, null])).toEqual(["staff"]);
    expect(parseGroupsClaim({ staff: true })).toBeUndefined();
  });

  test("email_verified accepts booleans and Go's boolean strings only", () => {
    expect(parseEmailVerifiedClaim(true)).toBe(true);
    expect(parseEmailVerifiedClaim("True")).toBe(true);
    expect(parseEmailVerifiedClaim("1")).toBe(true);
    expect(parseEmailVerifiedClaim("yes")).toBe(false);
    expect(parseEmailVerifiedClaim(1)).toBe(false);
    expect(parseEmailVerifiedClaim(undefined)).toBe(false);
  });
});

describe("requiring a verified email", () => {
  function required(version: string, keys: Parameters<typeof requiresVerifiedEmail>[0]) {
    const parsed = parseServerVersion(version);
    return requiresVerifiedEmail(keys, { version: parsed, capabilities: capabilitiesFor(parsed) });
  }

  test.for<[string, Parameters<typeof requiresVerifiedEmail>[0], boolean]>([
    ["0.29.8", { emailVerifiedRequired: false }, false],
    ["0.29.8", { requireVerifiedEmail: false }, true],
    ["0.30.0", { requireVerifiedEmail: false }, false],
    ["0.30.0", { emailVerifiedRequired: false }, true],
    ["0.27.1", {}, false],
    ["dev", { emailVerifiedRequired: false }, false],
    ["dev", { requireVerifiedEmail: false }, false],
    ["dev", { emailVerifiedRequired: false, requireVerifiedEmail: true }, true],
    ["dev", {}, true],
  ])("on %s with %o is %s", ([version, keys, expected]) => {
    expect(required(version, keys)).toBe(expected);
  });
});
