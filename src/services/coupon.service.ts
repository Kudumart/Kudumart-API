import Decimal from "decimal.js";
import { Transaction } from "sequelize";
import CrmCoupon from "../models/crmcoupon";
import CrmCouponRedemption from "../models/crmcouponredemption";

export interface CouponLineItem {
	vendorId?: string | null;
	lineTotal: number;
}

export interface ValidatedCouponResult {
	coupon: CrmCoupon;
	couponId: string;
	code: string;
	name: string;
	discountType: "percentage" | "fixed";
	discountValue: number;
	scope: "all" | "market" | "vendor";
	marketName: string | null;
	vendorId: string | null;
	eligibleAmount: number;
	discountAmount: number;
	currency: string;
}

// The CRM (web and mobile) sets coupon dates as plain days ("2026-12-31"),
// stored as midnight UTC. Treat them as whole days in Lagos time (WAT, UTC+1,
// no daylight saving): valid from the start of the start day to the end of the
// end day. Without this a coupon "ending 31 Dec" stopped at 01:00 on 31 Dec.
const WAT_OFFSET_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Midnight WAT at the start of the coupon's start day. */
export function couponStartsAt(startsAt: Date | string): Date {
	const watDay = Math.floor((new Date(startsAt).getTime() + WAT_OFFSET_MS) / DAY_MS);
	return new Date(watDay * DAY_MS - WAT_OFFSET_MS);
}

/** The last millisecond (WAT) of the coupon's end day. */
export function couponEndsAt(endsAt: Date | string): Date {
	return new Date(couponStartsAt(endsAt).getTime() + DAY_MS - 1);
}

export class CouponError extends Error {
	public statusCode: number;
	constructor(message: string, statusCode = 400) {
		super(message);
		this.name = "CouponError";
		this.statusCode = statusCode;
	}
}

export async function validateAndCalculateCoupon({
	code,
	userId,
	items,
	currency = "NGN",
	transaction,
}: {
	code: string;
	userId: string;
	items: CouponLineItem[];
	currency?: string;
	transaction?: Transaction;
}): Promise<ValidatedCouponResult> {
	const normalized = String(code || "")
		.trim()
		.toUpperCase()
		.replace(/\s+/g, "");

	if (!normalized) {
		throw new CouponError("Please enter a coupon code.");
	}

	const coupon = await CrmCoupon.findOne({
		where: { code: normalized },
		...(transaction ? { transaction, lock: transaction.LOCK.UPDATE } : {}),
	});

	if (!coupon) {
		throw new CouponError("Invalid coupon code.", 404);
	}

	if (coupon.status !== "active") {
		throw new CouponError("This coupon is no longer active.");
	}

	const now = new Date();
	if (coupon.startsAt && couponStartsAt(coupon.startsAt) > now) {
		throw new CouponError("This coupon is not active yet.");
	}
	if (coupon.endsAt && couponEndsAt(coupon.endsAt) < now) {
		throw new CouponError("This coupon has expired.");
	}

	if (coupon.currency && coupon.currency.toUpperCase() !== currency.toUpperCase()) {
		throw new CouponError(`This coupon is only valid for ${coupon.currency} orders.`);
	}

	if (coupon.usageLimit !== null && coupon.usageLimit !== undefined && Number(coupon.usageCount || 0) >= Number(coupon.usageLimit)) {
		throw new CouponError("This coupon has reached its maximum usage limit.");
	}

	const perUserLimit = Number(coupon.perUserLimit || 1);
	if (perUserLimit > 0 && userId) {
		const userUsageCount = await CrmCouponRedemption.count({
			where: { couponId: coupon.id, userId },
			...(transaction ? { transaction } : {}),
		});
		if (userUsageCount >= perUserLimit) {
			throw new CouponError(
				perUserLimit === 1
					? "You have already used this coupon."
					: `You have reached the ${perUserLimit}-use limit for this coupon.`,
			);
		}
	}

	let eligibleDecimal = new Decimal(0);
	if (coupon.scope === "vendor" && coupon.vendorId) {
		const matchingItems = items.filter((item) => item.vendorId === coupon.vendorId);
		if (!matchingItems.length) {
			throw new CouponError("This coupon only applies to items from the participating vendor.");
		}
		for (const item of matchingItems) {
			eligibleDecimal = eligibleDecimal.plus(new Decimal(item.lineTotal || 0));
		}
	} else {
		for (const item of items) {
			eligibleDecimal = eligibleDecimal.plus(new Decimal(item.lineTotal || 0));
		}
	}

	const eligibleAmount = eligibleDecimal.toDecimalPlaces(2).toNumber();
	if (eligibleAmount <= 0) {
		throw new CouponError("No eligible items in cart for this coupon.");
	}

	const minOrder = Number(coupon.minOrderAmount || 0);
	if (minOrder > 0 && eligibleAmount < minOrder) {
		throw new CouponError(
			`Minimum order of ₦${minOrder.toLocaleString()} is required to use this coupon.`,
		);
	}

	const discountValue = Number(coupon.discountValue || 0);
	let discountDecimal = new Decimal(0);
	if (coupon.discountType === "percentage") {
		discountDecimal = eligibleDecimal.mul(new Decimal(discountValue).div(100));
		const maxCap = coupon.maxDiscountAmount ? Number(coupon.maxDiscountAmount) : 0;
		if (maxCap > 0 && discountDecimal.greaterThan(maxCap)) {
			discountDecimal = new Decimal(maxCap);
		}
	} else {
		discountDecimal = new Decimal(discountValue);
	}

	if (discountDecimal.greaterThan(eligibleDecimal)) {
		discountDecimal = eligibleDecimal;
	}

	const discountAmount = Math.max(0, discountDecimal.toDecimalPlaces(2).toNumber());

	return {
		coupon,
		couponId: coupon.id,
		code: coupon.code,
		name: coupon.name,
		discountType: coupon.discountType,
		discountValue,
		scope: coupon.scope,
		marketName: coupon.marketName || null,
		vendorId: coupon.vendorId || null,
		eligibleAmount,
		discountAmount,
		currency: coupon.currency || "NGN",
	};
}

export async function recordCouponRedemption({
	validated,
	userId,
	orderId,
	transaction,
}: {
	validated: ValidatedCouponResult;
	userId: string;
	orderId: string;
	transaction: Transaction;
}): Promise<void> {
	await CrmCouponRedemption.create(
		{
			couponId: validated.couponId,
			userId,
			orderId,
			code: validated.code,
			discountAmount: validated.discountAmount,
			currency: validated.currency,
			redeemedAt: new Date(),
		},
		{ transaction },
	);
	await validated.coupon.increment("usageCount", { by: 1, transaction });
}
