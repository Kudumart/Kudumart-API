// src/controllers/userController.ts
import { Request, Response } from "express";
import User from "../models/user";
import { Op, Sequelize } from "sequelize";
import {
	generateOTP,
	initializePaystackPayment,
	initStripe,
	getStripePublicKey,
	splitPhoneNumber,
	verifyPayment,
} from "../utils/helpers";
import { sendMail } from "../services/mail.service";
import { emailTemplates } from "../utils/messages";
import JwtService from "../services/jwt.service";
import logger from "../middlewares/logger"; // Adjust the path to your logger.js
import {
	capitalizeFirstLetter,
	hasPurchasedProduct,
	getProductPurchaseType,
} from "../utils/helpers";
import OTP from "../models/otp";
import { AuthenticatedRequest, ProductData } from "../types/index";
import UserNotificationSetting from "../models/usernotificationsetting";
import Message from "../models/message";
import Product from "../models/product";
import Conversation from "../models/conversation";
import AuctionProduct from "../models/auctionproduct";
import Bid from "../models/bid";
import { io } from "../index";
import Cart from "../models/cart";
import ShowInterest from "../models/showinterest";
import PaymentGateway from "../models/paymentgateway";
import sequelizeService from "../services/sequelize.service";
import Order from "../models/order";
import OrderItem from "../models/orderitem";
import Payment from "../models/payment";
import Store from "../models/store";
import Currency from "../models/currency";
import Notification from "../models/notification";
import Transaction from "../models/transaction";
import SubscriptionPlan from "../models/subscriptionplan";
import VendorSubscription from "../models/vendorsubscription";
import SubCategory from "../models/subcategory";
import Admin from "../models/admin";
import {
	CouponError,
	CouponLineItem,
	recordCouponRedemption,
	validateAndCalculateCoupon,
	ValidatedCouponResult,
} from "../services/coupon.service";
import Category from "../models/category";
import SaveProduct from "../models/saveproduct";
import ReviewProduct from "../models/reviewproduct";
import crypto from "crypto";
import ProductReport from "../models/productreport";
import Withdrawal from "../models/withdrawal";
import Role from "../models/role";
import BlockedVendor from "../models/blockedvendor";
import KYC from "../models/kyc";
import BlockedProduct from "../models/blockedproduct";
import { sendPushNotificationSingle } from "../firebase/pushNotification";
import { PushNotificationTypes } from "../types/index";
import { createAuctionReminder } from "../services/reminder.service";
import ProductCharge from "../models/productcharge";
import Services from "../models/services";
import ServiceBookings from "../models/servicebookings";
import ServiceReviews from "../models/servicereview";
import ProductOffer from "../models/productoffer";
import Decimal from "decimal.js";
import {
	AddressChild,
	DropShippingService,
} from "../services/dropShipping.service";
import DropshipProducts from "../models/dropshipProducts";
import * as uuid from "uuid";
import { BadRequestError } from "../utils/ApiError";
import DropShippingCred from "../models/dropshippngCreds";

const dropShippingService = new DropShippingService();

export const logout = async (req: Request, res: Response): Promise<void> => {
	try {
		// Get the token from the request
		const token = JwtService.jwtGetToken(req);

		if (!token) {
			res.status(400).json({
				message: "Token not provided",
			});
			return;
		}

		// Blacklist the token to prevent further usage
		await JwtService.jwtBlacklistToken(token);

		res.status(200).json({
			message: "Logged out successfully.",
		});
	} catch (error) {
		logger.error(error);
		res.status(500).json({
			message: "Server error during logout.",
		});
	}
};

export const profile = async (req: Request, res: Response) => {
	try {
		const userId = (req as AuthenticatedRequest).user?.id; // Assuming the user ID is passed in the URL params

		const user = await User.findByPk(userId);
		if (!user) {
			res.status(404).json({ message: "User not found." });
			return;
		}

		res.status(200).json({
			message: "Profile retrieved successfully.",
			data: user,
		});
	} catch (error: any) {
		logger.error("Error retrieving user profile:", error);

		res.status(500).json({
			message: "Server error during retrieving profile.",
		});
	}
};

export const updateProfile = async (req: Request, res: Response) => {
	try {
		const { firstName, lastName, dateOfBirth, gender, location } = req.body;
		const userId = (req as AuthenticatedRequest).user?.id; // Assuming the user ID is passed in the URL params

		const user = await User.findByPk(userId);
		if (!user) {
			res.status(404).json({ message: "User not found." });
			return;
		}

		// Update user profile information
		user.firstName = firstName
			? capitalizeFirstLetter(firstName)
			: user.firstName;
		user.lastName = lastName ? capitalizeFirstLetter(lastName) : user.lastName;
		user.dateOfBirth = dateOfBirth || user.dateOfBirth;
		user.gender = gender || user.gender;
		user.location = location || user.location;

		await user.save();

		res.status(200).json({
			message: "Profile updated successfully.",
			data: user,
		});
	} catch (error: any) {
		logger.error("Error updating user profile:", error);

		res.status(500).json({
			message: "Server error during profile update.",
		});
	}
};

export const updateProfilePhoto = async (req: Request, res: Response) => {
	try {
		const { photo } = req.body;
		const userId = (req as AuthenticatedRequest).user?.id; // Assuming the user ID is passed in the URL params

		const user = await User.findByPk(userId);
		if (!user) {
			res.status(404).json({ message: "User not found." });
			return;
		}

		// Update user profile photo
		user.photo = photo || user.photo;

		await user.save();

		res.status(200).json({
			message: "Profile photo updated successfully.",
			data: user,
		});
	} catch (error: any) {
		logger.error("Error updating user profile photo:", error);

		res.status(500).json({
			message: "Server error during profile photo update.",
		});
	}
};

export const updatePassword = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const { oldPassword, newPassword, confirmNewPassword } = req.body;
	const userId = (req as AuthenticatedRequest).user?.id; // Using optional chaining to access userId

	try {
		// Find the user
		const user = await User.scope("auth").findByPk(userId);
		if (!user) {
			res.status(404).json({ message: "User not found." });
			return;
		}

		// Check if the old password is correct
		const isMatch = await user.checkPassword(oldPassword);
		if (!isMatch) {
			res.status(400).json({ message: "Old password is incorrect." });
			return;
		}

		// Update the password
		user.password = newPassword; // Hash the new password before saving
		await user.save();

		// Send password reset notification email
		const message = emailTemplates.passwordResetNotification(user);
		try {
			await sendMail(
				user.email,
				`${process.env.APP_NAME} - Password Reset Notification`,
				message,
			);
		} catch (emailError) {
			logger.error("Error sending email:", emailError); // Log error for internal use
		}

		// Send reset password notification
		const title = "Password Reset Request";
		const messageContent =
			"A password reset request was initiated for your account. If this wasn't you, please contact support.";
		const type = "reset_password";

		// Create the notification in the database
		const notification = await Notification.create({
			userId: user.id,
			title,
			message: messageContent,
			type,
		});

		res.status(200).json({
			message: "Password updated successfully.",
		});
	} catch (error) {
		logger.error(error);

		res.status(500).json({
			message: "Server error during password update.",
		});
	}
};

export const updateProfileEmail = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const userId = (req as AuthenticatedRequest).user?.id; // Authenticated user ID from middleware
	const { newEmail } = req.body;

	try {
		// Check if the current email matches the authenticated user's email
		const user = await User.findOne({ where: { id: userId } });

		if (!user) {
			res.status(404).json({ message: "User not found" });
			return;
		}

		// Check if the new email already exists for another user
		const existingUser = await User.findOne({ where: { email: newEmail } });

		if (existingUser) {
			res
				.status(400)
				.json({ message: "Email is already in use by another account" });
			return;
		}

		// Generate OTP for verification
		const otpCode = generateOTP();
		const otp = await OTP.upsert({
			userId: userId,
			otpCode: otpCode,
			expiresAt: new Date(Date.now() + 60 * 60 * 1000), // OTP expires in 1 hour
			purpose: "email_change",
			pendingValue: newEmail.trim().toLowerCase(),
		});

		// Send mail
		let message = emailTemplates.resendCode(user, otpCode, newEmail);
		try {
			await sendMail(
				user.email,
				`${process.env.APP_NAME} - Verify Your New Email Address`,
				message,
			);
		} catch (emailError) {
			logger.error("Error sending email:", emailError); // Log error for internal use
		}

		// Send response
		res.status(200).json({
			message: "New email verification code sent successfully",
			data: newEmail,
		});
	} catch (error) {
		logger.error("Error updating profile email:", error);
		res
			.status(500)
			.json({ message: "An error occurred while updating the email" });
	}
};

export const confirmEmailUpdate = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const userId = (req as AuthenticatedRequest).user?.id; // Authenticated user ID from middleware
	const { newEmail, otpCode } = req.body;

	try {
		// Check if the current email matches the authenticated user's email
		const user = await User.findOne({ where: { id: userId } });

		if (!user) {
			res.status(404).json({ message: "User not found" });
			return;
		}

		// Check if the new email already exists for another user
		const existingUser = await User.findOne({ where: { email: newEmail } });

		if (existingUser) {
			res
				.status(400)
				.json({ message: "Email is already in use by another account" });
			return;
		}

		// Check for the OTP
		const otpRecord = await OTP.findOne({
			where: {
				userId: user.id,
				otpCode,
				purpose: "email_change",
				pendingValue: newEmail.trim().toLowerCase(),
			},
		});
		if (!otpRecord) {
			res.status(400).json({ message: "Invalid OTP code." });
			return;
		}

		// Check if the OTP has expired
		if (!otpRecord.expiresAt || new Date() > otpRecord.expiresAt) {
			res.status(400).json({ message: "OTP has expired." });
			return;
		}

		// Update the user's email
		user.email = newEmail;
		await user.save();

		// Optionally delete the OTP record after successful verification
		await OTP.destroy({ where: { userId: user.id } });

		// Send mail
		let message = emailTemplates.emailAddressChanged(user);
		try {
			await sendMail(
				user.email,
				`${process.env.APP_NAME} - Email Address Changed`,
				message,
			);
		} catch (emailError) {
			logger.error("Error sending email:", emailError); // Log error for internal use
		}

		// Send a notification for becoming a vendor
		const title = "Email Address Updated";
		const messageContent = `Your email address has been successfully updated to ${newEmail}.`;
		const type = "update_email";

		// Create the notification in the database
		const notification = await Notification.create({
			userId: user.id,
			title,
			message: messageContent,
			type,
		});

		// Send response
		res.status(200).json({ message: "Email updated successfully" });
	} catch (error) {
		logger.error("Error updating profile email:", error);
		res
			.status(500)
			.json({ message: "An error occurred while updating the email" });
	}
};

export const updateProfilePhoneNumber = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const userId = (req as AuthenticatedRequest).user?.id; // Authenticated user ID from middleware
	const { newPhoneNumber } = req.body;

	try {
		// Check if the current user exists
		const user = await User.findOne({ where: { id: userId } });

		if (!user) {
			res.status(404).json({ message: "User not found" });
			return;
		}

		// Check if the new phone number already exists for another user
		const existingUser = await User.findOne({
			where: { phoneNumber: newPhoneNumber },
		});

		if (existingUser) {
			res
				.status(400)
				.json({ message: "Phone number is already in use by another account" });
			return;
		}

		// Update the user's phone number
		user.phoneNumber = newPhoneNumber;
		await user.save();

		// Send mail
		let message = emailTemplates.phoneNumberUpdated(user);
		try {
			await sendMail(
				user.email,
				`${process.env.APP_NAME} - Phone Number Updated`,
				message,
			);
		} catch (emailError) {
			logger.error("Error sending email:", emailError); // Log error for internal use
		}

		// Send a notification for becoming a vendor
		const title = "Phone Number Updated";
		const messageContent = `Your phone number has been successfully updated to ${newPhoneNumber}.`;
		const type = "update_phone";

		// Create the notification in the database
		const notification = await Notification.create({
			userId: user.id,
			title,
			message: messageContent,
			type,
		});

		// Send response
		res.status(200).json({ message: "Phone number updated successfully" });
	} catch (error) {
		logger.error("Error updating phone number:", error);
		res
			.status(500)
			.json({ message: "An error occurred while updating the phone number" });
	}
};

export const confirmPhoneNumberUpdate = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const userId = (req as AuthenticatedRequest).user?.id; // Authenticated user ID from middleware
	const { newPhoneNumber, otpCode } = req.body;

	try {
		// Check if the current user exists
		const user = await User.findOne({ where: { id: userId } });

		if (!user) {
			res.status(404).json({ message: "User not found" });
			return;
		}

		// Check if the new phone number already exists for another user
		const existingUser = await User.findOne({
			where: { phoneNumber: newPhoneNumber },
		});

		if (existingUser) {
			res
				.status(400)
				.json({ message: "Phone number is already in use by another account" });
			return;
		}

		// Check for the OTP
		const otpRecord = await OTP.findOne({
			where: { userId: user.id, otpCode },
		});
		if (!otpRecord) {
			res.status(400).json({ message: "Invalid OTP code." });
			return;
		}

		// Check if the OTP has expired
		if (!otpRecord.expiresAt || new Date() > otpRecord.expiresAt) {
			res.status(400).json({ message: "OTP has expired." });
			return;
		}

		// Update the user's phone number
		user.phoneNumber = newPhoneNumber;
		await user.save();

		// Optionally delete the OTP record after successful verification
		await OTP.destroy({ where: { userId: user.id } });

		// Send mail
		let message = emailTemplates.phoneNumberUpdated(user);
		try {
			await sendMail(
				user.email,
				`${process.env.APP_NAME} - Phone Number Updated`,
				message,
			);
		} catch (emailError) {
			logger.error("Error sending email:", emailError); // Log error for internal use
		}

		// Send a notification for becoming a vendor
		const title = "Phone Number Updated";
		const messageContent = `Your phone number has been successfully updated to ${newPhoneNumber}.`;
		const type = "update_phone";

		// Create the notification in the database
		const notification = await Notification.create({
			userId: user.id,
			title,
			message: messageContent,
			type,
		});

		// Send response
		res.status(200).json({ message: "Phone number updated successfully" });
	} catch (error) {
		logger.error("Error updating profile email:", error);
		res
			.status(500)
			.json({ message: "An error occurred while updating the email" });
	}
};

export const getUserNotificationSettings = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const userId = (req as AuthenticatedRequest).user?.id; // Get the authenticated user's ID

	try {
		// Step 1: Retrieve the user's notification settings
		const userSettings = await UserNotificationSetting.findOne({
			where: { userId },
			attributes: ["hotDeals", "auctionProducts", "subscription"], // Include only relevant fields
		});

		// Step 2: Check if settings exist
		if (!userSettings) {
			res.status(404).json({
				message: "Notification settings not found for the user.",
			});
			return;
		}

		// Step 3: Send the settings as a response
		res.status(200).json({
			message: "Notification settings retrieved successfully.",
			settings: userSettings,
		});
	} catch (error) {
		res.status(500).json({
			message: "Error retrieving notification settings.",
		});
	}
};

export const updateUserNotificationSettings = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const userId = (req as AuthenticatedRequest).user?.id; // Get the authenticated user's ID
	const { hotDeals, auctionProducts, subscription } = req.body; // These values will be passed from the frontend

	// Step 1: Validate the notification settings
	if (
		typeof hotDeals !== "boolean" ||
		typeof auctionProducts !== "boolean" ||
		typeof subscription !== "boolean"
	) {
		res.status(400).json({
			message:
				"All notification settings (hotDeals, auctionProducts, subscription) must be boolean values.",
		});
		return;
	}

	try {
		// Step 2: Check if the user already has notification settings
		const userSettings = await UserNotificationSetting.findOne({
			where: { userId },
		});

		if (userSettings) {
			// Step 3: Update notification settings
			await userSettings.update({
				hotDeals,
				auctionProducts,
				subscription,
			});

			res
				.status(200)
				.json({ message: "Notification settings updated successfully." });
		} else {
			// Step 4: If the settings don't exist (this shouldn't happen since they are created on signup), create them
			await UserNotificationSetting.create({
				userId,
				hotDeals,
				auctionProducts,
				subscription,
			});

			res
				.status(200)
				.json({ message: "Notification settings created successfully." });
		}
	} catch (error: any) {
		logger.error(error);
		res.status(500).json({
			message: error.message || "Error updating notification settings.",
		});
	}
};

export const getConversations = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const userId = (req as AuthenticatedRequest).user?.id; // Get the authenticated user's ID

	if (!userId) {
		res
			.status(400)
			.json({ message: "User ID is required and user must be authenticated" });
		return;
	}

	try {
		// Fetch all conversations where the user is either the sender or the receiver
		const conversations = await Conversation.findAll({
			where: {
				[Op.or]: [{ senderId: userId }, { receiverId: userId }],
			},
			include: [
				{
					model: User,
					as: "senderUser", // Assuming senderId references the User model
					attributes: [
						"id",
						"firstName",
						"lastName",
						"email",
						"phoneNumber",
						"photo",
					], // Modify attributes as needed
				},
				{
					model: User,
					as: "receiverUser", // Assuming receiverId references the User model
					attributes: [
						"id",
						"firstName",
						"lastName",
						"email",
						"phoneNumber",
						"photo",
					], // Modify attributes as needed
				},
				{
					model: Product,
					as: "product",
					attributes: ["id", "name"], // Modify attributes as needed
				},
				{
					model: Message,
					as: "message",
					limit: 1, // Limit to 1 message to get the last one
					order: [["createdAt", "DESC"]], // Order by createdAt in descending order to get the latest message
					attributes: ["id", "content", "fileUrl", "createdAt", "isRead"], // Modify attributes as needed
				},
			],
			attributes: {
				include: [
					[
						Sequelize.literal(`
              (SELECT COUNT(*) 
               FROM messages 
               WHERE messages.conversationId = Conversation.id 
                 AND messages.userId != '${userId}' 
                 AND messages.isRead = 0
              )
            `),
						"unreadMessagesCount",
					],
				],
			},
			order: [["updatedAt", "DESC"]],
		});

		res.status(200).json({
			message: "Conversations fetched successfully",
			data: conversations,
		});
	} catch (error: any) {
		logger.error("Error fetching conversations:", error);
		res.status(500).json({ message: error.message || "Internal server error" });
	}
};

export const getAllConversationMessages = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const userId = (req as AuthenticatedRequest).user?.id; // Get the authenticated user's ID

	try {
		const { conversationId } = req.query;

		// Validate that conversationId is provided
		if (!conversationId) {
			res.status(400).json({ message: "Conversation ID is required." });
			return;
		}

		// Fetch the conversation with related messages, users, and product
		const conversation = await Conversation.findOne({
			where: {
				id: conversationId,
				[Op.or]: [{ senderId: userId }, { receiverId: userId }],
			},
			include: [
				{
					model: Message,
					as: "message", // Ensure this matches your Sequelize model alias
					include: [
						{
							model: User,
							as: "user", // Alias for sender relationship
							attributes: ["id", "firstName", "lastName", "email"],
						},
					],
				},
				{
					model: Product,
					as: "product",
					attributes: ["id", "name", "price"],
				},
			],
			order: [[{ model: Message, as: "message" }, "createdAt", "ASC"]], // Order messages by creation date
		});

		if (!conversation) {
			res
				.status(404)
				.json({ message: "No conversation found with the given ID." });
			return;
		}

		// Mark messages not sent by the user as read
		await Message.update(
			{ isRead: true },
			{
				where: {
					conversationId,
					userId: { [Op.ne]: userId }, // Not equal to userId
					isRead: false, // Only update unread messages
				},
			},
		);

		res.status(200).json({ data: conversation });
	} catch (error: any) {
		logger.error("Error fetching conversation messages:", error);
		res.status(500).json({
			message: "An error occurred while retrieving conversation messages.",
			error: error.message,
		});
	}
};

export const sendMessageHandler = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const userId = (req as AuthenticatedRequest).user?.id; // Get the authenticated user's ID

	// Ensure userId is defined
	if (!userId) {
		res.status(400).json({
			message: "Sender ID is required and user must be authenticated",
		});
		return;
	}

	const { productId, receiverId, content, fileUrl } = req.body;
	const cleanContent = typeof content === "string" ? content.trim() : "";

	if (!cleanContent && !fileUrl) {
		res.status(400).json({ message: "Message content cannot be empty" });
		return;
	}

	// Prevent user from sending a message to themselves
	if (userId === receiverId) {
		res.status(400).json({ message: "You cannot send a message to yourself" });
		return;
	}

	// Block check: if receiver is a vendor and sender has blocked them
	const receiver = await User.findByPk(receiverId);
	if (receiver && receiver.accountType === "Vendor") {
		const blocked = await BlockedVendor.findOne({
			where: { userId, vendorId: receiverId },
		});
		if (blocked) {
			res.status(403).json({ message: "You have blocked this vendor." });
			return;
		}
	}

	try {
		// Find the product by its ID
		const product = await Product.findByPk(productId);

		// Check if the product exists
		if (!product) {
			res.status(404).json({ message: "Product not found" });
			return;
		}

		const user = await User.findByPk(receiverId);

		if (!user) {
			res.status(404).json({ message: "User not found" });
			return;
		}

		// Find an existing conversation between sender and receiver or create a new one
		let conversation = await Conversation.findOne({
			where: {
				[Op.or]: [
					{ senderId: userId, receiverId: receiverId },
					{ senderId: receiverId, receiverId: userId },
				],
				productId,
			},
		});

		// A new product conversation must be addressed to that product's vendor.
		// Existing participants can continue replying to each other.
		if (!conversation && String(product.vendorId) !== String(receiverId)) {
			res.status(403).json({
				message: "New product conversations can only be started with the seller.",
			});
			return;
		}

		// If no conversation exists, create a new one
		if (!conversation) {
			conversation = await Conversation.create({
				senderId: userId,
				receiverId,
				productId,
			});
		}

		// Call the sendMessage function to save the message
		const message = await saveMessage(
			conversation.id,
			userId,
			cleanContent,
			fileUrl,
		);

		if (!message) {
			res.status(500).json({ message: "Failed to send message" });
			return;
		}

		const sender = await User.findByPk(userId, {
			attributes: ["id", "firstName", "lastName"],
		});
		const senderName = [sender?.firstName, sender?.lastName]
			.filter(Boolean)
			.join(" ") || "A KuduMart user";
		try {
			await Notification.create({
				userId: receiverId,
				title: "New Message",
				message: `${senderName} sent you a message about "${product.name}".`,
				type: "NEW_MESSAGE",
				isRead: false,
			});
		} catch (notificationError) {
			logger.error("Error creating message notification:", notificationError);
		}

		if (receiver?.fcmToken) {
			// Send push notification to the receiver
			const notificationMessage = {
				notification: {
					title: "New Message",
					body: `You have a new message from ${senderName} for product ${product.name}`,
				},
				data: {
					conversationId: conversation.id,
					messageId: message.id,
					type: PushNotificationTypes.NEW_MESSAGE,
				},
				token: receiver.fcmToken, // FCM token of the receiver
			};

			try {
				await sendPushNotificationSingle(notificationMessage);
			} catch (error) {
				logger.error("Error sending push notification:", error);
			}
		}

		res
			.status(200)
			.json({ message: "Message sent successfully", data: message });
	} catch (error) {
		logger.error("Error sending message:", error);
		res.status(500).json({ message: "Internal server error" });
	}
};

export const saveMessage = async (
	conversationId: string,
	userId: string,
	content: string,
	fileUrl: string,
): Promise<Message | null> => {
	try {
		// Save message to the database
		const message = await Message.create({
			conversationId,
			userId,
			content,
			fileUrl,
		});
		await Conversation.update(
			{ updatedAt: new Date() },
			{ where: { id: conversationId }, silent: true },
		);

		// Return the created message
		return message;
	} catch (error) {
		logger.error("Error creating message:", error);
		return null; // Return null or throw a custom error based on your needs
	}
};

export const deleteMessageHandler = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const userId = (req as AuthenticatedRequest).user?.id; // Get the authenticated user's ID

	// Ensure userId is defined
	if (!userId) {
		res.status(400).json({
			message: "Sender ID is required and user must be authenticated",
		});
		return;
	}

	const messageId = req.query.messageId as string; // Get the message ID from the URL

	try {
		// Find the message by its ID
		const message = await Message.findOne({
			where: { id: messageId },
			include: [{
				model: Conversation,
				as: "conversation",
				where: { [Op.or]: [{ senderId: userId }, { receiverId: userId }] },
				required: true,
			}],
		});

		// Check if the message exists
		if (!message) {
			res.status(404).json({ message: "Message not found" });
			return;
		}

		// Ensure the message was sent by the authenticated user
		if (message.userId !== userId) {
			res
				.status(403)
				.json({ message: "You can only delete your own messages" });
			return;
		}

		// Delete the message
		await message.destroy();

		res.status(200).json({ message: "Message deleted successfully" });
	} catch (error) {
		logger.error("Error deleting message:", error);
		res.status(500).json({ message: "Internal server error" });
	}
};

export const markAsReadHandler = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const userId = (req as AuthenticatedRequest).user?.id; // Get the authenticated user's ID

	// Ensure userId is defined
	if (!userId) {
		res.status(400).json({ message: "User must be authenticated" });
		return;
	}

	const messageId = req.query.messageId as string; // Get the message ID from the URL

	try {
		// Find the message by its ID
		const message = await Message.findOne({
			where: { id: messageId },
			include: [{
				model: Conversation,
				as: "conversation",
				where: { [Op.or]: [{ senderId: userId }, { receiverId: userId }] },
				required: true,
			}],
		});

		// Check if the message exists
		if (!message) {
			res.status(404).json({ message: "Message not found" });
			return;
		}

		// Ensure the message is for the authenticated user (i.e., the receiver)
		if (message.userId === userId) {
			res
				.status(403)
				.json({ message: "You can only mark your received messages as read" });
			return;
		}

		// Mark the message as read
		message.isRead = true;
		await message.save();

		res.status(200).json({ message: "Message marked as read", data: message });
	} catch (error) {
		logger.error("Error marking message as read:", error);
		res.status(500).json({ message: "Internal server error" });
	}
};

// Cart
export const addItemToCart = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const userId = (req as AuthenticatedRequest).user?.id; // Get the authenticated user's ID

	if (!userId) {
		res.status(400).json({ message: "User must be authenticated" });
		return;
	}

	const { productId, quantity, dropshipProductSkuId, dropshipProductSkuAttr } =
		req.body;

	try {
		// Find the product by productId and include vendor, currency, sub_category and category details
		const product = await Product.findByPk(productId, {
			attributes: ["vendorId", "name", "quantity", "type", "categoryId", "variants"],
			include: [
				{
					model: Store,
					as: "store",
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
					include: [
						{
							model: Category,
							as: "category",
							attributes: ["id", "name"],
						},
					],
				},
			],
		});

		if (
			product?.type === "dropship" &&
			(!dropshipProductSkuId || !dropshipProductSkuAttr)
		) {
			res.status(400).json({
				message:
					"Dropship product SKU ID and attribute are required for dropship products.",
			});

			return;
		}

		if (!product || !product.store || !product.store.currency) {
			res
				.status(404)
				.json({ message: "Product not found or invalid currency data" });
			return;
		}

		if (getProductPurchaseType(product as any) === "offer") {
			res.status(400).json({
				message: "This item is not available for direct purchase. Please request an offer instead.",
			});
			return;
		}

		const { vendorId, name } = product;
		const productCurrency = product.store.currency;
		const requestedQuantity = Number(quantity || 1);
		let availableQuantity = Number(product.quantity ?? 0);

		if (String(vendorId) === String(userId)) {
			res.status(400).json({ message: "You cannot purchase your own product." });
			return;
		}

		if (product.type === "dropship") {
			const variant = product.variants?.find(
				(value) => String(value.sku_id) === String(dropshipProductSkuId),
			);
			if (!variant) {
				res.status(400).json({ message: "The selected product option is no longer available." });
				return;
			}
			availableQuantity = Number(variant.sku_available_stock ?? 0);
		}

		// Ensure product currency is either $, #, or ₦
		const allowedCurrencies = ["$", "#", "₦"];
		if (!allowedCurrencies.includes(productCurrency.symbol)) {
			res.status(400).json({
				message: `Only products with currencies ${allowedCurrencies.join(
					", ",
				)} are allowed.`,
			});
			return;
		}

		// Check if vendorId exists in the User table (Vendor)
		const vendor = await User.findByPk(vendorId);

		// Check if vendorId exists in the Admin table
		const admin = await Admin.findByPk(vendorId);

		if (!vendor && !admin) {
			res.status(404).json({ message: "Owner not found" });
			return;
		}

		// If it's a vendor, ensure they are verified
		if (vendor && !vendor.isVerified) {
			res.status(400).json({
				message: "Cannot add item to cart. Vendor is not verified.",
			});
			return;
		}

		// Ensure the requested quantity doesn't exceed available quantity
		if (requestedQuantity > availableQuantity) {
			res.status(400).json({
				message: `Sorry, only ${availableQuantity} of this product is available. Please reduce the quantity.`,
			});
			return;
		}

		// Check if the user has an existing cart
		const existingCartItems = await Cart.findAll({
			where: { userId },
			include: [
				{
					model: Product,
					as: "product",
					include: [
						{
							model: Store,
							as: "store",
							include: [
								{
									model: Currency,
									as: "currency",
									attributes: ["name", "symbol"],
								},
							],
						},
					],
				},
			],
		});

		if (existingCartItems.length > 0) {
			// Extract the currency of the first item in the cart
			const existingCartItem = existingCartItems[0];
			const existingProduct = existingCartItem.product;

			if (
				!existingProduct ||
				!existingProduct.store ||
				!existingProduct.store.currency
			) {
				throw new Error(
					"Cart contains invalid product or currency information.",
				);
			}

			const existingCurrency = existingProduct.store.currency;

			// Check if the currency matches
			if (
				existingCurrency.name !== productCurrency.name ||
				existingCurrency.symbol !== productCurrency.symbol
			) {
				res.status(400).json({
					message: `Your cart contains products in ${existingCurrency.name}. Please clear your cart before adding items in ${productCurrency.name}.`,
				});
				return;
			}
		}

		// Check if the product is already in the user's cart
		const existingCartItem = await Cart.findOne({
			where: {
				userId,
				productId,
				...(product.type === "dropship" && {
					dropshipProductSkuId: String(dropshipProductSkuId),
				}),
			},
		});

		if (existingCartItem) {
			// If the item is already in the cart, check if the new quantity exceeds the available quantity
			const totalQuantity = existingCartItem.quantity + requestedQuantity;

			if (totalQuantity > availableQuantity) {
				res.status(400).json({
					message: `Sorry, you can't add more than ${availableQuantity} of this product to your cart. Please reduce the quantity.`,
				});
				return;
			}

			// If the quantity is valid, update the cart with the new quantity
			existingCartItem.quantity = totalQuantity;
			await existingCartItem.save();
		} else {
			const title = "Product Added to Cart";
			const message = `You have successfully added "${product.name}" to your cart.`;
			const type = "add_to_cart";

			// Create the notification in the database
			const notification = await Notification.create({
				userId,
				title,
				message,
				type,
			});

			// Add a new item to the cart
			await Cart.create({
				userId,
				productId,
				quantity: requestedQuantity,
				productType: product.type,
				...(dropshipProductSkuAttr && { dropshipProductSkuAttr }),
				...(dropshipProductSkuId && {
					dropshipProductSkuId: String(dropshipProductSkuId),
				}),
			});
		}

		res.status(200).json({ message: "Item added to cart successfully." });
	} catch (error: any) {
		logger.error(error);
		res
			.status(500)
			.json({ message: error.message || "Error adding item to cart." });
	}
};

export const updateCartItem = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const userId = (req as AuthenticatedRequest).user?.id;
	if (!userId) {
		res.status(400).json({ message: "User must be authenticated" });
		return;
	}
	const { cartId, quantity } = req.body;

	try {
		const cartItem = await Cart.findOne({
			where: { id: cartId, userId },
			include: [
				{
					model: Product, // Assuming you have a 'Product' model associated with 'Cart'
					as: "product", // Alias used in the association
					include: [
						{
							model: Store,
							as: "store", // Store model that has the 'currency'
							include: [
								{
									model: Currency,
									as: "currency", // Currency associated with the store
									attributes: ["name", "symbol"],
								},
							],
						},
					],
				},
			],
		});

		if (!cartItem || !cartItem.product) {
			res.status(404).json({ message: "Cart item or product not found." });
			return;
		}

		const { product } = cartItem;
		let availableQuantity = Number(product.quantity ?? 0);
		if (cartItem.productType === "dropship" || product.type === "dropship") {
			const variant = product.variants?.find(
				(value) => String(value.sku_id) === String(cartItem.dropshipProductSkuId),
			);
			if (!variant) {
				res.status(400).json({ message: "The selected product option is no longer available." });
				return;
			}
			availableQuantity = Number(variant.sku_available_stock ?? 0);
		}

		// Ensure the requested quantity doesn't exceed available quantity
		if (quantity > availableQuantity) {
			res.status(400).json({
				message: `Sorry, only ${availableQuantity} of this product is available. Please reduce the quantity.`,
			});
			return;
		}

		// Update the cart item quantity if stock is sufficient
		cartItem.quantity = quantity;
		await cartItem.save();

		res.status(200).json({ message: "Cart item updated successfully." });
	} catch (error: any) {
		logger.error(error);
		res
			.status(500)
			.json({ message: error.message || "Error updating cart item." });
	}
};

export const removeCartItem = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const userId = (req as AuthenticatedRequest).user?.id; // Get the authenticated user's ID

	// Ensure userId is defined
	if (!userId) {
		res.status(400).json({ message: "User must be authenticated" });
		return;
	}

	const { cartId } = req.query;

	try {
		const cartItem = await Cart.findOne({
			where: { userId, id: cartId },
		});

		if (!cartItem) {
			res.status(404).json({ message: "Cart item not found." });
			return;
		}

		await cartItem.destroy();

		res.status(200).json({ message: "Cart item removed successfully." });
	} catch (error: any) {
		logger.error(error);
		res
			.status(500)
			.json({ message: error.message || "Error removing cart item." });
	}
};

export const getCartContents = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const userId = (req as AuthenticatedRequest).user?.id; // Get the authenticated user's ID

	try {
		const cartItems = await Cart.findAll({
			where: { userId },
			include: [
				{
					model: User,
					as: "user",
				},
				{
					model: Product,
					as: "product",
					include: [
						{
							model: Store,
							as: "store",
							attributes: ["name"],
							include: [
								{
									model: Currency,
									as: "currency",
									attributes: ["name", "symbol"],
								},
							],
						},
					],
				},
			],
		});

		res.status(200).json({ data: cartItems });
	} catch (error: any) {
		logger.error(error);
		res
			.status(500)
			.json({ message: error.message || "Error fetching cart contents." });
	}
};

export const clearCart = async (req: Request, res: Response): Promise<void> => {
	const userId = (req as AuthenticatedRequest).user?.id; // Get the authenticated user's ID

	try {
		await Cart.destroy({ where: { userId } });

		res.status(200).json({ message: "Cart cleared successfully." });
	} catch (error: any) {
		logger.error(error);
		res.status(500).json({ message: error.message || "Error clearing cart." });
	}
};

export const getCartCharges = async (req: Request, res: Response) => {
	try {
		const charges = await ProductCharge.findAll({
			where: { is_active: true },
			attributes: [
				"id",
				"name",
				"description",
				"calculation_type",
				"charge_currency",
				"charge_amount",
				"charge_percentage",
				"minimum_product_amount",
				"maximum_product_amount",
			],
		});

		res.status(200).json({
			message: "Product charges fetched successfully",
			data: charges,
		});
	} catch (error: any) {
		logger.error("Error fetching product charges:", error);
		res.status(500).json({
			message: "An error occurred while fetching product charges",
		});
	}
};

export const getActivePaymentGateways = async (
	req: Request,
	res: Response,
): Promise<void> => {
	try {
		// Query for active payment gateways
		const gateways = await PaymentGateway.findAll({
			where: {
				isActive: true,
			},
		});

		const formattedGateways = gateways.map((gw) => {
			const gwObj = gw.toJSON();
			let publicKey = gwObj.publicKey;
			let secretKey = gwObj.secretKey;
			if (gwObj.name.toLowerCase().includes("paystack")) {
				publicKey = process.env.PAYSTACK_PUBLIC_KEY || publicKey;
				secretKey = process.env.PAYSTACK_SECRET_KEY || secretKey;
			}
			if (gwObj.name.toLowerCase().includes("stripe")) {
				publicKey = process.env.STRIPE_PUBLIC_KEY || publicKey;
				secretKey = process.env.STRIPE_SECRET_KEY || secretKey;
			}
			return { id: gwObj.id, name: gwObj.name, publicKey, secretKey, isActive: gwObj.isActive };
		});

		if (!formattedGateways.length) {
			formattedGateways.push({
				id: "paystack-default",
				name: "Paystack",
				publicKey: process.env.PAYSTACK_PUBLIC_KEY || "",
				secretKey: process.env.PAYSTACK_SECRET_KEY || "",
				isActive: true,
			} as any);
		}

		formattedGateways.sort((a: any, b: any) => {
			if (a.name.toLowerCase().includes("paystack")) return -1;
			if (b.name.toLowerCase().includes("paystack")) return 1;
			return 0;
		});

		res.status(200).json({
			message: "Active payment gateways fetched successfully",
			data: formattedGateways,
		});
	} catch (error: any) {
		logger.error("Error fetching active payment gateways:", error);
		res.status(500).json({
			message: "An error occurred while fetching the active payment gateways",
		});
	}
};

async function getTotalAliexpressDeliveryFee(
	dropShippedProducts: Cart[],
	shipToCountryCode: string,
	user: User,
) {
	try {
		let totalDeliveryFee = [];

		if (dropShippedProducts.length > 0) {
			totalDeliveryFee = await Promise.all(
				dropShippedProducts.map(async (cartItem) => {
					const product = cartItem.product;

					if (!product) {
						throw new Error(`Product with ID ${cartItem.productId} not found`);
					}

					const deliveryFee = await dropShippingService.calculateDeliveryFee(
						product.vendorId!,
						{
							sku_id: String(cartItem.dropshipProductSkuId),
							ship_to_country_code: shipToCountryCode,
							ship_to_city_code: user.location?.city,
							ship_to_province_code: user.location?.state,
							//@ts-ignore
							product_id: product.dropshipDetails?.dropshipProductId,
							product_num: cartItem.quantity,
							//@ts-ignore
							price_currency: shipToCountryCode === "NG" ? "NGN" : "USD",
						},
					);

					const options =
						deliveryFee.aliexpress_ds_freight_query_response?.result
							?.delivery_options?.delivery_option_d_t_o;
					const availableOptions = (Array.isArray(options) ? options : [])
						.map((option) => ({
							option,
							fee: Number(option.shipping_fee_cent),
						}))
						.filter(({ fee }) => Number.isFinite(fee) && fee >= 0)
						.sort((left, right) => left.fee - right.fee);

					if (!availableOptions.length) {
						throw new BadRequestError(
							`No AliExpress delivery option is available for ${product.name} to this address.`,
						);
					}

					return { deliveryFee: availableOptions[0].fee };
				}),
			);
		} else {
			totalDeliveryFee = [{ deliveryFee: 0 }];
		}

		const summedDeliveryFee = totalDeliveryFee.reduce(
			(accumulator, current) =>
				new Decimal(accumulator).plus(new Decimal(current.deliveryFee)),
			new Decimal(0),
		);

		return summedDeliveryFee.div(100).toNearest(0.01).toNumber();
	} catch (error) {
		logger.error("Error calculating total Aliexpress delivery fee:", error);
		throw error;
	}
}

const normalizeDeliveryArea = (value: unknown) =>
	String(value ?? "")
		.trim()
		.toLowerCase()
		.replace(/\b(state|province|region)\b/g, "")
		.replace(/[^a-z0-9]+/g, " ")
		.replace(/\s+/g, " ");

const normalizeDeliveryCountry = (value: unknown) => {
	const country = normalizeDeliveryArea(value).replace(
		/^(?:all of|all|entire|nationwide)\s+/,
		"",
	);
	const aliases: Record<string, string> = {
		ng: "nigeria",
		nga: "nigeria",
		nigeria: "nigeria",
		us: "united states",
		usa: "united states",
		"united states of america": "united states",
		gb: "united kingdom",
		uk: "united kingdom",
		"great britain": "united kingdom",
	};
	return aliases[country] || country;
};

/**
 * Store delivery options are configured per destination city. Charge each
 * marketplace store once, even when the cart contains multiple items from it.
 */
async function getTotalMarketplaceDeliveryFee(
	cartItems: Cart[],
	user: User,
	shipToCountryCode?: string,
): Promise<number> {
	const marketplaceProductIds = Array.from(
		new Set(
			cartItems
				.filter((item) => item.productType !== "dropship")
				.map((item) => item.productId)
				.filter(Boolean),
		),
	);

	if (marketplaceProductIds.length === 0) return 0;

	const products = await Product.findAll({
		where: { id: { [Op.in]: marketplaceProductIds } },
		attributes: ["id", "storeId"],
		include: [
			{
				model: Store,
				as: "store",
				attributes: ["id", "name", "deliveryOptions"],
				required: true,
			},
		],
	});

	const destinations = new Set(
		[
			user.location?.city,
			user.location?.state,
			user.location?.country,
		]
			.map(normalizeDeliveryArea)
			.filter(Boolean),
	);
	// The checkout country is explicit and current. Prefer it over older profile
	// records, which may contain a city/state value in the country field.
	const targetCountry = normalizeDeliveryCountry(
		shipToCountryCode || user.location?.country,
	);
	const stores = new Map<string, Store>();
	for (const product of products) {
		if (product.store) stores.set(product.store.id, product.store);
	}
	if (products.length !== marketplaceProductIds.length) {
		throw new BadRequestError(
			"One or more products no longer have an active store. Review your cart and try again.",
		);
	}

	let total = new Decimal(0);
	for (const store of stores.values()) {
		const options = Array.isArray(store.deliveryOptions)
			? store.deliveryOptions
			: [];
		const matchingOptions = options
			.map((candidate, index) => {
				const area = normalizeDeliveryArea(candidate?.city);
				const rawScope = String(candidate?.scope || "").trim().toLowerCase();
				const scope = ["nationwide", "entire country", "all country"].includes(
					rawScope,
				)
					? "country"
					: rawScope;
				const candidateCity = normalizeDeliveryArea(candidate?.city);
				const candidateState = normalizeDeliveryArea(
					candidate?.state || candidate?.city,
				);
				const candidateCountry = normalizeDeliveryCountry(
					candidate?.countryCode || candidate?.country || candidate?.city,
				);
				// Some existing storefront records predate structured coverage. The
				// nationwide UI stored `city: "Nigeria"`; some of those rows retained
				// the default city scope. Treat that shape as country-wide so existing
				// vendor rates keep working.
				const candidateCityIsCountry = Boolean(
					candidateCountry &&
						normalizeDeliveryCountry(candidate?.city) === candidateCountry,
				);
				const isImplicitCountryScope = Boolean(
					candidateCountry &&
						targetCountry &&
						candidateCountry === targetCountry &&
						candidateCityIsCountry,
				);
				let matches = false;
				let specificity = 0;
				if (scope === "city" && !isImplicitCountryScope) {
					matches =
						candidateCity === normalizeDeliveryArea(user.location?.city);
					specificity = 3;
				}
				if (scope === "state") {
					matches =
						candidateState === normalizeDeliveryArea(user.location?.state);
					specificity = 2;
				}
				if (scope === "country" || isImplicitCountryScope) {
					matches = Boolean(
						candidateCountry && targetCountry && candidateCountry === targetCountry,
					);
					specificity = 1;
				}
				if (!scope) {
					const isGenericNationwide = [
						"all",
						"nationwide",
						"anywhere",
					].includes(area);
					const isCountryWide = [
						`all of ${targetCountry}`,
						`all ${targetCountry}`,
					].includes(area);
					matches =
						destinations.has(area) || isGenericNationwide || isCountryWide;
					specificity = destinations.has(area) ? 2 : 1;
				}
				return { candidate, index, matches, specificity };
			})
			.filter(({ matches }) => matches)
			.sort((left, right) =>
				right.specificity - left.specificity || left.index - right.index,
			);
		const option = matchingOptions[0]?.candidate;

		if (!option) {
			throw new BadRequestError(
				`${store.name} does not have a delivery rate for ${user.location?.city}. Choose pickup or contact the seller.`,
			);
		}

		if (option.price === null || option.price === undefined || String(option.price).trim() === "") {
			throw new Error(`Invalid delivery rate configured for ${store.name}`);
		}
		const price = Number(option.price);
		if (!Number.isFinite(price) || price < 0) {
			throw new Error(`Invalid delivery rate configured for ${store.name}`);
		}
		total = total.plus(price);
	}

	return total.toNearest(0.01).toNumber();
}

async function getTotalDeliveryFee(
	cartItems: Cart[],
	shipToCountryCode: string,
	user: User,
	deliveryMethod: "delivery" | "pickup" = "delivery",
): Promise<number> {
	if (deliveryMethod === "pickup") return 0;

	const dropshipItems = cartItems.filter(
		(item) => item.productType === "dropship",
	);
	const [dropshipFee, marketplaceFee] = await Promise.all([
		getTotalAliexpressDeliveryFee(dropshipItems, shipToCountryCode, user),
		getTotalMarketplaceDeliveryFee(cartItems, user, shipToCountryCode),
	]);

	return new Decimal(dropshipFee)
		.plus(marketplaceFee)
		.toNearest(0.01)
		.toNumber();
}

export const getAliexpressAddressOptions = async (
	req: Request,
	res: Response,
): Promise<void> => {
	// const userId = (req as AuthenticatedRequest).user?.id; // Get the authenticated user's ID

	const shipToCountryCode = req.query.shipToCountryCode as string;

	if (!shipToCountryCode) {
		res.status(400).json({ message: "Ship to country code is required" });
		return;
	}

	if (
		shipToCountryCode !== "NG" &&
		shipToCountryCode !== "US" &&
		shipToCountryCode !== "UK"
	) {
		res
			.status(400)
			.json({ message: "Ship to country code must be either NG, US, or UK" });
		return;
	}

	try {
		// const userCart = await Cart.findAll({
		// 	where: { userId },
		// 	include: [
		// 		{
		// 			model: Product,
		// 			as: "product",
		// 			attributes: ["id", "vendorId", "name", "price"],
		// 			include: [
		// 				{
		// 					model: DropshipProducts,
		// 					as: "dropshipDetails",
		// 				},
		// 			],
		// 		},
		// 	],
		// });
		//
		// const vendorIds = Array.from(
		// 	new Set(
		// 		userCart
		// 			.filter((item) => item.productType === "dropship")
		// 			.map((item) => item.product?.vendorId),
		// 	),
		// );
		//
		// if (vendorIds.length === 0) {
		// 	res.status(400).json({ message: "No dropshipped products in cart" });
		// 	return;
		// }

		const vendorCred = await DropShippingCred.findOne({
			where: { expireTime: { [Op.gt]: new Date() } },
		});

		if (!vendorCred) {
			res
				.status(400)
				.json({ message: "No valid dropshipping credentials found" });
			return;
		}

		if (!vendorCred.vendorId) {
			res.status(400).json({
				message: "No valid vendor ID found in dropshipping credentials",
			});
			return;
		}

		const addressOptions = await dropShippingService.getAddressSuggestions(
			vendorCred.vendorId,
			{
				countryCode: shipToCountryCode,
				language: "en",
				isMultiLanguage: true,
			},
		);

		res.status(200).json({
			message: "Aliexpress address options fetched successfully",
			data: {
				...addressOptions,
				children: JSON.parse(
					//@ts-ignore
					addressOptions.children,
				) as AddressChild[],
			},
		});
	} catch (error: any) {
		logger.error("Error fetching Aliexpress address options:", error);
		res.status(500).json({
			message: "An error occurred while fetching Aliexpress address options",
		});
	}
};

export const calculateAliexpressDeliveryFee = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const userId = (req as AuthenticatedRequest).user?.id; // Get the authenticated user's ID

	// const curreny = req.query.currency as string;
	const shipToCountryCode = req.query.shipToCountryCode as string;
	const requestedCartItemIds = String(req.query.cartItemIds || "")
		.split(",")
		.map((id) => id.trim())
		.filter(Boolean);
	try {
		if (!shipToCountryCode) {
			res.status(400).json({ message: "Ship to country code is required" });
			return;
		}

		if (
			shipToCountryCode !== "NG" &&
			shipToCountryCode !== "US" &&
			shipToCountryCode !== "UK"
		) {
			res
				.status(400)
				.json({ message: "Ship to country code must be either NG, US, or UK" });
			return;
		}

		const cartItems = await Cart.findAll({
			where: {
				userId,
				...(requestedCartItemIds.length > 0
					? { id: requestedCartItemIds }
					: {}),
			},
			include: [
				{
					model: Product,
					as: "product",
					attributes: ["id", "vendorId", "name", "price"],
					include: [
						{
							model: DropshipProducts,
							as: "dropshipDetails",
						},
					],
				},
			],
		});

		const user = await User.findByPk(userId);

		if (!user) {
			res.status(404).json({ message: "User not found" });
			return;
		}

		if (!user.location) {
			res.status(400).json({
				message: "User location is required to calculate delivery fee",
			});
			return;
		}

		if (!user.location.city) {
			res.status(400).json({
				message: "User city is required to calculate delivery fee",
			});
			return;
		}

		if (!user.location.state) {
			res.status(400).json({
				message: "User state is required to calculate delivery fee",
			});
			return;
		}

		if (!user.location.country) {
			res.status(400).json({
				message: "User country is required to calculate delivery fee",
			});
			return;
		}

		const deliveryFee = await getTotalDeliveryFee(
			cartItems,
			shipToCountryCode,
			user,
		);

		res.status(200).json({
			message: "Delivery fee calculated successfully",
			data: {
				totalDeliveryFee: deliveryFee,
			},
		});
	} catch (error: any) {
		logger.error("Error calculating delivery fee:", error);
		res.status(error?.statusCode || 500).json({
			message: error?.message || "An error occurred while calculating delivery fee",
		});
	}
};

export const validateCoupon = async (
	req: Request,
	res: Response,
): Promise<void> => {
	try {
		const userId = (req as AuthenticatedRequest).user?.id;
		if (!userId) {
			res.status(401).json({ message: "Authentication required" });
			return;
		}
		const { code, cartItemIds } = (req.body || {}) as {
			code?: string;
			cartItemIds?: string[];
		};
		if (!code || !String(code).trim()) {
			res.status(400).json({ message: "Please enter a coupon code." });
			return;
		}

		const userCart = await Cart.findAll({
			where: {
				userId,
				...(cartItemIds && cartItemIds.length > 0 ? { id: cartItemIds } : {}),
			},
			include: [
				{
					model: Product,
					as: "product",
					include: [
						{
							model: Store,
							as: "store",
							include: [
								{
									model: Currency,
									as: "currency",
									attributes: ["name", "symbol"],
								},
							],
						},
					],
				},
			],
		});

		if (!userCart.length) {
			res.status(400).json({ message: "Your cart is empty." });
			return;
		}

		const lineItems: CouponLineItem[] = [];
		for (const cartItem of userCart) {
			const product: any = cartItem.product;
			if (!product) continue;
			let unitPrice = new Decimal(0);
			if (product.type === "in_stock") {
				unitPrice = new Decimal(
					(product.discount_price ?? 0) > 0
						? product.discount_price ?? 0
						: product.price ?? 0,
				);
			} else if (product.type === "dropship") {
				const variant = product.variants?.find(
					(v: any) => v.sku_id === cartItem.dropshipProductSkuId,
				);
				if (variant) {
					unitPrice = new Decimal(
						(variant.offer_sale_price ?? 0) > 0
							? variant.offer_sale_price ?? 0
							: variant.sku_price ?? 0,
					);
				}
			}
			lineItems.push({
				vendorId: product.vendorId || null,
				lineTotal: unitPrice.mul(cartItem.quantity).toDecimalPlaces(2).toNumber(),
			});
		}

		const validated = await validateAndCalculateCoupon({
			code: String(code),
			userId,
			items: lineItems,
			currency: "NGN",
		});

		res.status(200).json({
			message: `Coupon ${validated.code} applied!`,
			data: {
				couponId: validated.couponId,
				code: validated.code,
				name: validated.name,
				discountType: validated.discountType,
				discountValue: validated.discountValue,
				scope: validated.scope,
				marketName: validated.marketName,
				vendorId: validated.vendorId,
				eligibleAmount: validated.eligibleAmount,
				discountAmount: validated.discountAmount,
				currency: validated.currency,
			},
		});
	} catch (error: any) {
		if (error instanceof CouponError) {
			res.status(error.statusCode).json({ message: error.message });
			return;
		}
		logger.error(error);
		res.status(500).json({ message: error?.message || "Could not validate coupon." });
	}
};

export const prepareCheckoutNaira = async (
	req: Request,
	res: Response,
): Promise<void> => {
	try {
		const userId = (req as AuthenticatedRequest).user?.id; // Get authenticated user ID
		// Optional "Buy It Now" support: when the client only wants to check
		// out a specific cart item (or items) rather than the whole cart, it
		// sends the cart item id(s) here and everything else is ignored.
		const { cartItemIds, deliveryMethod = "delivery", useWallet = false, couponCode } = req.body as {
			cartItemIds?: string[];
			deliveryMethod?: "delivery" | "pickup";
			useWallet?: boolean;
			couponCode?: string;
		};

		const userCart = await Cart.findAll({
			where: {
				userId,
				...(cartItemIds && cartItemIds.length > 0
					? { id: cartItemIds }
					: {}),
			},
			include: [
				{
					model: Product,
					as: "product",
					include: [
						{
							model: Store,
							as: "store",
							include: [
								{
									model: Currency,
									as: "currency",
									attributes: ["name", "symbol"],
								},
							],
						},
						{
							model: DropshipProducts,
							as: "dropshipDetails",
						},
					],
				},
			],
		});

		if (!userCart || userCart.length === 0) {
			res.status(400).json({ message: "Cart is empty" });
			return;
		}

		userCart.forEach((cartItem) => {
			const product = cartItem.product;
			if (!product || !product.store || !product.store.currency) {
				throw new Error(
					`Product with ID ${cartItem.productId} not found or invalid currency data`,
				);
			}

			if (
				!userCart.every(
					(item) =>
						item.product &&
						item.product.store &&
						item.product.store.currency &&
						item.product.store.currency.name.toLowerCase() === "naira",
				)
			) {
				res.status(400).json({
					message:
						"All products in the cart must be priced in NGN for this checkout.",
				});
				return;
			}
		});

		const user = await User.findByPk(userId);

		if (!user) {
			res.status(404).json({ message: "User not found" });
			return;
		}

		const deliveryFee = await getTotalDeliveryFee(
			userCart,
			"NG",
			user,
			deliveryMethod,
		);

		// Get Admin's product charges
		const productCharges = await ProductCharge.findAll({
			where: { is_active: true },
		});

		// Calculate total price and validate inventory
		let totalAmount = new Decimal(0);
		let totalChargeAmount = new Decimal(0);
		const couponLineItems: CouponLineItem[] = [];
		for (const cartItem of userCart) {
			const product = cartItem.product;
			if (!product) {
				throw new Error(`Product with ID ${cartItem.productId} not found`);
			}

			let productPrice: Decimal;
			if (product.type === "in_stock") {
				// Check if product.quantity is defined and if there's enough stock before proceeding
				const availableQuantity = product.quantity ?? 0; // If quantity is undefined, fallback to 0
				if (availableQuantity < cartItem.quantity) {
					throw new BadRequestError(
						`Insufficient stock for product: ${product.name}`,
					);
				}

				productPrice = new Decimal(
					(product.discount_price ?? 0) > 0
						? product.discount_price ?? 0
						: product.price ?? 0,
				);
			} else if (product.type === "dropship") {
				const dropshipProductVariant = product.variants?.find(
					(variant) => variant.sku_id === cartItem.dropshipProductSkuId,
				);

				if (!dropshipProductVariant) {
					throw new Error(
						`Dropship product variant with SKU ID ${cartItem.dropshipProductSkuId} not found for product: ${product.name}`,
					);
				}

				const availableQuantity =
					dropshipProductVariant.sku_available_stock ?? 0;

				if (availableQuantity < cartItem.quantity) {
					throw new BadRequestError(
						`Insufficient stock for dropship product variant with SKU ID ${cartItem.dropshipProductSkuId} for product: ${product.name}`,
					);
				}

				productPrice = new Decimal(
					//@ts-ignore
					(dropshipProductVariant.offer_sale_price ?? 0) > 0
						? dropshipProductVariant.offer_sale_price ?? 0
						: dropshipProductVariant.sku_price ?? 0,
				);
			} else {
				throw new Error(`Unknown product type for product: ${product.name}`);
			}

			// Check for product charge percentage
			const productChargePercentage = productCharges.find(
				(charge) =>
					charge.charge_currency === "NGN" &&
					charge.calculation_type === "percentage" &&
					new Decimal(productPrice).greaterThanOrEqualTo(
						charge.minimum_product_amount,
					) &&
					new Decimal(productPrice).lessThanOrEqualTo(
						charge.maximum_product_amount,
					),
			);

			// Check for product charge amount
			const productChargeAmount = productCharges.find(
				(charge) =>
					charge.charge_currency === "NGN" &&
					charge.calculation_type === "fixed" &&
					new Decimal(productPrice).greaterThanOrEqualTo(
						charge.minimum_product_amount,
					) &&
					new Decimal(productPrice).lessThanOrEqualTo(
						charge.maximum_product_amount,
					),
			);

			let chargeAmount = new Decimal(0);

			if (productChargePercentage) {
				// Calculate percentage charge
				chargeAmount = chargeAmount
					.plus(new Decimal(productPrice ?? 0))
					.mul(new Decimal(productChargePercentage.charge_percentage).div(100))
					.toNearest(0.01);
			} else if (productChargeAmount) {
				// Use fixed amount charge
				chargeAmount = chargeAmount
					.plus(productChargeAmount.charge_amount ?? 0)
					.toNearest(0.01);
			}

			// Calculate total amount for this cart item
			totalAmount = totalAmount
				.plus(productPrice.plus(chargeAmount).mul(cartItem.quantity))
				.toNearest(0.01);
			totalChargeAmount = totalChargeAmount
				.plus(chargeAmount.mul(cartItem.quantity))
				.toNearest(0.01);
			couponLineItems.push({
				vendorId: product.vendorId || null,
				lineTotal: productPrice.mul(cartItem.quantity).toDecimalPlaces(2).toNumber(),
			});

			// totalAmount += product.price * cartItem.quantity;
		}

		totalAmount = totalAmount.plus(new Decimal(deliveryFee)).toNearest(0.01);

		let validatedCoupon: ValidatedCouponResult | null = null;
		let couponDiscount = 0;
		if (couponCode && String(couponCode).trim()) {
			try {
				validatedCoupon = await validateAndCalculateCoupon({
					code: String(couponCode),
					userId: userId!,
					items: couponLineItems,
					currency: "NGN",
				});
				couponDiscount = validatedCoupon.discountAmount;
				totalAmount = Decimal.max(0, totalAmount.minus(new Decimal(couponDiscount))).toNearest(0.01);
			} catch (err: any) {
				res.status(err instanceof CouponError ? err.statusCode : 400).json({
					message: err?.message || "Invalid coupon code.",
				});
				return;
			}
		}

		const totalNum = totalAmount.toNumber();
		const walletBalance = Number(user.wallet || 0);
		const walletDeduction = useWallet && walletBalance > 0
			? Math.min(walletBalance, totalNum)
			: 0;
		const amountToPay = Math.round((totalNum - walletDeduction) * 100) / 100;

		const uuidv4 = uuid.v4;
		let refId = "";
		let paystack: any = null;
		let paidWithWallet = false;

		const userAgent = String(req.headers["user-agent"] || "");
		const isMobileClient = userAgent.includes("Dart") || (req.body as any)?.isMobile === true;

		if (amountToPay === 0 && couponDiscount > 0 && walletDeduction === 0) {
			refId = `cpn_${uuidv4().substring(0, 8)}_${Date.now()}`;
			paidWithWallet = true;
		} else if (amountToPay === 0 && useWallet && walletDeduction > 0) {
			refId = `wlt_${uuidv4().substring(0, 8)}_${Date.now()}`;
			paidWithWallet = true;
		} else {
			const paymentGateway = await PaymentGateway.findOne({
				where: {
					name: "Paystack",
					isActive: true,
				},
			});

			if (!paymentGateway || !paymentGateway.publicKey) {
				throw new Error("Active Paystack gateway not configured");
			}

			const secretKey = paymentGateway.secretKey;
			refId = `psk_${uuidv4()}_${Date.now()}`;

			// Web clients (PaystackPop.resumeTransaction) require a pre-initialized Paystack session and access_code.
			// Mobile Flutter clients (pay_with_paystack) initialize the transaction directly on the client with refId.
			// Pre-initializing on Paystack here for mobile causes Paystack to return 400 "Duplicate Transaction Reference".
			if (!isMobileClient) {
				paystack = await initializePaystackPayment(
					refId,
					amountToPay,
					user.email,
					secretKey,
				);
			}
		}

		res.status(200).json({
			message: "Cart validated for Naira checkout",
			data: {
				refId,
				totalAmount: totalNum,
				couponDiscount,
				couponCode: validatedCoupon?.code || null,
				walletBalance,
				walletDeduction,
				amountToPay,
				paidWithWallet,
				subTotalAmount: {
					amount: totalAmount
						.plus(new Decimal(couponDiscount))
						.minus(new Decimal(deliveryFee))
						.minus(totalChargeAmount)
						.toNumber(),
					totalChargeAmount: totalChargeAmount.toNumber(),
					totalDeliveryFee: deliveryFee,
					couponDiscount,
				},
				paystackDetails: paystack,
			},
		});
	} catch (error: any) {
		logger.error(error);

		res
			.status(500)
			.json({ message: error.message || "Error preparing checkout." });
	}
};

export const prepareCheckoutDollar = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const userId = (req as AuthenticatedRequest).user?.id; // Get authenticated user ID
	// Optional "Buy It Now" support: check out only the given cart item(s).
	const { cartItemIds } = req.body as { cartItemIds?: string[] };

	const userCart = await Cart.findAll({
		where: {
			userId,
			...(cartItemIds && cartItemIds.length > 0 ? { id: cartItemIds } : {}),
		},
		include: [
			{
				model: Product,
				as: "product",
				include: [
					{
						model: Store,
						as: "store",
						include: [
							{
								model: Currency,
								as: "currency",
								attributes: ["name", "symbol"],
							},
						],
					},
					{
						model: DropshipProducts,
						as: "dropshipDetails",
					},
				],
			},
		],
	});

	try {
		if (!userCart || userCart.length === 0) {
			res.status(400).json({ message: "Cart is empty" });
			return;
		}

		userCart.forEach((cartItem) => {
			const product = cartItem.product;
			if (!product || !product.store || !product.store.currency) {
				throw new Error(
					`Product with ID ${cartItem.productId} not found or invalid currency data`,
				);
			}

			const productCurrency = product.store.currency;

			// Ensure product currency is either $, #, or ₦
			const allowedCurrencies = ["$", "#", "₦"];
			if (!allowedCurrencies.includes(productCurrency.symbol)) {
				res.status(400).json({
					message: `Only products with currencies ${allowedCurrencies.join(", ")} are allowed.`,
				});
				return;
			}

			if (
				!userCart.every(
					(item) =>
						item.product &&
						item.product.store &&
						item.product.store.currency &&
						item.product.store.currency.name.toLowerCase() === "dollar",
				)
			) {
				res.status(400).json({
					message:
						"All products in the cart must be priced in USD for this checkout.",
				});
				return;
			}
		});

		const user = await User.findByPk(userId);

		if (!user) {
			res.status(404).json({ message: "User not found" });
			return;
		}

		const dropshipItems = userCart.filter(
			(item) => item.productType === "dropship",
		);

		let deliveryFee = 0;
		if (dropshipItems.length > 0) {
			deliveryFee = await getTotalAliexpressDeliveryFee(
				dropshipItems,
				user.location?.country === "united states" ||
					user.location?.country === "usa" ||
					user.location?.country === "united states of america"
					? "US"
					: "UK",
				user,
			);
		}

		// Get Admin's product charges
		const productCharges = await ProductCharge.findAll({
			where: { is_active: true },
		});

		// Calculate total price and validate inventory
		let totalAmount = new Decimal(0);
		let totalChargeAmount = new Decimal(0);
		const couponLineItems: CouponLineItem[] = [];
		for (const cartItem of userCart) {
			const product = cartItem.product;
			if (!product) {
				throw new Error(`Product with ID ${cartItem.productId} not found`);
			}

			let productPrice = new Decimal(0);
			if (product.type === "in_stock") {
				// Check if product.quantity is defined and if there's enough stock before proceeding
				const availableQuantity = product.quantity ?? 0; // If quantity is undefined, fallback to 0
				if (availableQuantity < cartItem.quantity) {
					throw new Error(`Insufficient stock for product: ${product.name}`);
				}

				productPrice = new Decimal(
					(product.discount_price ?? 0) > 0
						? product.discount_price ?? 0
						: product.price ?? 0,
				);
			} else if (product.type === "dropship") {
				const dropshipProductVariant = product.variants?.find(
					(variant) => variant.sku_id === cartItem.dropshipProductSkuId,
				);

				if (!dropshipProductVariant) {
					throw new Error(
						`Dropship product variant with SKU ID ${cartItem.dropshipProductSkuId} not found for product: ${product.name}`,
					);
				}

				const availableQuantity =
					dropshipProductVariant.sku_available_stock ?? 0;

				if (availableQuantity < cartItem.quantity) {
					throw new Error(
						`Insufficient stock for dropship product variant with SKU ID ${cartItem.dropshipProductSkuId} for product: ${product.name}`,
					);
				}

				productPrice = new Decimal(
					//@ts-ignore
					(dropshipProductVariant.offer_sale_price ?? 0) > 0
						? dropshipProductVariant.offer_sale_price ?? 0
						: dropshipProductVariant.sku_price ?? 0,
				);
			} else {
				throw new Error(`Unknown product type for product: ${product.name}`);
			}

			// Check for product charge percentage
			const productChargePercentage = productCharges.find(
				(charge) =>
					charge.charge_currency === "USD" &&
					charge.calculation_type === "percentage" &&
					new Decimal(productPrice).greaterThanOrEqualTo(
						charge.minimum_product_amount,
					) &&
					new Decimal(productPrice).lessThanOrEqualTo(
						charge.maximum_product_amount,
					),
			);

			// Check for product charge amount
			const productChargeAmount = productCharges.find(
				(charge) =>
					charge.charge_currency === "USD" &&
					charge.calculation_type === "fixed" &&
					new Decimal(productPrice).greaterThanOrEqualTo(
						charge.minimum_product_amount,
					) &&
					new Decimal(productPrice).lessThanOrEqualTo(
						charge.maximum_product_amount,
					),
			);

			let chargeAmount = new Decimal(0);

			if (productChargePercentage) {
				// Calculate percentage charge
				chargeAmount = chargeAmount
					.plus(new Decimal(productPrice))
					.mul(new Decimal(productChargePercentage.charge_percentage).div(100))
					.toNearest(0.01);
			} else if (productChargeAmount) {
				// Use fixed amount charge
				chargeAmount = chargeAmount
					.plus(productChargeAmount.charge_amount ?? 0)
					.toNearest(0.01);
			}

			// Calculate total amount for this cart item
			totalAmount = totalAmount
				.plus(productPrice.plus(chargeAmount).mul(cartItem.quantity))
				.toNearest(0.01);

			totalChargeAmount = totalChargeAmount
				.plus(chargeAmount.mul(cartItem.quantity))
				.toNearest(0.01);

			// totalAmount += product.price * cartItem.quantity;
		}

		totalAmount = totalAmount.plus(new Decimal(deliveryFee)).toNearest(0.01);

		const stripe = await initStripe();

		const paymentIntent = await stripe.paymentIntents.create({
			amount: totalAmount.mul(100).toNumber(), // amount in cents
			currency: "usd",
			metadata: { userId: userId!.toString() },
		});

		res.status(200).json({
			id: paymentIntent.id,
			clientSecret: paymentIntent.client_secret,
			publicKey: await getStripePublicKey(),
			totalAmount: totalAmount.toNumber(),
			paymentBreakdown: {
				currency: "USD",
				chargeAmount: totalChargeAmount.toNearest(0.01).toNumber(),
				subtotal: totalAmount
					.minus(totalChargeAmount)
					.minus(new Decimal(deliveryFee))
					.toNearest(0.01)
					.toNumber(),
				deliveryFee: deliveryFee,
			},
		});
	} catch (error: any) {
		logger.error(error);
		res
			.status(500)
			.json({ message: error.message || "Error during checkout." });
		return;
	}
};

export const checkout = async (req: Request, res: Response): Promise<void> => {
	const userId = (req as AuthenticatedRequest).user?.id; // Get authenticated user ID
	const { refId, shippingAddress, shippingAddressZipCode, cartItemIds, deliveryMethod = "delivery", useWallet = false, couponCode } = req.body as {
		refId: string;
		shippingAddress: string;
		shippingAddressZipCode?: string;
		cartItemIds?: string[];
		deliveryMethod?: "delivery" | "pickup";
		useWallet?: boolean;
		couponCode?: string;
	};

	if (!userId) {
		res.status(400).json({ message: "User must be authenticated" });
		return;
	}

	if (!refId) {
		res.status(400).json({ message: "Payment reference ID is required" });
		return;
	}

	if (!shippingAddress) {
		res.status(400).json({ message: "Shipping address is required" });
		return;
	}

	const transaction = await sequelizeService.connection!.transaction();
	let transactionCommitted = false;

	// Fetch user before the for loop so it's available
	const user = await User.findByPk(userId, { transaction, lock: transaction.LOCK.UPDATE });
	if (!user) {
		throw new Error(`User not found.`);
	}

	try {
		let paymentData: any;

		if (refId.startsWith("wlt_") || refId.startsWith("cpn_")) {
			// Entirely funded from customer wallet or 100% coupon discount
			paymentData = {
				status: "success",
				amount: 0,
				currency: "NGN",
				channel: refId.startsWith("cpn_") ? "coupon" : "wallet",
				transaction_date: new Date(),
			};
		} else {
			// Fetch active Paystack secret key from PaymentGateway model or process.env
			const paymentGateway = await PaymentGateway.findOne({
				where: {
					name: { [Op.like]: "%paystack%" },
					isActive: true,
				},
			});

			const PAYSTACK_SECRET_KEY = paymentGateway?.secretKey || process.env.PAYSTACK_SECRET_KEY;

			if (!PAYSTACK_SECRET_KEY) {
				throw new Error("Active Paystack gateway not configured");
			}

			// Verify payment reference with Paystack
			const verificationResponse = await verifyPayment(
				refId,
				PAYSTACK_SECRET_KEY,
			);

			if (verificationResponse.status !== "success") {
				res.status(400).json({ message: "Payment verification failed." });
				return;
			}

			paymentData = verificationResponse;
		}

		// Fetch cart items (or just the requested "Buy It Now" item(s))
		const cartItems = await Cart.findAll({
			where: {
				userId,
				...(cartItemIds && cartItemIds.length > 0
					? { id: cartItemIds }
					: {}),
			},
			include: [
				{
					model: Product,
					as: "product",
					attributes: [
						"id",
						"name",
						"type",
						"price",
						"discount_price",
						"vendorId",
						"quantity",
						"sku",
						"variants",
					],
					include: [
						{
							model: DropshipProducts,
							as: "dropshipDetails",
						},
					],
				},
			],
		});

		if (!cartItems || cartItems.length === 0) {
			res.status(400).json({ message: "Cart is empty" });
			return;
		}

		// Get Admin's product charges
		const productCharges = await ProductCharge.findAll({
			where: { is_active: true },
		});

		// Filter out dropshipped products from cart items
		const dropShippedProducts = cartItems.filter(
			(item) => item.productType === "dropship",
		);

		let vendorsDropshipOrders = null;
		// Place dropship orders with dropshipping service
		if (dropShippedProducts.length > 0) {
			const dropShippedVendorProducts = new Map<string, Cart[]>();

			// Group cart items by vendorId
			dropShippedProducts.forEach((cartItem) => {
				const product = cartItem.product;
				if (product) {
					const vendorId = product.vendorId!;
					if (!dropShippedVendorProducts.has(vendorId)) {
						dropShippedVendorProducts.set(vendorId, []);
					}
					dropShippedVendorProducts.get(vendorId)!.push(cartItem);
				}
			});

			const placeDropshipOrders = await Promise.all(
				Array.from(dropShippedVendorProducts.entries()).map(
					// Place dropship order for each vendor
					async ([vendorId, cartItems]) => {
						// Call the dropshipping service to place orders for these cart items
						const productOrders = cartItems.map((cartItem) => ({
							product_id: cartItem.product?.dropshipDetails.dropshipProductId,
							product_count: cartItem.quantity as number,
							sku_attr: cartItem.dropshipProductSkuAttr as string,
						}));

						// Determine user country code
						const userCountry =
							user?.location?.country?.toLowerCase() === "nigeria"
								? "NG"
								: user?.location?.country?.toLowerCase() === "united states" ||
									user?.location?.country?.toLowerCase() === "usa" ||
									user?.location?.country?.toLowerCase() ===
									"united states of america"
									? "US"
									: "UK";

						const userCity = user?.location?.city;

						if (!shippingAddressZipCode) {
							res
								.status(400)
								.json({ message: "Shipping address zip code is required" });
							return;
						}

						const phoneNumberSplit = splitPhoneNumber(
							user?.phoneNumber as string,
						);

						const dropshipOrderResponse = await dropShippingService.createOrder(
							vendorId,
							{
								// @ts-ignore
								products: productOrders,
								shippingAddress: {
									contact_person: `${user.firstName} ${user.lastName}`,
									full_name: `${user.firstName} ${user.lastName}`,
									country: userCountry,
									province: user.location?.state as string,
									city: userCity as string,
									address: shippingAddress,
									zip: shippingAddressZipCode,
									mobile_no: phoneNumberSplit.phone_number,
									phone_country: phoneNumberSplit.phone_country,
									locale: "en_US",
								},
							},
						);

						return { vendorId, dropshipOrderResponse };
					},
				),
			);

			if (placeDropshipOrders.length === 0) {
				throw new Error("Failed to place dropship orders.");
			}

			vendorsDropshipOrders = placeDropshipOrders;
		}

		const totalAliexpressDeliveryFee = await getTotalDeliveryFee(
			cartItems,
			user.location?.country?.toLowerCase() === "nigeria"
				? "NG"
				: user.location?.country?.toLowerCase() === "united states" ||
					user.location?.country?.toLowerCase() === "usa" ||
					user.location?.country?.toLowerCase() === "united states of america"
					? "US"
					: "UK",
			user,
			deliveryMethod,
		);

		// Calculate total price and validate inventory
		let totalAmount = 0;
		const checkoutCouponItems: CouponLineItem[] = [];
		for (const cartItem of cartItems) {
			const product = cartItem.product;
			if (!product) {
				throw new Error(`Product with ID ${cartItem.productId} not found`);
			}

			let productPrice = new Decimal(0);

			if (product.type === "in_stock") {
				// Check if product.quantity is defined and if there's enough stock before proceeding
				const availableQuantity = product.quantity ?? 0; // If quantity is undefined, fallback to 0
				if (availableQuantity < cartItem.quantity) {
					throw new Error(`Insufficient stock for product: ${product.name}`);
				}

				productPrice = new Decimal(
					(product.discount_price ?? 0) > 0
						? product.discount_price ?? 0
						: product.price ?? 0,
				);
			} else if (product.type === "dropship") {
				const dropshipProductVariant = product.variants?.find(
					(variant) => variant.sku_id === cartItem.dropshipProductSkuId,
				);

				if (!dropshipProductVariant) {
					throw new Error(
						`Dropship product variant with SKU ID ${cartItem.dropshipProductSkuId} not found for product: ${product.name}`,
					);
				}

				const availableQuantity =
					dropshipProductVariant.sku_available_stock ?? 0;

				if (availableQuantity < cartItem.quantity) {
					throw new Error(
						`Insufficient stock for dropship product variant with SKU ID ${cartItem.dropshipProductSkuId} for product: ${product.name}`,
					);
				}

				productPrice = new Decimal(
					//@ts-ignore
					(dropshipProductVariant.offer_sale_price ?? 0) > 0
						? dropshipProductVariant.offer_sale_price ?? 0
						: dropshipProductVariant.sku_price ?? 0,
				);
			} else {
				throw new Error(
					`Unknown product type for product: ${product.name}, type: ${product.type}`,
				);
			}

			// Check for product charge percentage
			const productChargePercentage = productCharges.find(
				(charge) =>
					charge.charge_currency === "NGN" &&
					charge.calculation_type === "percentage" &&
					productPrice.gte(charge.minimum_product_amount) &&
					productPrice.lte(charge.maximum_product_amount),
			);

			// Check for product charge amount
			const productChargeAmount = productCharges.find(
				(charge) =>
					charge.charge_currency === "NGN" &&
					charge.calculation_type === "fixed" &&
					productPrice.gte(charge.minimum_product_amount) &&
					productPrice.lte(charge.maximum_product_amount),
			);

			let chargeAmount = 0;
			if (productChargePercentage) {
				// Calculate percentage charge
				chargeAmount += productPrice
					.mul(Number(productChargePercentage.charge_percentage) / 100)
					.toNearest(0.01)
					.toNumber();
			} else if (productChargeAmount) {
				// Use fixed amount charge
				chargeAmount += Number(productChargeAmount.charge_amount ?? 0);
			}

			// Calculate total amount for this cart item
			totalAmount += productPrice
				.plus(chargeAmount)
				.mul(cartItem.quantity)
				.toNearest(0.01)
				.toNumber();
			checkoutCouponItems.push({
				vendorId: product.vendorId || null,
				lineTotal: productPrice.mul(cartItem.quantity).toDecimalPlaces(2).toNumber(),
			});

			// totalAmount += product.price * cartItem.quantity;
		}

		// Add total Aliexpress delivery fee to total amount
		totalAmount = new Decimal(totalAmount)
			.plus(new Decimal(totalAliexpressDeliveryFee))
			.toNearest(0.01)
			.toNumber();

		let validatedCoupon: ValidatedCouponResult | null = null;
		if (couponCode && String(couponCode).trim()) {
			validatedCoupon = await validateAndCalculateCoupon({
				code: String(couponCode),
				userId,
				items: checkoutCouponItems,
				currency: "NGN",
				transaction,
			});
			totalAmount = Decimal.max(
				0,
				new Decimal(totalAmount).minus(new Decimal(validatedCoupon.discountAmount)),
			)
				.toNearest(0.01)
				.toNumber();
		}

		let walletAmountDeducted = 0;
		if (refId.startsWith("cpn_")) {
			if (totalAmount > 0) {
				throw new Error("Coupon does not cover the full order total.");
			}
		} else if (refId.startsWith("wlt_")) {
			// Entirely paid using KuduMart wallet
			const currentWallet = Number(user.wallet || 0);
			if (currentWallet < totalAmount) {
				throw new Error(`Insufficient wallet balance. You have ₦${currentWallet.toLocaleString()}, but total is ₦${totalAmount.toLocaleString()}`);
			}
			walletAmountDeducted = totalAmount;
			user.wallet = Math.round((currentWallet - totalAmount) * 100) / 100;
			await user.save({ transaction });

			await Transaction.create(
				{
					userId,
					amount: totalAmount,
					currency: "NGN",
					transactionType: "purchase_wallet",
					refId,
					status: "completed",
					note: "Order payment with KuduMart wallet balance",
				},
				{ transaction },
			);
		} else {
			// Verify payment amount matches Paystack (+ optional partial wallet deduction)
			const paidViaPaystack = Number(paymentData.amount) / 100;
			if (useWallet) {
				const walletPortion = Math.max(0, Math.round((totalAmount - paidViaPaystack) * 100) / 100);
				if (walletPortion > 0) {
					const currentWallet = Number(user.wallet || 0);
					if (currentWallet < walletPortion) {
						throw new Error("Insufficient wallet balance for split payment");
					}
					walletAmountDeducted = walletPortion;
					user.wallet = Math.round((currentWallet - walletPortion) * 100) / 100;
					await user.save({ transaction });

					await Transaction.create(
						{
							userId,
							amount: walletPortion,
							currency: "NGN",
							transactionType: "purchase_wallet_partial",
							refId,
							status: "completed",
							note: "Partial order payment with KuduMart wallet balance",
						},
						{ transaction },
					);
				}
			}

			if (Math.round((paidViaPaystack + walletAmountDeducted) * 100) / 100 < Math.round(totalAmount * 100) / 100) {
				console.log("Payment amount does not match cart total");
				console.log(`Paid via Paystack: ${paidViaPaystack}, Wallet: ${walletAmountDeducted}, Cart total: ${totalAmount}`);
				throw new Error("Payment amount does not match cart total");
			}
		}

		// Create order
		const order = await Order.create(
			{
				userId,
				totalAmount,
				refId,
				shippingAddress: `${shippingAddress}, ${user.location?.city}, ${user.location?.state}, ${user.location?.country}`,
				status: "pending",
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

		// Create order items and update product inventory
		for (const cartItem of cartItems) {
			// Ensure cartItem.product is defined
			if (!cartItem.product) {
				throw new Error(
					`Product information is missing for cart item with ID ${cartItem.id}`,
				);
			}

			const product = await Product.findByPk(cartItem.product.id, {
				include: [
					{
						model: Store,
						as: "store",
						attributes: ["name"],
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
					{
						model: DropshipProducts,
						as: "dropshipDetails",
					},
				],
			});

			if (!product) {
				throw new Error(`Product with ID ${cartItem.product.id} not found.`);
			}

			if (product.type === "in_stock") {
				// Reduce product quantity in inventory
				const availableQuantity = product.quantity ?? 0; // Fallback to 0 if quantity is undefined
				if (availableQuantity >= cartItem.quantity) {
					// Update the product quantity in inventory
					await product.update(
						{ quantity: availableQuantity - cartItem.quantity },
						{ transaction },
					);
				} else {
					throw new Error(`Not enough stock for product: ${product.name}`);
				}
			} else if (product.type === "dropship") {
				const dropshipProductVariant = product.variants?.find(
					(variant) => variant.sku_id === cartItem.dropshipProductSkuId,
				);
				const dropshipProductVariantIndex = product.variants?.findIndex(
					(variant) => variant.sku_id === cartItem.dropshipProductSkuId,
				);

				if (!dropshipProductVariant) {
					throw new Error(
						`Dropship product variant with SKU ID ${cartItem.dropshipProductSkuId} not found for product: ${product.name}`,
					);
				}

				const availableQuantity =
					dropshipProductVariant.sku_available_stock ?? 0;

				if (availableQuantity >= cartItem.quantity) {
					// Update the dropship product variant stock in inventory
					await product.update(
						{
							variants: [
								...product.variants!.slice(0, dropshipProductVariantIndex!),
								{
									...dropshipProductVariant,
									sku_available_stock: availableQuantity - cartItem.quantity,
								},
								...product.variants!.slice(dropshipProductVariantIndex! + 1),
							],
						},
						{
							where: { id: dropshipProductVariant.id },
							transaction,
						},
					);
				} else {
					throw new Error(
						`Not enough stock for dropship product variant with SKU ID ${cartItem.dropshipProductSkuId} for product: ${product.name}`,
					);
				}
			}

			// Check if vendorId exists in the User table (Vendor)
			const vendor = await User.findByPk(product.vendorId);
			// Check if vendorId exists in the Admin table
			const admin = await Admin.findByPk(product.vendorId);
			if (!vendor && !admin) {
				res.status(404).json({ message: "Owner not found" });
				return;
			}

			let dropshipOrderIds = null;
			if (cartItem.productType === "dropship") {
				const vendorDropshipOrderIds = vendorsDropshipOrders?.find(
					(order) => order?.vendorId === product.vendorId,
				);

				dropshipOrderIds = vendorDropshipOrderIds?.dropshipOrderResponse;

				if (!dropshipOrderIds || dropshipOrderIds.length === 0) {
					throw new Error(
						`Failed to retrieve dropship order IDs for vendor ID: ${product.vendorId}`,
					);
				}
			}

			const productPrice =
				product.type === "in_stock"
					? product.discount_price && product.discount_price > 0
						? product.discount_price
						: product.price
					: (() => {
						const dropshipProductVariant = product.variants?.find(
							(variant) => variant.sku_id === cartItem.dropshipProductSkuId,
						);
						if (!dropshipProductVariant) {
							throw new Error(
								`Dropship product variant with SKU ID ${cartItem.dropshipProductSkuId} not found for product: ${product.name}`,
							);
						}
						return dropshipProductVariant.offer_sale_price &&
							new Decimal(dropshipProductVariant.offer_sale_price).gt(0)
							? dropshipProductVariant.offer_sale_price
							: dropshipProductVariant.sku_price;
					})();

			// Create the order item
			await OrderItem.create(
				{
					vendorId: product.vendorId,
					orderId: order.id,
					product: product,
					quantity: cartItem.quantity,
					dropshipProductId: cartItem.dropshipProductSkuId,
					dropshipOrderItemIds: dropshipOrderIds,
					price: productPrice,
				},
				{ transaction },
			);

			// Fetch user before the for loop so it's available
			const user = await User.findByPk(userId, { transaction });

			if (!user) {
				throw new Error(`User not found.`);
			}

			if (vendor) {
				await Notification.create(
					{
						userId: vendor.id,
						title: "New Order Received",
						type: "new_order",
						message: `You have received a new order (TRACKING NO: ${order.trackingNumber}) for your product.`,
					},
					{ transaction },
				);

				// Update vendor's pending wallet
				await vendor.update(
					{
						pendingWallet: new Decimal(vendor.pendingWallet || 0).plus(
							productPrice,
						),
					},
					{ transaction, where: { id: vendor.id } },
				);

				const message = emailTemplates.newOrderNotification(
					vendor,
					order,
					user,
					cartItem.product,
					cartItem.quantity,
				);

				try {
					await sendMail(
						vendor.email,
						`${process.env.APP_NAME} - New Order Received`,
						message,
					);
				} catch (emailError) {
					logger.error("Error sending email:", emailError);
				}

				if (vendor.fcmToken) {
					try {
						// Send push notification to the vendor
						const notificationMessage = {
							notification: {
								title: "New Order Received",
								body: `You have received a new order (TRACKING NO: ${order.trackingNumber}) for your product.`,
							},
							data: {
								orderId: order.id,
								type: PushNotificationTypes.ORDER_CREATED,
							},
							token: vendor.fcmToken, // FCM token of the vendor
						};

						await sendPushNotificationSingle(notificationMessage);
					} catch (pushError) {
						logger.error("Error sending push notification:", pushError);
					}
				}
			} else if (admin) {
				await Notification.create(
					{
						userId: admin.id,
						title: "New Order Received",
						type: "new_order",
						message: `A new order (TRACKING NO: ${order.trackingNumber}) has been placed.`,
					},
					{ transaction },
				);

				const message = emailTemplates.newOrderAdminNotification(
					admin,
					order,
					user,
					cartItem.product,
				);
				try {
					await sendMail(
						admin.email,
						`${process.env.APP_NAME} - New Order Received`,
						message,
					);
				} catch (emailError) {
					logger.error("Error sending email:", emailError);
				}

				if (admin.fcmToken) {
					try {
						// Send push notification to the admin
						const notificationMessage = {
							notification: {
								title: "New Order Received",
								body: `A new order (TRACKING NO: ${order.trackingNumber}) has been placed.`,
							},
							data: {
								orderId: order.id,
								type: PushNotificationTypes.ORDER_CREATED,
							},
							token: admin.fcmToken, // FCM token of the admin
						};

						await sendPushNotificationSingle(notificationMessage);
					} catch (pushError) {
						logger.error("Error sending push notification:", pushError);
					}
				}
			}
		}

		// Create payment record
		const payment = await Payment.create(
			{
				orderId: order.id,
				refId,
				amount: totalAmount,
				currency: paymentData.currency || "NGN",
				status: paymentData.status || "success",
				channel: refId.startsWith("wlt_")
					? "wallet"
					: walletAmountDeducted > 0
						? "paystack+wallet"
						: paymentData.channel || "card",
				paymentDate: paymentData.transaction_date || new Date(),
			},
			{ transaction },
		);

		const groupedVendorOrders: { [key: string]: OrderItem[] } = {};

		cartItems.forEach((cartItem) => {
			if (!cartItem.product) {
				logger.error(
					`❌ Product not found for cart item with ID ${cartItem.id}`,
				);
				throw new Error(
					`Product not found for cart item with ID ${cartItem.id}`,
				);
			}

			const vendorId = cartItem.product.vendorId;

			if (!groupedVendorOrders[vendorId]) {
				groupedVendorOrders[vendorId] = [];
			}

			groupedVendorOrders[vendorId].push({
				vendorId: vendorId,
				orderId: order.id, // Ensure orderId is included
				product: {
					id: cartItem.product.id,
					sku: cartItem.product.sku,
					name: cartItem.product.name,
					price:
						cartItem.product.discount_price &&
							cartItem.product.discount_price > 0
							? cartItem.product.discount_price
							: cartItem.product.price,
				}, // Ensure product is an object
				quantity: cartItem.quantity,
				price:
					cartItem.product.discount_price && cartItem.product.discount_price > 0
						? cartItem.product.discount_price
						: cartItem.product.price,
				status: "pending", // Default status (if required)
				createdAt: new Date(), // Ensure timestamps if needed
			} as OrderItem);
		});

		// Clear user's cart
		await Cart.destroy({ where: { userId }, transaction });

		// Notify the Buyer
		await Notification.create(
			{
				userId,
				title: "Order Confirmation",
				type: "order_confirmation",
				message: `Your order (TRACKING NO: ${order.trackingNumber}) has been successfully placed.`,
			},
			{ transaction },
		);

		// Commit the transaction
		await transaction.commit();
		transactionCommitted = true; // Mark as committed

		// Send mail (outside of transaction)
		const message = emailTemplates.orderConfirmationNotification(
			user,
			order,
			groupedVendorOrders,
			"₦",
		);
		try {
			await sendMail(
				user.email,
				`${process.env.APP_NAME} - Order Confirmation`,
				message,
			);
		} catch (emailError) {
			logger.error("Error sending email:", emailError);
		}

		if (user.fcmToken) {
			try {
				// Send push notification to the user
				const notificationMessage = {
					notification: {
						title: "Order Confirmation",
						body: `Your order (TRACKING NO: ${order.trackingNumber}) has been successfully placed.`,
					},
					data: {
						orderId: order.id,
						type: PushNotificationTypes.ORDER_CONFIRMATION,
					},
					token: user.fcmToken, // FCM token of the user
				};

				await sendPushNotificationSingle(notificationMessage);
			} catch (pushError) {
				logger.error("Error sending push notification:", pushError);
			}
		}

		res.status(200).json({
			message: "Checkout successful",
		});
	} catch (error: any) {
		if (!transactionCommitted) {
			await transaction.rollback();
		}
		logger.error("Error during checkout:", error);
		res.status(500).json({ message: error.message || "Checkout failed" });
	}
};

export const checkoutDollar = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const userId = (req as AuthenticatedRequest).user?.id;
	const { refId, shippingAddress, shippingAddressZipCode, cartItemIds } = req.body as {
		refId: string;
		shippingAddress: string;
		shippingAddressZipCode?: string;
		cartItemIds?: string[];
	};

	if (!userId) {
		res.status(400).json({ message: "User must be authenticated" });
		return;
	}

	if (!refId) {
		res.status(400).json({ message: "Payment reference ID is required" });
		return;
	}

	if (!shippingAddress) {
		res.status(400).json({ message: "Shipping address is required" });
		return;
	}

	const transaction = await sequelizeService.connection!.transaction();
	let transactionCommitted = false;

	try {
		const stripe = await initStripe();

		const paymentIntent = await stripe.paymentIntents.retrieve(refId);

		if (paymentIntent.status !== "succeeded") {
			res.status(400).json({ message: "Payment verification failed." });
			return;
		}

		// Fetch cart items (or just the requested "Buy It Now" item(s))
		const cartItems = await Cart.findAll({
			where: {
				userId,
				...(cartItemIds && cartItemIds.length > 0
					? { id: cartItemIds }
					: {}),
			},
			include: [
				{
					model: Product,
					as: "product",
					attributes: [
						"id",
						"name",
						"price",
						"discount_price",
						"vendorId",
						"quantity",
						"type",
						"variants",
					],
					include: [
						{
							model: DropshipProducts,
							as: "dropshipDetails",
						},
					],
				},
			],
		});

		if (!cartItems || cartItems.length === 0) {
			res.status(400).json({ message: "Cart is empty" });
			return;
		}

		// Filter out dropshipped products from cart items
		const dropShippedProducts = cartItems.filter(
			(item) => item.productType === "dropship",
		);

		const user = await User.findByPk(userId, { transaction });
		if (!user) {
			throw new Error("User not found.");
		}

		let vendorsDropshipOrders = null;
		// Place dropship orders with dropshipping service
		if (dropShippedProducts.length > 0) {
			const dropShippedVendorProducts = new Map<string, Cart[]>();

			// Group cart items by vendorId
			dropShippedProducts.forEach((cartItem) => {
				const product = cartItem.product;
				if (product) {
					const vendorId = product.vendorId!;
					if (!dropShippedVendorProducts.has(vendorId)) {
						dropShippedVendorProducts.set(vendorId, []);
					}
					dropShippedVendorProducts.get(vendorId)!.push(cartItem);
				}
			});

			const placeDropshipOrders = await Promise.all(
				Array.from(dropShippedVendorProducts.entries()).map(
					// Place dropship order for each vendor
					async ([vendorId, cartItems]) => {
						// Call the dropshipping service to place orders for these cart items
						const productOrders = cartItems.map((cartItem) => ({
							product_id: cartItem.product?.dropshipDetails.dropshipProductId,
							product_count: cartItem.quantity as number,
							sku_attr: cartItem.dropshipProductSkuAttr as string,
						}));

						// Determine user country code
						const userCountry =
							user?.location?.country?.toLowerCase() === "nigeria"
								? "NG"
								: user?.location?.country?.toLowerCase() === "united states" ||
									user?.location?.country?.toLowerCase() === "usa" ||
									user?.location?.country?.toLowerCase() ===
									"united states of america"
									? "US"
									: "UK";

						const userCity = user?.location?.city;

						if (!shippingAddressZipCode) {
							res
								.status(400)
								.json({ message: "Shipping address zip code is required" });
							return;
						}

						const phoneNumberSplit = splitPhoneNumber(
							user?.phoneNumber as string,
						);

						const dropshipOrderResponse = await dropShippingService.createOrder(
							vendorId,
							{
								// @ts-ignore
								products: productOrders,
								shippingAddress: {
									contact_person: `${user.firstName} ${user.lastName}`,
									full_name: `${user.firstName} ${user.lastName}`,
									country: userCountry,
									province: user.location?.state as string,
									city: userCity as string,
									address: shippingAddress,
									zip: shippingAddressZipCode,
									mobile_no: phoneNumberSplit.phone_number,
									phone_country: phoneNumberSplit.phone_country,
									locale: "en_US",
								},
							},
						);

						return { vendorId, dropshipOrderResponse };
					},
				),
			);

			if (placeDropshipOrders.length === 0) {
				throw new Error("Failed to place dropship orders.");
			}

			vendorsDropshipOrders = placeDropshipOrders;
		}

		// Calculate total Aliexpress delivery fee for dropshipped products
		let totalAliexpressDeliveryFee = 0;
		if (dropShippedProducts.length > 0) {
			totalAliexpressDeliveryFee = await getTotalAliexpressDeliveryFee(
				dropShippedProducts,
				user.location?.country?.toLowerCase() === "nigeria"
					? "NG"
					: user.location?.country?.toLowerCase() === "united states" ||
						user.location?.country?.toLowerCase() === "usa" ||
						user.location?.country?.toLowerCase() ===
						"united states of america"
						? "US"
						: "UK",
				user,
			);
		}

		// Get Admin's product charges
		const productCharges = await ProductCharge.findAll({
			where: { is_active: true },
		});

		// Calculate total price and validate inventory
		let totalAmount = new Decimal(0);
		for (const cartItem of cartItems) {
			const product = cartItem.product;

			if (!product) {
				throw new Error(`Product with ID ${cartItem.productId} not found`);
			}

			let productPrice: Decimal;
			if (product.type === "in_stock") {
				// Check if product.quantity is defined and if there's enough stock before proceeding
				const availableQuantity = product.quantity ?? 0; // If quantity is undefined, fallback to 0
				if (availableQuantity < cartItem.quantity) {
					throw new Error(`Insufficient stock for product: ${product.name}`);
				}

				productPrice = new Decimal(
					(product.discount_price ?? 0) > 0
						? product.discount_price ?? 0
						: product.price ?? 0,
				);
			} else if (product.type === "dropship") {
				const dropshipProductVariant = product.variants?.find(
					(variant) => variant.sku_id === cartItem.dropshipProductSkuId,
				);
				if (!dropshipProductVariant) {
					throw new Error(
						`Dropship product variant with SKU ID ${cartItem.dropshipProductSkuId} not found for product: ${product.name}`,
					);
				}

				const availableQuantity =
					dropshipProductVariant.sku_available_stock ?? 0;

				if (availableQuantity < cartItem.quantity) {
					throw new Error(
						`Insufficient stock for dropship product variant with SKU ID ${cartItem.dropshipProductSkuId} for product: ${product.name}`,
					);
				}

				productPrice = new Decimal(
					//@ts-ignore
					(dropshipProductVariant.offer_sale_price ?? 0) > 0
						? dropshipProductVariant.offer_sale_price ?? 0
						: dropshipProductVariant.sku_price ?? 0,
				);
			} else {
				throw new Error(
					`Unknown product type for product: ${product.name}, type: ${product.type}`,
				);
			}

			// Check for product charge percentage
			const productChargePercentage = productCharges.find(
				(charge) =>
					charge.charge_currency === "USD" &&
					charge.calculation_type === "percentage" &&
					new Decimal(productPrice).greaterThanOrEqualTo(
						charge.minimum_product_amount,
					) &&
					new Decimal(productPrice).lessThanOrEqualTo(
						charge.maximum_product_amount,
					),
			);

			// Check for product charge amount
			const productChargeAmount = productCharges.find(
				(charge) =>
					charge.charge_currency === "USD" &&
					charge.calculation_type === "fixed" &&
					new Decimal(productPrice).greaterThanOrEqualTo(
						charge.minimum_product_amount,
					) &&
					new Decimal(productPrice).lessThanOrEqualTo(
						charge.maximum_product_amount,
					),
			);

			let chargeAmount = new Decimal(0);
			if (productChargePercentage) {
				// Calculate percentage charge
				chargeAmount = chargeAmount
					.plus(new Decimal(productPrice ?? 0))
					.mul(new Decimal(productChargePercentage.charge_percentage).div(100))
					.toNearest(0.01);
			} else if (productChargeAmount) {
				// Use fixed amount charge
				chargeAmount = chargeAmount
					.plus(productChargeAmount.charge_amount ?? 0)
					.toNearest(0.01);
			}

			// Calculate total amount for this cart item
			totalAmount = totalAmount
				.plus(productPrice.plus(chargeAmount).mul(cartItem.quantity))
				.toNearest(0.01);

			// totalAmount += product.price * cartItem.quantity;
		}

		// Add total Aliexpress delivery fee to total amount
		// Add total Aliexpress delivery fee to total amount
		totalAmount = totalAmount.plus(new Decimal(totalAliexpressDeliveryFee)).toNearest(0.01);

		const receivedAmount = new Decimal(paymentIntent.amount_received).div(100);

		if (!receivedAmount.eq(totalAmount)) {
			logger.error(`Payment mismatch: Expected ${totalAmount.toNumber()}, Received ${receivedAmount.toNumber()}`);
			res.status(400).json({
				message: `Payment amount does not match cart total. Expected: $${totalAmount.toNumber()}, Received: $${receivedAmount.toNumber()}`,
			});
			return;
		}

		const vendorOrders: { [key: string]: OrderItem[] } = {}; // Stores vendor-specific order items

		for (const cartItem of cartItems) {
			const product = cartItem.product;
			if (!product)
				throw new Error(`Product with ID ${cartItem.productId} not found`);
			//
			let availableQuantity = 0;
			let productPrice: Decimal = new Decimal(0);
			if (product.type === "in_stock") {
				// Check if product has enough stock
				const availableQuantity = product.quantity ?? 0; // Fallback to 0 if undefined
				if (availableQuantity < cartItem.quantity) {
					throw new Error(`Insufficient stock for product: ${product.name}`);
				}

				productPrice = new Decimal(
					(product.discount_price ?? 0) > 0
						? product.discount_price ?? 0
						: product.price ?? 0,
				);
			} else if (product.type === "dropship") {
				const dropshipProductVariant = product.variants?.find(
					(variant) => variant.sku_id === cartItem.dropshipProductSkuId,
				);

				if (!dropshipProductVariant) {
					throw new BadRequestError(
						`Dropship product variant with SKU ID ${cartItem.dropshipProductSkuId} not found for product: ${product.name}`,
					);
				}

				availableQuantity = dropshipProductVariant.sku_available_stock ?? 0;

				if (availableQuantity < cartItem.quantity) {
					throw new BadRequestError(
						`Insufficient stock for dropship product variant with SKU ID ${cartItem.dropshipProductSkuId} for product: ${product.name}`,
					);
				}

				productPrice = new Decimal(
					//@ts-ignore
					(dropshipProductVariant.offer_sale_price ?? 0) > 0
						? dropshipProductVariant.offer_sale_price ?? 0
						: dropshipProductVariant.sku_price ?? 0,
				);
			}

			const productInfo = await Product.findByPk(cartItem.productId, {
				include: [
					{
						model: Store,
						as: "store",
						attributes: ["name"],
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
					{
						model: DropshipProducts,
						as: "dropshipDetails",
					},
				],
			});

			if (!productInfo) {
				throw new Error(`Product with ID ${cartItem.productId} not found.`);
			}

			if (product.type === "in_stock") {
				// Reduce stock quantity
				const newQuantity = availableQuantity - cartItem.quantity;
				await product.update({ quantity: newQuantity }, { transaction });
			} else if (product.type === "dropship") {
				const dropshipProductVariantIndex = product.variants?.findIndex(
					(variant) => variant.sku_id === cartItem.dropshipProductSkuId,
				);

				if (
					dropshipProductVariantIndex === undefined ||
					dropshipProductVariantIndex < 0
				) {
					throw new Error(
						`Dropship product variant with SKU ID ${cartItem.dropshipProductSkuId} not found for product: ${product.name}`,
					);
				}

				// Reduce dropship variant stock quantity
				const newVariantQuantity = availableQuantity - cartItem.quantity;
				const updatedVariants = [...product.variants!];
				updatedVariants[dropshipProductVariantIndex] = {
					...updatedVariants[dropshipProductVariantIndex],
					sku_available_stock: newVariantQuantity,
				};

				await product.update({ variants: updatedVariants }, { transaction });
			}

			//totalAmount += product.price * cartItem.quantity;

			// Organize order items by vendor
			if (!vendorOrders[product.vendorId]) {
				vendorOrders[product.vendorId] = [];
			}
			vendorOrders[product.vendorId].push({
				vendorId: product.vendorId,
				product: productInfo,
				quantity: cartItem.quantity,
				price: productPrice.toNumber(),
			} as unknown as OrderItem);
		}

		// Create a single order for the buyer
		const order = await Order.create(
			{
				userId,
				totalAmount,
				refId,
				shippingAddress: `${shippingAddress}, ${user.location?.city}, ${user.location?.state}, ${user.location?.country}`,
				status: "pending",
			},
			{ transaction },
		);

		// Process order items per vendor
		// Fetch user before the vendorOrders loop so it's available and not null
		for (const vendorId in vendorOrders) {
			const vendorOrderItems = vendorOrders[vendorId];

			// Loop through each order item for the current vendor
			for (const item of vendorOrderItems) {
				let dropshipOrderIds = null;
				let dropshipProductId = null;
				//@ts-ignore
				if (item.product.type === "dropship") {
					dropshipOrderIds = vendorsDropshipOrders?.find(
						(order) => order?.vendorId === item.vendorId,
					)?.dropshipOrderResponse;

					dropshipProductId =
						//@ts-ignore
						item.product.dropshipDetails.dropshipProductId;
				}

				// Create the order item in the database
				await OrderItem.create(
					{
						vendorId: vendorId,
						orderId: order.id,
						product: item.product,
						quantity: item.quantity,
						price: item.price,
						dropshipProductId,
						dropshipOrderItemIds: dropshipOrderIds,
					},
					{ transaction },
				);

				// Fetch vendor object
				const vendor = await User.findByPk(vendorId, { transaction });

				const admin = await Admin.findByPk(vendorId, { transaction });

				if (!vendor && !admin) {
					throw new Error(`Owner not found`);
				}

				// Fetch user (customer) object
				const user = await User.findByPk(order.userId, { transaction });
				if (!user) {
					throw new Error(`User not found.`);
				}

				if (vendor) {
					try {
						// Create the email message for the current order item
						const message = emailTemplates.newOrderNotification(
							vendor,
							order,
							user,
							item.product,
							item.quantity,
						);
						// Send the email to the vendor
						await sendMail(
							vendor.email,
							`${process.env.APP_NAME} - New Order Received`,
							message,
						);

						if (vendor.fcmToken) {
							try {
								// Send push notification to the vendor
								const notificationMessage = {
									notification: {
										title: "New Order Received",
										body: `You have received a new order (TRACKING NO: ${order.trackingNumber}) for your product.`,
									},
									data: {
										orderId: order.id,
										type: PushNotificationTypes.ORDER_CREATED,
									},
									token: vendor.fcmToken, // FCM token of the vendor
								};

								await sendPushNotificationSingle(notificationMessage);
							} catch (pushError) {
								logger.error("Error sending push notification:", pushError);
							}
						}
					} catch (emailError) {
						logger.error("Error sending email:", emailError);
					}
				} else if (admin) {
					// Create the email message for the current order item
					const message = emailTemplates.newOrderAdminNotification(
						admin,
						order,
						user,
						item.product,
					);
					try {
						// Send the email to the admin
						await sendMail(
							admin.email,
							`${process.env.APP_NAME} - New Order Received`,
							message,
						);

						if (admin.fcmToken) {
							try {
								// Send push notification to the admin
								const notificationMessage = {
									notification: {
										title: "New Order Received",
										body: `A new order (TRACKING NO: ${order.trackingNumber}) has been placed.`,
									},
									data: {
										orderId: order.id,
										type: PushNotificationTypes.ORDER_CREATED,
									},
									token: admin.fcmToken, // FCM token of the admin
								};

								await sendPushNotificationSingle(notificationMessage);
							} catch (pushError) {
								logger.error("Error sending push notification:", pushError);
							}
						}
					} catch (emailError) {
						logger.error("Error sending email:", emailError);
					}
				}
			}
		}

		// Save payment details
		await Payment.create(
			{
				orderId: order.id,
				refId,
				amount: totalAmount,
				currency: "USD",
				status: "success",
				channel: "Stripe",
				paymentDate: new Date(),
			},
			{ transaction },
		);

		// Clear cart
		await Cart.destroy({ where: { userId }, transaction });

		// **Send Notifications**

		// Notify the Buyer
		await Notification.create(
			{
				userId,
				title: "Order Confirmation",
				type: "order_confirmation",
				message: `Your order (TRACKING NO: ${order.trackingNumber}) has been successfully placed.`,
			},
			{ transaction },
		);

		// Notify Each Vendor/Admin
		for (const vendorId in vendorOrders) {
			const vendorOrderItems = vendorOrders[vendorId]; // Get all order items for this vendor
			for (const item of vendorOrderItems) {
				// Loop through each order item for the current vendor

				console.log("Vendor ID: ", vendorId);
				const vendor = await User.findByPk(vendorId);

				const admin = await Admin.findByPk(vendorId);

				if (!vendor && !admin) {
					res.status(404).json({ message: "Owner not found" });
					return;
				}

				if (vendor) {
					await Notification.create(
						{
							userId: vendor.id,
							title: "New Order Received",
							type: "new_order",
							message: `You have received a new order (TRACKING NO: ${order.trackingNumber}) for your product.`,
						},
						{ transaction },
					);

					// Update vendor's pending wallet
					await vendor.update(
						{
							pendingDollarWallet: new Decimal(vendor.pendingDollarWallet || 0)
								.plus(item.price)
								.toNumber(),
						},
						{ transaction, where: { id: vendor.id } },
					);

					const message = emailTemplates.newOrderNotification(
						vendor,
						order,
						user,
						item.product,
						item.quantity,
					);

					try {
						await sendMail(
							vendor.email,
							`${process.env.APP_NAME} - New Order Received`,
							message,
						);
					} catch (emailError) {
						logger.error("Error sending email:", emailError);
					}
				} else if (admin) {
					await Notification.create(
						{
							userId: admin.id,
							title: "New Order Received",
							type: "new_order",
							message: `A new order (TRACKING NO: ${order.trackingNumber}) has been placed for your product.`,
						},
						{ transaction },
					);

					// Commit transaction before sending notifications
					await transaction.commit();
					transactionCommitted = true; // Mark as committed

					const message = emailTemplates.newOrderAdminNotification(
						admin,
						order,
						user,
						item.product,
					);

					try {
						await sendMail(
							admin.email,
							`${process.env.APP_NAME} - New Order Received`,
							message,
						);

						if (admin.fcmToken) {
							try {
								// Send push notification to the admin
								const notificationMessage = {
									notification: {
										title: "New Order Received",
										body: `A new order (TRACKING NO: ${order.trackingNumber}) has been placed.`,
									},
									data: {
										orderId: order.id,
										type: PushNotificationTypes.ORDER_CREATED,
									},
									token: admin.fcmToken, // FCM token of the admin
								};

								await sendPushNotificationSingle(notificationMessage);
							} catch (pushError) {
								logger.error("Error sending push notification:", pushError);
							}
						}
					} catch (emailError) {
						logger.error("Error sending email:", emailError);
					}
				}
			}
		}

		transactionCommitted = true; // Mark as committed
		transaction.commit();

		// Send mail (outside of transaction)
		const message = emailTemplates.orderConfirmationNotification(
			user,
			order,
			vendorOrders,
			"$",
		);
		try {
			await sendMail(
				user.email,
				`${process.env.APP_NAME} - Order Confirmation`,
				message,
			);

			if (user.fcmToken) {
				try {
					// Send push notification to the user
					const notificationMessage = {
						notification: {
							title: "Order Confirmation",
							body: `Your order (TRACKING NO: ${order.trackingNumber}) has been successfully placed.`,
						},
						data: {
							orderId: order.id,
							type: PushNotificationTypes.ORDER_CONFIRMATION,
						},
						token: user.fcmToken, // FCM token of the user
					};

					await sendPushNotificationSingle(notificationMessage);
				} catch (pushError) {
					logger.error("Error sending push notification:", pushError);
				}
			}
		} catch (emailError) {
			logger.error("Error sending email:", emailError);
		}

		res.status(200).json({
			message: "Checkout successful",
		});
	} catch (error: any) {
		if (!transactionCommitted) {
			await transaction.rollback();
		}
		logger.error("Error during checkout:", error);
		res.status(500).json({ message: "Checkout failed: " + error.message });
	}
};

// Bid
export const initializeAuctionInterestPayment = async (
	req: Request,
	res: Response,
): Promise<void> => {
	try {
		const { auctionProductId } = req.body;
		const userId = (req as AuthenticatedRequest).user?.id;
		if (!uuid.validate(String(auctionProductId || ""))) {
			res.status(400).json({ message: "A valid auction product ID is required." });
			return;
		}
		const [user, auctionProduct] = await Promise.all([
			User.findByPk(userId),
			AuctionProduct.findOne({
				where: { id: auctionProductId, auctionStatus: { [Op.in]: ["upcoming", "ongoing"] } },
				include: [{ model: Store, as: "store", include: [{ model: Currency, as: "currency", attributes: ["name", "symbol"] }] }],
			}),
		]);

		if (!user || !auctionProduct) {
			res.status(404).json({ message: "User or active auction not found." });
			return;
		}
		if (auctionProduct.vendorId === userId) {
			res.status(400).json({ message: "You cannot join your own auction." });
			return;
		}
		if (await ShowInterest.findOne({ where: { userId, auctionProductId } })) {
			res.status(409).json({ message: "You have already joined this auction." });
			return;
		}

		const fee = Number(auctionProduct.participantsInterestFee || 0);
		if (fee <= 0) {
			res.status(400).json({ message: "This auction does not require a participation payment." });
			return;
		}
		const currency = (auctionProduct as any).store?.currency;
		if (currency?.name?.toLowerCase() !== "naira" && !["#", "₦"].includes(currency?.symbol)) {
			res.status(400).json({ message: "Secure auction participation payment is currently available only for NGN auctions." });
			return;
		}

		const gateway = await PaymentGateway.findOne({ where: { name: { [Op.like]: "%paystack%" }, isActive: true } });
		const secretKey = gateway?.secretKey || process.env.PAYSTACK_SECRET_KEY;
		if (!secretKey) {
			res.status(503).json({ message: "Secure payment is temporarily unavailable." });
			return;
		}
		const refId = `psk_auction_${uuid.v4()}_${Date.now()}`;
		const paystackDetails = await initializePaystackPayment(refId, fee, user.email, secretKey);
		res.status(200).json({ message: "Payment initialized.", data: { refId, amount: fee, paystackDetails } });
	} catch (error: any) {
		logger.error("Error initializing auction participation payment:", error);
		res.status(500).json({ message: "Could not initialize secure payment." });
	}
};

export const showInterest = async (
	req: Request,
	res: Response,
): Promise<void> => {
	try {
		const { auctionProductId, amountPaid, refId } = req.body;
		const userId = (req as AuthenticatedRequest).user?.id; // Get the authenticated user's ID

		// Fetch the auction product
		const auctionProduct = await AuctionProduct.findOne({
			where: {
				id: auctionProductId,
				auctionStatus: { [Op.in]: ["upcoming", "ongoing"] },
			},
			include: [{ model: Store, as: "store", include: [{ model: Currency, as: "currency", attributes: ["name", "symbol"] }] }],
		});

		if (!auctionProduct) {
			res
				.status(404)
				.json({ message: "Auction product not found or auction has ended." });
			return;
		}

		// Prevent vendor from showing interest in their own auction
		if (auctionProduct.vendorId === userId) {
			res.status(400).json({
				message: "Vendors cannot register interest in their own auctions.",
			});
			return;
		}

		// Enforce participation fee if configured
		const requiredFee = Number(auctionProduct.participantsInterestFee || 0);
		let numericAmountPaid = 0;
		let verifiedPayment: any = null;
		if (requiredFee > 0) {
			if (!refId) {
				res.status(400).json({ message: "A verified payment reference is required for this auction." });
				return;
			}
			const gateway = await PaymentGateway.findOne({ where: { name: { [Op.like]: "%paystack%" }, isActive: true } });
			const secretKey = gateway?.secretKey || process.env.PAYSTACK_SECRET_KEY;
			if (!secretKey) {
				res.status(503).json({ message: "Secure payment is temporarily unavailable." });
				return;
			}
			if (await Transaction.findOne({ where: { refId } })) {
				res.status(409).json({ message: "This payment reference has already been used." });
				return;
			}
			verifiedPayment = await verifyPayment(refId, secretKey);
			numericAmountPaid = Number(verifiedPayment.amount || 0) / 100;
			if (verifiedPayment.status !== "success" || String(verifiedPayment.currency || "").toUpperCase() !== "NGN" || !new Decimal(numericAmountPaid).equals(requiredFee)) {
				res.status(400).json({ message: "The verified payment does not match this auction's participation fee." });
				return;
			}
		} else if (Number(amountPaid || 0) !== 0) {
			res.status(400).json({ message: "This auction has free participation." });
			return;
		}

		const registrationTransaction = await sequelizeService.connection!.transaction();
		let newInterest: ShowInterest;
		try {
			await auctionProduct.reload({ transaction: registrationTransaction, lock: registrationTransaction.LOCK.UPDATE });
			const existingInterest = await ShowInterest.findOne({ where: { userId, auctionProductId }, transaction: registrationTransaction });
			if (existingInterest) {
				await registrationTransaction.rollback();
				res.status(409).json({ message: "You have already joined this auction." });
				return;
			}
			newInterest = await ShowInterest.create({ userId, auctionProductId, amountPaid: numericAmountPaid, status: "confirmed" }, { transaction: registrationTransaction });
			if (verifiedPayment) {
				await Transaction.create({
					userId,
					amount: numericAmountPaid,
					currency: "NGN",
					transactionType: "auction_participation",
					refId,
					status: "completed",
					metadata: { auctionProductId, channel: verifiedPayment.channel },
				}, { transaction: registrationTransaction });
			}
			await registrationTransaction.commit();
		} catch (registrationError) {
			await registrationTransaction.rollback();
			throw registrationError;
		}

		// Fetch the user based on userId
		const user = await User.findOne({ where: { id: userId } });

		if (!user) {
			logger.warn(
				`User with ID ${userId} not found. Email notification skipped.`,
			);
			res.status(404).json({ message: "User not found." });
			return;
		}

		// Notify user via email
		if (user.email) {
			const message = emailTemplates.interestNotification(
				user,
				numericAmountPaid,
				auctionProduct,
			);
			try {
				await sendMail(
					user.email,
					`${process.env.APP_NAME} - Interest Confirmation`,
					message,
				);
			} catch (emailError) {
				logger.error("Error sending email notification:", emailError);
			}
		} else {
			logger.warn(`User with ID ${userId} has no email. Notification skipped.`);
		}

		try {
			// create auction reminder
			await createAuctionReminder(
				user.id,
				auctionProductId,
				auctionProduct.startDate,
			);
		} catch (reminderError) {
			logger.error("Error creating auction reminder:", reminderError);
		}

		res.status(200).json({
			message: "Interest recorded successfully. Please wait for confirmation.",
			data: newInterest,
		});
	} catch (error: any) {
		logger.error("Error showing interest:", error);
		res.status(500).json({
			message:
				error.message || "An error occurred while recording your interest.",
		});
	}
};

export const getAllAuctionProductsInterest = async (
	req: Request,
	res: Response,
): Promise<void> => {
	try {
		const userId = (req as AuthenticatedRequest).user?.id; // Get authenticated user ID

		if (!userId) {
			res
				.status(401)
				.json({ message: "Unauthorized: User not authenticated." });
			return;
		}

		// Fetch all interests for the authenticated user
		const userAuctionProductInterests = await ShowInterest.findAll({
			where: { userId }, // Filter by authenticated user ID
			include: [
				{
					model: AuctionProduct,
					as: "auctionProduct",
					include: [
						{
							model: User,
							as: "vendor",
						},
						{
							model: Admin,
							as: "admin",
							attributes: ["id", "name", "email"],
						},
						{
							model: Store,
							as: "store",
							attributes: ["name"],
							include: [
								{
									model: Currency,
									as: "currency",
									attributes: ["symbol"],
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
		});

		res.status(200).json({
			message: "User auction product interests retrieved successfully.",
			data: userAuctionProductInterests,
		});
	} catch (error: any) {
		logger.error("Error retrieving user auction product interests:", error);
		res.status(500).json({
			message: error.message || "An error occurred while retrieving interests.",
		});
	}
};

export const placeBid = async (req: Request, res: Response): Promise<void> => {
	const transaction = await sequelizeService.connection!.transaction();
	try {
		const { auctionProductId, bidAmount } = req.body;
		const user = (req as AuthenticatedRequest).user;
		const bidderId = user?.id;

		const numericBidAmount = Number(bidAmount);
		if (isNaN(numericBidAmount) || numericBidAmount <= 0) {
			await transaction.rollback();
			res.status(400).json({ message: "Invalid bid amount." });
			return;
		}

		// 1. Verify user has confirmed interest
		const existingInterest = await ShowInterest.findOne({
			where: {
				userId: bidderId,
				auctionProductId,
				status: "confirmed",
			},
			transaction,
		});

		if (!existingInterest) {
			await transaction.rollback();
			res.status(403).json({
				message: "You must show interest in this auction before placing a bid.",
			});
			return;
		}

		// 2. Fetch auction product with row lock (FOR UPDATE)
		const now = new Date();
		const auctionProduct = await AuctionProduct.findOne({
			where: {
				id: auctionProductId,
				auctionStatus: "ongoing",
				startDate: { [Op.lte]: now },
				endDate: { [Op.gt]: now },
			},
			lock: transaction.LOCK.UPDATE,
			transaction,
		});

		if (!auctionProduct) {
			await transaction.rollback();
			res.status(404).json({
				message: "Auction product not found, not ongoing, or auction has ended.",
			});
			return;
		}

		// 3. Prevent vendor from bidding on own product
		if (auctionProduct.vendorId === bidderId) {
			await transaction.rollback();
			res.status(400).json({
				message: "You cannot bid on your own auction product.",
			});
			return;
		}

		// 4. Check maxBidsPerUser if configured
		const maxBids = Number(auctionProduct.maxBidsPerUser || 0);
		let existingBid = await Bid.findOne({
			where: { auctionProductId, bidderId },
			transaction,
		});

		if (maxBids > 0 && existingBid && Number(existingBid.bidCount || 0) >= maxBids) {
			await transaction.rollback();
			res.status(400).json({
				message: `You have reached the maximum allowed bids (${maxBids}) for this auction.`,
			});
			return;
		}

		// 5. Query current highest bid inside transaction
		const highestBid = await Bid.findOne({
			where: { auctionProductId },
			order: [["bidAmount", "DESC"]],
			transaction,
		});

		const highestBidAmount = highestBid ? Number(highestBid.bidAmount) : 0;
		const bidIncrement = Number(auctionProduct.bidIncrement || 0);
		const startingPrice = Number(auctionProduct.price || 0);

		const minAcceptableBid = highestBid
			? highestBidAmount + bidIncrement
			: startingPrice;

		if (numericBidAmount < minAcceptableBid) {
			await transaction.rollback();
			res.status(400).json({
				message: `Bid amount must be at least ${minAcceptableBid.toFixed(2)}.`,
			});
			return;
		}

		// Prevent bidding equal to or lower than user's own current bid
		if (existingBid && numericBidAmount <= Number(existingBid.bidAmount)) {
			await transaction.rollback();
			res.status(400).json({
				message: "Your new bid must be higher than your current bid.",
			});
			return;
		}

		// 6. Demote all previous winning bids
		await Bid.update(
			{ isWinningBid: false },
			{
				where: { auctionProductId },
				transaction,
			},
		);

		let savedBid: Bid;
		if (existingBid) {
			existingBid.bidAmount = numericBidAmount;
			existingBid.isWinningBid = true;
			existingBid.bidCount = Number(existingBid.bidCount || 0) + 1;
			await existingBid.save({ transaction });
			savedBid = existingBid;
		} else {
			savedBid = await Bid.create(
				{
					auctionProductId,
					bidderId,
					bidAmount: numericBidAmount,
					bidCount: 1,
					isWinningBid: true,
				},
				{ transaction },
			);
		}

		// Commit transaction
		await transaction.commit();

		// 7. Emit WebSocket event to auction room AFTER commit
		const bidderName = user ? `${user.firstName || ""} ${user.lastName || ""}`.trim() : "Bidder";
		io.to(auctionProductId).emit("newBid", {
			auctionProductId,
			bidAmount: savedBid.bidAmount,
			bidderId: savedBid.bidderId,
			bidderName: bidderName || "Bidder",
			bidCount: savedBid.bidCount,
		});

		// 8. Asynchronous outbid notifications (outside transaction, non-blocking)
		try {
			const previousBids = await Bid.findAll({
				where: {
					auctionProductId,
					bidderId: { [Op.ne]: bidderId },
				},
				include: [{ model: User, as: "user" }],
			});

			for (const prevBid of previousBids) {
				if (prevBid.user && prevBid.user.email) {
					try {
						const message = emailTemplates.outBidNotification(
							prevBid,
							auctionProduct,
						);
						await sendMail(
							prevBid.user.email,
							`${process.env.APP_NAME} - Outbid Notification`,
							message,
						);
					} catch (emailErr) {
						logger.error(`Error sending outbid email to ${prevBid.user.email}:`, emailErr);
					}
				}
			}
		} catch (notifyErr) {
			logger.error("Error processing outbid notifications:", notifyErr);
		}

		res.status(200).json({
			message: "Bid placed successfully.",
			data: savedBid,
		});
	} catch (error: any) {
		if (transaction) {
			try {
				await transaction.rollback();
			} catch (_) {}
		}
		logger.error("Error placing bid:", error);
		res.status(500).json({
			message: "An error occurred while placing your bid.",
		});
	}
};

export const actionProductBidders = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const { auctionproductId } = req.query; // Ensure userId is passed in the request

	try {
		// Fetch the main product by ID or SKU
		const product = await AuctionProduct.findOne({
			where: {
				[Op.or]: [
					{ id: auctionproductId },
					{ SKU: auctionproductId }, // Replace 'SKU' with the actual SKU column name if different
				],
			},
			include: [
				{
					model: User,
					as: "vendor",
				},
				{
					model: Admin,
					as: "admin",
					attributes: ["id", "name", "email"],
				},
				{
					model: Store,
					as: "store",
					include: [
						{
							model: Currency,
							as: "currency",
							attributes: ["symbol"],
						},
					],
				},
				{
					model: SubCategory,
					as: "sub_category",
					attributes: ["id", "name"],
				},
				{
					model: Bid,
					as: "bids",
					include: [
						{
							model: User,
							as: "user",
						},
					],
				},
			],
		});

		if (!product) {
			res.status(404).json({ message: "Product not found" });
			return;
		}

		res.status(200).json({ data: product });
	} catch (error: any) {
		logger.error("Error fetching product:", error);
		res.status(500).json({
			message: error.message || "An error occurred while fetching the product.",
		});
	}
};

export const becomeVendor = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const userId = (req as AuthenticatedRequest).user?.id; // Authenticated user ID from middleware

	if (!userId) {
		res.status(400).json({ message: "User must be authenticated" });
		return;
	}

	const transaction = await sequelizeService.connection!.transaction();

	try {
		// Fetch the user
		const user = await User.findByPk(userId, { transaction });

		if (!user) {
			res.status(404).json({ message: "User not found" });
			await transaction.rollback();
			return;
		}

		// Check if the user is already a vendor
		if (user.accountType === "Vendor") {
			res.status(400).json({ message: "User is already a vendor" });
			await transaction.rollback();
			return;
		}

		// Check if the user is eligible to become a vendor
		if (user.accountType !== "Customer") {
			res
				.status(400)
				.json({ message: "Account type cannot be changed to vendor" });
			await transaction.rollback();
			return;
		}

		// Update the accountType to vendor
		user.accountType = "Vendor";
		await user.save({ transaction });

		// Find the free subscription plan
		const freePlan = await SubscriptionPlan.findOne({
			where: { name: "Free Plan" },
			transaction,
		});

		if (!freePlan) {
			res
				.status(400)
				.json({ message: "Free plan not found. Please contact support." });
			await transaction.rollback();
			return;
		}

		// Assign the free plan to the new user
		const startDate = new Date();
		const endDate = new Date();
		endDate.setMonth(startDate.getMonth() + freePlan.duration);

		await VendorSubscription.create(
			{
				vendorId: user.id,
				subscriptionPlanId: freePlan.id,
				startDate,
				endDate,
				isActive: true,
			},
			{ transaction },
		);

		// Send a notification for becoming a vendor
		await Notification.create(
			{
				userId: user.id,
				title: "Welcome, Vendor!",
				message:
					"Congratulations! You are now a vendor. Start setting up your store and manage your products.",
				type: "vendor",
			},
			{ transaction },
		);

		await transaction.commit(); // Commit transaction
		res
			.status(200)
			.json({ message: "Account successfully upgraded to vendor" });
	} catch (error) {
		await transaction.rollback(); // Rollback transaction on error
		logger.error("Error upgrading account to vendor:", error);
		res.status(500).json({ message: "Failed to update account type" });
	}
};

export const getUserNotifications = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const userId = (req as AuthenticatedRequest).user?.id; // Authenticated user ID from middleware

	if (!userId) {
		res.status(400).json({ message: "User must be authenticated" });
		return;
	}

	const { isRead, limit = 10, page = 1 } = req.query; // Query params

	try {
		// Build the query conditions
		const where: any = { userId };

		if (isRead !== undefined) {
			where.isRead = isRead === "true";
		}

		// Calculate offset for pagination
		const paginationLimit = parseInt(limit as string, 10);
		const paginationPage = parseInt(page as string, 10);
		const offset = (paginationPage - 1) * paginationLimit;

		// Fetch notifications with filters, pagination, and sorting
		const { rows: notifications, count: total } =
			await Notification.findAndCountAll({
				where,
				order: [["createdAt", "DESC"]],
				limit: paginationLimit,
				offset,
			});

		res.status(200).json({
			data: notifications,
			meta: {
				total,
				page: paginationPage,
				limit: paginationLimit,
				totalPages: Math.ceil(total / paginationLimit),
			},
		});
	} catch (error) {
		logger.error("Error fetching notifications:", error);
		res.status(500).json({ message: "Failed to fetch notifications", error });
	}
};

export const userMarkNotificationAsRead = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const userId = (req as AuthenticatedRequest).user?.id; // Authenticated user ID from middleware
	const notificationId = req.query.notificationId as string; // Notification ID passed in the request body

	if (!userId) {
		res.status(400).json({ message: "User must be authenticated" });
		return;
	}

	if (!notificationId) {
		res.status(400).json({ message: "Notification ID is required" });
		return;
	}

	try {
		// Fetch the notification to ensure it belongs to the user
		const notification = await Notification.findOne({
			where: { id: notificationId, userId },
		});

		if (!notification) {
			res.status(404).json({
				message: "Notification not found or does not belong to the user",
			});
			return;
		}

		// Update the `readAt` field to mark it as read
		notification.isRead = true;
		await notification.save();

		res.status(200).json({ message: "Notification marked as read" });
	} catch (error) {
		logger.error("Error marking notification as read:", error);
		res.status(500).json({ message: "Failed to mark notification as read" });
	}
};

export const userMarkAllNotificationsAsRead = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const userId = (req as AuthenticatedRequest).user?.id;
	if (!userId) {
		res.status(401).json({ message: "User must be authenticated" });
		return;
	}
	try {
		const [updated] = await Notification.update(
			{ isRead: true },
			{ where: { userId, isRead: false } },
		);
		res.status(200).json({ message: "All notifications marked as read", data: { updated } });
	} catch (error) {
		logger.error("Error marking all notifications as read:", error);
		res.status(500).json({ message: "Failed to mark notifications as read" });
	}
};

export const getAllOrders = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const userId = (req as AuthenticatedRequest).user?.id; // Authenticated user ID from middleware

	if (!userId) {
		res.status(400).json({ message: "User must be authenticated" });
		return;
	}

	const { trackingNumber } = req.query; // Only track by tracking number, no pagination

	try {
		// Fetch orders with the count of order items, and apply search by tracking number
		const orders = await Order.findAll({
			where: {
				userId,
				...(trackingNumber && {
					trackingNumber: { [Op.like]: `%${trackingNumber}%` }, // Search by tracking number
				}),
			},
			attributes: {
				include: [
					[
						Sequelize.fn("COUNT", Sequelize.col("orderItems.id")),
						"orderItemsCount", // Alias for the count of order items
					],
				],
			},
			include: [
				{
					model: OrderItem,
					as: "orderItems",
					attributes: [], // Do not include actual order items
				},
			],
			group: ["Order.id"], // Group by order to ensure correct counting
			order: [["createdAt", "DESC"]], // Order by createdAt
		});

		if (!orders || orders.length === 0) {
			res.status(404).json({ message: "No orders found for this user" });
			return;
		}

		// Return the response with orders data
		res.status(200).json({
			message: "Orders retrieved successfully",
			data: orders,
		});
	} catch (error) {
		logger.error("Error fetching orders:", error);
		res.status(500).json({ message: "Internal server error" });
	}
};

export const getAllOrderItems = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const { orderId, vendorId, page = 1, limit = 10 } = req.query;
	const userId = (req as AuthenticatedRequest).user?.id;

	if (!userId) {
		res.status(401).json({ message: "User must be authenticated" });
		return;
	}

	// Convert `page` and `limit` to numbers and ensure they are valid
	const pageNumber = parseInt(page as string, 10);
	const limitNumber = parseInt(limit as string, 10);
	const offset = (pageNumber - 1) * limitNumber;

	try {
		// Ensure `orderId` is provided
		if (!orderId) {
			res.status(400).json({ message: "Order ID is required" });
			return;
		}

		// Query for order items with pagination and required associations
		const { rows: orderItems, count } = await OrderItem.findAndCountAll({
			where: {
				orderId,
				...(vendorId != null && { vendorId }),
			},
			limit: limitNumber,
			offset,
			order: [["createdAt", "DESC"]],
			include: [
				{
					model: Order,
					as: "order",
					where: { userId },
					required: true,
					attributes: [
						"id",
						"trackingNumber",
						"shippingAddress",
						"totalAmount",
						"createdAt",
					],
				},
			],
		});

		if (!orderItems || orderItems.length === 0) {
			res.status(404).json({ message: "No items found for this order" });
			return;
		}

		// Prepare metadata for pagination
		const totalPages = Math.ceil(count / limitNumber);

		res.status(200).json({
			message: "Order items retrieved successfully",
			data: orderItems,
			meta: {
				total: count, // Total number of order items
				page: pageNumber,
				limit: limitNumber,
				totalPages,
			},
		});
	} catch (error) {
		logger.error("Error fetching order items:", error);
		res.status(500).json({ message: "Internal server error" });
	}
};

export const viewOrderItem = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const { orderItemId } = req.query;
	const userId = (req as AuthenticatedRequest).user?.id;

	if (!userId) {
		res.status(401).json({ message: "User must be authenticated" });
		return;
	}

	try {
		// Query for a single order item and required associations
		const orderItem = await OrderItem.findOne({
			where: { id: orderItemId },
			include: [
				{
					model: Order,
					as: "order",
					where: { userId },
					required: true,
					include: [
						{
							model: User,
							as: "user",
							attributes: [
								"id",
								"firstName",
								"lastName",
								"email",
								"phoneNumber",
							], // Include user details
						},
					],
				},
			],
		});

		// If order item is not found
		if (!orderItem) {
			res.status(404).json({ message: "Order item not found" });
			return;
		}

		// Convert Sequelize model to plain object and add computed field
		const formattedOrderItem = {
			...orderItem.get(), // Convert to plain object
			totalPrice: orderItem.quantity * orderItem.price, // Compute total price
		};

		res.status(200).json({
			message: "Order item retrieved successfully",
			data: formattedOrderItem,
		});
	} catch (error) {
		logger.error("Error fetching order item:", error);
		res.status(500).json({ message: "Internal server error" });
	}
};

export const updateOrderStatus = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const { status, orderItemId, deliveryCode } = req.body;

	const userId = (req as AuthenticatedRequest).user?.id; // Authenticated user ID from middleware

	if (!userId) {
		res.status(400).json({ message: "User must be authenticated" });
		return;
	}

	// Define allowed statuses
	const allowedStatuses = [
		"pending",
		"processing",
		"shipped",
		"delivered",
		"cancelled",
	];

	if (!allowedStatuses.includes(status)) {
		res.status(400).json({ message: "Invalid order status provided." });
		return;
	}

	// Start transaction
	const transaction = await sequelizeService.connection!.transaction();

	try {
		let newDeliveryCode: string | null = null;

		// Find the order item
		const order = await OrderItem.findOne({
			where: { id: orderItemId },
			transaction,
		});

		if (!order) {
			await transaction.rollback();
			res.status(404).json({ message: "Order item not found." });
			return;
		}

		const mainOrder = await Order.findOne({ where: { id: order.orderId } });

		if (!mainOrder) {
			await transaction.rollback();
			res.status(404).json({ message: "Buyer information not found." });
			return;
		}

		const buyer = await User.findByPk(mainOrder.userId, { transaction });

		if (!buyer) {
			await transaction.rollback();
			res.status(404).json({ message: "Buyer not found." });
			return;
		}

		const isBuyer = mainOrder.userId === userId;
		const isSeller = order.vendorId === userId;
		if (!isBuyer && !isSeller) {
			await transaction.rollback();
			res.status(403).json({ message: "You cannot update this order item." });
			return;
		}

		const buyerTransitions: Record<string, string[]> = {
			pending: ["cancelled"],
			shipped: ["delivered"],
		};
		const sellerTransitions: Record<string, string[]> = {
			pending: ["processing", "cancelled"],
			processing: ["shipped", "cancelled"],
			shipped: ["delivered"],
		};
		const allowedNextStatuses = isBuyer
			? buyerTransitions[order.status] || []
			: sellerTransitions[order.status] || [];

		if (!allowedNextStatuses.includes(status)) {
			await transaction.rollback();
			res.status(400).json({
				message: `The order cannot move from ${order.status} to ${status}.`,
			});
			return;
		}

		// If the order is already delivered or cancelled, stop further processing
		if (order.status === "delivered" || order.status === "cancelled") {
			await transaction.rollback();
			res.status(400).json({
				message: `Order is already ${order.status}. No further updates are allowed.`,
			});
			return;
		}

		let productData: ProductData | null = order.product as ProductData;

		// If product data is stored as a string, parse it
		if (typeof order.product === "string") {
			productData = JSON.parse(order.product) as ProductData;
		}

		// Extract vendorId safely
		const vendorId = productData?.vendorId ?? null;
		const currencySymbol = productData?.store?.currency?.symbol ?? null;

		if (!vendorId) {
			await transaction.rollback();
			res.status(400).json({ message: "Vendor ID not found in product data." });
			return;
		}

		if (!isBuyer && String(vendorId) !== String(userId)) {
			await transaction.rollback();
			res.status(403).json({
				message: "You can only update the status of your own order items.",
			});
			return;
		}

		if (!currencySymbol) {
			await transaction.rollback();
			res.status(400).json({ message: "Currency not found in product data." });
			return;
		}

		// If the order is delivered, verify the delivery code
		if (status === "delivered") {
			if (!deliveryCode) {
				await transaction.rollback();
				res
					.status(400)
					.json({ message: "Delivery code is required to mark as delivered." });
				return;
			}
			if (
				!mainOrder.deliveryCode ||
				deliveryCode.trim().toUpperCase() !== mainOrder.deliveryCode.toUpperCase()
			) {
				await transaction.rollback();
				res.status(400).json({ message: "Invalid delivery code." });
				return;
			}
		}
		// Update the order status
		order.status = status;
		// If status is shipped, generate delivery code and email customer
		if (status === "shipped") {
			const deliveryCode = crypto.randomBytes(6).toString("hex").toUpperCase();
			newDeliveryCode = deliveryCode; // Store the new delivery code
			const mainOrder = await Order.findOne({
				where: { id: order.orderId },
				transaction,
			});
			if (mainOrder) {
				mainOrder.deliveryCode = deliveryCode;
				await mainOrder.save({ transaction });
				// Send email to customer
				const customer = await User.findByPk(mainOrder.userId, { transaction });
				if (customer) {
					const html = `
            <h3>Hi ${customer.firstName},</h3>
            <p>Your order <strong>#${mainOrder.id}</strong> has been shipped.</p>
            <p>Please be available to collect it. Use the code below to confirm delivery:</p>
            <h2 style="color: blue;">${deliveryCode}</h2>
            <p>Thanks for shopping with us!</p>
          `;
					try {
						await sendMail(
							customer.email,
							"Your order has been shipped!",
							html,
						);
					} catch (emailError) {
						logger.error("Error sending shipping email:", emailError);
					}

					// Notify the customer about the shipping with push notification
					if (customer.fcmToken) {
						const notificationMessage = {
							notification: {
								title: "Order Shipped",
								body: `Your order #${mainOrder.id} has been shipped. Use code ${deliveryCode} to confirm delivery.`,
							},
							data: {
								orderId: mainOrder.id.toString(),
								deliveryCode: deliveryCode,
								type: PushNotificationTypes.ORDER_SHIPPED,
							},
							token: customer.fcmToken,
						};

						try {
							await sendPushNotificationSingle(notificationMessage);
						} catch (pushError) {
							logger.error("Error sending push notification:", pushError);
						}
					}
				}
			}
		}
		await order.save({ transaction });

		// Check if vendorId exists in the User or Admin table
		const vendor = await User.findByPk(vendorId, { transaction });
		const admin = await Admin.findByPk(vendorId, { transaction });

		if (!vendor && !admin) {
			await transaction.rollback();
			res.status(404).json({ message: "Product owner not found." });
			return;
		}

		// If the order is delivered, add funds to the vendor's wallet
		if (
			(status === "delivered" && currencySymbol === "#" && vendor) ||
			(status === "delivered" && currencySymbol === "₦" && vendor)
		) {
			const price = Number(order.price) * Number(order.quantity);

			vendor.wallet = Number(vendor.wallet) + price;

			vendor.pendingWallet = new Decimal(Number(vendor.pendingWallet))
				.minus(price)
				.toNumber();

			await vendor.save({ transaction });

			// Mark Transaction as completed
			const existingTransaction = await Transaction.findOne({
				where: { refId: order.id, transactionType: "sale" },
				transaction,
			});
			if (existingTransaction) {
				existingTransaction.status = "completed";
				await existingTransaction.save({ transaction });
			}
		}

		// If the order is delivered and the currency is USD, add funds to the vendor's wallet
		if (status === "delivered" && currencySymbol === "$" && vendor) {
			const price = Number(order.price) * Number(order.quantity);

			vendor.dollarWallet = Number(vendor.dollarWallet) + price;

			vendor.pendingDollarWallet = new Decimal(
				Number(vendor.pendingDollarWallet),
			)
				.minus(price)
				.toNumber();

			await vendor.save({ transaction });

			// Mark Transaction as completed
			const existingTransaction = await Transaction.findOne({
				where: { refId: order.id, transactionType: "sale" },
				transaction,
			});
			if (existingTransaction) {
				existingTransaction.status = "completed";
				await existingTransaction.save({ transaction });
			}
		}

		// Send a notification to the Buyer
		await Notification.create(
			{
				userId: mainOrder.userId,
				title: "Order Status Updated",
				message: `Your product has been marked as '${status}'.`,
				type: "order_status_update",
			},
			{ transaction },
		);

		// Send a notification to the vendor/admin (who owns the product)
		await Notification.create(
			{
				userId: vendorId,
				title: "Order Status Updated",
				message: `The status of the product '${productData?.name}' purchased from you has been updated to '${status}'.`,
				type: "order_status_update",
			},
			{ transaction },
		);

		if (buyer.fcmToken) {
			// Send push notification to the buyer
			const notificationMessage = {
				notification: {
					title: "Order Status Update",
					body: `Your order status has been updated to '${status}'.`,
				},
				data: {
					orderId: mainOrder.id.toString(),
					type: PushNotificationTypes.ORDER_STATUS_UPDATE,
				},
				token: buyer.fcmToken,
			};

			try {
				await sendPushNotificationSingle(notificationMessage);
			} catch (pushError) {
				logger.error("Error sending push notification to buyer:", pushError);
			}
		}

		if (vendor && vendor.fcmToken) {
			// Send push notification to the vendor
			const vendorNotificationMessage = {
				notification: {
					title: "Order Status Update",
					body: `The status of your product '${productData?.name}' has been updated to '${status}'.`,
				},
				data: {
					orderId: mainOrder.id.toString(),
					type: PushNotificationTypes.ORDER_STATUS_UPDATE,
				},
				token: vendor.fcmToken,
			};

			try {
				await sendPushNotificationSingle(vendorNotificationMessage);
			} catch (pushError) {
				logger.error("Error sending push notification to vendor:", pushError);
			}
		}

		// Commit transaction
		await transaction.commit();

		// Send mail (outside of transaction)
		const message = emailTemplates.orderStatusUpdateNotification(
			buyer,
			status,
			productData?.name,
			deliveryCode || newDeliveryCode,
		);
		try {
			await sendMail(
				buyer.email,
				`${process.env.APP_NAME} - Order Status Update`,
				message,
			);
		} catch (emailError) {
			logger.error("Error sending email:", emailError);
		}

		res.status(200).json({
			message: `Order status updated to '${status}' successfully.`,
			data: order,
		});
	} catch (error) {
		await transaction.rollback();
		logger.error("Error updating order status:", error);
		res
			.status(500)
			.json({ message: "An error occurred while updating the order status." });
	}
};

export const getPaymentDetails = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const { orderId, page = 1, limit = 10 } = req.query;

	// Convert `page` and `limit` to numbers
	const pageNumber = parseInt(page as string, 10);
	const limitNumber = parseInt(limit as string, 10);

	// Calculate the offset for pagination
	const offset = (pageNumber - 1) * limitNumber;

	try {
		// Fetch payments for the given orderId with pagination
		const { count, rows: payments } = await Payment.findAndCountAll({
			where: { orderId },
			limit: limitNumber,
			offset: offset,
			order: [["createdAt", "DESC"]], // Order by latest payments
		});

		if (!payments || payments.length === 0) {
			res.status(404).json({ message: "No payments found for this order" });
			return;
		}

		res.status(200).json({
			message: "Payments retrieved successfully",
			data: payments,
			meta: {
				total: count, // Total number of payments for the order
				page: pageNumber,
				limit: limitNumber,
				totalPages: Math.ceil(count / limitNumber), // Calculate total pages
			},
		});
	} catch (error) {
		logger.error("Error fetching payment details:", error);
		res.status(500).json({ message: "Internal server error" });
	}
};

export const toggleSaveProduct = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const { productId } = req.body;
	const userId = (req as AuthenticatedRequest).user?.id; // Authenticated user ID from middleware

	try {
		// Check if the product exists
		const product = await Product.findOne({
			where: { id: productId, status: "active" },
		});
		if (!product) {
			res.status(404).json({ message: "Product not found" });
			return;
		}

		// Check if the product is already saved (wishlist)
		const existingSavedProduct = await SaveProduct.findOne({
			where: { userId, productId },
		});

		if (existingSavedProduct) {
			// If exists, remove it (toggle)
			await existingSavedProduct.destroy();
			res.status(200).json({ message: "Product removed from your saved list" });
		} else {
			// Otherwise, add the product to the saved list
			await SaveProduct.create({ userId, productId });
			res.status(200).json({ message: "Product added to your saved list" });
		}
	} catch (error: any) {
		logger.error("Error toggling save product:", error);
		res
			.status(500)
			.json({ message: "An error occurred while processing the request." });
	}
};

export const getSavedProducts = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const userId = (req as AuthenticatedRequest).user?.id; // Authenticated user ID from middleware

	try {
		// Fetch all saved products for the authenticated user
		const savedProducts = await SaveProduct.findAll({
			where: { userId },
			include: [
				{
					model: Product,
					as: "product", // Adjust the alias if necessary
					where: { status: "active" }, // Only include active products
					include: [
						{
							model: User,
							as: "vendor",
						},
						{
							model: Admin,
							as: "admin",
							attributes: ["id", "name", "email"],
						},
						{
							model: SubCategory,
							as: "sub_category",
							attributes: ["id", "name", "categoryId"],
							include: [
								{
									model: Category,
									as: "category",
									attributes: ["id", "name"],
								},
							],
						},
						{
							model: Store,
							as: "store",
							attributes: ["id", "name"],
							include: [
								{
									model: Currency,
									as: "currency",
									attributes: ["symbol"],
								},
							],
						},
					],
				},
			],
		});

		// An empty collection is a successful result, not a missing resource.
		if (savedProducts.length === 0) {
			res.status(200).json({ data: [] });
			return;
		}

		// Attach `isVerified` and `purchaseType` to each product, matching the
		// shape returned by the main /products listing endpoint, so listing
		// cards can render the correct action (Add to Cart vs Request an Offer
		// vs Contact Seller) without re-deriving it themselves.
		const formattedSavedProducts = await Promise.all(
			savedProducts.map(async (saved: any) => {
				const savedJson = saved.toJSON();
				const product = savedJson.product;

				if (product?.vendor) {
					const kyc = await KYC.findOne({ where: { vendorId: product.vendor.id } });
					product.vendor.isVerified = kyc ? kyc.isVerified : false;
				}

				if (product) {
					product.purchaseType = getProductPurchaseType(product);
				}

				return savedJson;
			}),
		);

		// Send the saved products in the response
		res.status(200).json({ data: formattedSavedProducts });
	} catch (error: any) {
		logger.error("Error fetching saved products:", error);
		res
			.status(500)
			.json({ message: "An error occurred while fetching saved products." });
	}
};

export const addReview = async (req: Request, res: Response): Promise<void> => {
	const { orderId, productId, rating, comment } = req.body;
	const userId = (req as AuthenticatedRequest).user?.id; // Authenticated user ID

	if (!userId) {
		res.status(401).json({ message: "Unauthorized: User ID is missing." });
		return;
	}

	// Ensure rating is a valid number between 1 and 5
	if (typeof rating !== "number" || isNaN(rating) || rating < 1 || rating > 5) {
		res
			.status(400)
			.json({ message: "Rating must be a numeric value between 1 and 5." });
		return;
	}

	try {
		// The delivered item must belong to an order owned by this customer.
		const deliveredItem = await OrderItem.findOne({
			where: {
				orderId,
				status: "delivered",
				[Op.and]: Sequelize.literal(
					`JSON_UNQUOTE(JSON_EXTRACT(product, '$.id')) = ${sequelizeService.connection!.escape(productId)}`,
				),
			},
			include: [
				{
					model: Order,
					as: "order",
					where: { userId },
					required: true,
					attributes: ["id"],
				},
			],
		});
		if (!deliveredItem) {
			res.status(403).json({
				message: "You can only review your own delivered products.",
			});
			return;
		}

		// Check if the user already reviewed the product
		const existingReview = await ReviewProduct.findOne({
			where: { userId, productId },
		});

		if (existingReview) {
			res
				.status(400)
				.json({ message: "You have already reviewed this product." });
			return;
		}

		// Create the review
		await ReviewProduct.create({ userId, productId, rating, comment });

		res.status(200).json({ message: "Review submitted successfully." });
	} catch (error) {
		logger.error("Error adding review:", error);
		res
			.status(500)
			.json({ message: "An error occurred while submitting the review." });
	}
};

export const updateReview = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const { reviewId, rating, comment } = req.body;
	const userId = (req as AuthenticatedRequest).user?.id; // Authenticated user ID

	// Ensure rating is a valid number between 1 and 5
	if (typeof rating !== "number" || isNaN(rating) || rating < 1 || rating > 5) {
		res
			.status(400)
			.json({ message: "Rating must be a numeric value between 1 and 5." });
		return;
	}

	try {
		// Find existing review
		const review = await ReviewProduct.findOne({
			where: { userId, id: reviewId },
		});

		if (!review) {
			res.status(404).json({ message: "Review not found." });
			return;
		}

		// Update the review
		await review.update({ rating, comment });

		res.status(200).json({ message: "Review updated successfully." });
	} catch (error) {
		logger.error("Error updating review:", error);
		res
			.status(500)
			.json({ message: "An error occurred while updating the review." });
	}
};

export const getProductReviews = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const { productId } = req.query; // Query parameter for productId
	const userId = (req as AuthenticatedRequest).user?.id; // Authenticated user ID

	try {
		// A specific product's reviews are public (any product page/order/vendor
		// view showing them wants every reviewer, not just the requester's own).
		// Only fall back to "reviews I've written" when no productId is given.
		const whereClause: any = productId ? { productId } : { userId };

		const reviews = await ReviewProduct.findAll({
			where: whereClause,
			order: [["createdAt", "DESC"]],
			include: [
				{
					model: User,
					as: "user",
					attributes: ["id", "firstName", "lastName", "email"],
				},
			],
		});

		res.status(200).json({ data: reviews });
	} catch (error) {
		logger.error("Error fetching reviews:", error);
		res
			.status(500)
			.json({ message: "An error occurred while fetching reviews." });
	}
};

export const getSingleReview = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const reviewId = req.query.reviewId as string;

	try {
		const review = await ReviewProduct.findOne({
			where: { id: reviewId },
			include: [
				{
					model: User,
					as: "user",
					attributes: ["id", "firstName", "lastName", "email"],
				},
				{
					model: Product,
					as: "product",
					include: [
						{
							model: User,
							as: "vendor",
						},
						{
							model: Admin,
							as: "admin",
							attributes: ["id", "name", "email"],
						},
						{
							model: SubCategory,
							as: "sub_category",
							attributes: ["id", "name", "categoryId"],
						},
						{
							model: Store,
							as: "store",
							attributes: ["id", "name"],
							include: [
								{
									model: Currency,
									as: "currency",
									attributes: ["symbol"],
								},
							],
						},
					],
				},
			],
		});

		if (!review) {
			res.status(404).json({ message: "Review not found." });
			return;
		}

		res.status(200).json({ data: review });
	} catch (error) {
		logger.error("Error fetching review:", error);
		res
			.status(500)
			.json({ message: "An error occurred while fetching the review." });
	}
};

// Delete user account
export const deleteAccount = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const userId = (req as AuthenticatedRequest).user?.id; // Authenticated user ID from middleware

	if (!userId) {
		res.status(400).json({ message: "User must be authenticated" });
		return;
	}

	try {
		console.log("[DELETE] Starting account deletion for user:", userId);

		const user = await User.findByPk(userId);
		if (!user) {
			res.status(404).json({ message: "User not found" });
			return;
		}

		console.log("[DELETE] User found, starting to delete related records...");

		// Delete related records first to handle RESTRICT constraints
		try {
			await OTP.destroy({ where: { userId } });
			console.log("[DELETE] OTP records deleted");
		} catch (error: any) {
			console.log("[DELETE] Error deleting OTP:", error.message);
		}

		try {
			await VendorSubscription.destroy({ where: { vendorId: userId } });
			console.log("[DELETE] VendorSubscription records deleted");
		} catch (error: any) {
			console.log("[DELETE] Error deleting VendorSubscription:", error.message);
		}

		try {
			await Store.destroy({ where: { vendorId: userId } });
			console.log("[DELETE] Store records deleted");
		} catch (error: any) {
			console.log("[DELETE] Error deleting Store:", error.message);
		}

		try {
			await KYC.destroy({ where: { vendorId: userId } });
			console.log("[DELETE] KYC records deleted");
		} catch (error: any) {
			console.log("[DELETE] Error deleting KYC:", error.message);
		}

		try {
			await Bid.destroy({ where: { bidderId: userId } });
			console.log("[DELETE] Bid records deleted");
		} catch (error: any) {
			console.log("[DELETE] Error deleting Bid:", error.message);
		}

		try {
			await Cart.destroy({ where: { userId } });
			console.log("[DELETE] Cart records deleted");
		} catch (error: any) {
			console.log("[DELETE] Error deleting Cart:", error.message);
		}

		try {
			await ShowInterest.destroy({ where: { userId } });
			console.log("[DELETE] ShowInterest records deleted");
		} catch (error: any) {
			console.log("[DELETE] Error deleting ShowInterest:", error.message);
		}

		try {
			await SaveProduct.destroy({ where: { userId } });
			console.log("[DELETE] SaveProduct records deleted");
		} catch (error: any) {
			console.log("[DELETE] Error deleting SaveProduct:", error.message);
		}

		try {
			await ReviewProduct.destroy({ where: { userId } });
			console.log("[DELETE] ReviewProduct records deleted");
		} catch (error: any) {
			console.log("[DELETE] Error deleting ReviewProduct:", error.message);
		}

		try {
			await Notification.destroy({ where: { userId } });
			console.log("[DELETE] Notification records deleted");
		} catch (error: any) {
			console.log("[DELETE] Error deleting Notification:", error.message);
		}

		try {
			await UserNotificationSetting.destroy({ where: { userId } });
			console.log("[DELETE] UserNotificationSetting records deleted");
		} catch (error: any) {
			console.log(
				"[DELETE] Error deleting UserNotificationSetting:",
				error.message,
			);
		}

		try {
			await ProductReport.destroy({ where: { userId } });
			console.log("[DELETE] ProductReport records deleted");
		} catch (error: any) {
			console.log("[DELETE] Error deleting ProductReport:", error.message);
		}

		try {
			await BlockedVendor.destroy({ where: { userId } });
			console.log("[DELETE] BlockedVendor records deleted (userId)");
		} catch (error: any) {
			console.log(
				"[DELETE] Error deleting BlockedVendor (userId):",
				error.message,
			);
		}

		try {
			await BlockedVendor.destroy({ where: { vendorId: userId } });
			console.log("[DELETE] BlockedVendor records deleted (vendorId)");
		} catch (error: any) {
			console.log(
				"[DELETE] Error deleting BlockedVendor (vendorId):",
				error.message,
			);
		}

		// Delete messages and conversations
		try {
			const conversations = await Conversation.findAll({
				where: {
					[Op.or]: [{ userId1: userId }, { userId2: userId }],
				},
			});

			for (const conversation of conversations) {
				await Message.destroy({ where: { conversationId: conversation.id } });
			}
			await Conversation.destroy({
				where: {
					[Op.or]: [{ userId1: userId }, { userId2: userId }],
				},
			});
			console.log("[DELETE] Messages and conversations deleted");
		} catch (error: any) {
			console.log(
				"[DELETE] Error deleting messages/conversations:",
				error.message,
			);
		}

		console.log("[DELETE] All related records deleted, now deleting user...");

		// Now delete the user
		await user.destroy();
		console.log("[DELETE] User deleted successfully");

		// Admin notification removed to prevent backend crashes
		// The model isn't properly set up in local database

		res.status(200).json({ message: "Account deleted successfully." });
	} catch (error) {
		console.error("[DELETE] Error deleting user account:", error);
		res
			.status(500)
			.json({ message: "An error occurred while deleting the account." });
	}
};

// Report a product with a reason
export const reportProduct = async (
	req: Request,
	res: Response,
): Promise<void> => {
	try {
		const userId = (req as any).user?.id; // Authenticated user ID from middleware
		const { productId } = req.params;
		const { reason } = req.body;

		if (!userId) {
			res.status(401).json({ message: "Unauthorized" });
			return;
		}
		if (!productId || !reason) {
			res.status(400).json({ message: "Product ID and reason are required." });
			return;
		}

		await ProductReport.create({
			productId,
			userId,
			reason,
		});

		res.status(201).json({ message: "Product reported successfully." });
	} catch (error: any) {
		res
			.status(500)
			.json({ message: error.message || "Failed to report product." });
	}
};

export const blockVendor = async (
	req: Request,
	res: Response,
): Promise<void> => {
	try {
		const userId = (req as AuthenticatedRequest).user?.id;
		const { vendorId, reason } = req.body; // Accept reason from request body

		if (!vendorId) {
			res.status(400).json({ message: "vendorId is required." });
			return;
		}
		if (!userId) {
			res.status(401).json({ message: "Unauthorized." });
			return;
		}
		if (userId === vendorId) {
			res.status(400).json({ message: "You cannot block yourself." });
			return;
		}

		// Check if already blocked
		const alreadyBlocked = await BlockedVendor.findOne({
			where: { userId, vendorId },
		});
		if (alreadyBlocked) {
			res.status(200).json({ message: "Vendor already blocked." });
			return;
		}

		await BlockedVendor.create({ userId, vendorId, reason }); // Save reason when blocking vendor
		res.status(200).json({ message: "Vendor blocked successfully." });
	} catch (error) {
		res.status(500).json({ message: "Server error." });
	}
};

export const unblockVendor = async (
	req: Request,
	res: Response,
): Promise<void> => {
	try {
		const userId = (req as AuthenticatedRequest).user?.id;
		const { vendorId } = req.body;

		if (!vendorId) {
			res.status(400).json({ message: "vendorId is required." });
			return;
		}
		if (!userId) {
			res.status(401).json({ message: "Unauthorized." });
			return;
		}

		// Check if vendor is blocked
		const blocked = await BlockedVendor.findOne({
			where: { userId, vendorId },
		});
		if (!blocked) {
			res.status(200).json({ message: "Vendor is not blocked." });
			return;
		}

		await BlockedVendor.destroy({ where: { userId, vendorId } });
		res.status(200).json({ message: "Vendor unblocked successfully." });
	} catch (error) {
		res.status(500).json({ message: "Server error." });
	}
};

export const getBlockedVendors = async (
	req: Request,
	res: Response,
): Promise<void> => {
	try {
		const userId = (req as AuthenticatedRequest).user?.id;

		if (!userId) {
			res.status(401).json({ message: "Unauthorized." });
			return;
		}

		const blockedVendors = await BlockedVendor.findAll({
			where: { userId },
			include: [
				{
					model: User,
					as: "vendor",
					attributes: ["id", "firstName", "lastName", "email", "phoneNumber"],
				},
			],
		});

		res.status(200).json({
			message: "Blocked vendors retrieved successfully.",
			data: blockedVendors,
		});
	} catch (error) {
		res.status(500).json({ message: "Server error." });
	}
};

// Block a product for a user (hide product from user's view)
export const blockProduct = async (
	req: Request,
	res: Response,
): Promise<void> => {
	try {
		const userId = (req as AuthenticatedRequest).user?.id; // Get the authenticated user's ID
		const { productId, reason } = req.body; // Get productId and reason from request body

		if (!productId) {
			// Check if productId is provided
			res.status(400).json({ message: "productId is required." });
			return;
		}
		if (!userId) {
			// Check if user is authenticated
			res.status(401).json({ message: "Unauthorized." });
			return;
		}

		// Check if already blocked
		const alreadyBlocked = await BlockedProduct.findOne({
			where: { userId, productId }, // Check if this product is already blocked for this user
		});
		if (alreadyBlocked) {
			// If already blocked, return
			res.status(200).json({ message: "Product already blocked." });
			return;
		}

		await BlockedProduct.create({ userId, productId, reason }); // Block the product and save the reason
		res.status(200).json({ message: "Product blocked successfully." }); // Respond with success
	} catch (error) {
		res.status(500).json({ message: "Server error." }); // Handle server error
	}
};

export const bookService = async (
	req: Request,
	res: Response,
): Promise<void> => {
	try {
		const userId = (req as AuthenticatedRequest).user?.id; // Get the authenticated user's ID
		const serviceId = req.params.serviceId;
		const { message, vendorId, bookingDate } = req.body; // Get serviceId and message from request body

		if (!serviceId) {
			res.status(400).json({ message: "serviceId is required." });
			return;
		}
		if (!userId) {
			// Check if user is authenticated
			res.status(401).json({ message: "Unauthorized." });
			return;
		}

		if (!vendorId) {
			res.status(400).json({ message: "vendorId is required." });
			return;
		}

		// Check if the service exists
		const service = await Services.findOne({
			where: { id: serviceId, status: "active" },
			include: [
				{
					model: User,
					as: "provider",
					attributes: ["id", "firstName", "lastName", "email", "fcmToken"],
				},
			],
		});
		if (!service) {
			res.status(404).json({ message: "Service not found." });
			return;
		}
		if (String(service.provider?.id) === String(userId)) {
			res.status(400).json({ message: "You cannot book your own service." });
			return;
		}
		const requestedDate = new Date(bookingDate);
		if (!bookingDate || Number.isNaN(requestedDate.getTime()) || requestedDate <= new Date()) {
			res.status(400).json({ message: "bookingDate must be a future date." });
			return;
		}
		if (String(service.provider?.id) !== String(vendorId)) {
			res.status(400).json({ message: "The selected provider does not own this service." });
			return;
		}

		// Create the booking
		await ServiceBookings.create({
			userId,
			serviceId,
			vendorId: service.provider.id,
			message,
			bookingDate,
		});

		// Notify the service provider about the new inquiry
		const provider = service.provider;
		if (provider) {
			await Notification.create({
				userId: provider.id,
				title: "New Service Inquiry",
				message: `You have a new inquiry for your service '${service.title}'.`,
				type: "service_inquiry",
			});

			if (provider.fcmToken) {
				const notificationMessage = {
					notification: {
						title: "New Service Inquiry",
						body: `You have a new inquiry for your service '${service.title}'.`,
					},
					data: {
						serviceId: service.id.toString(),
						type: PushNotificationTypes.SERVICE_INQUIRY,
					},
					token: provider.fcmToken,
				};

				try {
					await sendPushNotificationSingle(notificationMessage);
				} catch (pushError) {
					logger.error("Error sending push notification:", pushError);
				}
			}
		}

		res.status(200).json({ message: "Inquiry sent successfully." });
	} catch (error) {
		console.error(error);
		res.status(500).json({ message: "Server error." }); // Handle server error
	}
};

export const getUserServiceBookings = async (
	req: Request,
	res: Response,
): Promise<void> => {
	try {
		const userId = (req as AuthenticatedRequest).user?.id; // Get the authenticated user's ID

		if (!userId) {
			// Check if user is authenticated
			res.status(401).json({ message: "Unauthorized." });
			return;
		}

		// Fetch all bookings for the authenticated user
		const bookings = await ServiceBookings.findAll({
			where: { userId },
			include: [
				{
					model: Services,
					as: "service",
					include: [
						{
							model: User,
							as: "provider",
							attributes: ["id", "firstName", "lastName", "email"],
						},
					],
				},
			],
			order: [["createdAt", "DESC"]],
		});
		const reviewedServices = bookings.length
			? await ServiceReviews.findAll({
					where: {
						userId,
						serviceId: { [Op.in]: bookings.map((booking) => booking.serviceId) },
					},
					attributes: ["serviceId"],
				})
			: [];
		const reviewedServiceIds = new Set(
			reviewedServices.map((review) => review.serviceId),
		);
		const bookingData = bookings.map((booking) => ({
			...booking.toJSON(),
			hasReviewed: reviewedServiceIds.has(booking.serviceId),
		}));

		res
			.status(200)
			.json({ message: "Bookings retrieved successfully.", data: bookingData });
	} catch (error) {
		res.status(500).json({ message: "Server error." }); // Handle server error
	}
};

export const addServiceReview = async (
	req: Request,
	res: Response,
): Promise<void> => {
	try {
		const userId = (req as AuthenticatedRequest).user?.id; // Get the authenticated user's ID
		const { serviceId, rating, comment } = req.body; // Get serviceId, rating, and comment from request body

		if (!serviceId || !rating) {
			// Check if serviceId and rating are provided
			res.status(400).json({ message: "serviceId and rating are required." });
			return;
		}

		if (!comment) {
			res.status(400).json({ message: "comment is required." });
			return;
		}

		if (
			typeof rating !== "number" ||
			isNaN(rating) ||
			rating < 1 ||
			rating > 5
		) {
			res
				.status(400)
				.json({ message: "Rating must be a numeric value between 1 and 5." });
			return;
		}
		if (!userId) {
			// Check if user is authenticated
			res.status(401).json({ message: "Unauthorized." });
			return;
		}

		// Check if the service exists
		const service = await Services.findOne({
			where: { id: serviceId, status: "active" },
			include: [
				{
					model: User,
					as: "provider",
					attributes: ["id", "firstName", "lastName", "email", "fcmToken"],
				},
			],
		});
		if (!service) {
			res.status(404).json({ message: "Service not found." });
			return;
		}

		// Check if the user has already reviewed this service
		const existingReview = await ServiceReviews.findOne({
			where: { userId, serviceId },
		});
		if (existingReview) {
			res
				.status(400)
				.json({ message: "You have already reviewed this service." });
			return;
		}

		const hasBooked = await ServiceBookings.findOne({
			where: { userId, serviceId, status: "completed" },
		});

		if (!hasBooked) {
			res.status(403).json({
				message: "You can only review services that you have booked.",
			});
			return;
		}

		// Create the review
		await ServiceReviews.create({
			userId,
			serviceId,
			rating,
			comment,
		});

		// Notify the service provider about the new review
		const provider = service.provider;
		if (provider) {
			await Notification.create({
				userId: provider.id,
				title: "New Service Review",
				message: `Your service '${service.title}' has received a new review.`,
				type: "service_review",
			});

			if (provider.fcmToken) {
				const notificationMessage = {
					notification: {
						title: "New Service Review",
						body: `Your service '${service.title}' has received a new review.`,
					},
					data: {
						serviceId: service.id.toString(),
						type: PushNotificationTypes.SERVICE_REVIEW,
					},
					token: provider.fcmToken,
				};
				try {
					await sendPushNotificationSingle(notificationMessage);
				} catch (pushError) {
					logger.error("Error sending push notification:", pushError);
				}
			}
		}

		res.status(200).json({ message: "Review submitted successfully." });
	} catch (error) {
		logger.error("Error submitting service review:", error);
		res.status(500).json({ message: "Server error." }); // Handle server error
		return;
	}
};

export const markServiceBookingComplete = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const bookingId = req.params.bookingId;
	const userId = (req as AuthenticatedRequest).user?.id; // Authenticated user ID

	try {
		// Find the booking
		const booking = await ServiceBookings.findOne({
			where: { id: bookingId, userId },
			include: [
				{
					model: Services,
					as: "service",
				},
				{
					model: User,
					as: "provider",
					attributes: ["id", "firstName", "lastName", "email", "fcmToken"],
				},
			],
		});

		if (!booking) {
			res.status(404).json({ message: "Booking not found." });
			return;
		}

		if (booking.status === "completed") {
			res.status(400).json({ message: "Booking is already completed." });
			return;
		}
		if (booking.status !== "confirmed") {
			res.status(400).json({
				message: "Only confirmed bookings can be marked as completed.",
			});
			return;
		}

		// Update the booking status to completed
		booking.status = "completed";
		await booking.save();

		// Notify the service provider about the completed booking
		const service = booking.service;
		const provider = booking.provider;
		if (provider) {
			await Notification.create({
				userId: provider.id,
				title: "Service Booking Completed",
				message: `The booking for your service '${service.title}' has been marked as completed.`,
				type: "service_booking_completed",
			});

			if (provider.fcmToken) {
				const notificationMessage = {
					notification: {
						title: "Service Booking Completed",
						body: `The booking for your service '${service.title}' has been marked as completed.`,
					},
					data: {
						serviceId: service.id.toString(),
						type: PushNotificationTypes.SERVICE_BOOKING_COMPLETED,
					},
					token: provider.fcmToken,
				};

				try {
					await sendPushNotificationSingle(notificationMessage);
				} catch (pushError) {
					logger.error("Error sending push notification:", pushError);
				}
			}
		}

		res.status(200).json({ message: "Booking marked as completed." });
	} catch (error) {
		logger.error("Error marking booking as complete:", error);
		res.status(500).json({ message: "Server error." });
	}
};

export const cancelServiceBooking = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const bookingId = req.params.bookingId;
	const userId = (req as AuthenticatedRequest).user?.id; // Authenticated user ID

	try {
		// Find the booking
		const booking = await ServiceBookings.findOne({
			where: { id: bookingId, userId },
			include: [
				{
					model: Services,
					as: "service",
				},
				{
					model: User,
					as: "provider",
					attributes: ["id", "firstName", "lastName", "email", "fcmToken"],
				},
			],
		});

		if (!booking) {
			res.status(404).json({ message: "Booking not found." });
			return;
		}

		if (booking.status === "completed") {
			res
				.status(400)
				.json({ message: "Completed bookings cannot be cancelled." });
			return;
		}

		if (booking.status === "canceled") {
			res.status(400).json({ message: "Booking is already cancelled." });
			return;
		}
		if (!["pending", "confirmed"].includes(booking.status)) {
			res.status(400).json({ message: "This booking can no longer be cancelled." });
			return;
		}

		// Update the booking status to cancelled
		booking.status = "canceled";
		await booking.save();

		// Notify the service provider about the cancelled booking
		const service = booking.service;
		const provider = booking.provider;
		if (provider) {
			await Notification.create({
				userId: provider.id,
				title: "Service Booking Cancelled",
				message: `The booking for your service '${service.title}' has been cancelled.`,
				type: "service_booking_cancelled",
			});

			if (provider.fcmToken) {
				const notificationMessage = {
					notification: {
						title: "Service Booking Cancelled",
						body: `The booking for your service '${service.title}' has been cancelled.`,
					},
					data: {
						serviceId: service.id,
						type: PushNotificationTypes.SERVICE_BOOKING_CANCELLED,
					},
					token: provider.fcmToken,
				};

				try {
					await sendPushNotificationSingle(notificationMessage);
				} catch (pushError) {
					logger.error("Error sending push notification:", pushError);
				}
			}
		}

		res.status(200).json({ message: "Booking cancelled successfully." });
	} catch (error) {
		logger.error("Error cancelling booking:", error);
		res.status(500).json({ message: "Server error." });
		return;
	}
};

export const submitOffer = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const buyerId = (req as AuthenticatedRequest).user?.id;
	const { productId } = req.params;
	const { offeredPrice, message } = req.body;

	if (!offeredPrice || isNaN(Number(offeredPrice)) || Number(offeredPrice) <= 0) {
		res.status(400).json({ message: "A valid offered price is required." });
		return;
	}

	try {
		const product = await Product.findOne({
			where: { id: productId as string, status: "active" },
			include: [
				{
					model: SubCategory,
					as: "sub_category",
					include: [{ model: Category, as: "category" }],
				},
			],
		});
		if (!product) {
			res.status(404).json({ message: "Product not found." });
			return;
		}
		if (String(product.vendorId) === String(buyerId)) {
			res.status(400).json({ message: "You cannot make an offer on your own product." });
			return;
		}
		if (getProductPurchaseType(product) !== "offer") {
			res.status(400).json({
				message: "This product is available for direct purchase and does not accept offers.",
			});
			return;
		}

		const offer = await ProductOffer.create({
			productId,
			buyerId,
			offeredPrice: Number(offeredPrice),
			message: message || null,
			status: "pending",
		});

		await Notification.create({
			userId: buyerId,
			title: "Offer Submitted",
			message: `Your offer of ${offeredPrice} on "${product.name}" has been submitted and is awaiting review.`,
			type: "OFFER_SUBMITTED",
			isRead: false,
		});
		await Notification.create({
			userId: product.vendorId,
			title: "New Product Offer",
			message: `A buyer submitted an offer of ${offeredPrice} on "${product.name}".`,
			type: "NEW_OFFER",
			isRead: false,
		});

		const { createAdminNotification } = await import("../services/notification.service");
		await createAdminNotification(
			"NEW_OFFER",
			`A buyer made an offer on "${product.name}"`,
			{ offerId: offer.id, productId: product.id, offeredPrice, buyerId },
		);

		res.status(201).json({ message: "Offer submitted successfully.", data: offer });
	} catch (error) {
		logger.error("Error submitting offer:", error);
		res.status(500).json({ message: "Server error." });
	}
};

export const getMyOffers = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const buyerId = (req as AuthenticatedRequest).user?.id;
	const { page, limit, status, productId } = req.query;
	const offset = (Number(page) - 1) * Number(limit) || 0;

	const where: any = { buyerId };
	if (status) where.status = String(status);
	if (productId) where.productId = String(productId);

	try {
		const { count, rows: offers } = await ProductOffer.findAndCountAll({
			where,
			subQuery: false,
			include: [
				{
					model: Product,
					as: "product",
					attributes: ["id", "name", "price", "image_url"],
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
					],
				},
			],
			order: [["createdAt", "DESC"]],
			limit: Number(limit) || 10,
			offset,
		});

		res.status(200).json({ data: offers, total: count });
	} catch (error) {
		logger.error("Error fetching offers:", error);
		res.status(500).json({ message: "Server error." });
	}
};

export const respondToCounterOffer = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const buyerId = (req as AuthenticatedRequest).user?.id;
	const { offerId } = req.params;
	const { status } = req.body;

	if (!status || !["accepted", "rejected"].includes(status)) {
		res.status(400).json({ message: "Status must be either accepted or rejected." });
		return;
	}

	try {
		const offer = await ProductOffer.findOne({
			where: { id: offerId as string, buyerId },
			include: [{ model: Product, as: "product", attributes: ["id", "name", "vendorId"] }],
		});

		if (!offer) {
			res.status(404).json({ message: "Offer not found." });
			return;
		}

		if (offer.status !== "countered") {
			res.status(400).json({ message: "Only countered offers can be responded to." });
			return;
		}

		await offer.update({ status });

		const product = (offer as any).product;
		await Notification.create({
			userId: product.vendorId,
			title: status === "accepted" ? "Counter Offer Accepted" : "Counter Offer Declined",
			message: `The buyer has ${status} your counter offer on "${product.name}".`,
			type: "OFFER_BUYER_RESPONSE",
			isRead: false,
		});
		const { createAdminNotification } = await import("../services/notification.service");
		await createAdminNotification(
			"OFFER_BUYER_RESPONSE",
			`Buyer has ${status} the counter offer on "${product.name}".`,
			{ offerId: offer.id, productId: product.id, status, buyerId },
		);

		res.status(200).json({ message: `Counter offer ${status} successfully.`, data: offer });
	} catch (error) {
		logger.error("Error responding to counter offer:", error);
		res.status(500).json({ message: "Server error." });
	}
};

export const initiateOfferPayment = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const buyerId = (req as AuthenticatedRequest).user?.id;
	const { offerId } = req.params;

	try {
		const offer = await ProductOffer.findOne({
			where: { id: offerId as string, buyerId },
			include: [
				{
					model: Product,
					as: "product",
					attributes: ["id", "name"],
					include: [
						{
							model: Store,
							as: "store",
							include: [
								{
									model: Currency,
									as: "currency",
									attributes: ["name", "symbol"],
								},
							],
						},
					],
				},
			],
		});

		if (!offer) {
			res.status(404).json({ message: "Offer not found." });
			return;
		}

		if (offer.status !== "accepted") {
			res.status(400).json({ message: "Payment can only be initiated for accepted offers." });
			return;
		}
		const offerCurrency = (offer as any).product?.store?.currency;
		if (
			offerCurrency?.name?.toLowerCase() !== "naira" &&
			!["#", "₦"].includes(offerCurrency?.symbol)
		) {
			res.status(400).json({
				message: "Secure offer payment is currently available only for NGN products.",
			});
			return;
		}

		const user = await User.findByPk(buyerId);
		if (!user) {
			res.status(404).json({ message: "User not found." });
			return;
		}

		const paymentGateway = await PaymentGateway.findOne({
			where: { name: "Paystack", isActive: true },
		});

		if (!paymentGateway || !paymentGateway.secretKey) {
			res.status(500).json({ message: "Active Paystack gateway not configured." });
			return;
		}

		const effectivePrice = offer.counterPrice !== null ? Number(offer.counterPrice) : Number(offer.offeredPrice);
		const uuidv4 = uuid.v4;
		const refId = `psk_offer_${uuidv4()}_${Date.now()}`;

		const paystack = await initializePaystackPayment(refId, effectivePrice, user.email, paymentGateway.secretKey);

		await Transaction.create({
			userId: buyerId,
			amount: effectivePrice,
			currency: "NGN",
			transactionType: "offer_payment",
			refId,
			status: "pending",
			metadata: { offerId: offer.id },
		});

		res.status(200).json({
			message: "Payment initialized.",
			data: { refId, effectivePrice, paystackDetails: paystack },
		});
	} catch (error) {
		logger.error("Error initiating offer payment:", error);
		res.status(500).json({ message: "Server error." });
	}
};

export const checkoutOffer = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const buyerId = (req as AuthenticatedRequest).user?.id;
	const { offerId } = req.params;
	const { refId, shippingAddress } = req.body;

	if (!refId) {
		res.status(400).json({ message: "Payment reference ID is required." });
		return;
	}

	if (!shippingAddress) {
		res.status(400).json({ message: "Shipping address is required." });
		return;
	}

	const transaction = await sequelizeService.connection!.transaction();

	try {
		const offer = await ProductOffer.findOne({
			where: { id: offerId as string, buyerId },
			include: [
				{
					model: Product,
					as: "product",
					include: [
						{
							model: Store,
							as: "store",
							include: [
								{
									model: Currency,
									as: "currency",
									attributes: ["name", "symbol"],
								},
							],
						},
					],
				},
			],
			transaction,
			lock: transaction.LOCK.UPDATE,
		});

		if (!offer) {
			await transaction.rollback();
			res.status(404).json({ message: "Offer not found." });
			return;
		}

		if (offer.status !== "accepted") {
			await transaction.rollback();
			res.status(400).json({ message: "Checkout is only allowed for accepted offers." });
			return;
		}

		const paymentIntent = await Transaction.findOne({
			where: {
				userId: buyerId,
				refId,
				transactionType: "offer_payment",
				status: "pending",
			},
			transaction,
			lock: transaction.LOCK.UPDATE,
		});
		const paymentMetadata =
			typeof paymentIntent?.metadata === "string"
				? JSON.parse(paymentIntent.metadata)
				: paymentIntent?.metadata;
		if (!paymentIntent || String(paymentMetadata?.offerId) !== String(offer.id)) {
			await transaction.rollback();
			res.status(400).json({
				message: "This payment reference was not created for the selected offer.",
			});
			return;
		}

		const paymentGateway = await PaymentGateway.findOne({
			where: { name: "Paystack", isActive: true },
			transaction,
		});

		if (!paymentGateway || !paymentGateway.secretKey) {
			await transaction.rollback();
			res.status(500).json({ message: "Active Paystack gateway not configured." });
			return;
		}

		const verificationResponse = await verifyPayment(refId, paymentGateway.secretKey);

		if (verificationResponse.status !== "success") {
			await transaction.rollback();
			res.status(400).json({ message: "Payment verification failed." });
			return;
		}

		const product = (offer as any).product as Product;

		if (product.type === "in_stock") {
			const availableQuantity = product.quantity ?? 0;
			if (availableQuantity < 1) {
				await transaction.rollback();
				res.status(400).json({ message: "Product is out of stock." });
				return;
			}
			await product.update({ quantity: availableQuantity - 1 }, { transaction });
		}

		const effectivePrice = offer.counterPrice !== null ? Number(offer.counterPrice) : Number(offer.offeredPrice);
		const offerCurrency = (offer as any).product?.store?.currency;
		if (
			offerCurrency?.name?.toLowerCase() !== "naira" &&
			!["#", "₦"].includes(offerCurrency?.symbol)
		) {
			await transaction.rollback();
			res.status(400).json({
				message: "Secure offer checkout is currently available only for NGN products.",
			});
			return;
		}
		const paidAmount = new Decimal(verificationResponse.amount || 0).div(100);
		if (
			String(verificationResponse.currency || "").toUpperCase() !== "NGN" ||
			!paidAmount.equals(effectivePrice)
		) {
			await transaction.rollback();
			res.status(400).json({
				message: "The verified payment does not match this offer.",
			});
			return;
		}
		const usedPayment = await Payment.findOne({ where: { refId }, transaction });
		if (usedPayment) {
			await transaction.rollback();
			res.status(409).json({ message: "This payment reference has already been used." });
			return;
		}

		const user = await User.findByPk(buyerId, { transaction });

		const order = await Order.create(
			{
				userId: buyerId,
				totalAmount: effectivePrice,
				refId,
				shippingAddress,
				status: "pending",
			},
			{ transaction },
		);

		await OrderItem.create(
			{
				vendorId: product.vendorId,
				orderId: order.id,
				product,
				quantity: 1,
				price: effectivePrice,
			},
			{ transaction },
		);

		await Payment.create(
			{
				orderId: order.id,
				refId,
				amount: verificationResponse.amount / 100,
				currency: verificationResponse.currency,
				status: verificationResponse.status,
				channel: verificationResponse.channel,
				paymentDate: verificationResponse.transaction_date,
			},
			{ transaction },
		);

		await paymentIntent.update({ status: "completed" }, { transaction });

		await offer.update({ status: "completed" } as any, { transaction });

		await Notification.create(
			{
				userId: buyerId,
				title: "Order Placed",
				message: `Your order for "${product.name}" at the agreed price has been placed successfully.`,
				type: "ORDER_PLACED",
				isRead: false,
			},
			{ transaction },
		);

		const vendor = await User.findByPk(product.vendorId, { transaction });
		const admin = await Admin.findByPk(product.vendorId, { transaction });

		if (vendor) {
			await Notification.create(
				{
					userId: vendor.id,
					title: "New Order Received",
					type: "new_order",
					message: `You have received a new order (TRACKING NO: ${order.trackingNumber}) for "${product.name}" via an offer.`,
				},
				{ transaction },
			);

			await vendor.update(
				{ pendingWallet: new Decimal(vendor.pendingWallet || 0).plus(effectivePrice) },
				{ transaction },
			);
		}

		// Admin-owned products do not have a wallet to update

		await transaction.commit();

		res.status(200).json({ message: "Order placed successfully.", data: { orderId: order.id, trackingNumber: order.trackingNumber } });
	} catch (error) {
		await transaction.rollback();
		logger.error("Error during offer checkout:", error);
		res.status(500).json({ message: "Server error." });
	}
};

export const getWallet = async (req: Request, res: Response): Promise<void> => {
	try {
		const userId = (req as AuthenticatedRequest).user?.id;
		const user = await User.findByPk(userId);
		if (!user) {
			res.status(404).json({ status: false, message: "User not found." });
			return;
		}

		const transactions = await Transaction.findAll({
			where: { userId },
			order: [["createdAt", "DESC"]],
			limit: 20,
		});

		res.status(200).json({
			status: true,
			data: {
				balance: Number(user.wallet || 0),
				currency: "NGN",
				transactions,
			},
		});
	} catch (error) {
		logger.error("Error retrieving user wallet:", error);
		res.status(500).json({ status: false, message: "Failed to retrieve wallet information." });
	}
};

/**
 * Request Customer Wallet Withdrawal to a Nigerian bank account
 */
export const requestCustomerWithdrawal = async (
	req: Request,
	res: Response,
): Promise<void> => {
	const userId = (req as AuthenticatedRequest).user?.id;
	if (!userId) {
		res.status(401).json({ status: false, message: "Unauthorized" });
		return;
	}

	const { amount, accountNumber, bankCode, bankName, accountName } = req.body;
	const withdrawAmount = Number(amount);

	if (!Number.isFinite(withdrawAmount) || withdrawAmount <= 0) {
		res.status(400).json({ status: false, message: "Withdrawal amount must be greater than zero." });
		return;
	}

	if (!accountNumber || !/^\d{10}$/.test(String(accountNumber).trim())) {
		res.status(400).json({ status: false, message: "A valid 10-digit account number is required." });
		return;
	}

	if (!bankCode || !bankName || !accountName) {
		res.status(400).json({ status: false, message: "Bank name, bank code, and verified account name are required." });
		return;
	}

	const transaction = await sequelizeService.connection!.transaction();
	try {
		const user = await User.findByPk(userId, {
			transaction,
			lock: transaction.LOCK.UPDATE,
		});

		if (!user) {
			await transaction.rollback();
			res.status(404).json({ status: false, message: "User not found." });
			return;
		}

		const currentBalance = Number(user.wallet || 0);
		if (currentBalance < withdrawAmount) {
			await transaction.rollback();
			res.status(400).json({
				status: false,
				message: `Insufficient wallet balance. You have ₦${currentBalance.toLocaleString()}, but requested ₦${withdrawAmount.toLocaleString()}.`,
			});
			return;
		}

		// Deduct from wallet
		user.wallet = Math.round((currentBalance - withdrawAmount) * 100) / 100;
		await user.save({ transaction });

		const bankInformation = {
			bankName: String(bankName).trim(),
			bankCode: String(bankCode).trim(),
			accountNumber: String(accountNumber).trim(),
			accountName: String(accountName).trim(),
		};

		// Create withdrawal record
		const withdrawal = await Withdrawal.create(
			{
				vendorId: userId,
				bankInformation,
				amount: withdrawAmount,
				currency: "NGN",
				status: "pending",
				note: `Customer wallet payout to ${bankName} (${accountNumber})`,
			},
			{ transaction },
		);

		// Record Transaction
		await Transaction.create(
			{
				userId,
				amount: withdrawAmount,
				currency: "NGN",
				transactionType: "withdrawal",
				refId: withdrawal.id,
				status: "pending",
				note: `Withdrawal request to ${bankName} (${accountNumber})`,
				metadata: {
					withdrawalId: withdrawal.id,
					bankInformation,
				},
			},
			{ transaction },
		);

		// User Notification
		await Notification.create(
			{
				userId,
				title: "Withdrawal Request Submitted",
				type: "withdrawal_request",
				message: `Your withdrawal request of ₦${withdrawAmount.toLocaleString()} to ${bankName} (${accountNumber}) has been submitted and is under review.`,
			},
			{ transaction },
		);

		// Notify superadmins
		const adminUsers = await Admin.findAll({
			include: [
				{
					model: Role,
					as: "role",
					where: { name: "superadmin" },
					attributes: [],
				},
			],
			transaction,
		});

		for (const admin of adminUsers) {
			await Notification.create(
				{
					userId: admin.id,
					title: "Customer Withdrawal Request",
					type: "withdrawal_request",
					message: `Customer ${user.firstName || ""} ${user.lastName || ""} requested a wallet withdrawal of ₦${withdrawAmount.toLocaleString()} to ${bankName}.`,
				},
				{ transaction },
			);
		}

		await transaction.commit();

		res.status(200).json({
			status: true,
			message: "Withdrawal request submitted successfully.",
			data: {
				withdrawal,
				newBalance: user.wallet,
			},
		});
	} catch (error: any) {
		await transaction.rollback();
		logger.error("Error processing customer withdrawal:", error);
		res.status(500).json({
			status: false,
			message: error.message || "Failed to submit withdrawal request.",
		});
	}
};
