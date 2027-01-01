import { ChevronDown, ChevronUp } from "lucide-react";
import type React from "react";

import cn from "~/utils/cn";

// On a phone each row is a card: the first cell on top, the last one (the row's
// actions) beside it, and the rest below. Of the headers, only sorting is left.
const STACKED = [
  "max-md:block max-md:min-w-0",
  "max-md:[&>thead]:block max-md:[&>thead>tr]:flex max-md:[&>thead>tr]:flex-wrap",
  "max-md:[&>thead>tr>th]:w-auto max-md:[&>thead>tr>th:not([aria-sort])]:hidden",
  "max-md:[&>tbody]:flex max-md:[&>tbody]:flex-col max-md:[&>tbody]:gap-3",
  "max-md:[&>tbody>tr]:grid max-md:[&>tbody>tr]:grid-cols-[minmax(0,1fr)_auto]",
  "max-md:[&>tbody>tr]:rounded-lg max-md:[&>tbody>tr]:border max-md:[&>tbody>tr]:bg-surface",
  "max-md:[&>tbody>tr]:p-1 max-md:[&>tbody>tr>td]:w-auto",
  "max-md:[&>tbody>tr>td:not(:first-child)]:col-span-2",
  "max-md:[&>tbody>tr>td:last-child:not(:first-child)]:col-span-1",
  "max-md:[&>tbody>tr>td:last-child:not(:first-child)]:col-start-2",
  "max-md:[&>tbody>tr>td:last-child:not(:first-child)]:row-start-1",
];

interface TableProps extends React.ComponentProps<"table"> {
  // Label every cell but the first and last, which stand without their headers.
  stacked?: boolean;
}

export function Table({ className, stacked, ...props }: TableProps) {
  return (
    // Positioned so sr-only headers scroll with the table instead of widening the page.
    <div className={cn("relative -mx-2 overflow-x-auto", stacked && "max-md:mx-0")}>
      <table
        {...props}
        className={cn("w-full min-w-160 border-collapse text-sm", stacked && STACKED, className)}
      />
    </div>
  );
}

export function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      {...props}
      className={cn(
        "align-top [&>tr]:border-t [&>tr]:border-line [&>tr:hover]:bg-subtle",
        className,
      )}
    />
  );
}

export function TableHeader({ className, ...props }: React.ComponentProps<"th">) {
  return (
    <th
      {...props}
      className={cn(
        "h-9 px-2 text-left text-xs font-medium whitespace-nowrap text-muted",
        className,
      )}
    />
  );
}

interface TableCellProps extends React.ComponentProps<"td"> {
  // Names the cell where a stacked table has no headers.
  label?: string;
}

export function TableCell({ className, label, children, ...props }: TableCellProps) {
  if (!label) {
    return (
      <td {...props} className={cn("px-2 py-2.5", className)}>
        {children}
      </td>
    );
  }

  return (
    <td {...props} className={cn("px-2 py-2.5 max-md:flex max-md:gap-3 max-md:py-1", className)}>
      <span className="text-muted w-20 shrink-0 text-xs leading-5 md:hidden">{label}</span>
      {/* Only covers an element's own text, so the cell's setting is repeated. */}
      <div
        className="min-w-0 flex-1 md:contents"
        suppressHydrationWarning={props.suppressHydrationWarning}
      >
        {children}
      </div>
    </td>
  );
}

export type SortDirection = "asc" | "desc";

export interface SortHeaderProps<T extends string> extends Omit<
  React.ComponentProps<"th">,
  "onClick"
> {
  field: T;
  sortField: T;
  sortDirection: SortDirection;
  onSort: (field: T) => void;
  suffix?: React.ReactNode;
}

export function SortHeader<T extends string>({
  field,
  sortField,
  sortDirection,
  onSort,
  suffix,
  children,
  ...props
}: SortHeaderProps<T>) {
  const isActive = field === sortField;
  const Icon = sortDirection === "asc" ? ChevronUp : ChevronDown;

  return (
    <TableHeader
      {...props}
      aria-sort={isActive ? (sortDirection === "asc" ? "ascending" : "descending") : "none"}
    >
      <button
        className="focus-ring hover:text-fg -mx-1 inline-flex items-center gap-1 rounded-sm px-1 align-middle"
        onClick={() => onSort(field)}
        type="button"
      >
        {children}
        {isActive && <Icon className="size-3" />}
      </button>
      {suffix}
    </TableHeader>
  );
}
