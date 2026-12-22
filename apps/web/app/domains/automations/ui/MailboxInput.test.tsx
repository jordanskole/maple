// @vitest-environment jsdom
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { registries } from "@maple/library";
import { settingsFields, type SettingValue } from "@maple/automations";
import type { Mailbox } from "@maple/schema";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({ reply: (): object | Error => ({ gmailAvailable: true, mailboxes: [] }) }));
vi.mock("~/lib/api", () => ({
  getApiClient: () => ({
    request: async (_method: string, path: string, { schema }: { schema: { parse(data: object): object } }) => {
      if (path !== "/v1/mailboxes") throw new Error(`Unexpected ${path}`);
      const reply = server.reply();
      if (reply instanceof Error) throw reply;
      return schema.parse(reply);
    },
  }),
}));

const { default: SettingInput } = await import("./SettingInput");

const SCHOOL = "0190a000-0000-7000-8000-0000000000a1";
const STALE = "0190a000-0000-7000-8000-0000000000a2";
const GONE = "0190a000-0000-7000-8000-0000000000a3";
const box = (id: string, address: string, status: Mailbox["status"] = "connected"): Mailbox => ({
  id,
  provider: "gmail",
  address,
  connectedAt: "2026-12-18T12:00:00.000Z",
  status,
});
const MAILBOXES = [box(SCHOOL, "school@example.com"), box(STALE, "stale@example.com", "needsReconnect"), box(GONE, "gone@example.com", "disconnected")];

const [mailboxField, queryField] = settingsFields(registries.actions.get("getNewEmail")!.params);

function renderField(field: typeof mailboxField, value: SettingValue | undefined) {
  const onChange = vi.fn<(value: SettingValue | undefined) => void>();
  render(
    <ChakraProvider value={defaultSystem}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <SettingInput field={field!} value={value} results={[]} onChange={onChange} />
      </QueryClientProvider>
    </ChakraProvider>,
  );
  return onChange;
}
const options = async () => {
  const select = await screen.findByLabelText<HTMLSelectElement>(/^Mailbox/);
  return [...select.options].map((option) => option.text);
};

afterEach(() => {
  cleanup();
  server.reply = () => ({ gmailAvailable: true, mailboxes: [] });
});

describe("the Mailbox setting", () => {
  it("lists your own mailboxes that aren't disconnected, by address, and chooses one by id", async () => {
    server.reply = () => ({ gmailAvailable: true, mailboxes: MAILBOXES });
    const onChange = renderField(mailboxField, undefined);
    expect(await screen.findByRole("option", { name: "school@example.com", hidden: true })).toBeTruthy();
    expect(await options()).toEqual(["Choose", "school@example.com", "stale@example.com (needs reconnecting)"]);
    fireEvent.change(screen.getByLabelText(/^Mailbox/), { target: { value: SCHOOL } });
    expect(onChange).toHaveBeenCalledWith(SCHOOL);
  });

  it("says when the chosen one is your own disconnected mailbox", async () => {
    server.reply = () => ({ gmailAvailable: true, mailboxes: MAILBOXES });
    renderField(mailboxField, GONE);
    expect(await screen.findByRole("option", { name: "gone@example.com (disconnected)", hidden: true })).toBeTruthy();
    expect(await options()).toEqual(["gone@example.com (disconnected)", "school@example.com", "stale@example.com (needs reconnecting)"]);
  });

  it("marks the chosen one when it needs reconnecting", async () => {
    server.reply = () => ({ gmailAvailable: true, mailboxes: MAILBOXES });
    renderField(mailboxField, STALE);
    const select = await screen.findByLabelText<HTMLSelectElement>(/^Mailbox/);
    expect(await screen.findByRole("option", { name: "stale@example.com (needs reconnecting)", hidden: true })).toBeTruthy();
    expect(select.selectedOptions[0]?.text).toBe("stale@example.com (needs reconnecting)");
  });

  it("names no address for a mailbox that isn't yours", async () => {
    server.reply = () => ({ gmailAvailable: true, mailboxes: MAILBOXES });
    renderField(mailboxField, "0190a000-0000-7000-8000-0000000000ff");
    expect(await screen.findByRole("option", { name: "Someone else's mailbox", hidden: true })).toBeTruthy();
  });

  it.each([
    [[], "Connect a mailbox in Connections first."],
    [[box(GONE, "gone@example.com", "disconnected")], "Connect a mailbox in Connections first."],
  ])("asks you to connect one first when you have none: %j", async (mailboxes, words) => {
    server.reply = () => ({ gmailAvailable: true, mailboxes });
    renderField(mailboxField, undefined);
    expect(await screen.findByText(words)).toBeTruthy();
    expect(screen.getByLabelText<HTMLSelectElement>(/^Mailbox/).disabled).toBe(true);
  });

  it("says so when the mailboxes can't be loaded", async () => {
    server.reply = () => new Error("offline");
    renderField(mailboxField, undefined);
    expect(await screen.findByText("Your mailboxes couldn't be loaded.")).toBeTruthy();
    expect(screen.queryByText("Connect a mailbox in Connections first.")).toBeNull();
  });
});

describe("an optional search", () => {
  it("is left out, not saved empty, once it is cleared", () => {
    expect(queryField).toMatchObject({ name: "query", required: false });
    const onChange = renderField(queryField, "label:school");
    fireEvent.change(screen.getByLabelText(/^Search \(optional\)/), { target: { value: "" } });
    expect(onChange).toHaveBeenLastCalledWith(undefined);
  });
});
