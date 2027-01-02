import { useId, useLayoutEffect, useRef } from "react";
import { useFetcher, useFetchers } from "react-router";

import Button from "~/components/button";
import Switch from "~/components/switch";
import type { ActionResult } from "~/utils/form";

// Posts to the machine's own page, whose action checks `write_machines`.
function useApproval(nodeId: string, route: string) {
  const fetcher = useFetcher<ActionResult>();
  const submitted = fetcher.formData?.get("enabled");
  // Each change replaces the machine's whole list of approved routes, so a
  // second one has to wait for the first.
  const isSaving = useFetchers().some((other) => other.formData?.get("node_id") === nodeId);

  function submit(enabled: boolean) {
    const form = new FormData();
    form.set("intent", "update_routes");
    form.set("node_id", nodeId);
    form.set("enabled", String(enabled));
    for (const value of route === "exit" ? ["0.0.0.0/0", "::/0"] : [route]) {
      form.append("routes", value);
    }

    fetcher.submit(form, { method: "POST", action: `/machines/${nodeId}` });
  }

  return {
    error: fetcher.data?.ok === false && (
      <span className="text-bad text-xs" role="alert">
        {fetcher.data.errors.form ?? "Couldn't update routes."}
      </span>
    ),
    isSaving,
    submit,
    submitted: submitted ? submitted === "true" : undefined,
  };
}

interface ApprovalProps {
  nodeId: string;
  route: string;
  label: string;
  // The ID of a note about what approving does.
  describedBy?: string;
  approved: boolean;
  disabled?: boolean;
  onRevoke: () => void;
}

export default function Approval({
  nodeId,
  route,
  label,
  describedBy,
  approved,
  disabled,
  onRevoke,
}: ApprovalProps) {
  const { error, isSaving, submit, submitted } = useApproval(nodeId, route);

  return (
    <div className="flex shrink-0 items-center gap-2">
      {error}
      <Switch
        checked={submitted ?? approved}
        describedBy={describedBy}
        disabled={disabled || isSaving}
        label={label}
        onCheckedChange={(enabled) => {
          if (!enabled) onRevoke();
          submit(enabled);
        }}
      />
    </div>
  );
}

interface ApproveButtonProps {
  nodeId: string;
  route: string;
  name: string;
  routeName: string;
  // What approving may do besides adding a backup.
  note?: string;
  // Called once the button is gone while it had focus.
  onFocusLost: () => void;
}

// Only offers approval, for where a machine leaves the list once approved.
export function ApproveButton({
  nodeId,
  route,
  name,
  routeName,
  note,
  onFocusLost,
}: ApproveButtonProps) {
  const noteId = useId();
  const { error, isSaving, submit, submitted } = useApproval(nodeId, route);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const onFocusLostRef = useRef(onFocusLost);
  onFocusLostRef.current = onFocusLost;

  useLayoutEffect(() => {
    const button = buttonRef.current;
    return () => {
      if (document.activeElement === button) requestAnimationFrame(() => onFocusLostRef.current());
    };
  }, []);

  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        aria-describedby={note && noteId}
        // Another change to the same machine has to finish first.
        disabled={isSaving && !submitted}
        onClick={() => submit(true)}
        pending={submitted}
        ref={buttonRef}
        size="sm"
      >
        Approve {name}
        <span className="sr-only"> for {routeName}</span>
      </Button>
      {note && (
        // On a phone's card it wraps to the button's width, to leave room for the route.
        <span className="text-muted text-xs break-words max-md:w-0 max-md:min-w-full" id={noteId}>
          {note}
        </span>
      )}
      {error}
    </div>
  );
}
