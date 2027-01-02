import { Router } from "lucide-react";

import { ErrorState } from "~/components/page-error";

export default function NoConnectors() {
  return (
    <ErrorState
      description={
        <>
          A machine shows up here once it advertises a subnet route or offers to be an exit node,
          for example with{" "}
          <code className="font-mono text-xs">tailscale set --advertise-exit-node</code>.
        </>
      }
      icon={<Router />}
      title="No connectors yet"
    />
  );
}
