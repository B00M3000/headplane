import type { RouteConfigEntry } from "@react-router/dev/routes";

import routes from "~/routes";

export type Handler = ((args: never) => unknown) & { intents?: string[] };
export interface RouteModule {
  loader?: Handler;
  action?: Handler;
}

export interface RouteEntry {
  file: string;
  path: string;
  module: RouteModule;
  intent?: string;
}

const modules = import.meta.glob<RouteModule>("/app/{routes,layout}/**/*.{ts,tsx}");

async function flatten(entries: RouteConfigEntry[], parent = ""): Promise<RouteEntry[]> {
  const flat: RouteEntry[] = [];
  for (const entry of entries) {
    const path = entry.path ? `${parent}/${entry.path}`.replace(/\/+/g, "/") : parent;
    const load = modules[`/app/${entry.file}`];
    if (!load) throw new Error(`No module for ${entry.file}`);

    flat.push({ file: entry.file, path: path || "/", module: await load() });
    flat.push(...(await flatten(entry.children ?? [], path)));
  }

  return flat;
}

// Every loader and every action intent in app/routes.ts outside `skip`.
export async function routeHandlers(skip: Set<string>) {
  const entries = (await flatten(await routes)).filter((entry) => !skip.has(entry.file));

  return {
    loaders: entries.filter((entry) => entry.module.loader),
    actions: entries
      .filter((entry) => entry.module.action)
      .flatMap((entry) =>
        (entry.module.action!.intents ?? [undefined]).map((intent) => ({ ...entry, intent })),
      ),
  };
}

export const label = (entry: RouteEntry) => `${entry.file} ${entry.intent ?? ""}`.trim();
