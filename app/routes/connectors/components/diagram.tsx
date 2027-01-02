import Link from "~/components/link";
import type { ConnectorMachine } from "~/server/connectors/load";
import type { Connector } from "~/server/connectors/status";
import cn from "~/utils/cn";

import { HOST_STATES, routeLabel } from "../labels";
import { CANVAS, Legend, Lines } from "./lines";
import StatusBadge from "./status-badge";

const ROW = 64;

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
      state: host.state,
      from: y(routeIndex, routes.length),
      to: y(nodeIds.indexOf(host.nodeId), nodeIds.length),
    })),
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
      <div className={cn(CANVAS, "hidden p-4 sm:block")}>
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
            <Lines height={height} lines={links} />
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
        <Legend states={links.map((link) => link.state)} />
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
