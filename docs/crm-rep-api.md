# CRM field representative API

Field representatives sign in with a one-time code and can only read their own data. Admin CRM routes are unchanged at `/api/admin/crm/*`.

Migration: `20261221120000-add-crm-rep-login.js` (run with `npm run migrate`). It is idempotent and does three things:
- Adds sign-in code columns to `crm_representatives`.
- Makes `crm_vendor_referrals.campaignId` nullable.
- Adds a `source` column (`admin` | `signup`) to `crm_vendor_referrals`.

## Sign-in

| Method | Path | Body | Notes |
|---|---|---|---|
| POST | `/api/crm/rep/auth/request-code` | `{ "identifier": "amina@x.com" }` or `{ "identifier": "08031234567" }` | Sends a 6-digit code: SMS for a phone number, email for an email address. |
| POST | `/api/crm/rep/auth/verify` | `{ "identifier": "...", "code": "123456" }` | Returns `{ token, data: profile }`. |

**request-code:** returns the same 200 response whether or not the account exists, so the endpoint can't be used to find out who is a rep. The response includes a masked destination and `retryAfterSeconds`. It returns 422 for a malformed identifier and 502 if email or SMS delivery fails.

**Codes:**
- They expire after 10 minutes.
- Only an HMAC of the code is stored, bound to the rep and keyed with `SERVER_JWT_SECRET`.
- A code works once. After 5 wrong attempts it is locked (429), and the rep must request a new one.
- A new code can be requested every 60 seconds at most.

**Who can sign in:** only reps with status `active`. Phone sign-in is refused when two reps share a number.

**Tokens:** JWTs with `{ id, typ: "crm_rep" }`, valid for 30 days. The admin and user middlewares never accept them, and the rep middleware accepts nothing else. A paused rep gets 403 on every request.

## Me (header `Authorization: Bearer <rep token>`)

| Method | Path | Returns |
|---|---|---|
| GET | `/api/crm/me` | The profile, `vendorCount`, and `stats.referrals` (count per status). Also `stats.earnings` in NGN: `pending` (pending + qualified), `approved`, `paid` and `rejected`. |
| GET | `/api/crm/me/campaigns` | Campaigns the rep is assigned to, without budgets. |
| GET | `/api/crm/me/referrals?status=&page=&limit=` | Each referral with its campaign, the vendor's name and its commission. |
| GET | `/api/crm/me/commissions?status=&page=&limit=` | Commissions, each with the vendor's name and the rule name. |
| GET | `/api/crm/me/payouts?page=&limit=` | The rep's own payouts. |

Vendors appear by name only. Reps don't see vendor email addresses or phone numbers.

## Automatic referral at signup

`POST /api/auth/vendor/register` and `POST /api/auth/google` (for a new vendor account) accept an optional `referralCode`.
- **Unknown or inactive code:** 400 `Referral code not recognised`, returned before any account is created.
- **Valid code:** the referral is recorded automatically with `source: "signup"` and status `referred`. Its campaign is the rep's most recently started active campaign that is running on the signup date, or `null` if there isn't one.
- **Failures:** if recording the referral fails, the error is logged and registration still succeeds.

When a referral that has no campaign is qualified, a global commission rule (one with no campaign) applies.

## Other changes

- **Admin create and update rep endpoints:** they now accept only `firstName`, `lastName`, `email`, `phoneNumber`, `region`, `status`, `bankInformation` and `referralCode`. Previously they passed the whole request body to the database.
- **Hidden columns:** the rep model's default scope hides the sign-in code columns from every query, including associations nested in other responses.
- **Tests:** `npm run test:crm` runs the unit tests for the sign-in helpers.
