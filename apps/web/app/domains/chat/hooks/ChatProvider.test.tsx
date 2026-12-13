// @vitest-environment jsdom
import { createApiClient } from "@maple/identity";
import { cleanup, render } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { fakeStore, family, PARENT_A, PARENT_B } from "../ui/testChat";
import ChatProvider from "./ChatProvider";
import { useChat, useDrafts } from "./useChat";

const signedIn = vi.hoisted(() => ({ memberId: "" }));
vi.mock("~/domains/identity", () => ({ useSession: () => ({ session: signedIn }), SessionProvider: () => null }));
afterEach(cleanup);

const client = createApiClient({ baseUrl: "", authHeaders: async () => ({}) });

it("never shows one member's rooms to another, not even for a frame, and stops the first one's store", () => {
  const forA = fakeStore({ rooms: [{ ...family([]), name: "A's room" }] });
  const forB = fakeStore({ rooms: [{ ...family([]), name: "B's room" }] });
  const open = (memberId: string) => (memberId === PARENT_A ? forA : forB);
  const seen: string[] = [];
  function Rooms() {
    seen.push(`${signedIn.memberId === PARENT_A ? "A" : "B"} sees ${useChat().rooms.map(({ name }) => name).join()}`);
    return null;
  }
  // A new element each time, so it renders again.
  const app = () => (
    <ChatProvider client={client} open={open}>
      <Rooms />
    </ChatProvider>
  );
  signedIn.memberId = PARENT_A;
  const { rerender } = render(app());
  signedIn.memberId = PARENT_B;
  rerender(app());
  expect(new Set(seen)).toEqual(new Set(["A sees A's room", "B sees B's room"]));
  expect(forA.stop).toHaveBeenCalledTimes(1);
  expect(forB.start).toHaveBeenCalledTimes(1);
});

it("never hands one member's drafts to another", () => {
  const seen: (string | undefined)[] = [];
  function Draft() {
    const drafts = useDrafts();
    seen.push(drafts.get("room"));
    if (signedIn.memberId === PARENT_A) drafts.set("room", "A's secret");
    return null;
  }
  const app = () => (
    <ChatProvider client={client} open={open}>
      <Draft />
    </ChatProvider>
  );
  const open = () => fakeStore();
  signedIn.memberId = PARENT_A;
  const { rerender } = render(app());
  rerender(app());
  signedIn.memberId = PARENT_B;
  rerender(app());
  expect(seen).toEqual([undefined, "A's secret", undefined]);
});

it("starts again after strict mode's stop, with the same store", () => {
  signedIn.memberId = PARENT_A;
  const store = fakeStore();
  const calls: string[] = [];
  store.start.mockImplementation(async () => void calls.push("start"));
  store.stop.mockImplementation(() => void calls.push("stop"));
  const { unmount } = render(
    <StrictMode>
      <ChatProvider client={client} open={() => store}>
        {null}
      </ChatProvider>
    </StrictMode>,
  );
  expect(calls).toEqual(["start", "stop", "start"]);
  unmount();
  expect(calls.at(-1)).toBe("stop");
});
