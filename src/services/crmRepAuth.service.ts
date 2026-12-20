import jwt from "jsonwebtoken";
import { Op } from "sequelize";
import CrmRepresentative from "../models/crmrepresentative";
import logger from "../middlewares/logger";
import { sendMail } from "./mail.service";
import { sendSMS } from "../utils/helpers";
import {
	LOGIN_CODE_TTL_MS,
	REP_TOKEN_TTL,
	REP_TOKEN_TYPE,
	RepIdentifier,
	checkLoginCode,
	generateLoginCode,
	hashLoginCode,
	inResendCooldown,
	normalizePhone,
} from "../utils/crmRepAuth";

const secret = (): string => {
	const value = process.env.SERVER_JWT_SECRET;
	if (!value) throw new Error("SERVER_JWT_SECRET is not configured");
	return value;
};

/** Finds the rep for an email or phone, including sign-in code columns. */
export const findRepByIdentifier = async (identifier: RepIdentifier): Promise<CrmRepresentative | null> => {
	const scoped = CrmRepresentative.scope("auth");
	if (identifier.kind === "email") return scoped.findOne({ where: { email: identifier.value } });

	// Phone numbers are stored in whatever format admins typed, so compare normalised.
	const candidates = await scoped.findAll({ where: { phoneNumber: { [Op.ne]: null } } });
	const matches = candidates.filter((rep) => rep.phoneNumber && normalizePhone(rep.phoneNumber) === identifier.value);
	if (matches.length > 1) {
		logger.warn(`[crm-rep-auth] ${matches.length} representatives share a phone number; refusing phone sign-in`);
		return null;
	}
	return matches[0] ?? null;
};

const codeEmail = (rep: CrmRepresentative, code: string) => `
	<div style="font-family:Helvetica,Arial,sans-serif;max-width:480px;margin:auto;padding:24px;color:#172642">
		<h2 style="margin:0 0 8px">Your KuduMart CRM sign-in code</h2>
		<p style="margin:0 0 20px;color:#66738a">Hi ${rep.firstName}, use this code to sign in to the KuduMart CRM app.</p>
		<p style="font-size:32px;font-weight:700;letter-spacing:8px;margin:0 0 20px;color:#f36b31">${code}</p>
		<p style="margin:0;color:#66738a;font-size:13px">It expires in 10 minutes. If you didn’t ask for it, you can ignore this email.</p>
	</div>`;

export type IssueResult = "sent" | "cooldown" | "ineligible";

/**
 * Creates and delivers a sign-in code. The caller always answers the client
 * the same way, so this result is for logging only (no account enumeration).
 */
export const issueLoginCode = async (identifier: RepIdentifier): Promise<IssueResult> => {
	const rep = await findRepByIdentifier(identifier);
	if (!rep || rep.status !== "active") return "ineligible";
	if (inResendCooldown(rep.loginCodeSentAt)) return "cooldown";

	const code = generateLoginCode();
	await rep.update({
		loginCodeHash: hashLoginCode(rep.id, code, secret()),
		loginCodeExpiresAt: new Date(Date.now() + LOGIN_CODE_TTL_MS),
		loginCodeAttempts: 0,
		loginCodeSentAt: new Date(),
	});

	try {
		if (identifier.kind === "phone") {
			await sendSMS(identifier.value, `Your KuduMart CRM sign-in code is ${code}. It expires in 10 minutes.`);
		} else {
			await sendMail(rep.email, "Your KuduMart CRM sign-in code", codeEmail(rep, code));
		}
	} catch (error) {
		// Let the rep retry straight away instead of waiting out the cooldown.
		await rep.update({ loginCodeHash: null, loginCodeExpiresAt: null, loginCodeSentAt: null });
		throw error;
	}
	return "sent";
};

export type VerifyResult =
	| { ok: true; rep: CrmRepresentative; token: string }
	| { ok: false; reason: "invalid" | "expired" | "locked" };

export const verifyLoginCode = async (identifier: RepIdentifier, code: string): Promise<VerifyResult> => {
	const rep = await findRepByIdentifier(identifier);
	if (!rep || rep.status !== "active") return { ok: false, reason: "invalid" };

	const check = checkLoginCode(rep, String(code ?? "").trim(), secret());
	if (check === "missing") return { ok: false, reason: "invalid" };
	if (check === "expired") return { ok: false, reason: "expired" };
	if (check === "locked") return { ok: false, reason: "locked" };
	if (check === "wrong") {
		await rep.increment("loginCodeAttempts");
		return { ok: false, reason: "invalid" };
	}

	// One-time: clear the code as soon as it is used.
	await rep.update({
		loginCodeHash: null,
		loginCodeExpiresAt: null,
		loginCodeAttempts: 0,
		lastLoginAt: new Date(),
	});
	return { ok: true, rep, token: signRepToken(rep.id) };
};

/** Rep tokens carry `typ` so they can never pass as admin or user tokens. */
export const signRepToken = (repId: string): string =>
	jwt.sign({ id: repId, typ: REP_TOKEN_TYPE }, secret(), { expiresIn: REP_TOKEN_TTL });

export const verifyRepToken = (token: string): { id: string } => {
	const payload = jwt.verify(token, secret()) as jwt.JwtPayload;
	if (payload?.typ !== REP_TOKEN_TYPE || typeof payload.id !== "string") {
		throw Object.assign(new Error("Not a representative token"), { name: "JsonWebTokenError" });
	}
	return { id: payload.id };
};
