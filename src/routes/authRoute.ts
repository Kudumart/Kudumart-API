// src/routes/authroute.ts
import { Router } from "express";
import passport from "passport";
import * as authController from "../controllers/authController";
import * as homeController from "../controllers/homeController";
import * as installmentController from "../controllers/installmentController";
import * as platformSettingsController from "../controllers/platformSettingsController";
import {
	registrationValidationRules,
	verificationValidationRules,
	loginValidationRules,
	resendVerificationValidationRules,
	forgotPasswordValidationRules,
	resetPasswordValidationRules,
	validate,
	verificationTokenValidationRules,
	paginationQueryParamsValidation,
	ServiceIdValidation,
	validateUUIDParam,
} from "../utils/validations";
import authMiddleware, { optionalAuthMiddleware } from "../middlewares/authMiddleware";
import adminAuthMiddleware from "../middlewares/adminAuthMiddleware";

const authRoutes = Router();

// Auth routes
authRoutes.get("/", authController.index);
authRoutes.post(
	"/auth/register/vendor",
	registrationValidationRules(),
	validate,
	authController.vendorRegister,
);
authRoutes.post(
	"/auth/register/customer",
	registrationValidationRules(),
	validate,
	authController.customerRegister,
);
authRoutes.post(
	"/auth/verify/email",
	verificationValidationRules(),
	validate,
	authController.verifyEmail,
);
authRoutes.post(
	"/auth/verify/email-token",
	verificationTokenValidationRules(),
	validate,
	authController.verifyEmailWithToken,
);
authRoutes.post(
	"/auth/login",
	loginValidationRules(),
	validate,
	authController.login,
);
authRoutes.post(
	"/auth/resend/verification/email",
	resendVerificationValidationRules(),
	validate,
	authController.resendVerificationEmail,
);
authRoutes.post(
	"/auth/password/forgot",
	forgotPasswordValidationRules(),
	validate,
	authController.forgetPassword,
);
authRoutes.post(
	"/auth/password/code/check",
	verificationValidationRules(),
	validate,
	authController.codeCheck,
);
authRoutes.post(
	"/auth/password/reset",
	resetPasswordValidationRules(),
	validate,
	authController.resetPassword,
);

// Facebook Authentication
authRoutes.get(
	"/auth/facebook",
	passport.authenticate("facebook", { scope: ["email"] }),
);
authRoutes.get(
	"/auth/facebook/callback",
	passport.authenticate("facebook", { session: false }),
	authController.socialAuthCallback,
);

// Google Authentication
authRoutes.get("/auth/google", authController.googleAuth);
authRoutes.get(
	"/auth/google/callback",
	passport.authenticate("google", { session: false }),
	authController.socialAuthCallback,
);
authRoutes.post("/auth/google", authController.handleGoogleAuth);

// Admin
authRoutes.post(
	"/auth/admin/login",
	loginValidationRules(),
	validate,
	authController.adminLogin,
);

// Frontend
authRoutes.get("/categories", homeController.getAllCategories); // Fetch categories with subcategories
authRoutes.get(
	"/category/sub-categories",
	homeController.getCategorySubCategories,
); // Fetch categories with subcategories
authRoutes.get(
	"/categories/with/sub-categories",
	homeController.getCategoriesWithSubcategories,
); // Fetch categories with subcategories
authRoutes.get("/products", homeController.products);
authRoutes.get("/products/autocomplete", homeController.productAutocomplete); // Live search suggestions
authRoutes.get("/products/search-grouped", homeController.searchProductsGrouped); // Search results grouped by matching category
authRoutes.get("/products/:productId/share", homeController.productSharePreview);
authRoutes.get("/products/:productId", homeController.productSharePreview);
authRoutes.get("/product", homeController.getProductById); // Fetch a single product by ID
authRoutes.get("/product/price-history", homeController.getProductPriceHistory); // Fetch market price comparison by product name
authRoutes.get("/currencies", homeController.getAllCurrencies);
authRoutes.get("/stores", homeController.getAllStores);
authRoutes.get("/store/products", homeController.getStoreProducts); // Fetch a single product by ID
authRoutes.get("/auction/products", homeController.getAuctionProducts);
authRoutes.get(
	"/auction/product",
	optionalAuthMiddleware,
	homeController.getAuctionProductById,
); // Fetch a single product by ID (public, optional auth for interest check)

authRoutes.get("/feed/google-merchant.xml", homeController.getGoogleMerchantFeed); // Google Merchant Center product feed
authRoutes.get("/sitemap.xml", homeController.getSitemapXml); // Dynamic XML Sitemap for Google & Bing
authRoutes.get("/adverts", homeController.getAdverts);
authRoutes.get("/advert", homeController.viewAdvert);

authRoutes.get("/testimonials", homeController.getAllTestimonials); // Get all testimonials

authRoutes.get(
	"/faq/categories/with/faqs",
	homeController.getFaqCategoryWithFaqs,
);

authRoutes.post("/submit/contact/form", homeController.submitContactForm); // Get all testimonials

authRoutes.get("/fetch/jobs", homeController.fetchJobs);
authRoutes.get("/view/job", homeController.viewJob);
authRoutes.post("/apply/job", homeController.applyJob);

authRoutes.get("/banners", homeController.getAllBanners); // Get all banners

authRoutes.post("/create-payment-intent", homeController.createPaymentIntent);

authRoutes.get(
	"/service/categories",
	paginationQueryParamsValidation(),
	validate,
	homeController.getAllServiceCategories,
);

authRoutes.get(
	"/service/subcategories/:id",
	ServiceIdValidation(),
	paginationQueryParamsValidation(),
	validate,
	homeController.getAllServiceSubCategories,
);

authRoutes.get(
	"/services",
	paginationQueryParamsValidation(),
	validate,
	homeController.getAllServices,
);

authRoutes.get(
	"/service/:serviceId",
	validateUUIDParam("serviceId"),
	validate,
	homeController.getServiceById,
);

authRoutes.get(
	"/services/:serviceId/reviews",
	validateUUIDParam("serviceId"),
	paginationQueryParamsValidation(),
	validate,
	homeController.getServiceReviews,
);

authRoutes.get(
	"/services/categories/:categoryId/attributes",
	paginationQueryParamsValidation(),
	homeController.getAttributesForServiceCategory,
);

authRoutes.post(
	"/aliexpress/create-account",
	adminAuthMiddleware,
	authController.createAliexpressAccount,
);

authRoutes.get(
	"/aliexpress/auth",
	adminAuthMiddleware,
	authController.aliExpressAuth,
);

authRoutes.get(
	"/aliexpress/auth-callback",
	authController.aliExpressAuthCallback,
);

// Public installment plan configuration for client calculators
authRoutes.get(
	"/installments/config",
	installmentController.getPublicInstallmentConfig,
);

// Public KuduMart store pickup address settings for checkout
authRoutes.get(
	"/pickup-address",
	platformSettingsController.getPickupSettings,
);

// Public Pay on Delivery rules for checkout
authRoutes.get(
	"/pod-settings",
	platformSettingsController.getPodSettings,
);

export default authRoutes; // Export the router
