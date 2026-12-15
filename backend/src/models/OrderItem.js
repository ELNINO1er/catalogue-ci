const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

// Ligne de commande. Le nom et le prix sont copies : l'historique reste juste meme si le produit change.
const OrderItem = sequelize.define(
  "OrderItem",
  {
    order_id: { type: DataTypes.INTEGER, allowNull: false },
    product_id: { type: DataTypes.INTEGER, allowNull: true },
    product_name: { type: DataTypes.STRING(150), allowNull: false },
    unit_price: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    quantity: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    image_url: { type: DataTypes.STRING(500), allowNull: true },
  },
  { tableName: "order_items" }
);

module.exports = OrderItem;
