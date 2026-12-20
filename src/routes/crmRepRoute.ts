import { Router } from "express";
import repAuthMiddleware from "../middlewares/repAuthMiddleware";
import * as rep from "../controllers/crmRepController";

// Mounted at /api/crm. Admin CRM routes stay at /api/admin/crm.
const routes = Router();

routes.post("/rep/auth/request-code", rep.requestCode);
routes.post("/rep/auth/verify", rep.verifyCode);

routes.get("/me", repAuthMiddleware, rep.me);
routes.get("/me/campaigns", repAuthMiddleware, rep.myCampaigns);
routes.get("/me/referrals", repAuthMiddleware, rep.myReferrals);
routes.get("/me/commissions", repAuthMiddleware, rep.myCommissions);
routes.get("/me/payouts", repAuthMiddleware, rep.myPayouts);

export default routes;
