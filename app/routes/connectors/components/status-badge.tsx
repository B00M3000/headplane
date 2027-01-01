import { CircleCheck, CircleQuestionMark, CircleX, Clock, TriangleAlert } from "lucide-react";

import Chip from "~/components/chip";
import type { ConnectorStatus } from "~/server/connectors/status";

// Each status has its own icon and word, so color is never the only signal.
const STATUSES = {
  healthy: { label: "Healthy", variant: "ok", Icon: CircleCheck },
  degraded: { label: "Degraded", variant: "warn", Icon: TriangleAlert },
  down: { label: "Down", variant: "bad", Icon: CircleX },
  pending: { label: "Pending", variant: "warn", Icon: Clock },
  unknown: { label: "Unknown", variant: "neutral", Icon: CircleQuestionMark },
} as const;

export default function StatusBadge({ status }: { status: ConnectorStatus }) {
  const { label, variant, Icon } = STATUSES[status];
  return <Chip leftIcon={<Icon className="size-3" />} text={label} variant={variant} />;
}
