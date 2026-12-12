// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ok, refuse, renderApp, type TestReply, type TestRequest } from "./testApp";

const ID = "0190a000-0000-7000-8000-0000000000b1";

function setup(reply: (request: TestRequest) => TestReply | undefined = () => undefined) {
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
  await click(/^Core.Schedule.Fired/);
  await type(/^Time$/, "08:00");
  await type(/^Time zone/, "America/Chicago");
  await click("Done");
}
async function addForecast(place: string) {
  await clickCard("Add action");
  await click(/^getForecast/);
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
            actions: [{ order: 0, action: { type: "getForecast", place: "Chicago, IL", units: "fahrenheit" } }],
          },
        },
      },
    ]);
  });

  it("starts a schedule in the browser's time zone", async () => {
    setup();
    await clickCard("Choose a trigger");
    await click(/^Core.Schedule.Fired/);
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

    await clickCard("getForecast");
    await type(/^Place/, "Chicago, IL");
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    expect((await canvas()).queryByText("Place: Enter a place")).toBeNull();
  });

  it("shows no value on the card for a number that was cleared", async () => {
    setup();
    await clickCard("Add action");
    await click(/^wait/);
    await type(/^Milliseconds/, "5");
    expect(await (await canvas()).findByText("5")).toBeTruthy();
    await type(/^Milliseconds/, "");
    expect(await (await canvas()).findByText("Milliseconds: Enter a value")).toBeTruthy();
    expect((await canvas()).queryByText("undefined")).toBeNull();
  });

  it("chooses days", async () => {
    setup();
    await pickSchedule();
    await clickCard("Core.Schedule.Fired");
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
    expect(config.actions).toEqual([{ order: 0, action: { type: "getForecast", place: "Chicago, IL", units: "fahrenheit" } }]);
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
});
