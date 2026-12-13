// @vitest-environment jsdom
import { act, cleanup, fireEvent, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useToday } from "./useToday";

const evening = new Date(2026, 11, 12, 23, 0);
const nextDay = new Date(2026, 11, 13, 8, 0);
beforeEach(() => void vi.useFakeTimers({ now: evening }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("changes at midnight, every midnight", () => {
  const { result } = renderHook(useToday);
  act(() => vi.advanceTimersByTime(59 * 60_000));
  expect(result.current).toBe(evening.toDateString());
  act(() => vi.advanceTimersByTime(60_000));
  expect(result.current).toBe(nextDay.toDateString());
  act(() => vi.advanceTimersByTime(24 * 60 * 60_000));
  expect(result.current).toBe(new Date(2026, 11, 14).toDateString());
});

it("is right as soon as the tab is visible again, and within a minute of a computer waking", () => {
  const { result } = renderHook(useToday);
  // Timers stand still while a computer sleeps, and the clock doesn't.
  vi.setSystemTime(nextDay);
  fireEvent(document, new Event("visibilitychange"));
  expect(result.current).toBe(nextDay.toDateString());
  vi.setSystemTime(new Date(2026, 11, 14, 8));
  act(() => vi.advanceTimersByTime(60_000));
  expect(result.current).toBe(new Date(2026, 11, 14).toDateString());
});

it("keeps one timer, and none once it is unmounted", () => {
  const { unmount } = renderHook(useToday);
  act(() => vi.advanceTimersByTime(3 * 60 * 60_000));
  expect(vi.getTimerCount()).toBe(1);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});
