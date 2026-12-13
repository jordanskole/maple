// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { at, FAMILY, fakeStore, family, MAPLE, maple, member, PARENT_A, PARENT_B, renderChat, says } from "./testChat";

const ROOM = `/chat/${FAMILY}`;
const SECRET = "0190a000-0000-7000-8000-00000000000b";

// jsdom lays nothing out: a list of `height`, seen through a window of 500.
let height: number;
beforeEach(() => {
  height = 2000;
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(() => height);
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(500);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const room = () => screen.findByRole("region", { name: "Messages in Family" });
const composer = (name = "Message Family") => screen.findByRole<HTMLTextAreaElement>("textbox", { name });
function scrollTo(list: HTMLElement, top: number) {
  list.scrollTop = top;
  fireEvent.scroll(list);
}
function showTab(state: DocumentVisibilityState) {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
  fireEvent(document, new Event("visibilitychange"));
}

describe("a room", () => {
  it("a line says where the new messages begin, and stays when the marker moves", async () => {
    const messages = [says(1, PARENT_B, "old"), says(6, PARENT_A, "mine"), says(7, PARENT_B, "fresh")];
    const store = fakeStore({ rooms: [family(messages, {}, 5)] });
    renderChat(ROOM, store);
    const list = await room();
    const texts = () => within(list).getAllByText(/^(old|mine|fresh|New)$/).map((each) => each.textContent);
    expect(texts()).toEqual(["old", "mine", "New", "fresh"]);
    store.set({ rooms: [family(messages, {}, 20)] });
    expect(texts()).toEqual(["old", "mine", "New", "fresh"]);
  });

  it("what a first sync brings was unread when the room opened, so it is new", async () => {
    const store = fakeStore({ caughtUp: false, rooms: [family([says(1, PARENT_B, "cached")], {}, 5)] });
    renderChat(ROOM, store);
    const list = await room();
    store.set({ caughtUp: true, rooms: [family([says(1, PARENT_B, "cached"), says(6, PARENT_B, "fetched")], {}, 5)] });
    expect(within(list).getAllByText(/^(cached|New|fetched)$/).map((each) => each.textContent)).toEqual(["cached", "New", "fetched"]);
  });

  it("counts the people, without agents or anyone removed", async () => {
    const members = [member(PARENT_A, "Parent A"), member(PARENT_B, "Parent B"), member(SECRET, "Kid 1", { removed: true }), maple()];
    const store = fakeStore({ rooms: [family([], { members })] });
    renderChat(ROOM, store);
    expect(await screen.findByText("2 people")).toBeTruthy();
    store.set({ rooms: [family([], { members: [member(PARENT_A, "Parent A"), maple()] })] });
    expect(screen.getByText("1 person")).toBeTruthy();
  });

  it("doesn't scroll or mark read when a message arrives while scrolled up", async () => {
    const messages = [says(1, PARENT_B, "one"), says(2, PARENT_B, "two")];
    const store = fakeStore({ rooms: [family(messages)] });
    renderChat(ROOM, store);
    const list = await room();
    expect(list.scrollTop).toBe(2000);
    expect(store.markRead).toHaveBeenCalledTimes(1);
    scrollTo(list, 700);
    height = 2100;
    const newer = says(3, PARENT_B, "three");
    store.set({ rooms: [family([...messages, newer])] });
    expect(within(list).getByText("three")).toBeTruthy();
    expect(list.scrollTop).toBe(700);
    expect(store.markRead).toHaveBeenCalledTimes(1);
    // Back at the bottom, or near enough.
    scrollTo(list, 1565);
    expect(store.markRead).toHaveBeenCalledTimes(2);
    expect(store.markRead).toHaveBeenLastCalledWith(FAMILY, newer.id);
  });

  it("marks read at the bottom, once per new event, and not in a hidden tab", async () => {
    const first = says(1, PARENT_B, "one");
    const store = fakeStore({ rooms: [family([first])] });
    renderChat(ROOM, store);
    const list = await room();
    expect(store.markRead.mock.calls).toEqual([[FAMILY, first.id]]);
    store.set({ rooms: [family([first])] });
    scrollTo(list, 1500);
    expect(store.markRead).toHaveBeenCalledTimes(1);

    showTab("hidden");
    const reply = says(2, PARENT_B, "two", { parentId: first.id });
    store.set({ rooms: [family([first, reply])] });
    expect(store.markRead).toHaveBeenCalledTimes(1);
    showTab("visible");
    expect(store.markRead.mock.calls.slice(1)).toEqual([[FAMILY, reply.id]]);
  });

  it("doesn't mark read what a marker has already passed", async () => {
    const store = fakeStore({ rooms: [family([says(1, PARENT_B, "one")], {}, 5)] });
    renderChat(ROOM, store);
    await room();
    expect(store.markRead).not.toHaveBeenCalled();
  });

  it("tries a failed marker again, later and not at once", async () => {
    const message = says(1, PARENT_B, "one");
    const store = fakeStore({ rooms: [family([message])] });
    store.markRead.mockRejectedValue(new Error("no"));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderChat(ROOM, store);
    await room();
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    store.set({ rooms: [family([message])] });
    expect(store.markRead).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(store.markRead).toHaveBeenCalledTimes(2);
  });

  it("loads older messages at the top, or from the button, and keeps the place", async () => {
    const message = says(1, PARENT_B, "one");
    const store = fakeStore({ rooms: [family([message], { atStart: false })] });
    renderChat(ROOM, store);
    const list = await room();
    scrollTo(list, 900);
    expect(store.loadOlder).not.toHaveBeenCalled();
    store.loadOlder.mockRejectedValueOnce(new Error("no"));
    scrollTo(list, 0);
    expect(store.loadOlder).toHaveBeenCalledWith(FAMILY);
    expect((await screen.findByRole("alert")).textContent).toContain("Something went wrong.");
    // It doesn't keep asking by itself.
    scrollTo(list, 10);
    scrollTo(list, 0);
    expect(store.loadOlder).toHaveBeenCalledTimes(1);

    // The message on screen moves down as one is put above it.
    const item = within(list).getByText("one").closest("li")!;
    let top = 100;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return new DOMRect(0, this === item ? top : 0, 100, this === item ? 50 : 0);
    });
    scrollTo(list, 0);
    fireEvent.click(screen.getByRole("button", { name: "Load older messages" }));
    expect(store.loadOlder).toHaveBeenCalledTimes(2);
    top = 400;
    store.set({ rooms: [family([says(-5, PARENT_B, "zero"), message], { atStart: true })] });
    expect(list.scrollTop).toBe(300);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Load older messages" })).toBeNull());
  });

  it.each(["is stored", "is discarded"])("stays where it is when a later message %s beside one that wasn't sent", async () => {
    const unsent = (clientId: string) => ({ clientId, roomId: FAMILY, parentId: null, body: clientId, failed: true });
    const store = fakeStore({ rooms: [family([says(1, PARENT_B, "one")])], sending: [unsent("a"), unsent("b")] });
    renderChat(ROOM, store);
    const list = await room();
    scrollTo(list, 700);
    store.set({ sending: [unsent("a")] });
    expect(list.scrollTop).toBe(700);
    // One more of mine does go there.
    store.set({ sending: [unsent("a"), unsent("c")] });
    expect(list.scrollTop).toBe(2000);
  });

  it("waits for a sync before it gives up an address, or says there are no rooms", async () => {
    const store = fakeStore({ caughtUp: false, rooms: [] });
    const { location } = renderChat(ROOM, store);
    expect(await screen.findAllByText(/^Looking for/)).toBeTruthy();
    expect(screen.queryByText("No rooms yet.")).toBeNull();
    store.set({ offline: true });
    expect(screen.queryByText(/^Looking for/)).toBeNull();
    expect(screen.getByText(/Can't reach Maple/)).toBeTruthy();
    expect(screen.queryByText("No rooms yet.")).toBeNull();
    expect(location()).toBe(ROOM);
    store.set({ offline: false, caughtUp: true, rooms: [family([])] });
    await composer();
    expect(location()).toBe(ROOM);
    store.set({ rooms: [] });
    await waitFor(() => expect(location()).toBe("/chat"));
    expect(screen.getByText("No rooms yet.")).toBeTruthy();
  });

  it("a link to the room that is open already adds nothing to the history", async () => {
    const { location, back } = renderChat("/chat", fakeStore({ rooms: [family([])] }), { width: 390 });
    fireEvent.click(await screen.findByRole("link", { name: "Family" }));
    await composer();
    // As when the phone is turned, and the list is beside the room.
    fireEvent.click(screen.getByText("Family", { selector: "nav *" }));
    await act(async () => {});
    expect(location()).toBe(ROOM);
    fireEvent.click(screen.getByText("Family", { selector: "nav *" }));
    await act(async () => {});
    await back();
    expect(location()).toBe("/chat");
  });

  it("goes to the room list when the open room is gone", async () => {
    const other = { ...family([]), id: SECRET, name: "Surprise party", visibility: "private" as const };
    const store = fakeStore({ rooms: [family([]), other] });
    const { location } = renderChat(`/chat/${SECRET}`, store, { width: 390 });
    await composer("Message Surprise party");
    store.set({ rooms: [family([])] });
    await waitFor(() => expect(location()).toBe("/chat"));
    expect(screen.getByRole("link", { name: "Family" })).toBeTruthy();
    expect(screen.queryByText("Surprise party")).toBeNull();
  });

  it("on a wide screen the list goes to the first room, on a phone it stays", async () => {
    const wide = renderChat("/chat", fakeStore({ rooms: [family([])] }));
    await composer();
    expect(wide.location()).toBe(ROOM);
    cleanup();
    const phone = renderChat("/chat", fakeStore({ rooms: [family([])] }), { width: 390 });
    expect(await screen.findByRole("link", { name: "Family" })).toBeTruthy();
    expect(phone.location()).toBe("/chat");
  });

  it("offers Join, not a composer, in a public room I'm not in", async () => {
    const message = says(1, PARENT_B, "hi", { reactions: [{ emoji: "👍", principalIds: [PARENT_B] }] });
    const store = fakeStore({ rooms: [family([message], { members: [member(PARENT_B, "Parent B")] })] });
    store.join.mockRejectedValueOnce(new Error("no"));
    renderChat(ROOM, store);
    const join = await screen.findByRole("button", { name: "Join" });
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(store.markRead).not.toHaveBeenCalled();
    fireEvent.click(join);
    expect(store.join).toHaveBeenCalledWith(FAMILY);
    expect((await screen.findByRole("alert")).textContent).toContain("Something went wrong.");
    fireEvent.click(join);
    await waitFor(() => expect(store.join).toHaveBeenCalledTimes(2));
    store.set({ rooms: [family([message])] });
    await composer();
  });

  it("has no composer without create:message@self", async () => {
    renderChat(ROOM, fakeStore({ rooms: [family([says(1, PARENT_B, "hi")])] }), { permissions: [] });
    await room();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Join" })).toBeNull();
  });

  it("a failed send says Not sent, with Retry, and keeps the text", async () => {
    const sending = { clientId: "c1", roomId: FAMILY, parentId: null, body: "pick up milk", failed: false };
    const store = fakeStore({ rooms: [family([])], sending: [sending] });
    renderChat(ROOM, store);
    expect(await screen.findByText("Sending")).toBeTruthy();
    store.set({ sending: [{ ...sending, failed: true }] });
    expect(screen.getByText("pick up milk")).toBeTruthy();
    expect(screen.getByText("Not sent.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(store.retry).toHaveBeenCalledWith("c1");
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(store.discard).toHaveBeenCalledWith("c1");
  });

  it("lists who has seen the latest message, and an older one of mine from its menu", async () => {
    const members = [
      member(PARENT_A, "Parent A", { lastReadAt: at(9).toISOString() }),
      member(PARENT_B, "Parent B", { lastReadAt: at(5).toISOString() }),
      maple(),
    ];
    renderChat(ROOM, fakeStore({ rooms: [family([says(1, PARENT_A, "older"), says(3, MAPLE, "tacos")], { members })] }));
    const list = within(await room());
    expect(list.getAllByText(/Seen by/).map((each) => each.textContent)).toEqual(["Seen by Parent B"]);
    expect(within(list.getByText("tacos").closest("li")!).getByText("Seen by Parent B")).toBeTruthy();
    fireEvent.click(list.getByRole("button", { name: "More" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Seen by" }));
    expect(await within(list.getByText("older").closest("li")!).findByText("Seen by Parent B")).toBeTruthy();
  });

  it("shows a spinner, not an empty room, while opening", async () => {
    const store = fakeStore({ status: "opening" });
    renderChat(ROOM, store);
    expect(await screen.findByText("Opening chat")).toBeTruthy();
    expect(screen.queryByText(/No messages yet/)).toBeNull();
    store.set({ status: "ready", rooms: [family([])] });
    expect(screen.getByText(/No messages yet/)).toBeTruthy();
    expect(screen.queryByText("Opening chat")).toBeNull();
  });

  it("says when chat couldn't open, and tries again", async () => {
    const store = fakeStore({ status: "failed" });
    renderChat(ROOM, store);
    expect((await screen.findByRole("alert")).textContent).toContain("Chat couldn't open.");
    expect(store.start).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(store.start).toHaveBeenCalledTimes(2);
  });

  it("keeps showing the room when it can't sync, and says so", async () => {
    const store = fakeStore({ offline: true, rooms: [family([says(1, PARENT_B, "hi")])] });
    renderChat(ROOM, store);
    expect(await screen.findByText(/Can't reach Maple/)).toBeTruthy();
    expect(screen.getByText("hi")).toBeTruthy();
  });

  it("watches while chat is open and the tab is visible", async () => {
    const store = fakeStore({ rooms: [family([])] });
    const { unmount } = renderChat(ROOM, store);
    await composer();
    expect(store.setWatching).toHaveBeenLastCalledWith(true);
    showTab("hidden");
    expect(store.setWatching).toHaveBeenLastCalledWith(false);
    showTab("visible");
    expect(store.setWatching).toHaveBeenLastCalledWith(true);
    unmount();
    expect(store.setWatching).toHaveBeenLastCalledWith(false);
    expect(store.stop).toHaveBeenCalled();
  });

  it("names someone unknown, and someone removed", async () => {
    const members = [member(PARENT_A, "Parent A"), member(PARENT_B, "Parent B", { removed: true })];
    renderChat(ROOM, fakeStore({ rooms: [family([says(1, PARENT_B, "hi"), says(2, SECRET, "who")], { members })] }));
    const list = within(await room());
    expect(list.getByText("Parent B (removed)")).toBeTruthy();
    expect(list.getByText("Someone")).toBeTruthy();
  });
});

describe("the composer", () => {
  it("sends on Enter, but not on Shift+Enter or one that finishes a composition", async () => {
    const store = fakeStore({ rooms: [family([])] });
    renderChat(ROOM, store);
    const box = await composer();
    fireEvent.change(box, { target: { value: "hello" } });
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
    fireEvent.keyDown(box, { key: "Enter", isComposing: true });
    // Safari ends the composition first, and tells only by this key code.
    fireEvent.keyDown(box, { key: "Enter", keyCode: 229 });
    expect(store.post).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: "Enter" });
    expect(store.post).toHaveBeenCalledWith(FAMILY, "hello", null);
    expect(box.value).toBe("");
    fireEvent.keyDown(box, { key: "Enter" });
    expect(store.post).toHaveBeenCalledTimes(1);
  });

  it("refuses more than 16,000 characters, says why, and keeps the text", async () => {
    const store = fakeStore({ rooms: [family([])] });
    renderChat(ROOM, store);
    const box = await composer();
    fireEvent.change(box, { target: { value: "x".repeat(16_001) } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(store.post).not.toHaveBeenCalled();
    expect(screen.getByText(/at most 16,000 characters/)).toBeTruthy();
    expect(box.value).toHaveLength(16_001);
    fireEvent.change(box, { target: { value: ` ${"x".repeat(16_000)} ` } });
    expect(screen.queryByText(/at most 16,000 characters/)).toBeNull();
    fireEvent.keyDown(box, { key: "Enter" });
    expect(store.post).toHaveBeenCalledTimes(1);
  });
});

describe("with a keyboard and a screen reader", () => {
  it("announces what others say from now on, and not what was there or is loaded later", async () => {
    const message = says(1, PARENT_B, "one");
    const store = fakeStore({ rooms: [family([message])] });
    renderChat(ROOM, store);
    await room();
    const announced = () => screen.getByTestId("announcer").textContent;
    expect(announced()).toBe("");
    store.set({ rooms: [family([says(-5, PARENT_B, "zero"), message])] });
    expect(announced()).toBe("");
    store.set({ rooms: [family([message, says(2, PARENT_B, "two")])] });
    expect(announced()).toBe("Parent B: two");
    store.set({ rooms: [family([message, says(2, PARENT_B, "two"), says(3, PARENT_A, "mine")])] });
    expect(announced()).toBe("Parent B: two");
  });
});
