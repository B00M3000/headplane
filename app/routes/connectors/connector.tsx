import { data, redirect, useFetchers, useNavigate, useNavigation } from "react-router";

import AddressMenu from "~/components/address-menu";
import Chip from "~/components/chip";
import Link from "~/components/link";
import PageError from "~/components/page-error";
import PageHeader from "~/components/page-header";
import Section, { Row, RowList } from "~/components/section";
import StatusCircle from "~/components/status-circle";
import { Table, TableBody, TableCell, TableHeader } from "~/components/table";
import { loadConnectors } from "~/server/connectors/load";
import { EXIT_CONNECTOR_ID, findConnector, type ConnectorStatus } from "~/server/connectors/status";
import {
  headscaleConfigContext,
  headscaleLiveStoreContext,
  requestApiContext,
} from "~/server/context";
import { nodesResource } from "~/server/headscale/live-store";

import type { Route } from "./+types/connector";
import Approval from "./components/approval";
import Diagram from "./components/diagram";
import StatusBadge from "./components/status-badge";
import {
  connectorName,
  connectorRole,
  HEALTHY_MEANING,
  HOST_STATES,
  routeLabel,
  takeoverNote,
} from "./labels";
import { addressAfterRevoking, hostsLastSeen, hostsOnline, hostVersions } from "./summary";

const STATUS_MEANING: Record<ConnectorStatus, string> = {
  healthy: "Every route is served, and every approved machine is available.",
  degraded: "Every route is still served, but an approved backup isn't available.",
  down: "An approved route has no available machine serving it.",
  pending: "A machine advertises a route that hasn't been approved.",
  unknown: "Headscale can't be reached, so the current state isn't known.",
};

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { connectors, machines, reachable, writable } = await loadConnectors(request, context);

  const connector = findConnector(connectors, params.id);
  if (!connector) {
    // Approving or removing a route can move a machine elsewhere.
    const { api } = await context.get(requestApiContext)(request);
    const nodes = await context.get(headscaleLiveStoreContext).get(nodesResource, api);
    const exits = connectors.find((other) => other.id === EXIT_CONNECTOR_ID);
    if (exits?.nodeIds.includes(params.id)) throw redirect(`/connectors/${EXIT_CONNECTOR_ID}`);
    if (params.id === EXIT_CONNECTOR_ID || nodes.data.some((node) => node.id === params.id)) {
      throw redirect("/connectors");
    }

    throw data(null, { status: 404 });
  }

  const headscaleConfig = context.get(headscaleConfigContext);
  return {
    connector,
    isMagicOff: headscaleConfig.isMagicDNSOff(),
    machines,
    magic: headscaleConfig.getMagicDNSBaseDomain(),
    reachable,
    writable,
  };
}

function SummaryCard({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="border-line bg-surface min-w-0 rounded-lg border p-3">
      <dt className="text-muted text-xs">{label}</dt>
      <dd className="mt-1 text-lg font-semibold break-words tabular-nums">{children}</dd>
    </div>
  );
}

export default function Page({
  loaderData: { connector, isMagicOff, machines, magic, reachable, writable },
  params,
}: Route.ComponentProps) {
  const navigate = useNavigate();
  const navigation = useNavigation();
  const fetchers = useFetchers();
  const name = connectorName(connector, machines);
  const hosts = connector.nodeIds.map((id) => machines[id]);
  const statesOf = (nodeId: string) =>
    connector.routes.flatMap(({ route, hosts }) =>
      hosts.filter((host) => host.nodeId === nodeId).map((host) => ({ route, ...host })),
    );
  const lastSeen = (host: (typeof hosts)[number]) => hostsLastSeen([host], reachable);

  // Moves to another machine's address first, since this one's is about to lead
  // away from the group.
  function keepGroup(nodeId: string, route: string) {
    const address = navigation.location?.pathname ?? `/connectors/${params.id}`;
    // A navigation's path starts with the base path.
    if (!address.endsWith(`/connectors/${nodeId}`)) return;

    const saving = fetchers.flatMap(({ formData }) =>
      formData?.get("enabled") === "false"
        ? formData.getAll("routes").map((value) => ({
            nodeId: String(formData.get("node_id")),
            route: String(value),
          }))
        : [],
    );
    const id = addressAfterRevoking(connector, nodeId, route, saving);
    if (id === nodeId) return;
    void navigate(`/connectors/${id}`, { replace: true, preventScrollReset: true });
  }

  const stateChips = (nodeId: string) => (
    <span className="flex flex-col items-start gap-1">
      {statesOf(nodeId).map(({ route, state }) => (
        <span className="flex flex-wrap items-center gap-1.5" key={route}>
          <Chip text={HOST_STATES[state].label} variant={HOST_STATES[state].variant} />
          {connector.routes.length > 1 && (
            <span className="text-muted font-mono text-xs break-all">{routeLabel(route)}</span>
          )}
        </span>
      ))}
    </span>
  );

  const addressMenu = (host: (typeof hosts)[number]) => (
    <AddressMenu
      ipAddresses={host.ipAddresses}
      isCompact
      isMagicOff={isMagicOff}
      magic={magic}
      name={host.name}
    />
  );

  const hostLink = (host: (typeof hosts)[number]) => (
    <span className="flex items-center gap-2">
      {reachable && <StatusCircle isExpired={host.expired} isOnline={host.online} />}
      <Link
        className="focus-ring hover:text-accent rounded-sm font-medium"
        to={`/machines/${host.id}`}
      >
        {host.name}
      </Link>
    </span>
  );

  return (
    <div className="max-w-5xl">
      <nav aria-label="Breadcrumb" className="text-muted mb-3 text-sm">
        <Link className="hover:text-fg" to="/connectors">
          Connectors
        </Link>
        <span className="mx-1.5">/</span>
        <span className="text-fg">{name}</span>
      </nav>
      <PageHeader
        description={`${connectorRole(connector.routes)}. ${HEALTHY_MEANING}`}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {name}
            <StatusBadge status={connector.status} />
          </span>
        }
      />
      <p className="mb-4">{STATUS_MEANING[connector.status]}</p>
      <dl className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <SummaryCard label="Status">
          <span className="capitalize">{connector.status}</span>
        </SummaryCard>
        <SummaryCard label="Hosts online">{hostsOnline(hosts, reachable)}</SummaryCard>
        <SummaryCard label="Routes">{connector.routes.length}</SummaryCard>
        <SummaryCard label="Version">{hostVersions(hosts)}</SummaryCard>
      </dl>

      <h2 className="mb-3 font-semibold">Traffic path</h2>
      <Diagram connector={connector} machines={machines} />

      <h2 className="mt-8 mb-2 font-semibold">Hosts</h2>
      <div className="hidden md:block">
        <Table>
          <thead>
            <tr>
              <TableHeader>Machine</TableHeader>
              <TableHeader>State</TableHeader>
              <TableHeader>Address</TableHeader>
              <TableHeader>Version</TableHeader>
              <TableHeader>Last seen</TableHeader>
            </tr>
          </thead>
          <TableBody>
            {hosts.map((host) => (
              <tr key={host.id}>
                <TableCell>{hostLink(host)}</TableCell>
                <TableCell>{stateChips(host.id)}</TableCell>
                <TableCell>{addressMenu(host)}</TableCell>
                <TableCell className="text-muted font-mono text-xs leading-5">
                  {host.version ?? "Unknown"}
                </TableCell>
                <TableCell className="text-muted" suppressHydrationWarning>
                  {lastSeen(host)}
                </TableCell>
              </tr>
            ))}
          </TableBody>
        </Table>
      </div>
      <ul className="flex flex-col gap-3 md:hidden">
        {hosts.map((host) => (
          <li
            className="border-line bg-surface flex flex-col gap-2 rounded-lg border p-3"
            key={host.id}
          >
            {hostLink(host)}
            {stateChips(host.id)}
            <div>{addressMenu(host)}</div>
            <span className="text-muted text-xs break-all" suppressHydrationWarning>
              Version: {host.version ?? "Unknown"} · Last seen: {lastSeen(host)}
            </span>
          </li>
        ))}
      </ul>

      <div className="mt-8">
        <Section
          description={
            writable
              ? "Traffic only uses a machine for a route once it's approved."
              : "Your role can view approvals but not change them."
          }
          title="Route approval"
        >
          <RowList>
            {connector.routes.flatMap(({ route, hosts }) =>
              hosts.map((host) => {
                const note = writable ? takeoverNote(host, machines) : undefined;
                const noteId = `takeover-${host.nodeId}-${route}`;
                return (
                  <Row
                    action={
                      writable ? (
                        <Approval
                          approved={host.approved}
                          describedBy={note && noteId}
                          disabled={!reachable}
                          label={`Approve ${routeLabel(route)} on ${machines[host.nodeId].name}`}
                          nodeId={host.nodeId}
                          onRevoke={() => keepGroup(host.nodeId, route)}
                          route={route}
                        />
                      ) : (
                        <span className="text-muted shrink-0 text-xs">
                          {host.approved ? "Approved" : "Not approved"}
                        </span>
                      )
                    }
                    key={`${route} ${host.nodeId}`}
                  >
                    <span className="block font-mono text-xs break-all">{routeLabel(route)}</span>
                    <span className="text-muted block text-xs">{machines[host.nodeId].name}</span>
                    {note && (
                      <span className="text-muted block text-xs break-words" id={noteId}>
                        {note}
                      </span>
                    )}
                  </Row>
                );
              }),
            )}
          </RowList>
        </Section>
      </div>
    </div>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <PageError error={error} page="this connector" />;
}
