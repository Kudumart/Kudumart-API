// src/services/express.service.ts
import express from "express";
import bodyParser from "body-parser";
import cookieParser from "cookie-parser";
import compression from "compression";
import cors from "cors";
import dotenv from "dotenv";
import path from "path";
import globalErrorHandler from "../middlewares/errorMiddleware";
import apiRouter from "../routes/authRoute";
import userRouter from "../routes/userRoute";
import adminRouter from "../routes/adminRoute";
import vendorRouter from "../routes/vendorRoute";
import uploadRouter from "../routes/uploadRoute";
import crmRouter from "../routes/crmRoute";
import crmRepRouter from "../routes/crmRepRoute";
import logger from "../middlewares/logger";
import * as Sentry from "@sentry/node";
import { IsApiError } from "../utils/ApiError";

dotenv.config();

const configuredOrigins = (process.env.CORS_ORIGINS || "")
	.split(",")
	.map((origin) => origin.trim())
	.filter(Boolean);

const corsOrigin: cors.CorsOptions["origin"] = (origin, callback) => {
	// Requests without an Origin header include health checks and server-to-server calls.
	if (!origin || configuredOrigins.length === 0 || configuredOrigins.includes(origin)) {
		callback(null, true);
		return;
	}

	callback(new Error("Origin is not allowed by CORS"));
};

const createExpressApp = () => {
	const app = express();

	app.use(
		cors({
			origin: corsOrigin,
			methods: "GET,HEAD,PUT,PATCH,POST,DELETE",
			credentials: true,
		}),
	);

	// Serve static files from the public directory
	app.use(express.static(path.join(__dirname, "../public")));

	// Built-in JSON and URL-encoded middleware
	app.use(express.json({ limit: "50mb" }));
	app.use(express.urlencoded({ limit: "50mb", extended: true }));

	// Compression, cookie parsing, and body parsing middleware
	app.use(compression());
	app.use(cookieParser());
	app.use(bodyParser.json());

	// Serve uploaded images
	app.use("/uploads", express.static(path.join(__dirname, "../../uploads")));

	// Healthcheck
	app.get("/api/healthcheck", (_req, res) => {
		res.status(200).json({ message: "Kudumart server up and running" });
	});

	// Use your routes
	app.use("/api", apiRouter);
	app.use("/api/user", userRouter);
	app.use("/api/vendor", vendorRouter);
	app.use("/api/admin", adminRouter);
	app.use("/api/admin/crm", crmRouter);
	app.use("/api/crm", crmRepRouter);
	app.use("/api/upload", uploadRouter);

	// Initialize Sentry for error tracking
	// This should be done before any middleware
	// and after every controller
	Sentry.setupExpressErrorHandler(app, {
		shouldHandleError(error) {
			// capture all errors except ApiError
      return !IsApiError(error)
		},
	});

	// 404 handler (this should come after routes)
	app.use((req, res) => {
		logger.error(`404 error for path: ${req.path}`);
		res.status(404).json({ message: "Route Not Found" });
	});

	// Global error handler
	app.use(globalErrorHandler);

	return app;
};

export default createExpressApp;
