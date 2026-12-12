import { expect, it, vi } from "vitest";
import { connect, getApiClient } from "./api";

it("gives out the API client only while a session is open", () => {
  vi.stubGlobal("window", { localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } });
  expect(getApiClient).toThrow(/signed-in session/);
  const { openApi, closeApi } = connect();
  const client = openApi({ memberId: "m", onUnauthenticated: () => {}, onSessionChanged: () => {} });
  expect(getApiClient()).toBe(client);
  closeApi();
  expect(getApiClient).toThrow(/signed-in session/);
  vi.unstubAllGlobals();
});
