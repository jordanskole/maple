// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "@maple/schema";
import { at, FAMILY, fakeStore, family, maple, member, PARENT_A, PARENT_B, renderChat, says } from "./testChat";

// The line with the name is in every message, and isn't memoised, so it counts how often each is rendered.
const rendered = vi.hoisted(() => [] as string[]);
vi.mock("./MessageByline", () => ({
  default: ({ sentAt }: { sentAt?: string }) => {
    rendered.push(sentAt ?? "sending");
    return null;
  },
}));

const ROOM = `/chat/${FAMILY}`;
beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(2000);
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(500);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const room = () => screen.findByRole("region", { name: "Messages in Family" });
const many = (count: number, first = 0, changes: Partial<ChatMessage> = {}) =>
  Array.from({ length: count }, (_, i) => says((first + i) / 100, PARENT_B, `m${first + i}`, changes));
/** The messages on screen, and the "New" line, as "m5 to m204", or with a line, "m5 New m6 to m204". */
function shown(list: HTMLElement): string {
  const texts = within(list).getAllByText(/^(m\d+|New)$/).map((each) => each.textContent);
  const line = texts.indexOf("New");
  const run = (some: (string | null)[]) => (some.length > 1 ? `${some[0]} to ${some.at(-1)}` : `${some[0]}`);
  return line < 0 ? run(texts) : `${run(texts.slice(0, line))} New ${run(texts.slice(line + 1))}`;
}
function scrollTo(list: HTMLElement, top: number) {
  list.scrollTop = top;
  fireEvent.scroll(list);
}

// Hundreds of messages take a while on a busy machine.
describe("a long room", { timeout: 20_000 }, () => {
  it("shows the newest 200, then 200 more of what is loaded at the top, and asks the server only when none are left", async () => {
    const messages = many(500);
    const store = fakeStore({ rooms: [family(messages, { atStart: false }, 100)] });
    renderChat(ROOM, store);
    const list = await room();
    expect(shown(list)).toBe("m300 to m499");
    scrollTo(list, 900);
    scrollTo(list, 0);
    expect(shown(list)).toBe("m100 to m499");
    fireEvent.click(screen.getByRole("button", { name: "Load older messages" }));
    expect(shown(list)).toBe("m0 to m499");
    expect(store.loadOlder).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Load older messages" }));
    expect(store.loadOlder).toHaveBeenCalledTimes(1);
    await act(async () => {});
    // Of the page that comes, 200 more, in the same step.
    const older = Array.from({ length: 300 }, (_, i) => says(-50 + i / 100, PARENT_B, `m${1000 + i}`));
    store.set({ rooms: [family([...older, ...messages], { atStart: true }, 100)] });
    expect(shown(list)).toBe("m1100 to m499");
    fireEvent.click(screen.getByRole("button", { name: "Load older messages" }));
    expect(shown(list)).toBe("m1000 to m499");
    expect(store.loadOlder).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Load older messages" })).toBeNull();
  });

  it("keeps the place when more of what is loaded is shown", async () => {
    const store = fakeStore({ rooms: [family(many(300), {}, 100)] });
    renderChat(ROOM, store);
    const list = await room();
    const item = within(list).getByText("m100").closest("li")!;
    // As laid out: the first message is 10 under the edge until 100 others of 40 are put above it.
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      if (this !== item) return new DOMRect(0, 0, 100, 0);
      return new DOMRect(0, 10 + [...item.parentElement!.children].indexOf(item) * 40, 100, 40);
    });
    scrollTo(list, 900);
    scrollTo(list, 0);
    expect(shown(list)).toBe("m0 to m299");
    expect(list.scrollTop).toBe(4000);
  });

  it("cuts nothing off while someone reads further up, and is back to the newest 200 at the bottom", async () => {
    const messages = many(300);
    const store = fakeStore({ rooms: [family(messages, {}, 100)] });
    renderChat(ROOM, store);
    const list = await room();
    const arrive = (count: number) => {
      messages.push(...many(count, messages.length));
      store.set({ rooms: [family(messages, {}, 100)] });
    };
    // At the bottom the list moves on.
    arrive(1);
    expect(shown(list)).toBe("m101 to m300");
    scrollTo(list, 900);
    arrive(250);
    expect(shown(list)).toBe("m101 to m550");
    scrollTo(list, 1500);
    expect(shown(list)).toBe("m351 to m550");
  });

  it("the New line is where the new ones begin, once it is reached by scrolling up", async () => {
    // Read up to m49, which is 450 from the end.
    const store = fakeStore({ rooms: [family(many(500), {}, 0.495)] });
    renderChat(ROOM, store);
    const list = await room();
    expect(shown(list)).toBe("m300 to m499");
    scrollTo(list, 900);
    scrollTo(list, 0);
    expect(shown(list)).toBe("m100 to m499");
    scrollTo(list, 900);
    scrollTo(list, 0);
    expect(shown(list)).toBe("m0 to m49 New m50 to m499");
  });

  it("a long thread shows its newest 200 too, and the rest back to its first message from the top", async () => {
    const first = says(-1, PARENT_A, "m9000");
    const store = fakeStore({ rooms: [family([first, ...many(250, 0, { parentId: first.id })], {}, 100)] });
    renderChat(`${ROOM}?thread=${first.id}`, store);
    const list = await screen.findByRole("region", { name: "Messages in this thread" });
    expect(shown(list)).toBe("m50 to m249");
    scrollTo(list, 900);
    scrollTo(list, 0);
    expect(shown(list)).toBe("m9000 to m249");
    expect(within(list).queryByRole("button", { name: "Load older messages" })).toBeNull();
    expect(store.loadOlder).not.toHaveBeenCalled();
  });

  it("is never blank when all that was shown goes, as old threads' rows do once their first messages load", async () => {
    const starts = Array.from({ length: 250 }, (_, i) => says(-500 + i / 100, PARENT_B, `m${i}`));
    const replies = starts.map((first, i) => says(i / 100, PARENT_B, "yes", { parentId: first.id }));
    const store = fakeStore({ rooms: [family([...starts, ...replies], { atStart: false }, 100)] });
    renderChat(ROOM, store);
    const list = await room();
    expect(within(list).getAllByRole("link", { name: /replied to/ })).toHaveLength(200);
    scrollTo(list, 900);
    const messages = [...starts, ...replies];
    const load = () => store.set({ rooms: [family(messages, { from: at(-600).toISOString(), atStart: false }, 100)] });
    load();
    expect(shown(list)).toBe("m50 to m249");
    // Nor when one more comes, which is all there is from the first row on.
    messages.push(says(90, PARENT_B, "m250"));
    load();
    expect(shown(list)).toBe("m50 to m250");
    fireEvent.click(screen.getByRole("button", { name: "Load older messages" }));
    expect(shown(list)).toBe("m0 to m250");
  });

  it("renders each message once more when the day changes", async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 12, 23, 59, 30), shouldAdvanceTime: true });
    renderChat(ROOM, fakeStore({ rooms: [family(many(3), {}, 100)] }));
    await room();
    rendered.length = 0;
    await act(() => vi.advanceTimersByTimeAsync(5 * 60_000));
    expect(rendered).toHaveLength(3);
  });

  it("a moved marker, or one more message, doesn't render the others again", async () => {
    const messages = [...many(20), says(1, PARENT_A, "mine")];
    const members = (readTo: number) => [
      member(PARENT_A, "Parent A", { lastReadAt: at(readTo).toISOString() }),
      member(PARENT_B, "Parent B", { lastReadAt: at(readTo).toISOString() }),
      maple(),
    ];
    // Each fold makes new messages, though they say the same.
    const now = (readTo: number, more: ChatMessage[] = []) => ({
      rooms: [family(structuredClone([...messages, ...more]), { members: members(readTo) })],
    });
    const store = fakeStore(now(0));
    renderChat(ROOM, store);
    const list = await room();
    expect(within(list).queryByText(/Seen by/)).toBeNull();

    rendered.length = 0;
    store.set(now(2));
    expect(within(list).getByText("Seen by Parent B")).toBeTruthy();
    expect(rendered).toEqual([]);

    const last = says(3, PARENT_B, "more");
    store.set(now(2, [last]));
    expect(within(list).getByText("more")).toBeTruthy();
    // The one that was the latest until now isn't any more.
    expect(new Set(rendered)).toEqual(new Set([messages.at(-1)!.sentAt, last.sentAt]));

    rendered.length = 0;
    const [first, ...rest] = messages;
    messages.splice(0, messages.length, { ...first!, reactions: [{ emoji: "👍", principalIds: [PARENT_B] }] }, ...rest);
    store.set(now(2, [last]));
    expect(within(list).getByRole("button", { name: "👍, 1 person" })).toBeTruthy();
    expect(new Set(rendered)).toEqual(new Set([first!.sentAt]));
  });
});

describe("a message's menus", () => {
  const menus = () => document.querySelectorAll("[role=menu]");

  it.each(["Add a reaction", "More"])("%s is there only while it is open, and gives the focus back", async (name) => {
    const messages = [says(1, PARENT_A, "mine"), says(2, PARENT_B, "theirs")];
    renderChat(ROOM, fakeStore({ rooms: [family(messages, {}, 5)] }));
    const button = within(await room()).getAllByRole("button", { name })[0]!;
    expect(menus()).toHaveLength(0);
    expect(button.getAttribute("aria-haspopup")).toBe("menu");
    expect(button.getAttribute("aria-expanded")).toBe("false");

    button.focus();
    fireEvent.click(button);
    const menu = await screen.findByRole("menu", { name });
    expect(menus()).toHaveLength(1);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(button.getAttribute("aria-controls")).toBe(menu.id);
    await waitFor(() => expect(document.activeElement).toBe(menu));
    fireEvent.keyDown(menu, { key: "Escape" });
    await waitFor(() => expect(menus()).toHaveLength(0));
    expect(document.activeElement).toBe(button);

    // A second press closes it too.
    fireEvent.click(button);
    await screen.findByRole("menu");
    fireEvent.click(button);
    await waitFor(() => expect(menus()).toHaveLength(0));
    expect(document.activeElement).toBe(button);
  });

  it.each([
    ["Enter", "👍"],
    ["ArrowDown", "👍"],
    ["ArrowUp", "😢"],
  ])("with %s it opens on an item, and Enter picks it", async (key, emoji) => {
    const message = says(1, PARENT_B, "hi");
    const store = fakeStore({ rooms: [family([message], {}, 5)] });
    renderChat(ROOM, store);
    const button = within(await room()).getByRole("button", { name: "Add a reaction" });
    button.focus();
    // A browser clicks for Enter itself, and says that no pointer did.
    if (fireEvent.keyDown(button, { key }) && key === "Enter") fireEvent.click(button, { detail: 0 });
    const menu = await screen.findByRole("menu");
    const item = screen.getByRole("menuitem", { name: emoji });
    await waitFor(() => expect(menu.getAttribute("aria-activedescendant")).toBe(item.id));
    fireEvent.keyDown(menu, { key: "Enter" });
    await waitFor(() => expect(store.react).toHaveBeenCalledWith(FAMILY, message.id, emoji, true));
    await waitFor(() => expect(menus()).toHaveLength(0));
    expect(document.activeElement).toBe(button);
  });
});
