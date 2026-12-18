// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { eventIdAt, type Card } from "@maple/schema";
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
const thread = () => screen.findByRole("complementary", { name: "Thread" });
const composer = (name = "Message Family") => screen.findByRole<HTMLTextAreaElement>("textbox", { name });
function scrollTo(list: HTMLElement, top: number) {
  list.scrollTop = top;
  fireEvent.scroll(list);
}
function showTab(state: DocumentVisibilityState) {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
  fireEvent(document, new Event("visibilitychange"));
}

const AUTOMATION = "0190a000-0000-7000-8000-000000000004";
const digest = () => member(AUTOMATION, "Morning digest", { kind: "automation" });

describe("a message from an automation", () => {
  const card: Card = { v: 1, blocks: [{ type: "heading", text: "Today" }, { type: "list", items: ["Dentist at 9", "Soccer at 4"] }] };
  const members = () => [member(PARENT_A, "Parent A"), digest()];

  it("shows its card, not its body, under the automation's name and an Automation badge", async () => {
    const post = says(1, AUTOMATION, "Today: Dentist at 9, Soccer at 4", { card });
    renderChat(ROOM, fakeStore({ rooms: [family([post], { members: members() }, 10)] }));
    const list = within(await room());
    expect(list.getByText("Morning digest")).toBeTruthy();
    expect(list.getByText("Automation")).toBeTruthy();
    expect(list.getByText("Today")).toBeTruthy();
    expect(list.getAllByRole("listitem").map((each) => each.textContent)).toContain("Dentist at 9");
    expect(list.queryByText("Today: Dentist at 9, Soccer at 4")).toBeNull();
  });

  it("shows its plain body when it has no card", async () => {
    renderChat(ROOM, fakeStore({ rooms: [family([says(1, AUTOMATION, "Trash day")], { members: members() }, 10)] }));
    const list = within(await room());
    expect(list.getByText("Trash day")).toBeTruthy();
    expect(list.getByText("Automation")).toBeTruthy();
  });

  it("keeps its icon's size beside a long name", async () => {
    renderChat(ROOM, fakeStore({ rooms: [family([says(1, AUTOMATION, "Trash day")], { members: members() }, 10)] }));
    const icon = within(await room()).getByText("Morning digest").parentElement!.querySelector("svg")!;
    expect(getComputedStyle(icon).flexShrink).toBe("0");
  });

  it("is announced and named by an old thread as it reads, without Markdown's backslashes", async () => {
    const first = says(-200, AUTOMATION, "Dentist \\(Dr\\. A\\)\nat 9");
    const store = fakeStore({ rooms: [family([first, says(1, PARENT_A, "Thanks", { parentId: first.id })], { members: members(), atStart: false }, 10)] });
    renderChat(ROOM, store);
    expect(within(await room()).getByRole("link", { name: "Parent A replied to: Dentist (Dr. A)" })).toBeTruthy();
    store.set({ rooms: [family([first, says(2, AUTOMATION, "Piano \\(Main St\\.\\)")], { members: members() }, 10)] });
    expect(screen.getByTestId("announcer").textContent).toBe("Morning digest: Piano (Main St.)");
  });

  it("is marked in a thread too, and a person is not", async () => {
    const first = says(1, PARENT_A, "Who's going?");
    const reply = says(2, AUTOMATION, "Reminder", { parentId: first.id, card });
    renderChat(ROOM, fakeStore({ rooms: [family([first, reply], { members: members() }, 10)] }));
    fireEvent.click(within(await room()).getByRole("link", { name: "1 reply, 1 new" }));
    const panel = within(await thread());
    expect(panel.getAllByText("Automation")).toHaveLength(1);
    expect(panel.getByText("Dentist at 9")).toBeTruthy();
  });
});

describe("a room", () => {
  it("replies are only in the thread, with a count in the room", async () => {
    const first = says(1, PARENT_A, "Who's doing pickup?");
    const replies = [says(2, PARENT_B, "I can", { parentId: first.id }), says(3, PARENT_A, "Thanks!", { parentId: first.id })];
    renderChat(ROOM, fakeStore({ rooms: [family([first, ...replies], {}, 10)] }));
    const list = within(await room());
    expect(list.getByText("Who's doing pickup?")).toBeTruthy();
    expect(list.queryByText("I can")).toBeNull();
    fireEvent.click(list.getByRole("link", { name: "2 replies" }));
    const panel = within(await thread());
    expect(panel.getByText("Who's doing pickup?")).toBeTruthy();
    expect(panel.getByText("I can")).toBeTruthy();
    expect(panel.getByText("Thanks!")).toBeTruthy();
    expect(panel.getByRole("textbox", { name: "Reply" })).toBeTruthy();
  });

  it("a thread with a newer reply says so until it is opened", async () => {
    const first = says(1, PARENT_A, "Who's doing pickup?");
    const replies = [says(2, PARENT_B, "I can", { parentId: first.id }), says(8, PARENT_B, "after 3", { parentId: first.id })];
    const store = fakeStore({ rooms: [family([first, ...replies], {}, 5)] });
    renderChat(ROOM, store);
    const link = within(await room()).getByRole("link", { name: "2 replies, 1 new" });
    // The marker moves past the reply, but nobody has opened the thread.
    store.set({ rooms: [family([first, ...replies], {}, 20)] });
    expect(link.textContent).toBe("2 replies, 1 new");
    fireEvent.click(link);
    await thread();
    expect(within(await room()).getByRole("link", { name: "2 replies" })).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "Close thread" }));
    await waitFor(() => expect(screen.queryByRole("complementary")).toBeNull());
    expect(within(await room()).getByRole("link", { name: "2 replies" })).toBeTruthy();
  });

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

  it.each([
    ["right", 0],
    ["an hour behind", -60],
    ["an hour ahead", 60],
  ])("what arrives while it is read is never new; what waited, or arrives scrolled up, is: device's clock %s", async (_, off) => {
    vi.useFakeTimers({ toFake: ["Date"], now: at(10 + off) });
    const first = says(-1, PARENT_A, "first");
    const messages = [first];
    const store = fakeStore({ rooms: [family([first], {}, 0)] });
    renderChat(ROOM, store);
    const list = await room();
    const texts = () => within(list).getAllByText(/^(New|first|live|away|older)$/).map((each) => each.textContent);
    const replies = () => within(list).queryByRole("link", { name: /repl(y|ies)/ })?.textContent;
    const arrive = (change: Parameters<typeof store.set>[0], ...more: typeof messages) => {
      messages.push(...more);
      store.set({ ...change, rooms: [family(messages, {}, 0)] });
    };

    // While it is read: a message, and a reply in a thread that isn't open.
    arrive({}, says(10, PARENT_B, "live"), says(11, PARENT_B, "a reply", { parentId: first.id }));
    expect(texts()).toEqual(["first", "live"]);
    expect(replies()).toBe("1 reply");
    // One from before my own newest, which a sync brought after my post had answered.
    arrive({}, says(14, PARENT_A, "mine"));
    arrive({}, says(13, PARENT_B, "live"));
    expect(texts()).toEqual(["first", "live", "live"]);

    // It waited while the tab was hidden: it comes with the sync that catches up.
    showTab("hidden");
    showTab("visible");
    store.set({ caughtUp: false });
    arrive({ caughtUp: true }, says(15, PARENT_B, "away"));
    expect(texts()).toEqual(["first", "live", "live", "New", "away"]);

    scrollTo(list, 100);
    arrive({}, says(16, PARENT_B, "a reply further up", { parentId: first.id }));
    expect(replies()).toBe("2 replies, 1 new");
    scrollTo(list, 1500);
    expect(texts()).toEqual(["first", "live", "live", "New", "away"]);
  });

  it("older messages that load at the bottom, as for an old thread, stay new", async () => {
    const newest = says(5, PARENT_B, "newest");
    const store = fakeStore({ rooms: [family([newest], { from: at(4).toISOString(), atStart: false }, 0)] });
    renderChat(ROOM, store);
    const list = await room();
    store.set({ rooms: [family([says(2, PARENT_B, "older"), newest], {}, 0)] });
    expect(within(list).getAllByText(/^(New|older|newest)$/).map((each) => each.textContent)).toEqual(["New", "older", "newest"]);
  });

  it("what a first sync brings was unread when the room opened, so it is new", async () => {
    const store = fakeStore({ caughtUp: false, rooms: [family([says(1, PARENT_B, "cached")], {}, 5)] });
    renderChat(ROOM, store);
    const list = await room();
    store.set({ caughtUp: true, rooms: [family([says(1, PARENT_B, "cached"), says(6, PARENT_B, "fetched")], {}, 5)] });
    expect(within(list).getAllByText(/^(cached|New|fetched)$/).map((each) => each.textContent)).toEqual(["cached", "New", "fetched"]);
  });

  it("says the day of a message once it isn't today's any more, in the room and in a thread, with nothing new", async () => {
    const sentAt = new Date(2026, 11, 12, 22);
    vi.useFakeTimers({ now: new Date(2026, 11, 12, 23, 59, 30), shouldAdvanceTime: true });
    const message = says((sentAt.getTime() - at(0).getTime()) / 60_000, PARENT_B, "good night");
    renderChat(`${ROOM}?thread=${message.id}`, fakeStore({ rooms: [family([message], {}, 10_000)] }));
    await thread();
    const texts = () => [...document.querySelectorAll("li time")].map((each) => each.textContent);
    const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(sentAt);
    const dayAndTime = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(sentAt);
    expect(texts()).toEqual([time, time]);
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(texts()).toEqual([dayAndTime, dayAndTime]);
  });

  it("counts the people, without agents or anyone removed", async () => {
    const members = [member(PARENT_A, "Parent A"), member(PARENT_B, "Parent B"), member(SECRET, "Kid 1", { removed: true }), maple()];
    const store = fakeStore({ rooms: [family([], { members })] });
    renderChat(ROOM, store);
    expect(await screen.findByText("2 people")).toBeTruthy();
    store.set({ rooms: [family([], { members: [member(PARENT_A, "Parent A"), maple()] })] });
    expect(screen.getByText("1 person")).toBeTruthy();
  });

  it("a reply to a message that isn't loaded has its own row, which opens the thread", async () => {
    const old = says(-500, PARENT_A, "Who's doing pickup today?\nIt ends at 3");
    const reply = says(2, PARENT_B, "I was", { parentId: old.id });
    const store = fakeStore({ rooms: [family([old, says(1, PARENT_B, "hi"), reply], { atStart: false }, 10)] });
    renderChat(ROOM, store);
    const list = within(await room());
    expect(list.queryByText(/It ends at 3/)).toBeNull();
    fireEvent.click(list.getByRole("link", { name: "Parent B replied to: Who's doing pickup today?" }));
    const panel = within(await thread());
    expect(store.loadOlder).toHaveBeenCalledWith(FAMILY, at(-500));
    expect(panel.getByText("I was")).toBeTruthy();
  });

  it("says so when an old thread can't be loaded, with a way to try again", async () => {
    const old = says(-500, PARENT_A, "Pickup?");
    const store = fakeStore({ rooms: [family([old, says(2, PARENT_B, "I was", { parentId: old.id })], { atStart: false })] });
    store.loadOlder.mockRejectedValueOnce(new Error("no"));
    renderChat(`${ROOM}?thread=${old.id}`, store);
    const panel = within(await thread());
    fireEvent.click(await panel.findByRole("button", { name: "Try again" }));
    expect(store.loadOlder).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(panel.queryByRole("alert")).toBeNull());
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

  it("on a phone, a thread covers the room, which isn't read meanwhile", async () => {
    const first = says(1, PARENT_A, "Pickup?");
    const store = fakeStore({ rooms: [family([first])] });
    const { location } = renderChat(`${ROOM}?thread=${first.id}`, store, { width: 390 });
    const panel = within(await thread());
    expect(store.markRead).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox", { name: "Message Family" })).toBeNull();
    fireEvent.click(panel.getByRole("link", { name: "Back to Family" }));
    await composer();
    expect(location()).toBe(ROOM);
    expect(store.markRead).toHaveBeenCalledTimes(1);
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

  it.each(["the New line", "an old thread's row"])("keeps the place with %s at the top, which goes as older ones load", async (top) => {
    const old = says(-500, PARENT_B, "Pickup?");
    const reply = says(1, PARENT_B, "I was", { parentId: old.id });
    const message = says(2, PARENT_B, "one");
    const isLine = top === "the New line";
    const before = isLine ? [message] : [old, reply, message];
    const store = fakeStore({ rooms: [family(before, { atStart: false }, isLine ? -900 : 10)] });
    renderChat(ROOM, store);
    const list = await room();
    const going = isLine ? within(list).getByText("New").closest("li")! : within(list).getByRole("link", { name: /replied to/ }).closest("li")!;
    const item = within(list).getByText("one").closest("li")!;
    let y = 60;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      if (this === list) return new DOMRect(0, 0, 100, 500);
      if (this === going) return new DOMRect(0, 10, 100, 30);
      return this === item ? new DOMRect(0, y, 100, 50) : new DOMRect(0, -100, 100, 0);
    });
    scrollTo(list, 300);
    y = 460;
    store.set({ rooms: [family([old, ...(isLine ? [] : [reply]), message], { from: at(-900).toISOString() }, isLine ? -900 : 10)] });
    expect(going.isConnected).toBe(false);
    expect(list.scrollTop).toBe(700);
  });

  it("keeps the place when everything in view goes as older ones load", async () => {
    const starts = [says(-500, PARENT_B, "Pickup?"), says(-499, PARENT_B, "Dinner?")];
    const replies = starts.map((first, i) => says(1 + i, PARENT_B, "yes", { parentId: first.id }));
    const message = says(5, PARENT_B, "one");
    const store = fakeStore({ rooms: [family([...starts, ...replies, message], { atStart: false }, 10)] });
    renderChat(ROOM, store);
    const list = await room();
    const rows = within(list).getAllByRole("link", { name: /replied to/ }).map((link) => link.closest("li")!);
    const item = within(list).getByText("one").closest("li")!;
    // The rows fill the window of 500, and the message is just under it.
    let y = 600;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      if (this === list) return new DOMRect(0, 0, 100, 500);
      if (this === item) return new DOMRect(0, y, 100, 50);
      const row = rows.findIndex((each) => each === this);
      return row < 0 ? new DOMRect(0, -100, 100, 0) : new DOMRect(0, row * 300, 100, 300);
    });
    scrollTo(list, 300);
    y = 1000;
    store.set({ rooms: [family([...starts, ...replies, message], { from: at(-900).toISOString() }, 10)] });
    expect(rows.some((row) => row.isConnected)).toBe(false);
    expect(list.scrollTop).toBe(700);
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

  it("goes back in the history for what the app opened, so the browser's Back isn't used up", async () => {
    const first = says(1, PARENT_A, "Pickup?");
    const second = says(2, PARENT_A, "Dinner?");
    const { location, back } = renderChat("/chat", fakeStore({ rooms: [family([first, second])] }), { width: 390 });
    fireEvent.click(await screen.findByRole("link", { name: /Family/ }));
    const openFirst = async () => fireEvent.click(within(await room()).getAllByRole("link", { name: "Reply in a thread" })[0]!);
    await openFirst();
    const close = within(await thread()).getByRole("link", { name: "Back to Family" });
    // A second press before the first has taken effect does nothing more.
    act(() => {
      close.click();
      close.click();
    });
    await waitFor(() => expect(location()).toBe(ROOM));
    await act(async () => {});
    expect(location()).toBe(ROOM);
    await back();
    expect(location()).toBe("/chat");

    fireEvent.click(await screen.findByRole("link", { name: /Family/ }));
    await composer();
    fireEvent.click(screen.getByLabelText("Back to rooms"));
    await waitFor(() => expect(location()).toBe("/chat"));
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

  it.each(["the room", "a thread in it"])("goes back when a room opened from the list is lost, from %s", async (from) => {
    const first = says(1, PARENT_A, "Pickup?");
    const store = fakeStore({ rooms: [family([first])] });
    const { location, entries } = renderChat("/chat", store, { width: 390 });
    fireEvent.click(await screen.findByRole("link", { name: /Family/ }));
    await composer();
    if (from !== "the room") {
      fireEvent.click(within(await room()).getByRole("link", { name: "Reply in a thread" }));
      await thread();
    }
    store.set({ rooms: [] });
    await waitFor(() => expect(location()).toBe("/chat"));
    await act(async () => {});
    expect(entries()).toBe(0);
  });

  it("another thread takes the place of the open one, so closing it closes both", async () => {
    const first = says(1, PARENT_A, "Pickup?");
    const second = says(2, PARENT_A, "Dinner?");
    const { location } = renderChat(ROOM, fakeStore({ rooms: [family([first, second])] }));
    const links = within(await room()).getAllByRole("link", { name: "Reply in a thread" });
    fireEvent.click(links[0]!);
    await waitFor(() => expect(location()).toContain(first.id));
    fireEvent.click(links[1]!);
    await waitFor(() => expect(location()).toContain(second.id));
    fireEvent.click(screen.getByRole("link", { name: "Close thread" }));
    await waitFor(() => expect(location()).toBe(ROOM));
    await waitFor(() => expect(document.activeElement).toBe(links[1]));
  });

  it("replaces an address that was come to directly", async () => {
    const first = says(1, PARENT_A, "Pickup?");
    const { location, back } = renderChat(`${ROOM}?thread=${first.id}`, fakeStore({ rooms: [family([first])] }), { width: 390 });
    fireEvent.click(within(await thread()).getByRole("link", { name: "Back to Family" }));
    await waitFor(() => expect(location()).toBe(ROOM));
    fireEvent.click(screen.getByLabelText("Back to rooms"));
    await waitFor(() => expect(location()).toBe("/chat"));
    await back();
    expect(location()).toBe("/chat");
  });

  it("two replies to one old thread have their own links, and focus returns to the one that was used", async () => {
    const old = says(-500, PARENT_A, "Pickup?");
    const replies = [says(1, PARENT_B, "a", { parentId: old.id }), says(2, PARENT_B, "b", { parentId: old.id })];
    renderChat(ROOM, fakeStore({ rooms: [family([old, ...replies], { atStart: false })] }));
    const links = within(await room()).getAllByRole("link", { name: /replied to: Pickup/ });
    expect(new Set(links.map(({ id }) => id)).size).toBe(2);
    fireEvent.click(links[1]!);
    await thread();
    fireEvent.click(screen.getByRole("link", { name: "Close thread" }));
    await waitFor(() => expect(document.activeElement).toBe(links[1]));
  });

  it("doesn't look for a thread from before the room was made", async () => {
    const store = fakeStore({ rooms: [family([says(1, PARENT_B, "hi")], { atStart: false })] });
    renderChat(`${ROOM}?thread=${eventIdAt(at(-100_000))}`, store);
    expect(within(await thread()).getByText("This thread isn't here.")).toBeTruthy();
    expect(store.loadOlder).not.toHaveBeenCalled();
  });

  it("keeps what was being written, in each place, when chat fails and opens again", async () => {
    const first = says(1, PARENT_B, "Pickup?");
    const store = fakeStore({ rooms: [family([first])] });
    renderChat(`${ROOM}?thread=${first.id}`, store);
    fireEvent.change(await composer(), { target: { value: "half a message" } });
    fireEvent.change(await composer("Reply"), { target: { value: "half a reply" } });
    store.set({ status: "failed" });
    expect(screen.queryByRole("textbox")).toBeNull();
    store.set({ status: "opening", caughtUp: false, rooms: [] });
    store.set({ status: "ready", caughtUp: true, rooms: [family([first])] });
    expect((await composer()).value).toBe("half a message");
    expect((await composer("Reply")).value).toBe("half a reply");
    fireEvent.keyDown(await composer("Reply"), { key: "Enter" });
    store.set({ status: "failed" });
    store.set({ status: "ready" });
    expect((await composer("Reply")).value).toBe("");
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
    expect(screen.queryByRole("button", { name: /👍|reaction/i })).toBeNull();
    expect(screen.queryByRole("link", { name: "Reply in a thread" })).toBeNull();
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

  it("lists who has seen the latest message, and nothing on replies", async () => {
    const members = [
      member(PARENT_A, "Parent A", { lastReadAt: at(9).toISOString() }),
      member(PARENT_B, "Parent B", { lastReadAt: at(5).toISOString() }),
      maple(),
    ];
    const older = says(1, PARENT_A, "older");
    const latest = says(3, MAPLE, "tacos");
    const reply = says(4, PARENT_A, "yes", { parentId: latest.id });
    renderChat(`${ROOM}?thread=${latest.id}`, fakeStore({ rooms: [family([older, latest, reply], { members })] }));
    const list = within(await room());
    expect(list.getAllByText(/Seen by/).map((each) => each.textContent)).toEqual(["Seen by Parent B"]);
    expect(within(list.getByText("tacos").closest("li")!).getByText("Seen by Parent B")).toBeTruthy();
    expect(within(await thread()).queryByText(/Seen by/)).toBeNull();

    // My own older message says so from its menu.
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

describe("reactions", () => {
  it("say which, how many and whether one is mine, and can be changed", async () => {
    const message = says(1, PARENT_B, "hi", {
      reactions: [
        { emoji: "👍", principalIds: [PARENT_A, PARENT_B] },
        { emoji: "🎉", principalIds: [PARENT_B] },
        { emoji: "🦄", principalIds: [PARENT_B] },
      ],
    });
    const store = fakeStore({ rooms: [family([message])] });
    renderChat(ROOM, store);
    const mine = await screen.findByRole("button", { name: "👍, 2 people, including you" });
    expect(mine.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(mine);
    expect(store.react).toHaveBeenLastCalledWith(FAMILY, message.id, "👍", false);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "🎉, 1 person" }));
    expect(store.react).toHaveBeenLastCalledWith(FAMILY, message.id, "🎉", true);
    // Stored when the picker had other emoji.
    expect(screen.queryByRole("button", { name: /🦄/ })).toBeNull();
    expect(screen.getByText("🦄 1")).toBeTruthy();
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Add a reaction" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "😂" }));
    await waitFor(() => expect(store.react).toHaveBeenLastCalledWith(FAMILY, message.id, "😂", true));
  });

  it("one that fails says so beside the message, and works again", async () => {
    const message = says(1, PARENT_B, "hi", { reactions: [{ emoji: "👍", principalIds: [PARENT_B] }] });
    const store = fakeStore({ rooms: [family([message])] });
    store.react.mockRejectedValueOnce(new Error("no"));
    renderChat(ROOM, store);
    const thumb = await screen.findByRole("button", { name: "👍, 1 person" });
    fireEvent.click(thumb);
    fireEvent.click(thumb);
    expect(store.react).toHaveBeenCalledTimes(1);
    expect((await within(thumb.closest("li")!).findByRole("alert")).textContent).toContain("Something went wrong.");
    fireEvent.click(thumb);
    expect(store.react).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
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

  it("in a thread, replies to its first message", async () => {
    const first = says(1, PARENT_B, "Pickup?");
    const store = fakeStore({ rooms: [family([first])] });
    renderChat(`${ROOM}?thread=${first.id}`, store);
    const box = await composer("Reply");
    fireEvent.change(box, { target: { value: "I can" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(store.post).toHaveBeenCalledWith(FAMILY, "I can", first.id);
  });
});

describe("with a keyboard and a screen reader", () => {
  it("focus goes into a thread that opens, and back to its link when it closes", async () => {
    const first = says(1, PARENT_B, "Pickup?");
    renderChat(ROOM, fakeStore({ rooms: [family([first, says(2, PARENT_B, "?", { parentId: first.id })], {}, 10)] }));
    fireEvent.click(within(await room()).getByRole("link", { name: "1 reply" }));
    const panel = within(await thread());
    await waitFor(() => expect(document.activeElement).toBe(panel.getByRole("heading", { name: "Thread" })));
    fireEvent.click(panel.getByRole("link", { name: "Close thread" }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("link", { name: "1 reply" })));
  });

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

  it("a thread that isn't here says so", async () => {
    renderChat(`${ROOM}?thread=${eventIdAt(at(3))}`, fakeStore({ rooms: [family([])] }));
    expect(within(await thread()).getByText("This thread isn't here.")).toBeTruthy();
  });
});
