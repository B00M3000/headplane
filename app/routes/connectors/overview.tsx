import { Router } from "lucide-react";

import Link from "~/components/link";
import PageError, { ErrorState } from "~/components/page-error";
import PageHeader from "~/components/page-header";
import { Table, TableBody, TableCell, TableHeader } from "~/components/table";
import { loadConnectors } from "~/server/connectors/load";
import { STATUS_ORDER } from "~/server/connectors/status";

import type { Route } from "./+types/overview";
import StatusBadge from "./components/status-badge";
import { connectorName, connectorRole, HEALTHY_MEANING, routeLabel } from "./labels";
import { hostsLastSeen, hostsOnline, hostVersions } from "./summary";

const SHOWN_ROUTES = 3;

export async function loader({ request, context }: Route.LoaderArgs) {
  const { connectors, machines, reachable } = await loadConnectors(request, context);

  const rows = connectors
    .map((connector) => {
      const hosts = connector.nodeIds.map((id) => machines[id]);
      return {
        id: connector.id,
        status: connector.status,
        name: connectorName(connector, machines),
        role: connectorRole(connector.routes),
        routes: connector.routes.map(({ route }) => routeLabel(route)),
        online: hostsOnline(hosts, reachable),
        version: hostVersions(hosts),
        lastSeen: hostsLastSeen(hosts, reachable),
      };
    })
    // Problems first, then by name.
    .toSorted(
      (a, b) =>
        STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) ||
        a.name.localeCompare(b.name, "en", { numeric: true }),
    );

  return { rows };
}

type ConnectorRow = Awaited<ReturnType<typeof loader>>["rows"][number];

function Routes({ routes }: Pick<ConnectorRow, "routes">) {
  const hidden = routes.length - SHOWN_ROUTES;
  return (
    <span className="font-mono text-xs break-all">
      {routes.slice(0, SHOWN_ROUTES).map((route) => (
        <span className="block" key={route}>
          {route}
        </span>
      ))}
      {hidden > 0 && <span className="text-muted block">+{hidden} more</span>}
    </span>
  );
}

export default function Page({ loaderData: { rows } }: Route.ComponentProps) {
  return (
    <>
      <PageHeader
        description={
          <>
            Machines that offer subnet routes or act as exit nodes. {HEALTHY_MEANING}{" "}
            <Link external styled to="https://tailscale.com/kb/1019/subnets">
              Docs
            </Link>
          </>
        }
        title="Connectors"
      />
      {rows.length === 0 ? (
        <ErrorState
          description={
            <>
              A machine shows up here once it advertises a subnet route or offers to be an exit
              node, for example with{" "}
              <code className="font-mono text-xs">tailscale set --advertise-exit-node</code>.
            </>
          }
          icon={<Router />}
          title="No connectors yet"
        />
      ) : (
        <>
          <div className="hidden md:block">
            <Table>
              <thead>
                <tr>
                  <TableHeader className="w-28">Status</TableHeader>
                  <TableHeader>Connector</TableHeader>
                  <TableHeader>Role</TableHeader>
                  <TableHeader>Hosts online</TableHeader>
                  <TableHeader>Routes</TableHeader>
                  <TableHeader>Version</TableHeader>
                  <TableHeader>Last seen</TableHeader>
                </tr>
              </thead>
              <TableBody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <TableCell>
                      <StatusBadge status={row.status} />
                    </TableCell>
                    <TableCell className="font-medium">
                      <Link
                        className="focus-ring hover:text-accent rounded-sm"
                        to={`/connectors/${row.id}`}
                      >
                        {row.name}
                      </Link>
                    </TableCell>
                    <TableCell className="text-muted">{row.role}</TableCell>
                    <TableCell className="tabular-nums">{row.online}</TableCell>
                    <TableCell>
                      <Routes routes={row.routes} />
                    </TableCell>
                    <TableCell className="text-muted font-mono text-xs">{row.version}</TableCell>
                    <TableCell className="text-muted" suppressHydrationWarning>
                      {row.lastSeen}
                    </TableCell>
                  </tr>
                ))}
              </TableBody>
            </Table>
          </div>
          <ul className="flex flex-col gap-3 md:hidden">
            {rows.map((row) => (
              <li key={row.id}>
                <Link
                  className="focus-ring border-line bg-surface hover:bg-hover block rounded-lg border p-3"
                  to={`/connectors/${row.id}`}
                >
                  <span className="flex items-start justify-between gap-2">
                    <span className="min-w-0">
                      <span className="block font-medium break-words">{row.name}</span>
                      <span className="text-muted block text-xs">{row.role}</span>
                    </span>
                    <StatusBadge status={row.status} />
                  </span>
                  <span className="mt-2 block">
                    <Routes routes={row.routes} />
                  </span>
                  <span className="text-muted mt-2 block text-xs" suppressHydrationWarning>
                    Hosts online: {row.online} · Version: {row.version} · Last seen: {row.lastSeen}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <PageError error={error} page="connectors" />;
}
