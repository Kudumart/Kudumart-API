import test from "node:test";
import assert from "node:assert/strict";
import { couponEndsAt, couponStartsAt } from "../src/services/coupon.service";

// The CRM stores "2026-12-31" as 2026-12-31T00:00:00Z.
test("a coupon ending 31 Dec works all of 31 Dec in Lagos", () => {
	const end = couponEndsAt(new Date("2026-12-31T00:00:00Z"));
	assert.equal(end.toISOString(), "2026-12-31T22:59:59.999Z"); // 23:59:59.999 WAT
	assert.ok(new Date("2026-12-31T21:30:00Z") < end, "22:30 WAT on the end day is still valid");
	assert.ok(new Date("2026-12-31T23:00:00Z") > end, "midnight WAT after the end day is expired");
});

test("a coupon starting 21 Dec works from midnight Lagos time", () => {
	const start = couponStartsAt(new Date("2026-12-21T00:00:00Z"));
	assert.equal(start.toISOString(), "2026-12-20T23:00:00.000Z"); // 00:00 WAT
});

test("full datetimes resolve to their Lagos day", () => {
	// 23:30Z on 30 Dec is 00:30 WAT on 31 Dec.
	assert.equal(couponEndsAt("2026-12-30T23:30:00Z").toISOString(), "2026-12-31T22:59:59.999Z");
	assert.equal(couponStartsAt("2026-12-31T22:59:00Z").toISOString(), "2026-12-30T23:00:00.000Z");
});
