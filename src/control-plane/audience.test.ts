import assert from "node:assert/strict";
import test from "node:test";
import { employeeForViewer } from "./audience.ts";

const employees = [
  { id: "emp_florian", name: "Florian Neuninger", handle: "florianneuninger" },
  { id: "emp_alex", name: "Alex", handle: "Alex-saldo" },
];

test("a signed-in person maps to their employee", () => {
  assert.equal(
    employeeForViewer(employees, { kind: "person", name: "Alex", email: "someone@example.com" }),
    "emp_alex",
  );
  assert.equal(
    employeeForViewer(employees, { kind: "person", name: "Other", email: "florianneuninger@example.com" }),
    "emp_florian",
  );
  assert.equal(
    employeeForViewer(employees, { kind: "person", name: "Florian Neuninger", email: "" }),
    "emp_florian",
  );
  assert.equal(employeeForViewer(employees, { kind: "key", name: "ci", email: "" }), null);
  assert.equal(employeeForViewer(employees, { kind: "person", name: "Pat", email: "pat@example.com" }), null);
});
