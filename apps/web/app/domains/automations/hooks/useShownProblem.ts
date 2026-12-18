import { useState } from "react";

/** What is wrong with a field, once the person has left it. Something wrong that they wrote before the form opened shows straight away. */
export function useShownProblem(problem: string | undefined, isEmpty: boolean) {
  const [visited, setVisited] = useState(problem !== undefined && !isEmpty);
  return { shown: visited ? problem : undefined, visit: () => setVisited(true) };
}
