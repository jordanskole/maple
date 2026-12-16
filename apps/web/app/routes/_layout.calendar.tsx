import { createFileRoute } from "@tanstack/react-router";
import { CalendarPage } from "~/domains/calendar";

export const Route = createFileRoute("/_layout/calendar")({
  component: CalendarPage,
});
