import { useRef } from "react";

import Link from "~/components/link";
import { Table, TableBody, TableCell, TableHeader } from "~/components/table";
import type { ConnectorMachine } from "~/server/connectors/load";
import type { ConnectorRoute, RouteHost } from "~/server/connectors/status";

import { EXIT, HOST_STATES, routeLabel, takeoverNote } from "../labels";
import { ApproveButton } from "./approval";
import StatusBadge from "./status-badge";

interface RouteTableProps {
  rows: ConnectorRoute[];
  machines: Record<string, ConnectorMachine>;
  writable: boolean;
}

// The connector's own page, where an approval can also be taken back.
function connectorPath({ route, hosts }: ConnectorRoute) {
  const approved = hosts.find((host) => host.approved);
  return `/connectors/${route === EXIT && approved ? EXIT : (approved ?? hosts[0]).nodeId}`;
}

// Everything the map shows, as text.
export default function RouteTable({ rows, machines, writable }: RouteTableProps) {
  const tableRef = useRef<HTMLTableElement>(null);

  // Approving removes the button, so keyboards continue from the same row.
  function focusRow(route: string) {
    const rows = [...(tableRef.current?.tBodies[0].rows ?? [])];
    const row = rows.find((other) => other.dataset.route === route) ?? rows[0];
    row?.querySelector("a")?.focus();
  }

  const machineLinks = (hosts: RouteHost[], withState = false) =>
    hosts.map(({ nodeId, state }) => (
      <span className="block" key={nodeId}>
        <Link
          className="focus-ring hover:text-accent rounded-sm break-words"
          to={`/machines/${nodeId}`}
        >
          {machines[nodeId].name}
        </Link>
        {withState && <span className="text-muted">: {HOST_STATES[state].label}</span>}
      </span>
    ));

  return (
    <Table aria-label="Routes" ref={tableRef} stacked>
      <thead>
        <tr>
          <TableHeader>Destination</TableHeader>
          <TableHeader>Type</TableHeader>
          <TableHeader>Serving</TableHeader>
          <TableHeader>Standby</TableHeader>
          <TableHeader>Status</TableHeader>
          {writable && <TableHeader>Actions</TableHeader>}
        </tr>
      </thead>
      <TableBody>
        {rows.map((destination) => {
          const { route, status, hosts } = destination;
          const inState = (state: RouteHost["state"]) => hosts.filter((h) => h.state === state);
          const serving = inState("serving");
          const standby = inState("standby");
          const others = hosts.filter((h) => h.state !== "serving" && h.state !== "standby");
          return (
            <tr data-route={route} key={route}>
              <TableCell className="font-mono text-xs leading-5 font-medium">
                <Link
                  className="focus-ring hover:text-accent rounded-sm break-all"
                  to={connectorPath(destination)}
                >
                  {routeLabel(route)}
                </Link>
              </TableCell>
              <TableCell className="text-muted" label="Type">
                {route === EXIT ? "Exit node" : "Subnet"}
              </TableCell>
              <TableCell label="Serving">
                {serving.length > 0 ? (
                  machineLinks(serving)
                ) : (
                  <span className="text-muted">None</span>
                )}
              </TableCell>
              <TableCell label="Standby">
                {standby.length > 0 ? (
                  machineLinks(standby)
                ) : (
                  <span className="text-muted">None</span>
                )}
              </TableCell>
              <TableCell label="Status">
                <StatusBadge status={status} />
                {others.length > 0 && (
                  <div className="mt-1 text-xs">{machineLinks(others, true)}</div>
                )}
              </TableCell>
              {writable && (
                <TableCell>
                  <div className="flex flex-col items-start gap-2">
                    {inState("pending").map((host) => (
                      <ApproveButton
                        key={host.nodeId}
                        name={machines[host.nodeId].name}
                        nodeId={host.nodeId}
                        note={takeoverNote(host, machines)}
                        onFocusLost={() => focusRow(route)}
                        route={route}
                        routeName={routeLabel(route)}
                      />
                    ))}
                  </div>
                </TableCell>
              )}
            </tr>
          );
        })}
      </TableBody>
    </Table>
  );
}
