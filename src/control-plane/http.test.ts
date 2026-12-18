import assert from "node:assert/strict";
import test from "node:test";
import { ControlPlaneError } from "./errors";
import { assertHttpWrite, assertLocalRequest } from "./http";

const token = "local-token";

test("a foreign origin cannot write, even with the token", () => {
  assert.throws(
    () =>
      assertHttpWrite({
        host: "127.0.0.1:3000",
        origin: "https://evil.example",
        contentType: "application/json",
        op: "resolve_conflict",
        presentedToken: token,
        expectedToken: token,
      }),
    (error: unknown) => error instanceof ControlPlaneError && error.code === "forbidden",
  );
});

test("text/plain is refused before a side effect", () => {
  assert.throws(
    () =>
      assertHttpWrite({
        host: "localhost:3000",
        origin: null,
        contentType: "text/plain",
        op: "delegate_task",
        presentedToken: token,
        expectedToken: token,
      }),
    (error: unknown) => error instanceof ControlPlaneError && error.code === "unsupported_type",
  );
});

test("starting an agent is not an HTTP operation", () => {
  assert.throws(
    () =>
      assertHttpWrite({
        host: "127.0.0.1:3456",
        origin: "http://127.0.0.1:3456",
        contentType: "application/json",
        op: "delegate_task",
        presentedToken: token,
        expectedToken: token,
      }),
    (error: unknown) => error instanceof ControlPlaneError && error.code === "forbidden",
  );
});

test("a local json write with the token is accepted", () => {
  assert.doesNotThrow(() =>
    assertHttpWrite({
      host: "localhost:3000",
      origin: null,
      contentType: "application/json; charset=utf-8",
      op: "resolve_conflict",
      presentedToken: token,
      expectedToken: token,
    }),
  );
});

test("a public host is refused for reads too", () => {
  assert.throws(
    () => assertLocalRequest("evil.example", null),
    (error: unknown) => error instanceof ControlPlaneError && error.code === "forbidden",
  );
});
