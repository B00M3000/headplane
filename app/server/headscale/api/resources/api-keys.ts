import type { Key } from "~/types";

import type { Capabilities } from "../capabilities";
import type { Transport } from "../transport";

export interface ApiKeyApi {
  list(): Promise<Key[]>;
  /**
   * Throws unless Headscale accepts this key right now. Callers that ask while
   * a check is in flight share it, since Headscale limits the request rate.
   */
  verify(): Promise<void>;
}

export function makeApiKeyApi(
  transport: Transport,
  _capabilities: Capabilities,
  apiKey: string,
  // Checks in flight, shared by every client of one server.
  pending: Map<string, Promise<void>>,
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
    verify: () => {
      let check = pending.get(apiKey);
      if (!check) {
        check = api
          .list()
          .then(() => {})
          .finally(() => pending.delete(apiKey));
        pending.set(apiKey, check);
      }
      return check;
    },
  };
  return api;
}
