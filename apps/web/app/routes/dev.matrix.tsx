import { createFileRoute } from "@tanstack/react-router";
import { MatrixProbePage } from "~/domains/matrix";

export const Route = createFileRoute("/dev/matrix")({
  component: MatrixProbePage,
});
