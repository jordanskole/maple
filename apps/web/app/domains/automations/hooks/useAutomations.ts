import { useQuery } from "@tanstack/react-query";
import { listAutomations } from "../api/listAutomations";

export function useAutomations() {
  return useQuery({ queryKey: ["automations"], queryFn: listAutomations });
}
