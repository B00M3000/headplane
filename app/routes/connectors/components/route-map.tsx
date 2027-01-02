import { Globe, Network } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";

import StatusCircle from "~/components/status-circle";
import type { ConnectorMachine } from "~/server/connectors/load";
import type { ConnectorRoute } from "~/server/connectors/status";
import cn from "~/utils/cn";

import { EXIT, routeLabel } from "../labels";
import { findTakeovers, layoutMap, ROW, type MapLine, type Takeover } from "../map-layout";
import { destinationName, machineName, machineStates } from "../map-view";
import { CANVAS, Legend, Lines, MOVE_MS, MovingLine } from "./lines";
import StatusBadge from "./status-badge";

export interface MapItem {
  kind: "route" | "machine";
  id: string;
}

interface RouteMapProps {
  // Everything, so that a backup taking over is noticed whatever is shown.
  all: ConnectorRoute[];
  shown: ConnectorRoute[];
  machines: Record<string, ConnectorMachine>;
  reachable: boolean;
  selected: MapItem | null;
  onSelect: (item: MapItem | null) => void;
}

// The routes that just moved to another machine, for as long as that's shown.
function useTakeovers(destinations: ConnectorRoute[]) {
  const serversRef = useRef<ReadonlyMap<string, string>>(new Map());
  const [takeovers, setTakeovers] = useState<Takeover[]>([]);

  // Before the browser paints, so the line doesn't jump over and back first.
  useLayoutEffect(() => {
    const found = findTakeovers(serversRef.current, destinations);
    serversRef.current = found.servers;
    if (found.takeovers.length === 0) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setTakeovers(found.takeovers);
  }, [destinations]);

  useLayoutEffect(() => {
    if (takeovers.length === 0) return;
    const timer = setTimeout(() => setTakeovers([]), MOVE_MS);
    return () => clearTimeout(timer);
  }, [takeovers]);

  return takeovers;
}

const isOn = (line: MapLine, item: MapItem) =>
  (item.kind === "route" ? line.route : line.nodeId) === item.id;

export default function RouteMap({
  all,
  shown,
  machines,
  reachable,
  selected,
  onSelect,
}: RouteMapProps) {
  const layout = useMemo(() => layoutMap(shown), [shown]);
  const takeovers = useTakeovers(all);
  const [pointed, setPointed] = useState<MapItem | null>(null);

  // An item can go away while the pointer is on it.
  const active = [pointed, selected].find(
    (item) => item !== null && layout.lines.some((line) => isOn(line, item)),
  );
  const isFaded = (line: MapLine) => !!active && !isOn(line, active);
  const isItemFaded = (kind: MapItem["kind"], id: string) =>
    !!active && !layout.lines.some((line) => isOn(line, { kind, id }) && isOn(line, active));

  const moving = takeovers.flatMap(({ route, oldId, newId }) => {
    const line = layout.lines.find((other) => other.route === route && other.nodeId === newId);
    const oldTo = layout.machines.find(({ nodeId }) => nodeId === oldId)?.y;
    return line ? [{ ...line, oldTo: oldTo ?? line.to }] : [];
  });

  function itemProps(item: MapItem) {
    const isSelected = selected?.kind === item.kind && selected.id === item.id;
    return {
      "aria-pressed": isSelected,
      className: cn(
        "focus-ring border-line-strong bg-surface hover:bg-hover flex w-full border text-left",
        "transition-opacity duration-150 motion-reduce:transition-none",
        isSelected && "border-accent bg-accent-subtle hover:bg-accent-subtle",
        isItemFaded(item.kind, item.id) && "opacity-35",
      ),
      onBlur: () => setPointed(null),
      onClick: () => onSelect(isSelected ? null : item),
      onFocus: () => setPointed(item),
      onMouseEnter: () => setPointed(item),
      onMouseLeave: () => setPointed(null),
      type: "button" as const,
    };
  }

  // The items' solid backing keeps the canvas from showing through faded ones.
  const columns = "grid grid-cols-[minmax(0,19rem)_minmax(4rem,1fr)_minmax(0,16rem)]";
  const place = (y: number) => ({ height: ROW, top: y - ROW / 2 });

  return (
    <section aria-label="Routes map" className={cn(CANVAS, "hidden p-4 md:block")}>
      <div aria-hidden className={cn(columns, "text-muted mb-1 text-xs font-medium")}>
        <span className="px-1">Destinations</span>
        <span />
        <span className="px-1">Machines</span>
      </div>
      <div className={columns} style={{ height: layout.height }}>
        <ul aria-label="Destinations" className="relative">
          {layout.destinations.map(({ destination, y }) => {
            const { route, status } = destination;
            const { className, ...props } = itemProps({ kind: "route", id: route });
            const Icon = route === EXIT ? Globe : Network;
            return (
              <li
                className="absolute inset-x-0 flex items-center"
                key={route}
                style={place(y)}
                title={routeLabel(route)}
              >
                <div className="bg-surface w-full rounded-full">
                  <button
                    {...props}
                    aria-label={destinationName(destination, machines)}
                    className={cn(className, "items-center gap-2 rounded-full py-2 pr-2 pl-3")}
                  >
                    <Icon aria-hidden className="text-muted size-3.5 shrink-0" />
                    <span className="min-w-0 flex-1 truncate font-mono text-xs">
                      {routeLabel(route)}
                    </span>
                    <StatusBadge status={status} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
        <div aria-hidden className="relative">
          <Lines
            height={layout.height}
            isFaded={isFaded}
            lines={layout.lines.filter(({ key }) => !moving.some((line) => line.key === key))}
          >
            {moving.map((line) => (
              <MovingLine
                from={line.from}
                isFaded={isFaded(line)}
                key={line.key}
                oldTo={line.oldTo}
                to={line.to}
              />
            ))}
          </Lines>
        </div>
        <ul aria-label="Machines" className="relative">
          {layout.machines.map(({ nodeId, lines, y }) => {
            const { name, online, expired } = machines[nodeId];
            const { className, ...props } = itemProps({ kind: "machine", id: nodeId });
            return (
              <li
                className="absolute inset-x-0 flex items-center"
                key={nodeId}
                style={place(y)}
                title={name}
              >
                <div className="bg-surface w-full rounded-lg">
                  <button
                    {...props}
                    aria-label={machineName(name, lines)}
                    className={cn(className, "flex-col rounded-lg px-3 py-0.5")}
                  >
                    <span className="flex w-full items-center gap-2">
                      {reachable && <StatusCircle isExpired={expired} isOnline={online} />}
                      <span className="truncate font-medium">{name}</span>
                    </span>
                    <span className="text-muted w-full truncate text-xs">
                      {machineStates(lines)}
                    </span>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
      <Legend states={layout.lines.map((line) => line.state)} />
    </section>
  );
}
