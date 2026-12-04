import { test } from "node:test";
import assert from "node:assert/strict";
import { greet } from "./greet.mjs";

test("greets by name", () => {
  assert.equal(greet("Nexum"), "Hello, Nexum!");
});

test("uses a custom greeting", () => {
  assert.equal(greet("Nexum", "你好"), "你好, Nexum!");
});

test("uses the default greeting for undefined", () => {
  assert.equal(greet("Nexum", undefined), "Hello, Nexum!");
});

test("preserves an empty greeting", () => {
  assert.equal(greet("Nexum", ""), ", Nexum!");
});

test("uses a period when exclaim is false", () => {
  assert.equal(greet("Nexum", "Hi", false), "Hi, Nexum.");
});

test("uses a period with the default greeting when exclaim is false", () => {
  assert.equal(greet("Nexum", undefined, false), "Hello, Nexum.");
});

test("uses an exclamation mark when exclaim is true", () => {
  assert.equal(greet("Nexum", "Hi", true), "Hi, Nexum!");
});
