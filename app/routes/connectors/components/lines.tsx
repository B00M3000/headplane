import { X } from "lucide-react";
import { useLayoutEffect, useRef } from "react";

import type { HostState } from "~/server/connectors/status";
import cn from "~/utils/cn";

import { isUnavailable } from "../labels";

export const CANVAS = cn(
  "rounded-lg border border-line bg-surface",
  "bg-[radial-gradient(var(--color-line-strong)_1px,transparent_1px)] bg-size-[16px_16px]",
);

type Line = "serving" | "standby" | "pending" | "down" | "unknown";

const LINES: Record<Line, { label: string; className: string; dash?: string }> = {
  serving: { label: "Serving", className: "stroke-ok stroke-[2.5]" },
  standby: { label: "Standby", className: "stroke-muted stroke-[1.5]", dash: "7 5" },
  pending: { label: "Needs approval", className: "stroke-warn stroke-2", dash: "2 5" },
  down: { label: "Unavailable", className: "stroke-bad stroke-2" },
  unknown: { label: "Unknown", className: "stroke-muted stroke-[1.5]", dash: "2 5" },
};

const FADE = "transition-opacity duration-150 motion-reduce:transition-none";

function lineFor(state: HostState): Line {
  return isUnavailable(state) ? "down" : (state as Line);
}

function curve(from: number, to: number) {
  return `M0 ${from} C50 ${from} 50 ${to} 100 ${to}`;
}

interface DrawnLine {
  key: string;
  state: HostState;
  from: number;
  to: number;
}

interface LinesProps<T extends DrawnLine> {
  lines: T[];
  height: number;
  isFaded?: (line: T) => boolean;
  // More to draw on top, in the same coordinates.
  children?: React.ReactNode;
}

// Curves from the left edge to the right one. Fills its positioned parent.
export function Lines<T extends DrawnLine>({ lines, height, isFaded, children }: LinesProps<T>) {
  // Serving lines are drawn last, so they stay on top where lines meet.
  const drawn = lines.toSorted(
    (a, b) => Number(a.state === "serving") - Number(b.state === "serving"),
  );

  return (
    <>
      <svg
        className="absolute inset-0 size-full overflow-visible"
        preserveAspectRatio="none"
        viewBox={`0 0 100 ${height}`}
      >
        {drawn.map((line) => {
          const { className, dash } = LINES[lineFor(line.state)];
          return (
            <path
              className={cn("fill-none", className, FADE, isFaded?.(line) && "opacity-15")}
              d={curve(line.from, line.to)}
              key={line.key}
              strokeDasharray={dash}
              vectorEffect="non-scaling-stroke"
            />
          );
        })}
        {children}
      </svg>
      {lines
        .filter((line) => lineFor(line.state) === "down")
        .map((line) => (
          <span
            className={cn(
              "border-bad bg-surface text-bad absolute left-1/2 -translate-1/2 rounded-full border p-0.5",
              FADE,
              isFaded?.(line) && "opacity-15",
            )}
            key={line.key}
            style={{ top: (line.from + line.to) / 2 }}
          >
            <X className="size-3" />
          </span>
        ))}
    </>
  );
}

// How long a line takes to move to another machine.
export const MOVE_MS = 1000;

interface MovingLineProps {
  from: number;
  // Where the line ended before, and where it ends now.
  oldTo: number;
  to: number;
  isFaded: boolean;
}

// A serving line that swings over to its new machine, then pulses once. Goes
// inside `Lines`, in place of the line it turns into.
export function MovingLine({ from, oldTo, to, isFaded }: MovingLineProps) {
  const ref = useRef<SVGPathElement>(null);

  // Animates the path itself, since a transform would blur it. Where that isn't
  // supported, the line only pulses.
  useLayoutEffect(() => {
    const [before, after] = [oldTo, to].map((end) => `path("${curve(from, end)}")`);
    const animation = ref.current?.animate(
      [
        { d: before, strokeWidth: "2.5px" },
        { d: after, strokeWidth: "2.5px", offset: 0.5 },
        { d: after, strokeWidth: "7px", offset: 0.75 },
        { d: after, strokeWidth: "2.5px" },
      ] as Keyframe[],
      { duration: MOVE_MS, easing: "ease-in-out" },
    );
    return () => animation?.cancel();
  }, [from, oldTo, to]);

  return (
    <path
      className={cn("fill-none", LINES.serving.className, isFaded && "opacity-15")}
      d={curve(from, to)}
      data-moving
      ref={ref}
      vectorEffect="non-scaling-stroke"
    />
  );
}

// Explains the kinds of lines that are on the picture.
export function Legend({ states }: { states: HostState[] }) {
  const used = new Set(states.map(lineFor));
  return (
    <ul className="text-muted mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
      {(Object.keys(LINES) as Line[])
        .filter((line) => used.has(line))
        .map((line) => (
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
  );
}
