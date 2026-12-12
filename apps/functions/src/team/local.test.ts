import { describe, expect, it } from "vitest";
import { assertLoopback } from "./loopback.js";

describe("assertLoopback", () => {
  it("refuses to listen on a host that is not loopback", () => {
    expect(() => assertLoopback("0.0.0.0")).toThrow(/loopback/);
    expect(() => assertLoopback("192.168.1.5")).toThrow(/loopback/);
    expect(() => assertLoopback("example.com")).toThrow(/loopback/);
    expect(() => assertLoopback("127.example.com")).toThrow(/loopback/);
  });

  it("accepts loopback hosts", () => {
    for (const host of ["127.0.0.1", "localhost", "::1"]) expect(() => assertLoopback(host)).not.toThrow();
  });
});
