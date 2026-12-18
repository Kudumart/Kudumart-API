"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
	async up(queryInterface, Sequelize) {
		const existingTables = new Set(
			(await queryInterface.showAllTables()).map((table) =>
				typeof table === "string" ? table : table.tableName,
			),
		);

		if (existingTables.has("orders")) {
			const cols = await queryInterface.describeTable("orders");
			if (!cols.couponId) {
				await queryInterface.addColumn("orders", "couponId", {
					type: Sequelize.UUID,
					allowNull: true,
					references: { model: "crm_coupons", key: "id" },
					onDelete: "SET NULL",
				});
			}
			if (!cols.couponCode) {
				await queryInterface.addColumn("orders", "couponCode", {
					type: Sequelize.STRING(40),
					allowNull: true,
				});
			}
			if (!cols.discountAmount) {
				await queryInterface.addColumn("orders", "discountAmount", {
					type: Sequelize.DECIMAL(12, 2),
					allowNull: false,
					defaultValue: 0,
				});
			}
		}

		if (!existingTables.has("crm_coupon_redemptions")) {
			await queryInterface.createTable("crm_coupon_redemptions", {
				id: { type: Sequelize.UUID, defaultValue: Sequelize.UUIDV4, primaryKey: true, allowNull: false },
				couponId: {
					type: Sequelize.UUID,
					allowNull: false,
					references: { model: "crm_coupons", key: "id" },
					onDelete: "CASCADE",
				},
				userId: {
					type: Sequelize.UUID,
					allowNull: false,
					references: { model: "users", key: "id" },
					onDelete: "CASCADE",
				},
				orderId: {
					type: Sequelize.UUID,
					allowNull: false,
					unique: true,
					references: { model: "orders", key: "id" },
					onDelete: "CASCADE",
				},
				code: { type: Sequelize.STRING(40), allowNull: false },
				discountAmount: { type: Sequelize.DECIMAL(20, 2), allowNull: false },
				currency: { type: Sequelize.STRING(10), allowNull: false, defaultValue: "NGN" },
				redeemedAt: { type: Sequelize.DATE, allowNull: false },
				createdAt: { type: Sequelize.DATE, allowNull: false },
				updatedAt: { type: Sequelize.DATE, allowNull: false },
			});
			await queryInterface.addIndex("crm_coupon_redemptions", ["couponId", "userId"], {
				name: "crm_coupon_redemptions_coupon_user_idx",
			});
		}
	},

	async down(queryInterface) {
		const existingTables = new Set(
			(await queryInterface.showAllTables()).map((table) =>
				typeof table === "string" ? table : table.tableName,
			),
		);
		if (existingTables.has("crm_coupon_redemptions")) {
			await queryInterface.dropTable("crm_coupon_redemptions");
		}
		if (existingTables.has("orders")) {
			const cols = await queryInterface.describeTable("orders");
			for (const col of ["discountAmount", "couponCode", "couponId"]) {
				if (cols[col]) await queryInterface.removeColumn("orders", col);
			}
		}
	},
};
