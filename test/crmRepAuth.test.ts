// Run: npm run test:crm
import { test } from "node:test";
import assert from "node:assert/strict";
import {
	LOGIN_CODE_MAX_ATTEMPTS,
	checkLoginCode,
	generateLoginCode,
	hashLoginCode,
	inResendCooldown,
	loginCodeMatches,
	maskDestination,
	normalizePhone,
	normalizeReferralCode,
	parseIdentifier,
} from "../src/utils/crmRepAuth";

const SECRET = "test-secret";

test("normalizes Nigerian phone numbers", () => {
	assert.equal(normalizePhone("0803 123 4567"), "2348031234567");
	assert.equal(normalizePhone("+234 803-123-4567"), "2348031234567");
	assert.equal(normalizePhone("2348031234567"), "2348031234567");
});

test("parses email and phone identifiers", () => {
	assert.deepEqual(parseIdentifier("  Amina@KuduMart.com "), { kind: "email", value: "amina@kudumart.com" });
	assert.deepEqual(parseIdentifier("08031234567"), { kind: "phone", value: "2348031234567" });
	assert.equal(parseIdentifier("not-an-email@"), null);
	assert.equal(parseIdentifier("123"), null);
	assert.equal(parseIdentifier(undefined), null);
});

test("generates 6-digit codes", () => {
	for (let i = 0; i < 200; i++) assert.match(generateLoginCode(), /^\d{6}$/);
});

test("code hash is bound to the rep and compared safely", () => {
	const hash = hashLoginCode("rep-1", "123456", SECRET);
	assert.notEqual(hash, "123456");
	assert.ok(loginCodeMatches("rep-1", "123456", hash, SECRET));
	assert.ok(!loginCodeMatches("rep-2", "123456", hash, SECRET), "another rep cannot reuse the hash");
	assert.ok(!loginCodeMatches("rep-1", "654321", hash, SECRET));
	assert.ok(!loginCodeMatches("rep-1", "12345", hash, SECRET));
	assert.ok(!loginCodeMatches("rep-1", "123456", "not-hex", SECRET));
});

test("checkLoginCode covers missing, expired, locked, wrong and ok", () => {
	const now = new Date("2026-12-21T10:00:00Z");
	const base = {
		id: "rep-1",
		loginCodeHash: hashLoginCode("rep-1", "111111", SECRET),
		loginCodeExpiresAt: new Date("2026-12-21T10:05:00Z"),
		loginCodeAttempts: 0,
	};
	assert.equal(checkLoginCode({ id: "rep-1" }, "111111", SECRET, now), "missing");
	assert.equal(checkLoginCode({ ...base, loginCodeExpiresAt: new Date("2026-12-21T09:59:00Z") }, "111111", SECRET, now), "expired");
	assert.equal(checkLoginCode({ ...base, loginCodeAttempts: LOGIN_CODE_MAX_ATTEMPTS }, "111111", SECRET, now), "locked");
	assert.equal(checkLoginCode(base, "222222", SECRET, now), "wrong");
	assert.equal(checkLoginCode(base, "111111", SECRET, now), "ok");
});

test("resend cooldown is one minute", () => {
	const now = new Date("2026-12-21T10:00:00Z");
	assert.ok(inResendCooldown(new Date("2026-12-21T09:59:30Z"), now));
	assert.ok(!inResendCooldown(new Date("2026-12-21T09:58:59Z"), now));
	assert.ok(!inResendCooldown(null, now));
});

test("masks where the code was sent", () => {
	assert.equal(maskDestination({ kind: "email", value: "amina@kudumart.com" }), "am***@kudumart.com");
	assert.equal(maskDestination({ kind: "phone", value: "2348031234567" }), "*********4567");
});

test("referral codes are normalised", () => {
	assert.equal(normalizeReferralCode(" rep-1042 "), "REP-1042");
	assert.equal(normalizeReferralCode("rep 10 42"), "REP1042");
	assert.equal(normalizeReferralCode(""), null);
	assert.equal(normalizeReferralCode(null), null);
});
