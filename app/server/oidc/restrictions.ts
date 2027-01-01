// Headscale's oidc.allowed_* options, applied to Headplane's own sign-in the
// way doOIDCAuthorization in Headscale's hscontrol/oidc.go applies them.

import type { Headscale } from "~/server/headscale/api";

export interface SignInRestrictions {
  allowedDomains: string[];
  allowedGroups: string[];
  allowedUsers: string[];
  allowedEmails: string[];
  // `allowed_*` keys Headplane can't read, which refuse every sign-in.
  malformedKeys: string[];
  // Headscale 0.28+ with oidc.require_verified_email.
  requireVerifiedEmail: boolean;
}

export interface RestrictionClaims {
  email?: string;
  emailVerified: boolean;
  groups: string[];
}

export function hasRestrictions(restrictions: SignInRestrictions): boolean {
  return (
    restrictions.allowedDomains.length > 0 ||
    restrictions.allowedGroups.length > 0 ||
    restrictions.allowedUsers.length > 0 ||
    restrictions.allowedEmails.length > 0 ||
    restrictions.malformedKeys.length > 0
  );
}

// Whether unverified emails are refused. Each release reads only its own name
// for the setting, and true is its default. Without a known version, go by what
// the file has.
export function requiresVerifiedEmail(
  config: { emailVerifiedRequired?: boolean; requireVerifiedEmail?: boolean },
  { version, capabilities }: Pick<Headscale, "version" | "capabilities">,
): boolean {
  if (!capabilities.signInCanRequireVerifiedEmail) return false;

  const { emailVerifiedRequired, requireVerifiedEmail } = config;
  if (version.unknown) {
    const present = [emailVerifiedRequired, requireVerifiedEmail].filter((v) => v !== undefined);
    return present.length === 0 || present.includes(true);
  }

  return (
    (capabilities.oidcUsesAllowedEmails ? requireVerifiedEmail : emailVerifiedRequired) ?? true
  );
}

// Returns why sign-in is refused, or undefined when it's allowed.
export function signInRefusal(
  restrictions: SignInRestrictions,
  claims: RestrictionClaims,
): string | undefined {
  const { allowedDomains, allowedGroups, allowedUsers, allowedEmails, malformedKeys } =
    restrictions;
  if (malformedKeys.length > 0) {
    return `oidc.${malformedKeys[0]} isn't a list of strings`;
  }

  if (allowedGroups.length > 0 && !claims.groups.some((group) => allowedGroups.includes(group))) {
    return "not in any of oidc.allowed_groups";
  }

  const hasEmailChecks =
    allowedDomains.length > 0 || allowedUsers.length > 0 || allowedEmails.length > 0;
  if (hasEmailChecks && restrictions.requireVerifiedEmail && !claims.emailVerified) {
    return "email isn't verified and Headscale requires verified emails";
  }

  const email = claims.email ?? "";
  const at = email.lastIndexOf("@");
  if (allowedDomains.length > 0 && (at < 0 || !allowedDomains.includes(email.slice(at + 1)))) {
    return "email domain isn't in oidc.allowed_domains";
  }

  if (allowedUsers.length > 0 && !allowedUsers.includes(email)) {
    return "email isn't in oidc.allowed_users";
  }

  if (allowedEmails.length > 0 && !allowedEmails.includes(email)) {
    return "email isn't in oidc.allowed_emails";
  }
}

// Some providers send a single group as a plain string.
export function parseGroupsClaim(value: unknown): string[] | undefined {
  if (typeof value === "string") {
    return [value];
  }

  if (!Array.isArray(value)) {
    return;
  }

  return value.filter((group): group is string => typeof group === "string");
}

// Some providers send the flag as a string. Accepts what Go's ParseBool does.
export function parseEmailVerifiedClaim(value: unknown): boolean {
  if (typeof value === "boolean") {
    return value;
  }

  return typeof value === "string" && ["1", "t", "T", "true", "TRUE", "True"].includes(value);
}
