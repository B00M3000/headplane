import { List, Waypoints } from "lucide-react";
import { NavLink } from "react-router";

import cn from "~/utils/cn";

const VIEWS = [
  { to: "/connectors", label: "List", Icon: List },
  { to: "/connectors/map", label: "Map", Icon: Waypoints },
];

export default function ViewSwitch() {
  return (
    <nav aria-label="View" className="border-line-strong flex rounded-md border p-0.5 text-[13px]">
      {VIEWS.map(({ to, label, Icon }) => (
        <NavLink
          className={({ isActive }) =>
            cn(
              "focus-ring flex h-7 items-center gap-1.5 rounded-sm px-2.5 font-medium",
              isActive ? "bg-accent-subtle text-accent" : "text-muted hover:text-fg",
            )
          }
          end
          key={to}
          prefetch="intent"
          to={to}
        >
          <Icon aria-hidden className="size-3.5" />
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
