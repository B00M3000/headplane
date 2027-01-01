import { lastSeenTime } from "~/utils/node-info";
import { formatTimeDelta } from "~/utils/time";

interface MachinesSeenProps {
  machines: { online: boolean; lastSeen: string | null }[];
}

export default function MachinesSeen({ machines }: MachinesSeenProps) {
  if (machines.length === 0) {
    return <span className="text-muted">No machines</span>;
  }

  if (machines.some((machine) => machine.online)) {
    return <span className="text-ok">Connected</span>;
  }

  const lastSeen = lastSeenTime(machines);
  if (!lastSeen) {
    return <span className="text-muted">Never</span>;
  }

  return (
    <span className="text-muted" suppressHydrationWarning title={lastSeen.toLocaleString()}>
      {formatTimeDelta(lastSeen)}
    </span>
  );
}
