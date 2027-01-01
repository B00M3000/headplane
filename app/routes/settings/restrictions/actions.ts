import * as v from "valibot";

import {
  authContext,
  headscaleConfigContext,
  headscaleContext,
  integrationContext,
} from "~/server/context";
import type { Headscale } from "~/server/headscale/api";
import type { AllowedKey, UserListKey } from "~/server/headscale/config-loader";
import { ActionError, createAction } from "~/server/web/actions";
import { Capabilities } from "~/server/web/roles";
import { invalid, ok, parseValues } from "~/utils/form";

import { restrictionTypes, restrictionValue, type RestrictionType } from "./schemas";

const labels = { domain: "Domain", group: "Group", user: "User" };

function unknownVersion() {
  return new ActionError(
    "Headplane doesn't know which Headscale version this is, so it can't tell which setting to write. Check that Headscale is running and try again.",
    503,
  );
}

// The user list was renamed in Headscale 0.30, which exits on the old name, and
// older releases ignore the new one. The name already in the file wins.
function restrictionKey(
  type: RestrictionType,
  userListKeys: UserListKey[],
  { version, capabilities }: Headscale,
): AllowedKey {
  if (type === "domain") return "allowed_domains";
  if (type === "group") return "allowed_groups";
  if (userListKeys.length > 1) {
    throw new ActionError(
      "The Headscale configuration has both oidc.allowed_users and oidc.allowed_emails. Keep one of them.",
    );
  }

  if (userListKeys.length === 1) return userListKeys[0];
  if (version.unknown) throw unknownVersion();

  return capabilities.oidcUsesAllowedEmails ? "allowed_emails" : "allowed_users";
}

export const restrictionAction = createAction({
  capability: Capabilities.configure_iam,
  async setup({ request, context }) {
    const principal = await context.get(authContext).require(request);
    const headscale = context.get(headscaleContext);
    const config = context.get(headscaleConfigContext);
    const integration = context.get(integrationContext);
    if (!config.writable()) {
      throw new ActionError("The Headscale configuration is read-only.", 403);
    }

    // The config key behind a list and what's in it now.
    async function current(type: RestrictionType) {
      const oidc = config.getOIDCConfig();
      // Headscale may have been upgraded since the version was last read.
      if (type === "user" && oidc?.userListKeys.length === 0) {
        if (!(await headscale.refreshVersion())) throw unknownVersion();
      }

      const key = restrictionKey(type, oidc?.userListKeys ?? [], headscale);
      if (oidc?.malformedKeys.includes(key)) {
        throw new ActionError(
          `oidc.${key} isn't a list in the Headscale configuration. Fix it there first.`,
        );
      }

      const values = {
        allowed_domains: oidc?.allowedDomains,
        allowed_groups: oidc?.allowedGroups,
        allowed_users: oidc?.allowedUsers,
        allowed_emails: oidc?.allowedEmails,
      }[key];
      return { key, values: values ?? [] };
    }

    async function save(key: AllowedKey, values: string[]) {
      // An empty user list is dropped, not left behind under a name that a
      // later Headscale refuses to start with.
      const isEmptyUserList =
        values.length === 0 && (key === "allowed_users" || key === "allowed_emails");
      await config.patch([{ path: `oidc.${key}`, value: isEmptyUserList ? null : values }]);
      if (integration && !(await integration.onConfigChange(headscale))) {
        throw new ActionError(
          "Saved, but Headscale didn't come back after restarting. Check its logs.",
          502,
        );
      }
    }

    // Adding to a list Headscale ignores would look like it restricted sign-in.
    async function requireReadsAllowedEmails() {
      if (!(await headscale.refreshVersion()) || headscale.version.unknown) throw unknownVersion();
      if (!headscale.capabilities.oidcUsesAllowedEmails) {
        throw new ActionError(
          "This Headscale version ignores oidc.allowed_emails. Rename it to oidc.allowed_users in the Headscale configuration first.",
        );
      }
    }

    return { principal, current, requireReadsAllowedEmails, save };
  },
  intents: {
    add: {
      fields: { type: v.picklist(restrictionTypes), value: v.string() },
      async handler(input, { current, requireReadsAllowedEmails, save }) {
        const value = parseValues(restrictionValue[input.type], input.value);
        if (!value.ok) {
          return invalid({ value: value.errors.form });
        }

        const { key, values } = await current(input.type);
        if (key === "allowed_emails") await requireReadsAllowedEmails();
        if (values.includes(value.data)) {
          return invalid({ value: `This ${input.type} is already in the list.` });
        }

        await save(key, [...values, value.data]);
        return ok(`${labels[input.type]} added`);
      },
    },
    remove: {
      fields: { type: v.picklist(restrictionTypes), value: v.string() },
      async handler(input, { current, save }) {
        const { key, values } = await current(input.type);
        if (!values.includes(input.value)) {
          throw new ActionError(`This ${input.type} isn't in the list.`);
        }

        await save(
          key,
          values.filter((value) => value !== input.value),
        );
        return ok(`${labels[input.type]} removed`);
      },
    },
  },
});
