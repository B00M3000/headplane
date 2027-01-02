import { useFetcher, useFetchers } from "react-router";

import Switch from "~/components/switch";
import type { ActionResult } from "~/utils/form";

interface ApprovalProps {
  nodeId: string;
  route: string;
  label: string;
  approved: boolean;
  disabled?: boolean;
  onRevoke: () => void;
}

// Posts to the machine's own page, whose action checks `write_machines`.
export default function Approval({
  nodeId,
  route,
  label,
  approved,
  disabled,
  onRevoke,
}: ApprovalProps) {
  const fetcher = useFetcher<ActionResult>();
  const submitted = fetcher.formData?.get("enabled");
  // Each change replaces the machine's whole list of approved routes, so a
  // second one has to wait for the first.
  const isSaving = useFetchers().some((other) => other.formData?.get("node_id") === nodeId);

  function submit(enabled: boolean) {
    if (!enabled) onRevoke();

    const form = new FormData();
    form.set("intent", "update_routes");
    form.set("node_id", nodeId);
    form.set("enabled", String(enabled));
    for (const value of route === "exit" ? ["0.0.0.0/0", "::/0"] : [route]) {
      form.append("routes", value);
    }

    fetcher.submit(form, { method: "POST", action: `/machines/${nodeId}` });
  }

  return (
    <div className="flex shrink-0 items-center gap-2">
      {fetcher.data?.ok === false && (
        <span className="text-bad text-xs" role="alert">
          {fetcher.data.errors.form ?? "Couldn't update routes."}
        </span>
      )}
      <Switch
        checked={submitted ? submitted === "true" : approved}
        disabled={disabled || isSaving}
        label={label}
        onCheckedChange={submit}
      />
    </div>
  );
}
