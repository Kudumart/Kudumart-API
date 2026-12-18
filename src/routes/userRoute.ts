// src/routes/userRoute.ts
import { Router } from "express";
import * as userController from "../controllers/userController";
import * as installmentController from "../controllers/installmentController";
import * as podController from "../controllers/podController";
import * as vendorController from "../controllers/vendorController";
import authMiddleware, { optionalAuthMiddleware } from "../middlewares/authMiddleware";
import authorizeCustomer from "../middlewares/authorizeCustomer";
import {
	updatePasswordValidationRules,
	updateProfileEmailValidationRules,
	confirmProfileEmailValidationRules,
	updateProfilePhoneNumberValidationRules,
	validateSendMessage,
	validatePlaceBid,
	validateAddItemToCart,
	validateUpdateCartItem,
	validateShowInterest,
	validate,
	validateUUIDParam,
	ValidateServiceBooking,
} from "../utils/validations";

const userRoutes = Router();

// User routes
userRoutes.post("/logout", authMiddleware, userController.logout);
userRoutes.get("/profile", authMiddleware, userController.profile);
userRoutes.get("/wallet", authMiddleware, userController.getWallet);
userRoutes.post("/wallet/withdraw", authMiddleware, userController.requestCustomerWithdrawal);
userRoutes.get("/banks", authMiddleware, vendorController.getSupportedBanks);
userRoutes.get("/bank/resolve", authMiddleware, vendorController.resolveBankAccount);
userRoutes.put("/profile/update", authMiddleware, userController.updateProfile);
userRoutes.patch(
	"/profile/photo/update",
	authMiddleware,
	userController.updateProfilePhoto,
);
userRoutes.put(
	"/profile/update/email",
	authMiddleware,
	updateProfileEmailValidationRules(),
	validate,
	userController.updateProfileEmail,
);
userRoutes.put(
	"/profile/confirm/email",
	authMiddleware,
	confirmProfileEmailValidationRules(),
	validate,
	userController.confirmEmailUpdate,
);
userRoutes.put(
	"/profile/update/phone",
	authMiddleware,
	updateProfilePhoneNumberValidationRules(),
	validate,
	userController.updateProfilePhoneNumber,
);
userRoutes.put(
	"/profile/update/password",
	authMiddleware,
	updatePasswordValidationRules(),
	validate,
	userController.updatePassword,
);

userRoutes.get(
	"/notification/settings",
	authMiddleware,
	userController.getUserNotificationSettings,
);
userRoutes.put(
	"/update/notification/settings",
	authMiddleware,
	userController.updateUserNotificationSettings,
);

userRoutes.delete(
	"/delete/account",
	authMiddleware,
	userController.deleteAccount,
);

// Cart
userRoutes.post(
	"/cart/add",
	authMiddleware,
	validateAddItemToCart(),
	validate,
	userController.addItemToCart,
);
userRoutes.put(
	"/cart/update",
	authMiddleware,
	validateUpdateCartItem(),
	validate,
	userController.updateCartItem,
);
userRoutes.delete(
	"/cart/remove",
	authMiddleware,
	userController.removeCartItem,
);
userRoutes.get("/cart", authMiddleware, userController.getCartContents);
userRoutes.delete("/cart/clear", authMiddleware, userController.clearCart);
userRoutes.get("/cart/charges", authMiddleware, userController.getCartCharges);
userRoutes.get(
	"/payment/gateway",
	authMiddleware,
	userController.getActivePaymentGateways,
);

userRoutes.get(
	"/shipping/addresses",
	authMiddleware,
	userController.getAliexpressAddressOptions,
);

userRoutes.get(
	"/delivery-fees",
	authMiddleware,
	userController.calculateAliexpressDeliveryFee,
);
userRoutes.post("/coupons/validate", authMiddleware, userController.validateCoupon);

userRoutes.post("/checkout", authMiddleware, userController.checkout);
userRoutes.post(
	"/checkout/pay-on-delivery",
	authMiddleware,
	podController.checkoutPayOnDelivery,
);

userRoutes.post(
	"/checkout/naira/prepare",
	authMiddleware,
	userController.prepareCheckoutNaira,
);

userRoutes.post(
	"/checkout/dollar",
	authMiddleware,
	userController.checkoutDollar,
);

userRoutes.post(
	"/checkout/dollar/prepare",
	authMiddleware,
	userController.prepareCheckoutDollar,
);

// Installment / Layaway checkout & milestone management
userRoutes.post(
	"/installments/prepare",
	authMiddleware,
	installmentController.prepareInstallmentCheckout,
);
userRoutes.post(
	"/installments/confirm",
	authMiddleware,
	installmentController.confirmInstallmentCheckout,
);
userRoutes.get(
	"/installments/plans",
	authMiddleware,
	installmentController.getUserInstallmentPlans,
);
userRoutes.get(
	"/installments/plans/:id",
	authMiddleware,
	installmentController.getUserInstallmentPlanDetail,
);
userRoutes.post(
	"/installments/plans/:id/cancel",
	authMiddleware,
	installmentController.cancelInstallmentPlanByBuyer,
);
userRoutes.post(
	"/installments/milestones/:milestoneId/prepare",
	authMiddleware,
	installmentController.prepareMilestonePayment,
);
userRoutes.post(
	"/installments/milestones/:milestoneId/confirm",
	authMiddleware,
	installmentController.confirmMilestonePayment,
);

// Conversation and Message
userRoutes.get(
	"/conversations",
	authMiddleware,
	userController.getConversations,
);
userRoutes.get(
	"/messages",
	authMiddleware,
	userController.getAllConversationMessages,
);
userRoutes.post(
	"/messages",
	authMiddleware,
	validateSendMessage(),
	validate,
	userController.sendMessageHandler,
);
userRoutes.delete(
	"/messages",
	authMiddleware,
	userController.deleteMessageHandler,
);
userRoutes.patch(
	"/mark/message/read",
	authMiddleware,
	userController.markAsReadHandler,
);

// Bid
userRoutes.post(
	"/auction/interest/initialize-payment",
	authMiddleware,
	userController.initializeAuctionInterestPayment,
);
userRoutes.post(
	"/auction/interest",
	authMiddleware,
	validateShowInterest(),
	validate,
	userController.showInterest,
);
userRoutes.get(
	"/auction/products/interest",
	authMiddleware,
	userController.getAllAuctionProductsInterest,
);
userRoutes.post(
	"/place/bid",
	authMiddleware,
	validatePlaceBid(),
	validate,
	userController.placeBid,
);
userRoutes.get(
	"/auction/product/bidders",
	optionalAuthMiddleware,
	userController.actionProductBidders,
);

userRoutes.post("/become/vendor", authMiddleware, userController.becomeVendor);

// Notification
userRoutes.get(
	"/notifications",
	authMiddleware,
	userController.getUserNotifications,
);
userRoutes.patch(
	"/mark/notification/as/read",
	authMiddleware,
	userController.userMarkNotificationAsRead,
);
userRoutes.patch(
	"/mark/notifications/as/read",
	authMiddleware,
	userController.userMarkAllNotificationsAsRead,
);

// Order, OrderItem and Payment
userRoutes.get("/orders", authMiddleware, userController.getAllOrders);
userRoutes.get("/order/items", authMiddleware, userController.getAllOrderItems);
userRoutes.get("/order/item", authMiddleware, userController.viewOrderItem);
userRoutes.post(
	"/order/item/update/status",
	authMiddleware,
	userController.updateOrderStatus,
);
userRoutes.get(
	"/order/payment",
	authMiddleware,
	userController.getPaymentDetails,
);

// Save Product
userRoutes.post(
	"/save/product",
	authMiddleware,
	userController.toggleSaveProduct,
);
userRoutes.get(
	"/saved/products",
	authMiddleware,
	userController.getSavedProducts,
);

// add Review
userRoutes.post("/add/review", authMiddleware, userController.addReview);
userRoutes.put("/update/review", authMiddleware, userController.updateReview);
userRoutes.get("/get/review", authMiddleware, userController.getProductReviews);
userRoutes.get("/view/review", authMiddleware, userController.getSingleReview);

userRoutes.post(
	"/products/:productId/report",
	authMiddleware,
	userController.reportProduct,
);

userRoutes.post("/block/vendor", authMiddleware, userController.blockVendor);
userRoutes.delete(
	"/block/vendor",
	authMiddleware,
	userController.unblockVendor,
);
userRoutes.get(
	"/blocked/vendors",
	authMiddleware,
	userController.getBlockedVendors,
);
userRoutes.post("/block/product", authMiddleware, userController.blockProduct);

userRoutes.post(
	"/service/review",
	authMiddleware,
	userController.addServiceReview,
);

userRoutes.post(
	"/service/:serviceId/bookings",
	validateUUIDParam("serviceId"),
	validate,
	ValidateServiceBooking(),
	validate,
	authMiddleware,
	userController.bookService,
);

userRoutes.get(
	"/service/bookings",
	authMiddleware,
	userController.getUserServiceBookings,
);

userRoutes.patch(
	"/service/bookings/:bookingId/complete",
	authMiddleware,
	userController.markServiceBookingComplete,
);

userRoutes.patch(
	"/service/bookings/:bookingId/cancel",
	authMiddleware,
	userController.cancelServiceBooking,
);

// Product offer routes
userRoutes.post(
	"/products/:productId/offers",
	authMiddleware,
	authorizeCustomer,
	userController.submitOffer,
);

userRoutes.get(
	"/offers",
	authMiddleware,
	authorizeCustomer,
	userController.getMyOffers,
);

userRoutes.put(
	"/offers/:offerId/respond",
	authMiddleware,
	authorizeCustomer,
	userController.respondToCounterOffer,
);

userRoutes.post(
	"/offers/:offerId/initiate-payment",
	authMiddleware,
	authorizeCustomer,
	userController.initiateOfferPayment,
);

userRoutes.post(
	"/offers/:offerId/checkout",
	authMiddleware,
	authorizeCustomer,
	userController.checkoutOffer,
);

export default userRoutes;
