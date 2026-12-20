import { Op } from "sequelize";
import CrmCampaign from "../models/crmcampaign";
import CrmCampaignRepresentative from "../models/crmcampaignrepresentative";
import CrmRepresentative from "../models/crmrepresentative";
import CrmVendorReferral from "../models/crmvendorreferral";
import logger from "../middlewares/logger";
import { normalizeReferralCode } from "../utils/crmRepAuth";

/** The active rep that owns a referral code, or null. */
export const findActiveRepByReferralCode = async (input: unknown): Promise<CrmRepresentative | null> => {
	const code = normalizeReferralCode(input);
	if (!code) return null;
	return CrmRepresentative.findOne({ where: { referralCode: code, status: "active" } });
};

/**
 * The campaign a signup should count towards: the rep's most recently started
 * active campaign that is running today. Null if the rep has none.
 */
export const currentCampaignFor = async (representativeId: string, now: Date = new Date()): Promise<string | null> => {
	const link = await CrmCampaignRepresentative.findOne({
		where: { representativeId },
		include: [
			{
				model: CrmCampaign,
				as: "campaign",
				attributes: ["id", "startsAt"],
				required: true,
				where: {
					status: "active",
					startsAt: { [Op.lte]: now },
					[Op.or]: [{ endsAt: null }, { endsAt: { [Op.gte]: now } }],
				},
			},
		],
		order: [[{ model: CrmCampaign, as: "campaign" }, "startsAt", "DESC"]],
	});
	return (link as any)?.campaign?.id ?? null;
};

/**
 * Credits a newly registered vendor to the rep whose code they used. Never
 * throws: a failure here must not break vendor registration.
 */
export const attributeVendorSignup = async (vendorId: string, rep: CrmRepresentative): Promise<void> => {
	try {
		const campaignId = await currentCampaignFor(rep.id);
		await CrmVendorReferral.create({
			campaignId,
			representativeId: rep.id,
			vendorId,
			referralCode: rep.referralCode,
			referredAt: new Date(),
			source: "signup",
		});
		logger.info(`[crm-referral] vendor ${vendorId} attributed to rep ${rep.id}${campaignId ? ` (campaign ${campaignId})` : ""}`);
	} catch (error: any) {
		if (error?.name === "SequelizeUniqueConstraintError") return; // already attributed
		logger.error(`[crm-referral] could not attribute vendor ${vendorId}: ${error?.message}`);
	}
};
