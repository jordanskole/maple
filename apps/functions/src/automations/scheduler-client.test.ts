// Apart from schedules.test.ts, which replaces the client itself.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { DeleteScheduleCommand } from "@aws-sdk/client-scheduler";
import { expect, it } from "vitest";
import { schedulerClient } from "./schedules.js";

it("gives up when Scheduler doesn't answer, well before the API's Lambda ends", async () => {
  let calls = 0;
  const server = createServer(() => void (calls += 1)).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const client = schedulerClient({
    endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    region: "us-east-2",
    credentials: { accessKeyId: "test", secretAccessKey: "test" },
  });
  const started = Date.now();
  await expect(client.send(new DeleteScheduleCommand({ Name: "x", GroupName: "g" }))).rejects.toThrow();
  expect(Date.now() - started).toBeLessThan(6000);
  expect(calls).toBe(2);
  server.closeAllConnections();
  server.close();
}, 15_000);
