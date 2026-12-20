import { NextFunction, Request, Response } from "express";
import CrmRepresentative from "../models/crmrepresentative";
import { verifyRepToken } from "../services/crmRepAuth.service";

export interface RepRequest extends Request {
	repId?: string;
	rep?: CrmRepresentative;
}

/**
 * Field-representative auth. Unlike adminAuthMiddleware this never skips
 * itself when SERVER_JWT is "false", and it only accepts tokens issued by the
 * rep sign-in flow (typ: "crm_rep"), so admin and customer tokens are refused.
 */
const repAuthMiddleware = async (req: RepRequest, res: Response, next: NextFunction): Promise<void> => {
	const header = req.headers.authorization;
	if (!header?.startsWith("Bearer ")) {
		res.status(401).json({ message: "Sign in to continue." });
		return;
	}

	try {
		const { id } = verifyRepToken(header.slice(7));
		const rep = await CrmRepresentative.findByPk(id);
		if (!rep) {
			res.status(401).json({ message: "This account no longer exists." });
			return;
		}
		if (rep.status !== "active") {
			res.status(403).json({ message: "Your representative account is paused. Contact your KuduMart admin." });
			return;
		}
		req.repId = rep.id;
		req.rep = rep;
		next();
	} catch (error: any) {
		const expired = error?.name === "TokenExpiredError";
		res.status(401).json({ message: expired ? "Your session has expired. Please sign in again." : "Invalid session. Please sign in again." });
	}
};

export default repAuthMiddleware;
