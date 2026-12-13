import { useEffect, useState } from "react";

const MINUTE_MS = 60_000;
const today = () => new Date().toDateString();

/** The day it is on this device, as `toDateString` gives it. Renders again only when that changes. */
export function useToday(): string {
  const [day, setDay] = useState(today);

  useEffect(() => {
    const check = () => setDay(today());
    let timer: ReturnType<typeof setTimeout>;
    // At midnight, but never more than a minute away: timers stand still while a computer sleeps, and the clock doesn't.
    function wait() {
      const now = new Date();
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = setTimeout(() => {
        check();
        wait();
      }, Math.min(midnight.getTime() - now.getTime(), MINUTE_MS));
    }
    wait();
    document.addEventListener("visibilitychange", check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);

  return day;
}
