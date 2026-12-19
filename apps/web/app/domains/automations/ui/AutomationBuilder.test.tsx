// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toaster } from "~/lib/toaster";
import { FAMILY, ok, PARENTS, refuse, renderApp, type TestReply, type TestRequest } from "./testApp";

const ID = "0190a000-0000-7000-8000-0000000000b1";

function setup(reply: (request: TestRequest) => TestReply | Promise<TestReply> | undefined = () => undefined, chat: Parameters<typeof renderApp>[3] = {}) {
  let saved: unknown;
  return renderApp("/automations/new", (request) => {
    const own = reply(request);
    if (own) return own;
    if (request.method === "POST") {
      saved = { ...(request.body as object), id: ID, enabled: true, version: 1 };
      return ok({ automation: saved, switchOnError: null }, 201);
    }
    return ok(request.path.endsWith("/runs") ? [] : saved);
  }, undefined, chat);
}

/** The canvas hides its cards until it has measured them, which jsdom can't do, so find them by their text. */
const canvas = async () => within((await screen.findByTestId("rf__wrapper")) as HTMLElement);
const clickCard = async (text: string) => fireEvent.click(await (await canvas()).findByText(text));
const click = async (name: string | RegExp) => fireEvent.click(await screen.findByRole("button", { name, hidden: true }));
const type = async (label: RegExp, value: string) => fireEvent.change(await screen.findByLabelText(label), { target: { value } });
const saveButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "Save", hidden: true });

async function pickSchedule() {
  await clickCard("Choose a trigger");
  await click(/^On a schedule/);
  expect(await screen.findByRole("heading", { name: "On a schedule", hidden: true })).toBeTruthy();
  await type(/^Time$/, "08:00");
  await type(/^Time zone/, "America/Chicago");
  await click("Done");
}
async function addForecast(place: string) {
  await clickCard("Add action");
  await click(/^Get the forecast/);
  if (place) await type(/^Place/, place);
  await click("Done");
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  // jsdom has none, and a menu asks for it a moment after it opens.
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the builder", () => {
  it("builds the morning weather automation and opens it once saved", async () => {
    const { requests, location } = setup();
    await pickSchedule();
    expect(await (await canvas()).findByText("Every day at 8:00 AM, America/Chicago")).toBeTruthy();
    await addForecast("Chicago, IL");
    await type(/^Name/, "Morning weather");
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    fireEvent.click(saveButton());
    fireEvent.click(saveButton());

    await waitFor(() => expect(location()).toBe(`/automations/${ID}`));
    expect(requests.filter((r) => r.method === "POST")).toEqual([
      {
        method: "POST",
        path: "/v1/automations",
        body: {
          name: "Morning weather",
          config: {
            trigger: { eventType: "Core.Schedule.Fired", time: "08:00", days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], timeZone: "America/Chicago" },
            actions: [{ order: 0, name: "forecast", action: { type: "getForecast", place: "Chicago, IL", units: "fahrenheit" } }],
          },
        },
      },
    ]);
  });

  it("starts a schedule in the browser's time zone", async () => {
    setup();
    await clickCard("Choose a trigger");
    await click(/^On a schedule/);
    const zone = await screen.findByLabelText<HTMLSelectElement>(/^Time zone/);
    expect(zone.value).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
  });

  it("can't be saved, and says why on the card, while a setting is missing", async () => {
    setup();
    await pickSchedule();
    await addForecast("");
    await type(/^Name/, "Morning weather");
    expect(await (await canvas()).findByText("Place: Enter a place")).toBeTruthy();
    expect(saveButton().disabled).toBe(true);

    await clickCard("Get the forecast");
    await type(/^Place/, "Chicago, IL");
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    expect((await canvas()).queryByText("Place: Enter a place")).toBeNull();
  });

  it("shows no value on the card for a number that was cleared", async () => {
    setup();
    await clickCard("Add action");
    await click(/^Wait(?! until)/);
    await type(/^How long/, "5");
    expect(await (await canvas()).findByText("5 minutes")).toBeTruthy();
    await type(/^How long/, "");
    expect(await (await canvas()).findByText("How long: Enter a value")).toBeTruthy();
    expect((await canvas()).queryByText("undefined")).toBeNull();
  });

  it("takes a wait as a number and a unit, and saves it in milliseconds", async () => {
    const { requests } = setup();
    await pickSchedule();
    await clickCard("Add action");
    await click(/^Wait(?! until)/);
    // Each control has its own id, so the label points at the number only.
    const [box, unit] = [await screen.findByLabelText(/^How long/), await screen.findByLabelText(/^Unit/)];
    expect(box.tagName).toBe("INPUT");
    expect(document.querySelectorAll(`[id="${box.id}"]`)).toHaveLength(1);
    expect(unit.id).not.toBe(box.id);
    await type(/^Unit/, "hours");
    await type(/^How long/, "2");
    expect(await (await canvas()).findByText("2 hours")).toBeTruthy();
    await type(/^Unit/, "seconds");
    expect(await (await canvas()).findByText("2 seconds")).toBeTruthy();
    await click("Done");
    await type(/^Name/, "Pause");
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    fireEvent.click(saveButton());
    await waitFor(() => expect(requests.some((r) => r.method === "POST")).toBe(true));
    expect(requests.find((r) => r.method === "POST")?.body).toMatchObject({ config: { actions: [{ order: 0, action: { type: "wait", durationMs: 2000 } }] } });
  });

  it("waits until a time on chosen days", async () => {
    const { requests } = setup();
    await pickSchedule();
    await clickCard("Add action");
    await click(/^Wait until/);
    await type(/^Time$/, "17:00");
    await type(/^Time zone/, "America/Chicago");
    for (const day of ["Mon", "Wed", "Fri", "Sat", "Sun"]) fireEvent.click(await screen.findByLabelText(day));
    expect(await (await canvas()).findByText("Tue, Thu at 5:00 PM, America/Chicago")).toBeTruthy();
    await click("Done");
    await type(/^Name/, "Later");
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    fireEvent.click(saveButton());
    await waitFor(() => expect(requests.some((r) => r.method === "POST")).toBe(true));
    expect(requests.find((r) => r.method === "POST")?.body).toMatchObject({
      config: { actions: [{ order: 0, action: { type: "waitUntil", time: "17:00", days: ["tue", "thu"], timeZone: "America/Chicago" } }] },
    });
  });

  it("chooses days", async () => {
    setup();
    await pickSchedule();
    await clickCard("On a schedule");
    for (const day of ["Sat", "Sun"]) fireEvent.click(await screen.findByLabelText(day));
    expect(await (await canvas()).findByText("Weekdays at 8:00 AM, America/Chicago")).toBeTruthy();
  });

  it("removes an action and keeps the rest in order", async () => {
    const { requests } = setup();
    await pickSchedule();
    await addForecast("Boston, MA");
    await addForecast("Chicago, IL");
    await clickCard("Boston, MA, fahrenheit");
    await click("Remove action");
    await type(/^Name/, "x");
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    fireEvent.click(saveButton());
    await waitFor(() => expect(requests.some((r) => r.method === "POST")).toBe(true));
    const { config } = requests.find((r) => r.method === "POST")!.body as { config: { actions: unknown } };
    expect(config.actions).toEqual([{ order: 0, name: "forecast2", action: { type: "getForecast", place: "Chicago, IL", units: "fahrenheit" } }]);
  });

  it("opens the automation, and warns, when it was saved but not switched on", async () => {
    const message = "Saved, but it couldn't be switched on. Try again in a moment.";
    let saved: object = {};
    const { location } = setup(({ method, path, body }) => {
      if (method === "POST") {
        saved = { ...(body as object), id: ID, enabled: false, version: 1 };
        return ok({ automation: saved, switchOnError: message }, 201);
      }
      return path.endsWith("/runs") ? ok([]) : ok(saved);
    });
    await pickSchedule();
    await addForecast("Chicago, IL");
    await type(/^Name/, "Morning weather");
    fireEvent.click(saveButton());
    await waitFor(() => expect(location()).toBe(`/automations/${ID}`));
    expect(await screen.findByText(message)).toBeTruthy();
  });

  it("keeps the draft when saving is refused", async () => {
    const { location } = setup(({ method }) => (method === "POST" ? refuse(500, "INTERNAL_ERROR", "Something went wrong.") : undefined));
    await pickSchedule();
    await addForecast("Chicago, IL");
    await type(/^Name/, "Morning weather");
    fireEvent.click(saveButton());
    expect(await screen.findByText("Something went wrong.")).toBeTruthy();
    expect(location()).toBe("/automations/new");
    expect(screen.getByLabelText<HTMLInputElement>(/^Name/).value).toBe("Morning weather");
    expect((await canvas()).getByText("Chicago, IL, fahrenheit")).toBeTruthy();
  });

  async function fillIn() {
    await pickSchedule();
    await addForecast("Chicago, IL");
    await type(/^Name/, "Morning weather");
    await waitFor(() => expect(saveButton().disabled).toBe(false));
  }

  it("shows that it is saving", async () => {
    let answer = (_reply: TestReply) => {};
    const { requests } = setup(({ method }) =>
      method === "POST" ? new Promise<TestReply>((resolve) => (answer = resolve)) : undefined,
    );
    await fillIn();
    const button = saveButton();
    expect(button.querySelector(".chakra-spinner")).toBeNull();
    fireEvent.click(button);
    await waitFor(() => expect(button.querySelector(".chakra-spinner")).toBeTruthy());
    expect(button.disabled).toBe(true);

    await waitFor(() => expect(requests.some((r) => r.method === "POST")).toBe(true));
    answer(refuse(400, "BAD_REQUEST", "No."));
    await waitFor(() => expect(button.querySelector(".chakra-spinner")).toBeNull());
  });

  it.each([
    ["the server broke", () => refuse(500, "INTERNAL_ERROR", "Something went wrong.")],
    ["no answer came back", () => Promise.reject(new TypeError("Failed to fetch"))],
  ])("warns that it may have been saved when %s, and asks before saving again", async (_why, fail) => {
    const toast = vi.spyOn(toaster, "create");
    setup(({ method }) => (method === "POST" ? fail() : undefined));
    await fillIn();
    fireEvent.click(saveButton());
    expect(await screen.findByText(/It may have been saved/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save again", hidden: true })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save", hidden: true })).toBeNull();
    // The toast says "Couldn't save", which may not be true.
    expect(toast).not.toHaveBeenCalled();
    toast.mockRestore();
  });

  it("keeps warning when a second try is refused, because the first may still have been saved", async () => {
    const answers = [refuse(500, "INTERNAL_ERROR", "Something went wrong."), refuse(403, "FORBIDDEN", "You can't do that.")];
    setup(({ method }) => (method === "POST" ? answers.shift() : undefined));
    await fillIn();
    fireEvent.click(saveButton());
    await click("Save again");
    expect(await screen.findByText("You can't do that.")).toBeTruthy();
    expect(screen.getByText(/It may have been saved/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open the list", hidden: true }).getAttribute("target")).toBe("_blank");
  });

  it("just says no when the save was refused", async () => {
    setup(({ method }) => (method === "POST" ? refuse(403, "FORBIDDEN", "You can't do that.") : undefined));
    await fillIn();
    fireEvent.click(saveButton());
    expect(await screen.findByText("You can't do that.")).toBeTruthy();
    expect(screen.queryByText(/It may have been saved/)).toBeNull();
    expect(saveButton().disabled).toBe(false);
  });
});

const box = (label: string | RegExp) => screen.findByLabelText<HTMLTextAreaElement | HTMLInputElement>(label);
/** A menu that has closed stays in the page for a moment. */
const openMenu = () =>
  waitFor(() => {
    const menu = screen.queryAllByRole("menu", { hidden: true }).find((each) => each.dataset["state"] === "open");
    if (!menu) throw new Error("No menu is open");
    return menu;
  });
/** Opens a field's menu, chooses from it, and waits for the focus to be back in the field. */
async function insert(into: string, from: string, choice: string, field: HTMLElement) {
  const button = await screen.findByRole("button", { name: `Insert a result into ${into}`, hidden: true });
  // As a browser does on a click, so the field has to get the focus back.
  act(() => button.focus());
  fireEvent.click(button);
  fireEvent.click(within(within(await openMenu()).getByRole("group", { name: from, hidden: true })).getByRole("menuitem", { name: choice, hidden: true }));
  await waitFor(() => expect(document.activeElement).toBe(field));
}
const write = (field: HTMLTextAreaElement | HTMLInputElement, more: string) => {
  const { selectionStart: at, value } = field;
  fireEvent.change(field, { target: { value: value.slice(0, at!) + more + value.slice(at!) } });
};
const block = (name: string) => screen.findByRole("group", { name, hidden: true });
const blocks = () => screen.queryAllByRole("group", { name: /^Block \d/, hidden: true }).map((each) => each.getAttribute("aria-label"));

async function addPost() {
  await clickCard("Add action");
  await click(/^Post a message/);
  await type(/^Room/, FAMILY);
}

describe("a post", () => {
  it("builds the morning brief with results from earlier steps", async () => {
    const { requests } = setup();
    await pickSchedule();
    await addForecast("Chicago, IL");
    await clickCard("Add action");
    await click(/^Get the day's appointments/);
    await click("Done");
    await addPost();

    const message = await box(/^Message/);
    await type(/^Message/, "Today: ");
    await insert("Message", "Get the forecast", "Summary", message);
    expect(message.value).toBe("Today: {{forecast.summary}}");
    expect(message.selectionStart).toBe(message.value.length);

    await click("Add heading");
    await type(/^Heading$/, "Good morning");
    await click("Add text");
    const text = within(await block("Block 2 of 2: Text")).getByRole<HTMLTextAreaElement>("textbox", { hidden: true });
    await insert("Text, block 2", "Get the forecast", "Summary", text);

    await click("Add list");
    const items = within(await block("Block 3 of 3: List")).getByRole<HTMLTextAreaElement>("textbox", { hidden: true });
    await insert("Items, block 3", "Get the day's appointments", "Appointments: repeat for each…", items);
    expect(items.selectionStart).toBe("{{#each appointments.items}}".length);
    await insert("Items, block 3", "Each item", "Time", items);
    write(items, " ");
    items.setSelectionRange(items.value.indexOf("\n"), items.value.indexOf("\n"));
    await insert("Items, block 3", "Each item", "Title", items);
    await click("Done");

    await type(/^Name/, "Morning brief");
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    fireEvent.click(saveButton());
    await waitFor(() => expect(requests.some((r) => r.method === "POST")).toBe(true));
    expect(requests.find((r) => r.method === "POST")?.body).toEqual({
      name: "Morning brief",
      config: {
        trigger: { eventType: "Core.Schedule.Fired", time: "08:00", days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], timeZone: "America/Chicago" },
        actions: [
          { order: 0, name: "forecast", action: { type: "getForecast", place: "Chicago, IL", units: "fahrenheit" } },
          { order: 1, name: "appointments", action: { type: "getAppointments", day: "today" } },
          {
            order: 2,
            name: "message",
            action: {
              type: "postMessage",
              room: FAMILY,
              text: "Today: {{forecast.summary}}",
              card: {
                v: 1,
                blocks: [
                  { type: "heading", text: "Good morning" },
                  { type: "text", text: "{{forecast.summary}}" },
                  { type: "list", items: "{{#each appointments.items}}{{this.time}} {{this.title}}\n{{/each}}" },
                ],
              },
            },
          },
        ],
      },
    });
  });

  it("says on the step, and beside the setting, which placeholder is misspelled", async () => {
    setup();
    await pickSchedule();
    await addForecast("Chicago, IL");
    await addPost();
    await type(/^Message/, "{{forecast.sumary}}");
    expect(screen.queryByText("{{forecast.sumary}} isn't a result of an earlier step")).toBeNull();
    fireEvent.blur(await box(/^Message/));
    const message = "{{forecast.sumary}} isn't a result of an earlier step";
    expect(await screen.findByText(message)).toBeTruthy();
    expect(await (await canvas()).findByText(`Message: ${message}`)).toBeTruthy();
    await type(/^Name/, "x");
    expect(saveButton().disabled).toBe(true);

    // Opened again, it says so straight away.
    await click("Done");
    await waitFor(() => expect(screen.queryByText(message)).toBeNull());
    await clickCard("Post a message");
    expect(await screen.findByText(message)).toBeTruthy();
  });

  it("says which block of the card is wrong", async () => {
    setup();
    await pickSchedule();
    await addPost();
    await type(/^Message/, "Hi");
    await click("Add text");
    const text = await box(/^Text$/);
    fireEvent.change(text, { target: { value: "{{weather.high}}" } });
    fireEvent.blur(text);
    expect(await (await canvas()).findByText("Card, block 1 (Text): {{weather.high}} isn't a result of an earlier step")).toBeTruthy();
    expect(within(await block("Block 1 of 1: Text")).getByText("{{weather.high}} isn't a result of an earlier step")).toBeTruthy();
  });

  it("offers only results from before the step", async () => {
    setup();
    await pickSchedule();
    await addForecast("Chicago, IL");
    await addForecast("Boston, MA");
    await clickCard("Boston, MA, fahrenheit");
    await click("Insert a result into Place");
    const groups = within(await openMenu()).getAllByRole("group", { hidden: true });
    expect(groups.map((group) => document.getElementById(group.getAttribute("aria-labelledby")!)?.textContent)).toEqual(["On a schedule", "Get the forecast"]);
  });

  it("chooses a room by name, marks a private one, and shows its name on the card", async () => {
    setup();
    await clickCard("Add action");
    await click(/^Post a message/);
    const room = await screen.findByLabelText<HTMLSelectElement>(/^Room/);
    expect([...room.options].map((option) => option.text)).toEqual(["Choose", "Family", "Parents (private)"]);
    expect(await (await canvas()).findByText("Room: Choose a room")).toBeTruthy();
    await type(/^Room/, PARENTS);
    await type(/^Message/, "Hi");
    expect(await (await canvas()).findByText("Parents, Hi")).toBeTruthy();
  });

  it.each([
    [{ rooms: [], caughtUp: false }, "Loading rooms…"],
    [{ rooms: [] }, "There are no chat rooms you can read yet."],
    [{ rooms: [], caughtUp: false, status: "failed" }, "The chat rooms couldn't be loaded."],
    [{ rooms: [], caughtUp: false, offline: true }, "The chat rooms couldn't be loaded."],
  ] as const)("says so when there are no rooms to choose from: %j", async ({ rooms, ...chat }, words) => {
    setup(undefined, { ...chat, rooms: [...rooms] });
    await clickCard("Add action");
    await click(/^Post a message/);
    expect(await screen.findByText(words)).toBeTruthy();
    expect(screen.getByLabelText<HTMLSelectElement>(/^Room/).disabled).toBe(true);
    if (words !== "Loading rooms…") expect(screen.queryByText("Loading rooms…")).toBeNull();
  });

  it("still offers the rooms it knows when chat is offline", async () => {
    setup(undefined, { caughtUp: false, offline: true });
    await clickCard("Add action");
    await click(/^Post a message/);
    await type(/^Room/, FAMILY);
    expect(screen.queryByText("The chat rooms couldn't be loaded.")).toBeNull();
  });
});

describe("the card editor", () => {
  async function openCard(...types: string[]) {
    const app = setup();
    await pickSchedule();
    await addPost();
    await type(/^Message/, "Hi");
    for (const each of types) await click(`Add ${each}`);
    return app;
  }
  const focused = () => document.activeElement;

  it("adds a block and puts the focus in it", async () => {
    await openCard("heading");
    await waitFor(async () => expect(focused()).toBe(await box(/^Heading$/)));
    await click("Add divider");
    await waitFor(async () => expect(focused()).toBe(await block("Block 2 of 2: Divider")));
  });

  it("moves a block with its text, and keeps the focus on what moved it", async () => {
    await openCard("heading", "divider", "text");
    await type(/^Heading$/, "Good morning");
    await click("Move block 1 down");
    expect(blocks()).toEqual(["Block 1 of 3: Divider", "Block 2 of 3: Heading", "Block 3 of 3: Text"]);
    expect((await box(/^Heading$/)).value).toBe("Good morning");
    await waitFor(() => expect(focused()).toBe(screen.getByRole("button", { name: "Move block 2 down", hidden: true })));
    await click("Move block 2 down");
    // It can't go further down, so the other way is next.
    await waitFor(() => expect(focused()).toBe(screen.getByRole("button", { name: "Move block 3 up", hidden: true })));
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Move block 3 down", hidden: true }).disabled).toBe(true);
  });

  it("removes blocks, moving the focus to the next one, and sends no card without any", async () => {
    const { requests } = await openCard("heading", "divider");
    await click("Remove block 1");
    expect(blocks()).toEqual(["Block 1 of 1: Divider"]);
    await waitFor(async () => expect(focused()).toBe(await block("Block 1 of 1: Divider")));
    await click("Remove block 1");
    await waitFor(() => expect(focused()).toBe(screen.getByRole("button", { name: "Add heading", hidden: true })));
    expect(await (await canvas()).findByText("Family, Hi")).toBeTruthy();
    await click("Done");
    await type(/^Name/, "x");
    fireEvent.click(saveButton());
    await waitFor(() => expect(requests.some((r) => r.method === "POST")).toBe(true));
    const { config } = requests.find((r) => r.method === "POST")!.body as { config: { actions: { action: object }[] } };
    expect(config.actions[0]!.action).toEqual({ type: "postMessage", room: FAMILY, text: "Hi" });
  });

  it("adds and removes facts, and flags one that would be left out", async () => {
    await openCard("facts");
    await type(/^Value$/, "9:00 AM");
    expect(await screen.findByText("Add a label, or this fact is left out of the message.")).toBeTruthy();
    await type(/^Label$/, "Dentist");
    expect(screen.queryByText("Add a label, or this fact is left out of the message.")).toBeNull();
    await click("Add a fact");
    const second = within(await screen.findByRole("group", { name: "Fact 2", hidden: true }));
    await waitFor(() => expect(focused()).toBe(second.getByLabelText("Label")));
    await click("Remove fact 1");
    await waitFor(async () => expect(focused()).toBe(await box(/^Label$/)));
    expect((await box(/^Label$/)).value).toBe("");
  });
});

describe("a step's name", () => {
  it.each([
    ["Get the forecast", undefined, /^Place/],
    ["Post a message", undefined, /^Room/],
    // The room can't have the focus while there are none to choose from.
    ["Post a message", { rooms: [] }, /^Message/],
  ])("is not what a new step starts in, so typing straight away doesn't change it: %s, %j", async (action, chat, first) => {
    // jsdom lays nothing out, and the drawer gives the focus only to what takes up room.
    const rects: DOMRectList = Object.assign([document.body.getBoundingClientRect()], { item: () => null });
    vi.spyOn(Element.prototype, "getClientRects").mockReturnValue(rects);
    setup(undefined, chat);
    await clickCard("Add action");
    await click(new RegExp(`^${action}`));
    await waitFor(async () => expect(document.activeElement).toBe(await box(first)));
  });

  it("renames the step in later steps once it is a name it can have", async () => {
    setup();
    await pickSchedule();
    await addForecast("Chicago, IL");
    await addPost();
    await type(/^Message/, "{{forecast.summary}} {{forecasts.x}}");
    await click("Done");

    await clickCard("Get the forecast");
    expect((await box(/^Step name/)).value).toBe("forecast");
    for (const [name, problem] of [["message", 'Another step is called "message"'], ["My step", "Start with a lowercase letter, then use only letters and numbers"]] as const) {
      await type(/^Step name/, name);
      expect((await screen.findAllByText(new RegExp(problem))).length).toBeGreaterThan(0);
      fireEvent.blur(await box(/^Step name/));
      expect((await canvas()).getByText("Then · forecast")).toBeTruthy();
    }
    // Going through another name on the way changes nothing until the person is done.
    await type(/^Step name/, "forecasts");
    await type(/^Step name/, "weather");
    await click("Done");
    await clickCard("Post a message");
    expect((await box(/^Message/)).value).toBe("{{weather.summary}} {{forecasts.x}}");
  });
});
