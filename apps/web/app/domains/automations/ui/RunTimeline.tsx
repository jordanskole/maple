import { Text, Timeline } from "@chakra-ui/react";
import type { AutomationRun } from "@maple/schema";
import { describeStart, formatDuration, formatTime, labelOf } from "@maple/automations";
import ActionResult from "./ActionResult";
import RunStep from "./RunStep";

type RunAction = AutomationRun["actions"][number];

/** How an action stands, beside its name. */
function noteOf({ status, startedAt, finishedAt }: RunAction, timeZone?: string): string | undefined {
  if (status === "running" && startedAt) return `running since ${formatTime(startedAt, timeZone, "time")}`;
  const took = startedAt && finishedAt ? formatDuration(startedAt, finishedAt) : undefined;
  if (status === "done") return took;
  return took ? `${status}, ${took}` : status;
}

/** A run's steps in order: what started it, then each action. */
export default function RunTimeline({ run, timeZone }: { run: AutomationRun; timeZone?: string }) {
  // An action's failure is shown with the action.
  const ownError = run.actions.some((action) => action.error) ? null : run.error;
  const stepOf = (action: RunAction) => (
    <RunStep key={action.position} state={action.status} title={labelOf("action", action.type)} note={noteOf(action, timeZone)}>
      <ActionResult action={action} />
    </RunStep>
  );

  return (
    <Timeline.Root as="ol" aria-label="Steps" variant="subtle">
      <RunStep state="started" title={describeStart(run.trigger)} note={formatTime(run.startedAt, timeZone, "time")} />
      {run.actions.filter((action) => action.status !== "pending").map(stepOf)}
      {ownError && (
        <RunStep state="failed" title="Run failed">
          <Text color="fg.error">{ownError}</Text>
        </RunStep>
      )}
      {run.actions.filter((action) => action.status === "pending").map(stepOf)}
    </Timeline.Root>
  );
}
