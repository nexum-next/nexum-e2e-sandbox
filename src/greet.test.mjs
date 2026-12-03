import { test } from "node:test";
import assert from "node:assert/strict";
import { greet } from "./greet.mjs";

test("greets by name", () => {
  assert.equal(greet("Nexum"), "Hello, Nexum!");
});

test("greets with a custom greeting", () => {
  assert.equal(greet("Nexum", "你好"), "你好, Nexum!");
});
