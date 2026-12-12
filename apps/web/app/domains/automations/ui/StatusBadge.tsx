import { Badge } from "@chakra-ui/react";
import type { AutomationRun } from "@maple/schema";

const PALETTE = { done: "green", failed: "red", running: "blue", pending: "gray" } as const;

/** How a run, or one action of it, stands. */
export default function StatusBadge({ status }: { status: AutomationRun["actions"][number]["status"] }) {
  return <Badge colorPalette={PALETTE[status]}>{status}</Badge>;
}
