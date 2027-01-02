# Connectors dashboard: plan for this fork

This repository is `B00M3000/headplane`, a fork of `tale/headplane`. It is built together
with a Headscale fork, `B00M3000/headscale`.

**Start with the shared roadmap** in the Headscale fork:
[`.agents/plans/README.md`](https://github.com/B00M3000/headscale/blob/main/.agents/plans/README.md).
It holds the owner's decisions, the order, the status of every step and the working rules.
This file has the details for the Headplane steps, H1 to H6 and S8.

Last updated 2027-01-02. Code references in the plan are to this repository at `6cc25bb` and
to Headscale at `ecb3f7a0b`, before any of it was built.

- [x] H1. Mark the repository as a fork
- [x] H2. Support Headscale 0.30
- [x] H3. Connectors list and detail pages
- [x] H4. Routes map (done once the pull request that ticks this box is merged)
- [ ] H5. Whole-tailnet map
- [ ] H6. "Add connector" wizard
- [ ] S8. Services page

## Rules that matter most here

- **Ask the owner before** starting a step they have not approved yet, merging, pushing a
  tag, publishing an image, or turning workflows on or off. As of 2027-01-02 they have
  approved H1 to H4.
- `gh pr create` targets upstream by default. Always pass `--repo B00M3000/headplane`.
- **Do not push a `v*` tag until `lifecycle.yaml` is turned off** (H1). It reads upstream's
  issue numbers from commit messages, then labels and comments on whatever has the same
  number in this fork.
- Each step is its own pull request, with tests that meet the bar in `AGENTS.md`, docs and
  a changelog line.
- Put new code in new folders. Touch upstream's shared files as little as possible, so that
  merges stay easy.
- This repository is public. Keep the owner's domain, addresses and keys out of it.

## H1. Mark the repository as a fork

- Add a README section: an unofficial fork, what differs, where the images are.
- Keep `build.yaml` and `release.yaml`. Turn off `lifecycle.yaml`, `docs-beta.yaml`,
  `docs-build.yaml`, `docs-publish.yaml`, `labeler.yaml`, `stale.yaml`, `triage.yaml` and
  `pullfrog.yml`. Keep `automated.yaml` only if someone uses the fork through Nix: it commits
  straight to `main`.
- Turn a workflow off with `gh workflow disable <file> --repo B00M3000/headplane`, with the
  owner's approval. Do not delete the files, because that makes merges from upstream harder.
  Do this before merging to `main`, since every push there starts `docs-beta.yaml`.
- Tag releases `vX.Y.Z-fork.N`. `release.yaml` treats any tag with a dash as a pre-release:
  it publishes the version tag, **never moves `latest`**, and skips the docs build.
  `scripts/release.ts` adds a beta notice. This differs from the Headscale fork, where
  `-fork.N` moves `latest`. Change both files if fork releases should be `latest`.
- **Ask the owner** which upstream version a fork release should be based on. `main` is
  upstream's next minor release and its `package.json` still says 0.8.1, while upstream has
  released 0.8.4 from `release/0.8`. Do not merge that branch: its main fixes are already
  here under other commits.
- **Done when** the build passes in GitHub Actions. No workflow had run in the fork as of
  2026-12-31, so the owner may have to enable Actions in the web interface first.

## H2. Support Headscale 0.30

This comes before the dashboard, because one of these faults can stop Headscale.

- **Adding a user under Restrictions stops Headscale 0.30 from starting.**
  `app/routes/settings/restrictions/actions.ts` writes `oidc.allowed_users`. In 0.30 the key
  is `oidc.allowed_emails`, and Headscale exits on the old one. Read both names. Write the
  name that is already in the file. If neither is there, write the one the connected version
  accepts, and refuse with an `ActionError` when the version is unknown: an unknown version
  turns every capability on. The test to extend is
  `tests/integration/headplane/restrictions.test.ts`.
- **Headplane's own sign-in ignores `allowed_emails`,** so an email list written the 0.30
  way restricts nobody here (`app/server/headscale/config-loader.ts`,
  `app/server/oidc/restrictions.ts`). If an `allowed_*` key is present but malformed, refuse
  the sign-in; today it counts as empty. Keep today's behaviour when no Headscale
  configuration is available, and keep the exception for owners
  (`app/routes/auth/oidc-callback.ts`).
- `oidc.email_verified_required` is now `require_verified_email`. Read both.
- Add a 0.30 flag to `app/server/headscale/api/capabilities.ts`.
- `app/server/headscale/api/transport.ts` accepts only `v1/` paths. Allow `headscale/v0/`
  (the full path is `/api/headscale/v0/...`) and `v2/`, and keep v1 for older servers.
  Headscale plans to remove v1 in 0.33.
- **v0 lists are paged, 25 rows by default.** Send `pageSize=1000` and follow
  `nextPageToken`, or larger tailnets silently lose machines.
- On 0.30 the agent still gets the operating system's name, endpoints and home relay region,
  but not the client version, system version, distribution or NAT details. The client version
  is `clientVersion` in v0. Distribution, SSH and NAT details are in v2 with `fields=all`. No
  API has the system version, so show the name alone. The public address is in v0, in
  `attributes["ip:publicAddress"]`.
- v0 and v2 report `lastSeen` as "now" for a connected machine. Normalise it before
  comparing snapshots, or every 5-second poll in `app/server/headscale/live-store.ts` looks
  like a change.
- The Connectivity section of `app/routes/machines/machine.tsx` shows "No" for values that
  are missing. Show "Unknown". v2 reports `false` for NAT values that a machine never sent,
  so v2 alone cannot tell "No" from "Unknown".
- Headscale 0.30 limits its APIs to 100 requests in 10 seconds for one client address, and
  all Headplane users share the server's address. Handle 429 and `Retry-After`. The loader in
  `app/layout/app.tsx` lists the API keys on every load, so cache that call.
- **Tests:** the harness writes keys that 0.30 refuses: `grpc_listen_addr`,
  `disable_check_updates`, `ephemeral_node_inactivity_timeout`, `tls_cert_path`,
  `tls_key_path`, `derp.auto_update_enabled`,
  `derp.server.automatically_add_embedded_derp_region` and
  `oidc.only_start_if_oidc_is_available`. The new names are in Headscale's
  `hscontrol/config/keys.go`. Write the configuration for the version under test. In
  `tailnet.ts`, `headplane.ts` and `screenshots.ts`, `tls_cert_path` is Headplane's own
  option, so leave it.
- The harness also calls commands that 0.30 changed: `apikeys create` in
  `tests/harness/headscale.ts` is now `api keys create`, with different JSON output, and
  `nodes expire -i` in `tests/harness/tailnet.ts` takes the ID as an argument.
- Then add 0.30 to `tests/harness/versions.ts` and to the matrix in `build.yaml`. Use
  0.30.0-beta.1 until upstream releases stable 0.30, and check that its image exists.
- **Done when** the tests pass on 0.29 and 0.30, and adding a user leaves 0.30 running.

## H3. Connectors list and detail pages

A connector is any machine that offers a subnet route or an exit node, and later a Service.
Add a new top-level tab at `/connectors`, visible with `read_machines`. Approving routes
needs `write_machines`.

- A new page needs a route in `app/routes.ts`, an entry in `tabs` in
  `app/layout/header.tsx`, and an access flag in `app/layout/app.tsx`. Copy the loader
  pattern of `app/routes/machines/overview.tsx`.
- **List:** status, role, hosts online, routes, version, last seen. Problems first.
- **Detail:** summary cards, a hosts table, its own diagram, route approval.
- Machines that are approved for the same prefix form one group. Do not store a "connector"
  object.

**Status comes from one shared, tested function on the server.** A host is _available_ for a
route when it advertises the route, is approved for it, is online, and its key has not
expired.

- **Healthy:** an available host is serving, and every approved host is available.
- **Degraded:** an available host is serving, but an approved backup is not available.
- **Down:** the route is approved, but no available host is serving it.
- **Pending:** advertised but not approved.
- **Unknown:** no data. Never show it as healthy.

**Trap:** from 0.30, Headscale keeps a route assigned to its last machine even when that
machine is offline. Never trust the served routes alone: the machine must also be available.
This needs its own test. `approvedRoutes` in v1 can also hold routes that the machine no
longer advertises. A machine that fails Headscale's own health probe still looks online,
because no API shows the probe's result.

Exit nodes are a pool. Each client picks one, so none is primary or standby.

Say on the page that healthy means "connected to Headscale", not "the application answers".

## H4. Routes map

The first version the owner can use ends here.

Built as the **Map** view of the Connectors page, at `/connectors/map`. Destinations come from
`buildDestinations` in `app/server/connectors/status.ts`, places and lines from
`app/routes/connectors/map-layout.ts`, and filters and the address from `map-view.ts` beside it.

```
 [All 12] [Subnets 6] [Exit nodes 2] [Needs approval 1]     Search...
 · · · · · · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
 ·  ( 10.0.0.0/24    Subnet ) ━━━━━━━━━━━┓                          ·
 ·  ( 10.0.5.0/24    Subnet ) ━━━━━━━━━━━╋━━━ [ ● gw-1    Serving ]  ·
 ·                            ╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌ [ ● gw-2    Standby ]  ·
 ·  ( Internet    Exit node ) ━━━━━━━━━━━━━━━ [ ● vps     Serving ]  ·
 ·  ( 192.168.9.0/24        ) ┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄ [ ● nas     Pending ]  ·
 · · · · · · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
 Destination      Type      Serving   Standby   Status     Actions
```

- Curved lines on a dotted canvas: solid for serving, dashed for standby, dotted amber for
  pending, red with an X for down.
- Hovering highlights one path and fades the rest. Selecting a node filters the table below.
  Map and table share one filter, kept in the URL so that it can be shared.
- When a backup takes over, the line moves to it with one short pulse. **No constantly
  moving lines,** because nothing measures traffic. No latency, throughput or "direct or
  relayed" labels either: no API has them.
- Plain SVG and HTML, drawn on the server from the tokens in `app/tokens.css`. One pure
  function turns machines into nodes and lines, with unit tests. Sort its input, so the
  layout stays still between polls.
- `line` and `line-strong` have too little contrast for lines that carry meaning. Use
  `muted` or a status colour. `app/components/chip.tsx` has no `ok` variant yet.
- The table is always on the page and is the full equivalent for screen readers. Map nodes
  are real links or buttons with names such as "10.0.0.0/24, served by gw-1, 1 standby".
  Never rely on colour alone, and honour reduced motion.
- On phones, show stacked cards instead of the map. Split large networks into groups, with
  "Show all" after 25 destinations.

**Style:** borrow Cloudflare's layout ideas (list with status, summary cards, dotted canvas,
destination to connector). Do not use its logo, icons, orange, screenshots, or the names
"Tunnel" and "WARP". Use Headplane's own colours and lucide icons.

## H5. Whole-tailnet map

- Machines grouped by user or tag, with pan, zoom and search, using React Flow
  (`@xyflow/react` 13) and `@dagrejs/dagre`. Follow the documentation for version 13; most
  examples are for 12.
- Load it only on this page, in a `.client.tsx` module, as the policy editor does. Declare
  the layer order for its CSS in `app/tailwind.css`, or its styles can override Tailwind.
- New packages change `pnpm-lock.yaml`, so update the hash in `nix/package.nix`.
- Machines connect to each other directly. **Do not draw Headscale as a hub that traffic
  passes through.** Show "no agent data" differently from "offline".

## H6. "Add connector" wizard

- Pick a type, enter the routes, copy the commands for Linux, Docker, macOS or Windows, wait
  for the machine to appear, approve its routes in place.
- Join keys are single-use, short-lived, hidden on screen, and created only when asked for.
- Include the IP forwarding step for Linux.

## S8. Services page (after Headscale supports Services)

- Create a Service, approve and drain its hosts. Diagram: who may connect, the Service with
  its address and ports, its hosts.
- Host states: active, draining, needs approval, needs configuration, offline.
- Show the exact command to run on a host: `tailscale serve --service=svc:<name> <port>`.
- Hide the page unless the connected Headscale reports support, through a capability flag.
  Stock Headscale must keep working.
- The API and the behaviour behind it are in
  [`services.md`](https://github.com/B00M3000/headscale/blob/main/.agents/plans/services.md)
  in the Headscale fork.

## Where the data comes from

- **v1, all versions:** names, addresses, owner, tags, online, last seen, expiry, and routes
  that are advertised, approved and served.
- **v0, from 0.30:** also client version, operating system name and public address.
- **v2 with `fields=all`, from 0.30:** also endpoints, distribution, SSH and NAT details.
- **Agent:** endpoints, home relay region and operating system name, only for machines the
  policy lets it see. On 0.29 it has more.
- **Nowhere:** traffic, latency, path type, uptime history, and what a machine serves.

If the dashboard needs more later, small additions to v0 in the Headscale fork would cover
route health (`Unhealthy`), connected since (`SessionStart`) and the home relay region. Never
show last seen as uptime.

## Building and testing

- Node 24, pnpm 10 and Go, as pinned in `package.json` and `go.mod`. Integration tests need
  Docker.
- `pnpm test:unit` for every change. `pnpm test:integration` for routes, the Headscale client
  and sign-in.
