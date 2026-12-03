import { expect, test } from "bun:test";
import { reconcileAgencies } from "../launch-reconcile";
const first = "bbbbbbbb-1111-4444-8888-cccccccccccc";
const second = "aaaaaaaa-1111-4444-8888-dddddddddddd";

test("only stable links account for live records; a missing or quiet agency stays visible", () => {
  const plan = reconcileAgencies(
    [{ id: 9, active: true, reports: true }, { id: 17, active: true, reports: false }],
    [{ id: first }, { id: second }],
    [{ portalId: first, sageId: 9, source: "existing" }],
  );
  expect(plan.ready).toBe(false);
  expect(plan.matches).toEqual([{ portalId: first, sageId: 9, source: "existing" }]);
  expect(plan.unmatchedSage).toEqual([17]);
  expect(plan.unmatchedTwin).toEqual([second]);
  expect(plan.notReporting).toEqual([17]);
});

test("a conflicting proposed link excludes both candidates and cannot override the original link", () => {
  const plan = reconcileAgencies([{ id: 7, active: true, reports: true }, { id: 8, active: true, reports: true }], [{ id: first }], [
    { portalId: first, sageId: 7, source: "existing" },
    { portalId: first, sageId: 8, source: "reviewed" },
  ]);
  expect(plan.ready).toBe(false);
  expect(plan.matches).toHaveLength(0);
  expect(plan.problems).toContain("conflicting stable IDs");
});

test("matching accounts for distinct agencies without resetting their identifiers", () => {
  const plan = reconcileAgencies([{ id: 7, active: true, reports: true }, { id: 8, active: true, reports: true }], [{ id: first }, { id: second }], [
    { portalId: first, sageId: 7, source: "existing" },
    { portalId: second, sageId: 8, source: "reviewed" },
  ]);
  expect(plan.ready).toBe(true);
  expect(plan.matches.map(m => m.sageId)).toEqual([7, 8]);
});
