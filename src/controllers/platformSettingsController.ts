import { Request, Response } from "express";
import PlatformSetting from "../models/platformSetting";
import logger from "../middlewares/logger";

const PICKUP_SETTING_KEY = "pickup_settings";
const POD_SETTING_KEY = "pod_settings";

export interface PodSettingsData {
	enabled: boolean;
	maxOrderAmount: number;
	allowedStates: string[];
	excludeDropship: boolean;
	podFee: number;
	note: string;
}

const DEFAULT_POD_SETTINGS: PodSettingsData = {
	enabled: true,
	maxOrderAmount: 200000,
	allowedStates: [],
	excludeDropship: true,
	podFee: 0,
	note: "Pay in cash or via POS transfer when your order arrives or at pickup.",
};

function parsePodSettings(raw: string | null | undefined): PodSettingsData {
	if (!raw) return { ...DEFAULT_POD_SETTINGS };
	try {
		const parsed = JSON.parse(raw);
		const rawStates = Array.isArray(parsed.allowedStates)
			? parsed.allowedStates
			: typeof parsed.allowedStates === "string"
				? parsed.allowedStates.split(",")
				: [];
		const allowedStates = rawStates
			.map((s: any) => String(s || "").trim())
			.filter(Boolean);
		const maxOrderAmount = Number(parsed.maxOrderAmount);
		const podFee = Number(parsed.podFee);
		return {
			enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : true,
			maxOrderAmount:
				Number.isFinite(maxOrderAmount) && maxOrderAmount >= 0
					? maxOrderAmount
					: DEFAULT_POD_SETTINGS.maxOrderAmount,
			allowedStates,
			excludeDropship:
				typeof parsed.excludeDropship === "boolean"
					? parsed.excludeDropship
					: true,
			podFee: Number.isFinite(podFee) && podFee >= 0 ? podFee : 0,
			note:
				typeof parsed.note === "string" && parsed.note.trim()
					? parsed.note.trim()
					: DEFAULT_POD_SETTINGS.note,
		};
	} catch {
		return { ...DEFAULT_POD_SETTINGS };
	}
}

export async function getPodSettingsData(): Promise<PodSettingsData> {
	try {
		const record = await PlatformSetting.findByPk(POD_SETTING_KEY);
		return parsePodSettings(record?.value);
	} catch {
		return { ...DEFAULT_POD_SETTINGS };
	}
}

export const getPodSettings = async (
	_req: Request,
	res: Response,
): Promise<void> => {
	const data = await getPodSettingsData();
	res.status(200).json({
		message: "Pay on Delivery settings fetched successfully.",
		data,
	});
};

export const updatePodSettings = async (
	req: Request,
	res: Response,
): Promise<void> => {
	try {
		const { enabled, maxOrderAmount, allowedStates, excludeDropship, podFee, note } =
			req.body || {};

		const statesList = Array.isArray(allowedStates)
			? allowedStates.map((s: any) => String(s || "").trim()).filter(Boolean)
			: typeof allowedStates === "string"
				? allowedStates
						.split(",")
						.map((s: string) => s.trim())
						.filter(Boolean)
				: [];

		const parsedMax = Number(maxOrderAmount);
		const parsedFee = Number(podFee);

		const normalized: PodSettingsData = {
			enabled: typeof enabled === "boolean" ? enabled : true,
			maxOrderAmount:
				Number.isFinite(parsedMax) && parsedMax >= 0
					? Math.round(parsedMax)
					: DEFAULT_POD_SETTINGS.maxOrderAmount,
			allowedStates: statesList,
			excludeDropship:
				typeof excludeDropship === "boolean" ? excludeDropship : true,
			podFee: Number.isFinite(parsedFee) && parsedFee >= 0 ? Math.round(parsedFee) : 0,
			note:
				typeof note === "string" && note.trim()
					? note.trim().slice(0, 300)
					: DEFAULT_POD_SETTINGS.note,
		};

		const adminId = (req as any).admin?.id || (req as any).user?.id || null;

		await PlatformSetting.upsert({
			key: POD_SETTING_KEY,
			value: JSON.stringify(normalized),
			updatedBy: adminId ? String(adminId) : null,
		});

		res.status(200).json({
			message: "Pay on Delivery settings updated successfully.",
			data: normalized,
		});
	} catch (error: any) {
		logger.error("Error updating Pay on Delivery settings:", error);
		res.status(500).json({
			message: error?.message || "Failed to update Pay on Delivery settings.",
		});
	}
};

export interface PickupSettingsData {
	pickupEnabled: boolean;
	pickupLabel: string;
	pickupAddress: string;
	pickupNote: string;
}

const DEFAULT_PICKUP_SETTINGS: PickupSettingsData = {
	pickupEnabled: true,
	pickupLabel: "Pick up from KuduMart",
	pickupAddress: "",
	pickupNote: "",
};

function parsePickupSettings(raw: string | null | undefined): PickupSettingsData {
	if (!raw) return { ...DEFAULT_PICKUP_SETTINGS };
	try {
		const parsed = JSON.parse(raw);
		return {
			pickupEnabled:
				typeof parsed.pickupEnabled === "boolean"
					? parsed.pickupEnabled
					: true,
			pickupLabel:
				typeof parsed.pickupLabel === "string" && parsed.pickupLabel.trim()
					? parsed.pickupLabel.trim()
					: DEFAULT_PICKUP_SETTINGS.pickupLabel,
			pickupAddress:
				typeof parsed.pickupAddress === "string"
					? parsed.pickupAddress.trim()
					: "",
			pickupNote:
				typeof parsed.pickupNote === "string" ? parsed.pickupNote.trim() : "",
		};
	} catch {
		return { ...DEFAULT_PICKUP_SETTINGS };
	}
}

export const getPickupSettings = async (
	_req: Request,
	res: Response,
): Promise<void> => {
	try {
		const record = await PlatformSetting.findByPk(PICKUP_SETTING_KEY);
		const data = parsePickupSettings(record?.value);
		res.status(200).json({
			message: "Pickup settings fetched successfully.",
			data,
		});
	} catch (error: any) {
		logger.error("Error fetching pickup settings:", error);
		res.status(200).json({
			message: "Default pickup settings returned.",
			data: { ...DEFAULT_PICKUP_SETTINGS },
		});
	}
};

export const updatePickupSettings = async (
	req: Request,
	res: Response,
): Promise<void> => {
	try {
		const { pickupEnabled, pickupLabel, pickupAddress, pickupNote } = req.body || {};

		const normalized: PickupSettingsData = {
			pickupEnabled:
				typeof pickupEnabled === "boolean" ? pickupEnabled : true,
			pickupLabel:
				typeof pickupLabel === "string" && pickupLabel.trim()
					? pickupLabel.trim().slice(0, 120)
					: DEFAULT_PICKUP_SETTINGS.pickupLabel,
			pickupAddress:
				typeof pickupAddress === "string"
					? pickupAddress.trim().slice(0, 500)
					: "",
			pickupNote:
				typeof pickupNote === "string" ? pickupNote.trim().slice(0, 300) : "",
		};

		const adminId = (req as any).admin?.id || (req as any).user?.id || null;

		await PlatformSetting.upsert({
			key: PICKUP_SETTING_KEY,
			value: JSON.stringify(normalized),
			updatedBy: adminId ? String(adminId) : null,
		});

		res.status(200).json({
			message: "Pickup address settings updated successfully.",
			data: normalized,
		});
	} catch (error: any) {
		logger.error("Error updating pickup settings:", error);
		res.status(500).json({
			message: error?.message || "Failed to update pickup settings.",
		});
	}
};
