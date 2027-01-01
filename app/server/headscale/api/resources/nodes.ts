import type { HostInfo, Machine } from "~/types";
import log from "~/utils/log";

import type { Capabilities } from "../capabilities";
import { headscaleErrorMessage } from "../error-client";
import type { Transport } from "../transport";

interface RawMachine extends Omit<Machine, "tags"> {
  tags?: string[];
  forcedTags?: string[];
  validTags?: string[];
  invalidTags?: string[];
}

interface V0Node {
  nodeKey: string;
  clientVersion?: string;
  os?: string;
}

interface V2Device {
  nodeKey: string;
  clientConnectivity?: {
    mappingVariesByDestIP?: boolean;
    clientSupports?: Partial<
      Record<"hairPinning" | "ipv6" | "pcp" | "pmp" | "udp" | "upnp", boolean | null>
    >;
  };
}

// v2 reports `false` for a value the machine never sent, so only `true` says
// anything. The rest stays unset, which shows as unknown.
function netInfoFromDevice({ clientConnectivity }: V2Device): HostInfo["NetInfo"] {
  const supports = clientConnectivity?.clientSupports;
  const reported = Object.entries({
    MappingVariesByDestIP: clientConnectivity?.mappingVariesByDestIP,
    HairPinning: supports?.hairPinning,
    WorkingIPv6: supports?.ipv6,
    WorkingUDP: supports?.udp,
    UPnP: supports?.upnp,
    PCP: supports?.pcp,
    PMP: supports?.pmp,
  }).filter(([, value]) => value === true);

  return reported.length > 0 ? Object.fromEntries(reported) : undefined;
}

// The largest page v0 serves; it defaults to 25.
const V0_PAGE_SIZE = 1000;

// When enabling expiry we set it to 180 days, following Tailscale.
export const KEY_EXPIRY_DAYS = 180;

export interface NodeApi {
  list(): Promise<Machine[]>;
  get(id: string): Promise<Machine>;
  delete(id: string): Promise<void>;
  register(user: string, key: string): Promise<Machine>;
  approveRoutes(id: string, routes: string[]): Promise<void>;
  expire(id: string): Promise<void>;
  rename(id: string, newName: string): Promise<void>;
  setTags(id: string, tags: string[]): Promise<void>;
  toggleExpiry(nodeId: string, disableExpiry: boolean): Promise<void>;
  /**
   * Reassign a node to a different user. Only present when
   * `capabilities.nodeOwnerIsImmutable` is false (Headscale < 0.28).
   */
  reassignUser?: (id: string, user: string) => Promise<void>;
  /**
   * Host details that peers, and so the agent, no longer receive, by node key.
   * Only present when `capabilities.hasHostDetailsApi` (Headscale 0.30+).
   */
  hostDetails?: () => Promise<Record<string, HostInfo>>;
}

// This is polled, so a failing /api/v2 is reported once until it works again.
let hasWarnedAboutV2 = false;

export function makeNodeApi(
  transport: Transport,
  capabilities: Capabilities,
  apiKey: string,
): NodeApi {
  function normalize(raw: RawMachine): Machine {
    // Nodes reach the browser, and Headscale can include the full key here.
    const preAuthKey = raw.preAuthKey && { ephemeral: raw.preAuthKey.ephemeral };
    if (capabilities.nodeTagsAreFlat) {
      return { ...raw, preAuthKey, tags: raw.tags ?? [] } as Machine;
    }

    const tags = Array.from(new Set([...(raw.forcedTags ?? []), ...(raw.validTags ?? [])]));
    return { ...raw, preAuthKey, tags } as Machine;
  }

  const api: NodeApi = {
    list: async () => {
      const { nodes } = await transport.request<{ nodes: RawMachine[] }>({
        method: "GET",
        path: "v1/node",
        apiKey,
      });
      return nodes.map(normalize);
    },
    get: async (id) => {
      const { node } = await transport.request<{ node: RawMachine }>({
        method: "GET",
        path: `v1/node/${id}`,
        apiKey,
      });
      return normalize(node);
    },
    delete: async (id) => {
      await transport.request({ method: "DELETE", path: `v1/node/${id}`, apiKey });
    },
    register: async (user, key) => {
      // Headscale's node registration endpoint expects the key as both the
      // query string and body input. Pre 0.29 also expects the raw ID, 0.29+
      // expects the full `hskey-authreq-<id>` pattern.
      const registerKey = capabilities.registerKeyIncludesAuthReqPrefix
        ? key
        : key.replace(/^hskey-authreq-/, "");

      const qp = new URLSearchParams();
      qp.append("user", user);
      qp.append("key", registerKey);

      const { node } = await transport.request<{ node: RawMachine }>({
        method: "POST",
        path: `v1/node/register?${qp.toString()}`,
        apiKey,
        body: { user, key: registerKey },
      });

      return normalize(node);
    },
    approveRoutes: async (id, routes) => {
      await transport.request({
        method: "POST",
        path: `v1/node/${id}/approve_routes`,
        apiKey,
        body: { routes },
      });
    },
    expire: async (id) => {
      await transport.request({ method: "POST", path: `v1/node/${id}/expire`, apiKey });
    },
    rename: async (id, newName) => {
      await transport.request({
        method: "POST",
        path: `v1/node/${id}/rename/${encodeURIComponent(newName)}`,
        apiKey,
      });
    },
    setTags: async (id, tags) => {
      await transport.request({
        method: "POST",
        path: `v1/node/${id}/tags`,
        apiKey,
        body: { tags },
      });
    },
    toggleExpiry: async (nodeId, disableExpiry) => {
      const expiry = new Date(Date.now() + KEY_EXPIRY_DAYS * 86_400_000).toISOString();
      const query = disableExpiry ? "disableExpiry=true" : `expiry=${encodeURIComponent(expiry)}`;

      await transport.request({
        method: "POST",
        path: `v1/node/${nodeId}/expire?${query}`,
        apiKey,
      });
    },
  };

  if (capabilities.hasHostDetailsApi) {
    async function listV0() {
      const nodes: V0Node[] = [];
      let pageToken: string | undefined;
      do {
        const page = await transport.request<{ nodes: V0Node[]; nextPageToken?: string }>({
          method: "GET",
          path: "headscale/v0/nodes",
          apiKey,
          query: { pageSize: V0_PAGE_SIZE, pageToken },
        });
        nodes.push(...page.nodes);
        pageToken = page.nextPageToken || undefined;
      } while (pageToken);
      return nodes;
    }

    api.hostDetails = async () => {
      const [nodes, { devices }] = await Promise.all([
        listV0(),
        // Only NAT details come from v2, so version and OS don't depend on it.
        transport
          .request<{ devices: V2Device[] }>({
            method: "GET",
            path: "v2/tailnet/-/devices",
            apiKey,
            query: { fields: "all" },
          })
          .then((reply) => {
            hasWarnedAboutV2 = false;
            return reply;
          })
          .catch((error) => {
            if (!hasWarnedAboutV2) {
              hasWarnedAboutV2 = true;
              log.warn(
                "api",
                "Couldn't read NAT details from Headscale's /api/v2: %s",
                headscaleErrorMessage(error) ?? String(error),
              );
            }

            return { devices: [] as V2Device[] };
          }),
      ]);

      // `lastSeen` is left out on purpose: both APIs report "now" for a
      // connected machine, which would make every poll look like a change.
      const netInfo = new Map(devices.map((d) => [d.nodeKey, netInfoFromDevice(d)]));
      // A machine that never connected has empty values, which are left out.
      return Object.fromEntries(
        nodes.flatMap((node) => {
          const details: HostInfo = {
            IPNVersion: node.clientVersion || undefined,
            OS: node.os || undefined,
            NetInfo: netInfo.get(node.nodeKey),
          };
          return Object.values(details).some(Boolean) ? [[node.nodeKey, details]] : [];
        }),
      );
    };
  }

  if (!capabilities.nodeOwnerIsImmutable) {
    api.reassignUser = async (id, user) => {
      await transport.request({
        method: "POST",
        path: `v1/node/${id}/user`,
        apiKey,
        body: { user },
      });
    };
  }

  return api;
}
