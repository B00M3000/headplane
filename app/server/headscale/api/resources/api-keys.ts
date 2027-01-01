import type { Key } from "~/types";

import type { Capabilities } from "../capabilities";
import type { Transport } from "../transport";

export interface ApiKeyApi {
  list(): Promise<Key[]>;
  /**
   * Throws unless Headscale accepts this key. A success is remembered briefly,
   * since every page load asks and Headscale limits the request rate.
   */
  verify(): Promise<void>;
}

const VERIFIED_FOR_MS = 30_000;

export function makeApiKeyApi(
  transport: Transport,
  _capabilities: Capabilities,
  apiKey: string,
  // When each key was last accepted, shared by every client of one server.
  verified: Map<string, number>,
): ApiKeyApi {
  const api: ApiKeyApi = {
    list: async () => {
      const { apiKeys } = await transport.request<{ apiKeys: Key[] }>({
        method: "GET",
        path: "v1/apikey",
        apiKey,
      });
      return apiKeys;
    },
    verify: async () => {
      const at = verified.get(apiKey);
      if (at !== undefined && Date.now() - at < VERIFIED_FOR_MS) return;

      await api.list();
      verified.set(apiKey, Date.now());
    },
  };
  return api;
}
