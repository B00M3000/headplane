import { X } from "lucide-react";

import Link from "~/components/link";
import type { ConnectorMachine } from "~/server/connectors/load";
import type { Connector, HostState } from "~/server/connectors/status";
import cn from "~/utils/cn";

import { HOST_STATES, routeLabel } from "../labels";
import StatusBadge from "./status-badge";

const ROW = 64;

type Line = "serving" | "standby" | "pending" | "down" | "unknown";

const LINES: Record<Line, { label: string; className: string; dash?: string }> = {
  serving: { label: "Serving", className: "stroke-ok stroke-[2.5]" },
  standby: { label: "Standby", className: "stroke-muted stroke-[1.5]", dash: "7 5" },
  pending: { label: "Needs approval", className: "stroke-warn stroke-2", dash: "2 5" },
  down: { label: "Unavailable", className: "stroke-bad stroke-2" },
  unknown: { label: "Unknown", className: "stroke-muted stroke-[1.5]", dash: "2 5" },
};

function lineFor(state: HostState): Line {
  if (state === "offline" || state === "expired" || state === "not_advertised") return "down";
  return state;
}

interface DiagramProps {
  connector: Connector;
  machines: Record<string, ConnectorMachine>;
}

// This connector's routes on the left, the machines offering them on the right.
export default function Diagram({ connector, machines }: DiagramProps) {
  const { routes, nodeIds } = connector;
  const height = Math.max(routes.length, nodeIds.length) * ROW;
  // The shorter column is centered against the longer one.
  const y = (index: number, count: number) => (height - count * ROW) / 2 + index * ROW + ROW / 2;

  const links = routes.flatMap(({ route, hosts }, routeIndex) =>
    hosts.map((host) => ({
      key: `${route} ${host.nodeId}`,
      line: lineFor(host.state),
      from: y(routeIndex, routes.length),
      to: y(nodeIds.indexOf(host.nodeId), nodeIds.length),
    })),
  );
  // Serving lines are drawn last, so they stay on top where lines meet.
  const drawn = links.toSorted(
    (a, b) => Number(a.line === "serving") - Number(b.line === "serving"),
  );
  const legend = (Object.keys(LINES) as Line[]).filter((line) =>
    links.some((link) => link.line === line),
  );

  const statesOf = (nodeId: string) => [
    ...new Set(
      routes.flatMap(({ hosts }) =>
        hosts.filter((host) => host.nodeId === nodeId).map((host) => HOST_STATES[host.state].label),
      ),
    ),
  ];

  return (
    <>
      <div
        className={cn(
          "hidden rounded-lg border border-line bg-surface p-4 sm:block",
          "bg-[radial-gradient(var(--color-line-strong)_1px,transparent_1px)] bg-size-[16px_16px]",
        )}
      >
        <div
          className="grid grid-cols-[minmax(0,14rem)_minmax(4rem,1fr)_minmax(0,14rem)]"
          style={{ height }}
        >
          <ul className="flex flex-col justify-center">
            {routes.map(({ route, status }) => (
              <li className="flex items-center" key={route} style={{ height: ROW }}>
                <div className="border-line-strong bg-surface flex w-full items-center justify-between gap-2 rounded-full border py-2 pr-2 pl-4">
                  <span className="truncate font-mono text-xs" title={routeLabel(route)}>
                    {routeLabel(route)}
                  </span>
                  <StatusBadge status={status} />
                </div>
              </li>
            ))}
          </ul>
          <div aria-hidden className="relative">
            <svg
              className="absolute inset-0 size-full overflow-visible"
              preserveAspectRatio="none"
              viewBox={`0 0 100 ${height}`}
            >
              {drawn.map(({ key, line, from, to }) => (
                <path
                  className={cn("fill-none", LINES[line].className)}
                  d={`M0 ${from} C50 ${from} 50 ${to} 100 ${to}`}
                  key={key}
                  strokeDasharray={LINES[line].dash}
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            </svg>
            {links
              .filter((link) => link.line === "down")
              .map(({ key, from, to }) => (
                <span
                  className="border-bad bg-surface text-bad absolute left-1/2 -translate-1/2 rounded-full border p-0.5"
                  key={key}
                  style={{ top: (from + to) / 2 }}
                >
                  <X className="size-3" />
                </span>
              ))}
          </div>
          <ul className="flex flex-col justify-center">
            {nodeIds.map((id) => (
              <li className="flex items-center" key={id} style={{ height: ROW }}>
                <Link
                  className="focus-ring border-line-strong bg-surface hover:bg-hover block w-full rounded-lg border px-3 py-1.5"
                  to={`/machines/${id}`}
                >
                  <span className="block truncate font-medium">{machines[id].name}</span>
                  <span className="text-muted block truncate text-xs">
                    {statesOf(id).join(", ")}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <ul className="text-muted mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {legend.map((line) => (
            <li className="flex items-center gap-1.5" key={line}>
              <svg aria-hidden className="h-2 w-6">
                <path
                  className={cn("fill-none", LINES[line].className)}
                  d="M0 4 H24"
                  strokeDasharray={LINES[line].dash}
                />
              </svg>
              {LINES[line].label}
            </li>
          ))}
        </ul>
      </div>

      {/* Lines don't fit a phone, so each route lists its machines instead. */}
      <ul className="flex flex-col gap-3 sm:hidden">
        {routes.map(({ route, status, hosts }) => (
          <li className="border-line bg-surface rounded-lg border" key={route}>
            <div className="border-line flex items-center justify-between gap-2 border-b px-3 py-2">
              <span className="font-mono text-xs break-all">{routeLabel(route)}</span>
              <StatusBadge status={status} />
            </div>
            <ul className="divide-line divide-y">
              {hosts.map((host) => (
                <li className="flex items-center justify-between gap-2 px-3 py-2" key={host.nodeId}>
                  <Link className="focus-ring truncate" to={`/machines/${host.nodeId}`}>
                    {machines[host.nodeId].name}
                  </Link>
                  <span className="text-muted shrink-0 text-xs">
                    {HOST_STATES[host.state].label}
                  </span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </>
  );
}
