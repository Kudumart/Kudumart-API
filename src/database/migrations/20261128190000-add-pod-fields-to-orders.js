"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
	async up(queryInterface, Sequelize) {
		const table = await queryInterface.describeTable("orders");

		if (!table.paymentMethod) {
			await queryInterface.addColumn("orders", "paymentMethod", {
				type: Sequelize.STRING(32),
				allowNull: false,
				defaultValue: "online",
			});
		}

		if (!table.paymentStatus) {
			await queryInterface.addColumn("orders", "paymentStatus", {
				type: Sequelize.STRING(32),
				allowNull: false,
				defaultValue: "paid",
			});
		}

		if (!table.podCollectedAt) {
			await queryInterface.addColumn("orders", "podCollectedAt", {
				type: Sequelize.DATE,
				allowNull: true,
			});
		}

		if (!table.podCollectedBy) {
			await queryInterface.addColumn("orders", "podCollectedBy", {
				type: Sequelize.STRING(120),
				allowNull: true,
			});
		}
	},

	async down(queryInterface) {
		const table = await queryInterface.describeTable("orders");
		if (table.podCollectedBy) {
			await queryInterface.removeColumn("orders", "podCollectedBy");
		}
		if (table.podCollectedAt) {
			await queryInterface.removeColumn("orders", "podCollectedAt");
		}
		if (table.paymentStatus) {
			await queryInterface.removeColumn("orders", "paymentStatus");
		}
		if (table.paymentMethod) {
			await queryInterface.removeColumn("orders", "paymentMethod");
		}
	},
};
