// Pure helpers for field-representative sign-in. No database or network
// access here, so they can be unit tested on their own.
import { createHmac, randomInt, timingSafeEqual } from "crypto";

export const REP_TOKEN_TYPE = "crm_rep";
export const LOGIN_CODE_TTL_MS = 10 * 60 * 1000;
export const LOGIN_CODE_RESEND_COOLDOWN_MS = 60 * 1000;
export const LOGIN_CODE_MAX_ATTEMPTS = 5;
export const REP_TOKEN_TTL = "30d";

export type RepIdentifier = { kind: "email"; value: string } | { kind: "phone"; value: string };

/** Nigerian numbers to international digits: "0803 123 4567" / "+2348031234567" -> "2348031234567". */
export const normalizePhone = (input: string): string => {
	let digits = String(input || "").replace(/\D/g, "");
	if (digits.startsWith("0") && digits.length === 11) digits = `234${digits.slice(1)}`;
	return digits;
};

export const parseIdentifier = (input: unknown): RepIdentifier | null => {
	const raw = String(input ?? "").trim();
	if (!raw) return null;
	if (raw.includes("@")) {
		const email = raw.toLowerCase();
		return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? { kind: "email", value: email } : null;
	}
	const phone = normalizePhone(raw);
	return phone.length >= 10 && phone.length <= 15 ? { kind: "phone", value: phone } : null;
};

/** 6 digits from a CSPRNG (Math.random is not safe for codes). */
export const generateLoginCode = (): string => String(randomInt(0, 1_000_000)).padStart(6, "0");

/** Codes are stored as an HMAC bound to the rep, never in plain text. */
export const hashLoginCode = (repId: string, code: string, secret: string): string =>
	createHmac("sha256", secret).update(`${repId}:${code}`).digest("hex");

export const loginCodeMatches = (repId: string, code: string, storedHash: string, secret: string): boolean => {
	if (!/^\d{6}$/.test(String(code || ""))) return false;
	const a = Buffer.from(hashLoginCode(repId, code, secret), "hex");
	const b = Buffer.from(String(storedHash || ""), "hex");
	return a.length === b.length && timingSafeEqual(a, b);
};

export type CodeCheck = "ok" | "missing" | "expired" | "locked" | "wrong";

export const checkLoginCode = (
	rep: { id: string; loginCodeHash?: string | null; loginCodeExpiresAt?: Date | null; loginCodeAttempts?: number },
	code: string,
	secret: string,
	now: Date = new Date(),
): CodeCheck => {
	if (!rep.loginCodeHash || !rep.loginCodeExpiresAt) return "missing";
	if (rep.loginCodeExpiresAt.getTime() < now.getTime()) return "expired";
	if ((rep.loginCodeAttempts ?? 0) >= LOGIN_CODE_MAX_ATTEMPTS) return "locked";
	return loginCodeMatches(rep.id, code, rep.loginCodeHash, secret) ? "ok" : "wrong";
};

export const inResendCooldown = (sentAt: Date | null | undefined, now: Date = new Date()): boolean =>
	!!sentAt && now.getTime() - sentAt.getTime() < LOGIN_CODE_RESEND_COOLDOWN_MS;

/** "amina.yusuf@gmail.com" -> "am***@gmail.com"; "2348031234567" -> "*********4567". */
export const maskDestination = (identifier: RepIdentifier): string => {
	if (identifier.kind === "phone") return `${"*".repeat(Math.max(identifier.value.length - 4, 0))}${identifier.value.slice(-4)}`;
	const [user, domain] = identifier.value.split("@");
	return `${user.slice(0, 2)}***@${domain}`;
};

export const normalizeReferralCode = (input: unknown): string | null => {
	const code = String(input ?? "").trim().toUpperCase().replace(/\s+/g, "");
	return code ? code : null;
};
