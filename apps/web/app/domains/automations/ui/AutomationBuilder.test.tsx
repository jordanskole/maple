// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toaster } from "~/lib/toaster";
import { ok, refuse, renderApp, type TestReply, type TestRequest } from "./testApp";

const ID = "0190a000-0000-7000-8000-0000000000b1";

function setup(reply: (request: TestRequest) => TestReply | Promise<TestReply> | undefined = () => undefined) {
  let saved: unknown;
  return renderApp("/automations/new", (request) => {
    const own = reply(request);
    if (own) return own;
    if (request.method === "POST") {
      saved = { ...(request.body as object), id: ID, enabled: true, version: 1 };
      return ok({ automation: saved, switchOnError: null }, 201);
    }
    return ok(request.path.endsWith("/runs") ? [] : saved);
  });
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

beforeEach(() => void vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }));
afterEach(() => {
  cleanup();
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
    await click(/^Wait/);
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
    await click(/^Wait/);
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
