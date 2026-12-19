// @vitest-environment jsdom
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import CopyableValue, { type CopyResult } from "./CopyableValue";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Host() {
  const [result, setResult] = useState<CopyResult | null>(null);
  return <CopyableValue label="Password" value="Zq9-correct" result={result} onResult={setResult} />;
}

function setup() {
  render(
    <ChakraProvider value={defaultSystem}>
      <Host />
    </ChakraProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Copy password" }));
}

it("copies the value and says so", async () => {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  setup();
  expect(await screen.findByText("Password copied.")).toBeTruthy();
  expect(writeText).toHaveBeenCalledWith("Zq9-correct");
});

it("says so when it can't be copied", async () => {
  setup(); // jsdom has neither the Clipboard API nor the copy command
  expect(await screen.findByText(/Couldn't copy/)).toBeTruthy();
});
