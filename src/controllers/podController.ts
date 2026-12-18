import { Request, Response } from "express";
import { randomBytes } from "crypto";
import Decimal from "decimal.js";
import logger from "../middlewares/logger";
import sequelizeService from "../services/sequelize.service";
import Order from "../models/order";
import OrderItem from "../models/orderitem";
import Payment from "../models/payment";
import Cart from "../models/cart";
import Product from "../models/product";
import Store from "../models/store";
import Currency from "../models/currency";
import SubCategory from "../models/subcategory";
import User from "../models/user";
import Admin from "../models/admin";
import Notification from "../models/notification";
import { AuthenticatedRequest } from "../types";
import { getPodSettingsData } from "./platformSettingsController";
import {
	CouponError,
	CouponLineItem,
	recordCouponRedemption,
	validateAndCalculateCoupon,
	ValidatedCouponResult,
} from "../services/coupon.service";

function stateMatches(userState: string, allowedStates: string[]): boolean {
	if (!allowedStates.length) return true;
	const norm = userState.trim().toLowerCase();
	if (!norm) return false;
	return allowedStates.some((allowed) => {
		const target = allowed.trim().toLowerCase();
		return target && (norm === target || norm.includes(target) || target.includes(norm));
	});
}

export const checkoutPayOnDelivery = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const userId = (req as AuthenticatedRequest).user?.id as string;
	const {
		shippingAddress,
		deliveryOption = "customer",
		deliveryFee = 0,
		productCharges = 0,
		couponCode,
	} = req.body || {};

	if (!userId) {
		res.status(401).json({ message: "Authentication required." });
		return;
	}

	const podConfig = await getPodSettingsData();
	if (!podConfig.enabled) {
		res.status(400).json({
			message: "Pay on Delivery is currently disabled on KuduMart.",
		});
		return;
	}

	const sequelize = sequelizeService.connection!;
	const transaction = await sequelize.transaction();

	try {
		const user = await User.findByPk(userId, { transaction });
		if (!user) {
			await transaction.rollback();
			res.status(404).json({ message: "User not found." });
			return;
		}

		const cartItems = await Cart.findAll({
			where: { userId },
			include: [
				{
					model: Product,
					as: "product",
					include: [
						{
							model: Store,
							as: "store",
							attributes: ["id", "name"],
							include: [
								{
									model: Currency,
									as: "currency",
									attributes: ["name", "symbol"],
								},
							],
						},
						{
							model: SubCategory,
							as: "sub_category",
							attributes: ["id", "name"],
						},
					],
				},
			],
			transaction,
		});

		if (!cartItems.length) {
			await transaction.rollback();
			res.status(400).json({ message: "Your cart is empty." });
			return;
		}

		// Validate eligibility: Naira-only + dropship exclusion + stock check
		let itemsSubtotal = new Decimal(0);
		const couponLineItems: CouponLineItem[] = [];
		for (const item of cartItems) {
			const product: any = (item as any).product;
			if (!product) {
				await transaction.rollback();
				res.status(400).json({ message: "One or more items in your cart are unavailable." });
				return;
			}

			const currencySymbol = product.store?.currency?.symbol || "₦";
			if (currencySymbol !== "₦") {
				await transaction.rollback();
				res.status(400).json({
					message: "Pay on Delivery is only available for Nigerian Naira (₦) orders.",
				});
				return;
			}

			if (podConfig.excludeDropship && product.type === "dropship") {
				await transaction.rollback();
				res.status(400).json({
					message: `Pay on Delivery is not available for international/dropship item "${product.name}".`,
				});
				return;
			}

			const available = Number(product.quantity ?? 0);
			if (product.type === "in_stock" && available < item.quantity) {
				await transaction.rollback();
				res.status(400).json({
					message: `Not enough stock for "${product.name}".`,
				});
				return;
			}

			const unitPrice =
				product.discount_price && Number(product.discount_price) > 0
					? new Decimal(product.discount_price)
					: new Decimal(product.price || 0);
			const lineTotal = unitPrice.times(item.quantity);
			itemsSubtotal = itemsSubtotal.plus(lineTotal);
			couponLineItems.push({
				vendorId: product.vendorId || null,
				lineTotal: lineTotal.toDecimalPlaces(2).toNumber(),
			});
		}

		// Location / state check when delivering to customer address
		const isPickup = deliveryOption === "store";
		const userLoc: any = user.location || {};
		if (!isPickup && podConfig.allowedStates.length > 0) {
			const customerState = String(userLoc.state || "");
			if (!stateMatches(customerState, podConfig.allowedStates)) {
				await transaction.rollback();
				res.status(400).json({
					message: `Pay on Delivery is currently available in: ${podConfig.allowedStates.join(", ")}.`,
				});
				return;
			}
		}

		const safeDeliveryFee = isPickup
			? new Decimal(0)
			: new Decimal(Math.max(0, Number(deliveryFee) || 0));
		const safeCharges = new Decimal(Math.max(0, Number(productCharges) || 0));
		const safePodFee = new Decimal(Math.max(0, Number(podConfig.podFee) || 0));

		let validatedCoupon: ValidatedCouponResult | null = null;
		let couponDiscount = new Decimal(0);
		if (couponCode && String(couponCode).trim()) {
			try {
				validatedCoupon = await validateAndCalculateCoupon({
					code: String(couponCode),
					userId,
					items: couponLineItems,
					currency: "NGN",
					transaction,
				});
				couponDiscount = new Decimal(validatedCoupon.discountAmount);
			} catch (err: any) {
				await transaction.rollback();
				res.status(err instanceof CouponError ? err.statusCode : 400).json({
					message: err?.message || "Invalid coupon code.",
				});
				return;
			}
		}

		const totalAmount = Decimal.max(
			0,
			itemsSubtotal
				.plus(safeCharges)
				.plus(safeDeliveryFee)
				.plus(safePodFee)
				.minus(couponDiscount),
		)
			.toDecimalPlaces(2)
			.toNumber();

		if (podConfig.maxOrderAmount > 0 && totalAmount > podConfig.maxOrderAmount) {
			await transaction.rollback();
			res.status(400).json({
				message: `Pay on Delivery is capped at ₦${podConfig.maxOrderAmount.toLocaleString()} per order.`,
			});
			return;
		}

		const addressParts = [
			shippingAddress || userLoc.street,
			!isPickup ? userLoc.city : null,
			!isPickup ? userLoc.state : null,
			!isPickup ? userLoc.country : null,
		].filter(Boolean);
		const finalAddress =
			addressParts.join(", ") || "Pickup from KuduMart";

		const refId = `POD-${Date.now()}-${randomBytes(3).toString("hex").toUpperCase()}`;

		const order = await Order.create(
			{
				userId,
				totalAmount,
				refId,
				shippingAddress: finalAddress,
				paymentMethod: "pay_on_delivery",
				paymentStatus: "pending_delivery",
				couponId: validatedCoupon?.couponId || null,
				couponCode: validatedCoupon?.code || null,
				discountAmount: validatedCoupon?.discountAmount || 0,
			},
			{ transaction },
		);

		if (validatedCoupon) {
			await recordCouponRedemption({
				validated: validatedCoupon,
				userId,
				orderId: order.id,
				transaction,
			});
		}

		for (const item of cartItems) {
			const product: any = (item as any).product;
			if (product.type === "in_stock") {
				await product.update(
					{ quantity: Number(product.quantity ?? 0) - item.quantity },
					{ transaction },
				);
			}

			const unitPrice =
				product.discount_price && Number(product.discount_price) > 0
					? Number(product.discount_price)
					: Number(product.price || 0);

			await OrderItem.create(
				{
					vendorId: product.vendorId,
					orderId: order.id,
					product,
					quantity: item.quantity,
					dropshipProductId: (item as any).dropshipProductSkuId || null,
					price: unitPrice,
				},
				{ transaction },
			);

			// Notify vendor / admin (do NOT credit pendingWallet until POD cash/POS is collected!)
			const vendor = await User.findByPk(product.vendorId, { transaction });
			if (vendor) {
				await Notification.create(
					{
						userId: vendor.id,
						title: "New Pay on Delivery Order",
						type: "new_order",
						message: `New Pay on Delivery order (${order.trackingNumber}) for "${product.name}" (Qty ${item.quantity}). Payment of ₦${totalAmount.toLocaleString()} will be collected on delivery.`,
					},
					{ transaction },
				);
			} else {
				const admin = await Admin.findByPk(product.vendorId, { transaction });
				if (admin) {
					await Notification.create(
						{
							userId: admin.id,
							title: "New Pay on Delivery Order",
							type: "new_order",
							message: `New Pay on Delivery order (${order.trackingNumber}) placed for ₦${totalAmount.toLocaleString()}.`,
						},
						{ transaction },
					);
				}
			}
		}

		const payment = await Payment.create(
			{
				orderId: order.id,
				refId,
				amount: totalAmount,
				currency: "NGN",
				status: "pending",
				channel: "pay_on_delivery",
				paymentDate: new Date(),
			},
			{ transaction },
		);

		await Cart.destroy({ where: { userId }, transaction });

		await transaction.commit();

		res.status(201).json({
			message: "Pay on Delivery order placed successfully.",
			data: {
				order,
				payment,
			},
		});
	} catch (error: any) {
		await transaction.rollback();
		logger.error("Error placing Pay on Delivery order:", error);
		res.status(500).json({
			message: error?.message || "Failed to place Pay on Delivery order.",
		});
	}
};

async function settlePodOrder(
	orderId: string,
	actorLabel: string,
	restrictVendorId?: string,
): Promise<{ status: number; body: any }> {
	const sequelize = sequelizeService.connection!;
	const transaction = await sequelize.transaction();

	try {
		const order = await Order.findByPk(orderId, { transaction });
		if (!order) {
			await transaction.rollback();
			return { status: 404, body: { message: "Order not found." } };
		}

		if (order.paymentMethod !== "pay_on_delivery") {
			await transaction.rollback();
			return {
				status: 400,
				body: { message: "This order is not a Pay on Delivery order." },
			};
		}

		if (order.paymentStatus === "paid") {
			await transaction.rollback();
			return {
				status: 200,
				body: {
					message: "Pay on Delivery payment was already confirmed.",
					data: order,
				},
			};
		}

		const orderItems = await OrderItem.findAll({
			where: { orderId: order.id },
			transaction,
		});

		if (restrictVendorId) {
			const ownsItem = orderItems.some(
				(item: any) => String(item.vendorId) === String(restrictVendorId),
			);
			if (!ownsItem) {
				await transaction.rollback();
				return {
					status: 403,
					body: { message: "You do not have permission to confirm payment for this order." },
				};
			}
		}

		const collectedAt = new Date();
		await order.update(
			{
				paymentStatus: "paid",
				podCollectedAt: collectedAt,
				podCollectedBy: actorLabel,
			},
			{ transaction },
		);

		await Payment.update(
			{
				status: "success",
				paymentDate: collectedAt,
			},
			{
				where: { orderId: order.id },
				transaction,
			},
		);

		// Credit each vendor's pendingWallet now that cash/POS has been collected
		for (const item of orderItems) {
			const vendor = await User.findByPk((item as any).vendorId, { transaction });
			if (vendor) {
				const lineAmount = new Decimal((item as any).price || 0).times(
					(item as any).quantity || 1,
				);
				await vendor.update(
					{
						pendingWallet: new Decimal(vendor.pendingWallet || 0).plus(lineAmount),
					},
					{ transaction },
				);
			}
		}

		await Notification.create(
			{
				userId: order.userId,
				title: "Pay on Delivery Payment Confirmed",
				type: "order_paid",
				message: `Your Pay on Delivery payment of ₦${Number(order.totalAmount).toLocaleString()} for order ${order.trackingNumber} has been confirmed.`,
			},
			{ transaction },
		);

		await transaction.commit();

		return {
			status: 200,
			body: {
				message: "Pay on Delivery payment marked as collected.",
				data: order,
			},
		};
	} catch (error: any) {
		await transaction.rollback();
		logger.error("Error confirming Pay on Delivery payment:", error);
		return {
			status: 500,
			body: { message: error?.message || "Failed to confirm Pay on Delivery payment." },
		};
	}
}

export const confirmPodPaymentAdmin = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const orderId = String(req.params.orderId || "").trim();
	const admin = (req as any).admin || (req as any).user;
	const actorLabel = `admin:${admin?.email || admin?.id || "system"}`;
	const result = await settlePodOrder(orderId, actorLabel);
	res.status(result.status).json(result.body);
};

export const confirmPodPaymentVendor = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const orderId = String(req.params.orderId || "").trim();
	const vendorId = String((req as AuthenticatedRequest).user?.id || "");
	const actorLabel = `vendor:${vendorId}`;
	const result = await settlePodOrder(orderId, actorLabel, vendorId);
	res.status(result.status).json(result.body);
};
