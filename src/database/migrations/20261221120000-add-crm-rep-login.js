"use strict";

/**
 * Field representative self-service:
 * - one-time sign-in code columns on crm_representatives (only a hash is stored)
 * - crm_vendor_referrals.campaignId becomes nullable so a vendor who signs up
 *   with a rep's code is still attributed when the rep has no active campaign.
 *
 * Idempotent, like the other CRM migrations.
 */

/** @type {import('sequelize-cli').Migration} */
module.exports = {
	async up(queryInterface, Sequelize) {
		const reps = await queryInterface.describeTable("crm_representatives");
		const add = async (name, spec) => {
			if (!reps[name]) await queryInterface.addColumn("crm_representatives", name, spec);
		};
		await add("loginCodeHash", { type: Sequelize.STRING(128), allowNull: true });
		await add("loginCodeExpiresAt", { type: Sequelize.DATE, allowNull: true });
		await add("loginCodeAttempts", { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 });
		await add("loginCodeSentAt", { type: Sequelize.DATE, allowNull: true });
		await add("lastLoginAt", { type: Sequelize.DATE, allowNull: true });

		const referrals = await queryInterface.describeTable("crm_vendor_referrals");
		if (referrals.campaignId && referrals.campaignId.allowNull === false) {
			// No `references` here on purpose: on MySQL, Sequelize turns a
			// changeColumn with references into only "ADD FOREIGN KEY" (skipping the
			// nullability change and duplicating the FK). A plain CHANGE keeps the
			// existing foreign key because the column type is unchanged.
			await queryInterface.changeColumn("crm_vendor_referrals", "campaignId", {
				type: Sequelize.UUID,
				allowNull: true,
			});
		}
		if (!referrals.source) {
			await queryInterface.addColumn("crm_vendor_referrals", "source", {
				type: Sequelize.ENUM("admin", "signup"),
				allowNull: false,
				defaultValue: "admin",
			});
		}
	},

	async down(queryInterface, Sequelize) {
		const reps = await queryInterface.describeTable("crm_representatives");
		for (const name of ["loginCodeHash", "loginCodeExpiresAt", "loginCodeAttempts", "loginCodeSentAt", "lastLoginAt"]) {
			if (reps[name]) await queryInterface.removeColumn("crm_representatives", name);
		}

		const referrals = await queryInterface.describeTable("crm_vendor_referrals");
		if (referrals.source) await queryInterface.removeColumn("crm_vendor_referrals", "source");
		// campaignId is left nullable on purpose: making it NOT NULL again would
		// fail if any signup referral without a campaign exists.
	},
};
