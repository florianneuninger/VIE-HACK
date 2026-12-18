import assert from "node:assert/strict";
import test from "node:test";
import { employeeForViewer } from "./audience.ts";

const employees = [
  { id: "emp_florian", name: "Florian Neuninger", handle: "florianneuninger", cursorSub: "user:florian" },
  { id: "emp_alex", name: "Alex", handle: "Alex-saldo", cursorSub: null },
];

test("a signed-in person maps only by their Cursor account", () => {
  assert.equal(employeeForViewer(employees, { kind: "person", sub: "user:florian" }), "emp_florian");
  assert.equal(employeeForViewer(employees, { kind: "person", sub: "user:alex" }), null);
  assert.equal(employeeForViewer(employees, { kind: "person", sub: "" }), null);
  assert.equal(employeeForViewer(employees, { kind: "key", sub: "user:florian" }), null);
  assert.equal(
    employeeForViewer(
      [...employees, { id: "emp_other", name: "Alex", handle: "Alex-saldo", cursorSub: "user:florian" }],
      { kind: "person", sub: "user:florian" },
    ),
    null,
  );
});
