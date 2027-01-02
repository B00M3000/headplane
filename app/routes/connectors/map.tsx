import { SearchX } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useNavigation, useSearchParams } from "react-router";

import Button from "~/components/button";
import PageError, { ErrorState } from "~/components/page-error";
import PageHeader from "~/components/page-header";
import { MachineSearch } from "~/routes/machines/components/machine-search";
import { loadConnectors } from "~/server/connectors/load";
import cn from "~/utils/cn";

import type { Route } from "./+types/map";
import NoConnectors from "./components/no-connectors";
import RouteMap, { type MapItem } from "./components/route-map";
import RouteTable from "./components/route-table";
import ViewSwitch from "./components/view-switch";
import { HEALTHY_MEANING, routeLabel } from "./labels";
import {
  applyView,
  FILTERS,
  formatView,
  parseView,
  SHOWN_DESTINATIONS,
  type Filter,
  type MapView,
} from "./map-view";

const FILTER_LABELS: Record<Filter, string> = {
  all: "All",
  subnets: "Subnets",
  exit: "Exit nodes",
  pending: "Needs approval",
};

export async function loader({ request, context }: Route.LoaderArgs) {
  const { destinations, machines, reachable, writable } = await loadConnectors(request, context);
  return { destinations, machines, reachable, writable };
}

// The address holds the whole view. Returns it with a way to change it.
function useMapView() {
  const navigate = useNavigate();
  const navigation = useNavigation();
  const { key } = useLocation();
  const [searchParams] = useSearchParams();
  // What was typed since the last navigation wins over the router's URL.
  const [typed, setTyped] = useState<{ key: string; query: string }>();

  // A change shows at once, not only after the page has loaded again.
  const next = navigation.location?.pathname.endsWith("/connectors/map")
    ? new URLSearchParams(navigation.location.search)
    : undefined;
  const view = parseView(next ?? searchParams);
  if (typed?.key === key) view.query = typed.query;

  // The search box keeps its own text, so it starts over when the query changes
  // in another way than by typing.
  const [box, setBox] = useState({ id: 0, query: view.query });
  if (box.query !== view.query) setBox({ id: box.id + 1, query: view.query });

  function change(changes: Partial<MapView>) {
    const changed = { ...view, ...changes };
    setTyped({ key, query: changed.query });
    void navigate({ search: formatView(changed) }, { preventScrollReset: true });
  }

  return {
    boxId: box.id,
    view,
    change,
    search(query: string) {
      setBox({ id: box.id, query });
      // The address about to be opened has to include the text too.
      if (next) return change({ query });

      // Navigating on each keystroke would reload the map and cancel live updates.
      setTyped({ key, query });
      const url = new URL(window.location.href);
      url.search = formatView({ ...view, query });
      window.history.replaceState(window.history.state, "", url);
    },
  };
}

export default function Page({
  loaderData: { destinations, machines, reachable, writable },
}: Route.ComponentProps) {
  const { boxId, view, change, search } = useMapView();
  const tableRef = useRef<HTMLDivElement>(null);
  const { filter, query, route, machine, isExpanded } = view;
  const { counts, total, hasSelection, shown, hidden, rows } = useMemo(
    () => applyView(destinations, machines, { filter, query, route, machine, isExpanded }),
    [destinations, machines, filter, query, route, machine, isExpanded],
  );

  let selected: MapItem | null = null;
  if (hasSelection && route) selected = { kind: "route", id: route };
  else if (hasSelection && machine) selected = { kind: "machine", id: machine };

  const problems = hidden.filter(({ status }) => status !== "healthy").length;

  return (
    <>
      <PageHeader
        actions={<ViewSwitch />}
        description={`Every subnet route and exit node, and the machines that offer them. ${HEALTHY_MEANING}`}
        title="Connectors"
      />
      {destinations.length === 0 ? (
        <NoConnectors />
      ) : (
        // Keeps what has focus clear of the header, the footer and the selection bar.
        <div className="[&_:is(a,button)]:scroll-mt-20 [&_:is(a,button)]:scroll-mb-32">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div aria-label="Filter" className="flex flex-wrap gap-1" role="group">
              {FILTERS.map((option) => (
                <button
                  aria-pressed={filter === option}
                  className={cn(
                    "focus-ring flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[13px]",
                    filter === option
                      ? "bg-accent-subtle text-accent border-transparent font-medium"
                      : "border-line-strong text-muted hover:text-fg",
                  )}
                  key={option}
                  onClick={() =>
                    change({ filter: option, route: null, machine: null, isExpanded: false })
                  }
                  type="button"
                >
                  {FILTER_LABELS[option]}
                  <span className="tabular-nums">{counts[option]}</span>
                </button>
              ))}
            </div>
            <div className="max-sm:w-full sm:ml-auto">
              <MachineSearch
                initialQuery={query}
                key={boxId}
                label="Search routes and machines"
                onSearch={search}
                placeholder="Search by route or machine"
              />
            </div>
          </div>
          {total === 0 ? (
            <ErrorState
              description="Try another filter or search."
              icon={<SearchX />}
              title="No routes match"
            >
              <Button
                className="mt-6"
                onClick={() => change({ filter: "all", query: "", route: null, machine: null })}
              >
                Show everything
              </Button>
            </ErrorState>
          ) : (
            <>
              <RouteMap
                all={destinations}
                machines={machines}
                onSelect={(item) =>
                  change({
                    route: item?.kind === "route" ? item.id : null,
                    machine: item?.kind === "machine" ? item.id : null,
                  })
                }
                reachable={reachable}
                selected={selected}
                shown={shown}
              />
              {/* Stays in sight while the table it describes is further down. */}
              <div
                className={cn(
                  "my-3 flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1",
                  selected &&
                    "border-overlay bg-raised shadow-overlay sticky bottom-24 z-10 sm:bottom-14 rounded-lg px-3 py-1.5",
                )}
              >
                <p className="text-muted min-w-0 flex-1 text-sm" role="status">
                  {selected && (
                    <span className="text-fg font-medium break-all">
                      {selected.kind === "route"
                        ? routeLabel(selected.id)
                        : machines[selected.id].name}
                      {": "}
                    </span>
                  )}
                  Showing {rows.length} of {total} {total === 1 ? "destination" : "destinations"}
                </p>
                {selected ? (
                  <div className="flex gap-2">
                    <Button
                      className="max-md:hidden"
                      onClick={() => tableRef.current?.focus()}
                      size="sm"
                    >
                      Go to table
                    </Button>
                    <Button onClick={() => change({ route: null, machine: null })} size="sm">
                      Clear selection
                    </Button>
                  </div>
                ) : (
                  total > SHOWN_DESTINATIONS && (
                    <div className="flex items-center gap-2">
                      {problems > 0 && (
                        <span className="text-muted text-sm">
                          {problems} hidden {problems === 1 ? "needs" : "need"} attention
                        </span>
                      )}
                      <Button onClick={() => change({ isExpanded: !isExpanded })} size="sm">
                        {isExpanded ? "Show fewer" : `Show all ${total}`}
                      </Button>
                    </div>
                  )
                )}
              </div>
              <div className="focus-ring scroll-mt-17 rounded-sm" ref={tableRef} tabIndex={-1}>
                <RouteTable machines={machines} rows={rows} writable={writable} />
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <PageError error={error} page="the routes map" />;
}
