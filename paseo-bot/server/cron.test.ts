import assert from "node:assert/strict";
import test from "node:test";
import { describeCron, isValidTimezone, nextCronRun, parseCron } from "./cron.ts";

test("weekday 9:00 in Asia/Ho_Chi_Minh skips the weekend", () => {
  // Friday 2026-12-04 10:00 local (UTC+7) -> next is Monday 2026-12-07 09:00 local = 02:00Z
  const next = nextCronRun("0 9 * * 1-5", "Asia/Ho_Chi_Minh", new Date("2026-12-04T03:00:00Z"));
  assert.equal(next?.toISOString(), "2026-12-07T02:00:00.000Z");
});

test("every 15 minutes", () => {
  const next = nextCronRun("*/15 * * * *", "UTC", new Date("2026-12-03T10:07:30Z"));
  assert.equal(next?.toISOString(), "2026-12-03T10:15:00.000Z");
});

test("time zone changes the instant", () => {
  const utc = nextCronRun("0 9 * * *", "UTC", new Date("2026-12-03T00:00:00Z"));
  const ny = nextCronRun("0 9 * * *", "America/New_York", new Date("2026-12-03T00:00:00Z"));
  assert.equal(utc?.toISOString(), "2026-12-03T09:00:00.000Z");
  assert.equal(ny?.toISOString(), "2026-12-03T14:00:00.000Z");
});

test("monthly on the 1st", () => {
  const next = nextCronRun("30 8 1 * *", "UTC", new Date("2026-12-03T00:00:00Z"));
  assert.equal(next?.toISOString(), "2027-01-01T08:30:00.000Z");
});

test("rejects bad expressions and time zones", () => {
  assert.throws(() => parseCron("* * * *"));
  assert.throws(() => parseCron("61 * * * *"));
  assert.equal(isValidTimezone("Mars/Base"), false);
  assert.equal(isValidTimezone("Europe/Paris"), true);
});

test("describes common schedules in plain words", () => {
  assert.equal(describeCron("0 9 * * 1-5"), "Weekdays at 09:00");
  assert.equal(describeCron("0 9 * * *"), "Every day at 09:00");
  assert.equal(describeCron("0 * * * *"), "Every hour at :00");
  assert.equal(describeCron("30 8 * * 1"), "Mondays at 08:30");
  assert.equal(describeCron("0 9 1 * *"), "On day 1 of the month at 09:00");
  assert.throws(() => describeCron("0 25 * * *"));
});
