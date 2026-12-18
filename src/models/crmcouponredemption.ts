import { DataTypes, Model, Sequelize } from "sequelize";

class CrmCouponRedemption extends Model {
	public id!: string;
	public couponId!: string;
	public userId!: string;
	public orderId!: string;
	public code!: string;
	public discountAmount!: number;
	public currency!: string;
	public redeemedAt!: Date;

	static associate(models: any) {
		this.belongsTo(models.CrmCoupon, { as: "coupon", foreignKey: "couponId" });
		this.belongsTo(models.User, { as: "user", foreignKey: "userId" });
		this.belongsTo(models.Order, { as: "order", foreignKey: "orderId" });
	}
}

const initModel = (sequelize: Sequelize) =>
	CrmCouponRedemption.init(
		{
			id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
			couponId: { type: DataTypes.UUID, allowNull: false },
			userId: { type: DataTypes.UUID, allowNull: false },
			orderId: { type: DataTypes.UUID, allowNull: false, unique: true },
			code: { type: DataTypes.STRING(40), allowNull: false },
			discountAmount: { type: DataTypes.DECIMAL(20, 2), allowNull: false },
			currency: { type: DataTypes.STRING(10), allowNull: false, defaultValue: "NGN" },
			redeemedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
		},
		{
			sequelize,
			modelName: "CrmCouponRedemption",
			tableName: "crm_coupon_redemptions",
			timestamps: true,
			indexes: [
				{ fields: ["couponId", "userId"] },
				{ unique: true, fields: ["orderId"] },
			],
		},
	);

export default CrmCouponRedemption;
export { initModel };
