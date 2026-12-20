// Field-representative self-service: sign in with a one-time code, then read
// only your own campaigns, referrals, commissions and payouts.
import { Request, Response } from "express";
import { fn, col } from "sequelize";
import CrmCampaign from "../models/crmcampaign";
import CrmCommission from "../models/crmcommission";
import CrmCommissionRule from "../models/crmcommissionrule";
import CrmPayout from "../models/crmpayout";
import CrmRepresentative from "../models/crmrepresentative";
import CrmVendorReferral from "../models/crmvendorreferral";
import User from "../models/user";
import logger from "../middlewares/logger";
import { RepRequest } from "../middlewares/repAuthMiddleware";
import { issueLoginCode, verifyLoginCode } from "../services/crmRepAuth.service";
import { LOGIN_CODE_RESEND_COOLDOWN_MS, maskDestination, parseIdentifier } from "../utils/crmRepAuth";

const fail = (res: Response, error: any) => {
	logger.error(`[crm-rep] ${error?.message || error}`);
	res.status(500).json({ message: "Something went wrong. Please try again." });
};

const pageOf = (req: Request) => {
	const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);
	const page = Math.max(Number(req.query.page) || 1, 1);
	return { limit, page, offset: (page - 1) * limit };
};

const paginated = (rows: any[], count: number, req: Request) => {
	const { limit, page } = pageOf(req);
	return { data: rows, pagination: { page, limit, total: count, pages: Math.ceil(count / limit) } };
};

const VENDOR_PUBLIC = ["id", "firstName", "lastName"];

const profile = (rep: CrmRepresentative, vendorCount: number) => ({
	id: rep.id,
	firstName: rep.firstName,
	lastName: rep.lastName,
	email: rep.email,
	phoneNumber: rep.phoneNumber ?? null,
	region: rep.region ?? null,
	referralCode: rep.referralCode,
	status: rep.status,
	vendorCount,
	createdAt: (rep as any).createdAt,
});

// ---------------------------------------------------------------------------
// Sign-in
// ---------------------------------------------------------------------------

/** POST /api/crm/rep/auth/request-code  { identifier: email or phone } */
export const requestCode = async (req: Request, res: Response) => {
	const identifier = parseIdentifier(req.body?.identifier);
	if (!identifier) {
		res.status(422).json({ message: "Enter the email address or phone number your KuduMart admin registered." });
		return;
	}

	try {
		const result = await issueLoginCode(identifier);
		if (result !== "sent") logger.info(`[crm-rep] code not sent (${result}) for ${identifier.kind}`);
		// Same answer whether or not the account exists, to avoid revealing who is a rep.
		res.json({
			message: `If this ${identifier.kind === "email" ? "email" : "number"} belongs to an active representative, a 6-digit code is on its way.`,
			data: { destination: maskDestination(identifier), channel: identifier.kind === "email" ? "email" : "sms", retryAfterSeconds: LOGIN_CODE_RESEND_COOLDOWN_MS / 1000 },
		});
	} catch (error: any) {
		logger.error(`[crm-rep] failed to deliver code: ${error?.message}`);
		res.status(502).json({ message: "We couldn’t send your code right now. Please try again shortly." });
	}
};

/** POST /api/crm/rep/auth/verify  { identifier, code } */
export const verifyCode = async (req: Request, res: Response) => {
	const identifier = parseIdentifier(req.body?.identifier);
	const code = String(req.body?.code ?? "").trim();
	if (!identifier || !/^\d{6}$/.test(code)) {
		res.status(422).json({ message: "Enter the 6-digit code we sent you." });
		return;
	}

	try {
		const result = await verifyLoginCode(identifier, code);
		if (!result.ok) {
			const message = {
				invalid: "That code isn’t right. Check it and try again.",
				expired: "That code has expired. Request a new one.",
				locked: "Too many wrong attempts. Request a new code.",
			}[result.reason];
			res.status(result.reason === "locked" ? 429 : 401).json({ message });
			return;
		}
		const vendorCount = await CrmVendorReferral.count({ where: { representativeId: result.rep.id } });
		res.json({ message: "Signed in", token: result.token, data: profile(result.rep, vendorCount) });
	} catch (error) {
		fail(res, error);
	}
};

// ---------------------------------------------------------------------------
// Me
// ---------------------------------------------------------------------------

/** GET /api/crm/me — profile plus referral and earnings totals. */
export const me = async (req: RepRequest, res: Response) => {
	try {
		const rep = req.rep!;
		const [referralRows, commissionRows] = await Promise.all([
			CrmVendorReferral.findAll({
				where: { representativeId: rep.id },
				attributes: ["status", [fn("COUNT", col("id")), "count"]],
				group: ["status"],
				raw: true,
			}),
			CrmCommission.findAll({
				where: { representativeId: rep.id },
				attributes: ["status", "currency", [fn("SUM", col("amount")), "total"], [fn("COUNT", col("id")), "count"]],
				group: ["status", "currency"],
				raw: true,
			}),
		]);

		const referrals: Record<string, number> = { referred: 0, verified: 0, qualified: 0, rejected: 0 };
		for (const row of referralRows as any[]) referrals[row.status] = Number(row.count);
		const vendorCount = Object.values(referrals).reduce((a, b) => a + b, 0);

		// NGN only for now; other currencies are listed separately so nothing is silently summed.
		const earnings = { currency: "NGN", pending: 0, approved: 0, paid: 0, rejected: 0 };
		const otherCurrencies: any[] = [];
		for (const row of commissionRows as any[]) {
			const total = Number(row.total || 0);
			if (row.currency !== "NGN") {
				otherCurrencies.push({ currency: row.currency, status: row.status, total });
				continue;
			}
			if (row.status === "pending" || row.status === "qualified") earnings.pending += total;
			else if (row.status in earnings) (earnings as any)[row.status] += total;
		}

		res.json({ data: { ...profile(rep, vendorCount), stats: { referrals, earnings, otherCurrencies } } });
	} catch (error) {
		fail(res, error);
	}
};

/** GET /api/crm/me/referrals?status= */
export const myReferrals = async (req: RepRequest, res: Response) => {
	try {
		const where: any = { representativeId: req.repId };
		if (req.query.status) where.status = String(req.query.status);
		const { limit, offset } = pageOf(req);
		const result = await CrmVendorReferral.findAndCountAll({
			where,
			limit,
			offset,
			order: [["referredAt", "DESC"]],
			attributes: ["id", "status", "source", "referralCode", "referredAt", "verifiedAt", "qualifiedAt", "campaignId"],
			include: [
				{ model: CrmCampaign, as: "campaign", attributes: ["id", "name", "code", "marketName"] },
				{ model: User, as: "vendor", attributes: VENDOR_PUBLIC },
				{ model: CrmCommission, as: "commission", attributes: ["id", "amount", "currency", "status"] },
			],
			distinct: true,
		});
		res.json(paginated(result.rows, result.count, req));
	} catch (error) {
		fail(res, error);
	}
};

/** GET /api/crm/me/commissions?status= */
export const myCommissions = async (req: RepRequest, res: Response) => {
	try {
		const where: any = { representativeId: req.repId };
		if (req.query.status) where.status = String(req.query.status);
		const { limit, offset } = pageOf(req);
		const result = await CrmCommission.findAndCountAll({
			where,
			limit,
			offset,
			order: [["createdAt", "DESC"]],
			attributes: ["id", "amount", "currency", "status", "representativeId", "qualifiedAt", "approvedAt", "paidAt", "createdAt"],
			include: [
				{
					model: CrmVendorReferral,
					as: "referral",
					attributes: ["id", "status"],
					include: [{ model: User, as: "vendor", attributes: VENDOR_PUBLIC }],
				},
				{ model: CrmCommissionRule, as: "rule", attributes: ["id", "name"] },
			],
			distinct: true,
		});
		res.json(paginated(result.rows, result.count, req));
	} catch (error) {
		fail(res, error);
	}
};

/** GET /api/crm/me/payouts */
export const myPayouts = async (req: RepRequest, res: Response) => {
	try {
		const { limit, offset } = pageOf(req);
		const result = await CrmPayout.findAndCountAll({
			where: { representativeId: req.repId },
			limit,
			offset,
			order: [["createdAt", "DESC"]],
			attributes: ["id", "amount", "currency", "status", "reference", "commissionIds", "approvedAt", "paidAt", "createdAt"],
		});
		res.json(paginated(result.rows, result.count, req));
	} catch (error) {
		fail(res, error);
	}
};

/** GET /api/crm/me/campaigns — campaigns this rep is assigned to (no budgets). */
export const myCampaigns = async (req: RepRequest, res: Response) => {
	try {
		const rows = await CrmCampaign.findAll({
			attributes: ["id", "name", "code", "campaignType", "marketName", "marketLocation", "channel", "status", "targetVendors", "startsAt", "endsAt", "description"],
			include: [{ model: CrmRepresentative, as: "representatives", where: { id: req.repId }, attributes: [], through: { attributes: [] } }],
			order: [["startsAt", "DESC"]],
		});
		res.json({ data: rows });
	} catch (error) {
		fail(res, error);
	}
};
