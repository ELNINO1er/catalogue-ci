const {
  Business,
  Product,
  CustomField,
  sequelize,
  Order,
  OrderItem,
  OrderFieldValue,
  OrderStatusHistory,
  MerchantPaymentSettings,
  User,
} = require("../models");
const { canAccessBusiness } = require("../middleware/ownership");
const { createCheckoutSession } = require("../services/waveService");
const { isPositiveInteger, isValidEmail, isValidPhone, truncateText } = require("../utils/validators");
const { logActivity } = require("../utils/activityLogger");
const { checkOrderLimit, getBusinessSubscription } = require("../services/planService");
const { serializeOrder } = require("../utils/orderLines");

const MAX_LINES = 50;
const MAX_QUANTITY = 99;

const ORDER_STATUSES = new Set([
  "PENDING",
  "AWAITING_PAYMENT",
  "AWAITING_VERIFICATION",
  "PAID",
  "CONFIRMED",
  "IN_PROGRESS",
  "READY",
  "DELIVERED",
  "CANCELLED",
  "REFUNDED",
]);

const PAYMENT_STATUSES = new Set(["PENDING", "PROCESSING", "PAID", "FAILED", "CANCELLED", "REFUNDED"]);

function normalizeFieldValues(field_values) {
  if (!field_values) return {};
  if (Array.isArray(field_values)) {
    return field_values.reduce((acc, item) => {
      if (item?.field_id !== undefined) acc[String(item.field_id)] = item.value;
      return acc;
    }, {});
  }
  return field_values;
}

function validateValueForField(field, value) {
  const text = value === undefined || value === null ? "" : String(value).trim();
  if (field.is_required && !text) return `${field.label} est obligatoire.`;
  if (!text) return null;
  if (field.field_type === "email" && !isValidEmail(text)) return `${field.label} doit etre un email valide.`;
  if (field.field_type === "phone" && !isValidPhone(text)) return `${field.label} doit etre un telephone valide.`;
  if (field.field_type === "number" && Number.isNaN(Number(text))) return `${field.label} doit etre un nombre.`;
  return null;
}

function orderIncludes() {
  return [
    { model: Product, as: "product", attributes: ["id", "name", "price", "image_url"] },
    { model: OrderItem, as: "items", include: [{ model: Product, as: "product", attributes: ["image_url"] }] },
    {
      model: OrderFieldValue,
      as: "fieldValues",
      include: [{ model: CustomField, as: "field", attributes: ["id", "label", "field_type"] }],
    },
    {
      model: OrderStatusHistory,
      as: "statusHistory",
      include: [{ model: User, as: "changedBy", attributes: ["id", "name"] }],
      order: [["created_at", "ASC"]],
    },
  ];
}

async function recordStatusChange(order, { oldStatus, newStatus, oldPayment, newPayment, userId, actor, note, transaction }) {
  return OrderStatusHistory.create({
    order_id: order.id,
    old_status: oldStatus || null,
    new_status: newStatus || order.status,
    old_payment_status: oldPayment || null,
    new_payment_status: newPayment || null,
    changed_by_user_id: userId || null,
    actor: actor || "system",
    note: note ? truncateText(note, 500) : null,
  }, { transaction });
}

function publicOrderPayload(order) {
  const json = serializeOrder(order);
  return {
    id: json.id,
    customer_name: json.customer_name,
    customer_phone: json.customer_phone,
    customer_email: json.customer_email,
    customer_location: json.customer_location,
    items: json.items,
    total_amount: json.total_amount,
    status: json.status,
    payment_status: json.payment_status,
    payment_method: json.payment_method,
    wave_checkout_session_id: json.wave_checkout_session_id,
    wave_launch_url: json.wave_launch_url,
    payment_proof_reference: json.payment_proof_reference,
    payment_proof_sender: json.payment_proof_sender,
    created_at: json.created_at,
    product: json.product,
    fieldValues: json.fieldValues,
    statusHistory: (json.statusHistory || []).map((h) => ({
      status: h.new_status,
      payment_status: h.new_payment_status,
      actor: h.actor,
      note: h.note,
      created_at: h.created_at,
    })),
  };
}

function getAllowedPaymentMethods(settings = {}) {
  const allowed = new Set();
  if (settings.is_wave_checkout_enabled) allowed.add("wave_checkout");
  if (settings.is_wave_enabled) allowed.add("wave");
  if (settings.is_cod_enabled) allowed.add("cod");
  if (settings.is_whatsapp_enabled !== false) allowed.add("whatsapp");
  return allowed;
}

exports.createPublic = async (req, res, next) => {
  try {
    const business = await Business.findOne({
      where: { slug: req.params.slug, is_active: true },
      include: [{ model: MerchantPaymentSettings, as: "paymentSettings" }],
    });
    if (!business) return res.status(404).json({ success: false, message: "Catalogue introuvable." });

    // Check subscription & order limit
    const sub = await getBusinessSubscription(business.id);
    if (!sub || sub.isExpired) {
      return res.status(403).json({ success: false, code: "STORE_INACTIVE", message: "Cette boutique n'accepte pas de commandes pour le moment." });
    }
    const orderLimit = await checkOrderLimit(business.id);
    if (!orderLimit.allowed) {
      return res.status(403).json({ success: false, code: "ORDER_LIMIT_REACHED", message: "Cette boutique a atteint sa limite de commandes mensuelles." });
    }

    const { customer_name, customer_phone, customer_email, customer_location, payment_method } = req.body;
    // Panier : "items". L'ancien format (un seul product_id) reste accepte.
    const requested = Array.isArray(req.body.items)
      ? req.body.items
      : [{ product_id: req.body.product_id, quantity: 1, field_values: req.body.field_values }];
    if (!requested.length || requested.length > MAX_LINES) {
      return res.status(400).json({ success: false, message: `La commande doit contenir entre 1 et ${MAX_LINES} articles.` });
    }
    for (const item of requested) {
      if (!isPositiveInteger(item?.product_id)) {
        return res.status(400).json({ success: false, message: "product_id invalide." });
      }
      const quantity = item.quantity ?? 1;
      if (!isPositiveInteger(quantity) || Number(quantity) > MAX_QUANTITY) {
        return res.status(400).json({ success: false, message: `Quantite invalide (1 a ${MAX_QUANTITY}).` });
      }
    }
    if (!customer_name || truncateText(customer_name, 150).length < 2) {
      return res.status(400).json({ success: false, message: "Nom client obligatoire." });
    }
    if (!isValidPhone(customer_phone)) {
      return res.status(400).json({ success: false, message: "Telephone client invalide." });
    }
    if (customer_email && !isValidEmail(customer_email)) {
      return res.status(400).json({ success: false, message: "Email client invalide." });
    }

    // Prix et disponibilite relus en base : le total envoye par le navigateur n'est jamais utilise.
    const productIds = [...new Set(requested.map((item) => Number(item.product_id)))];
    const products = await Product.findAll({ where: { id: productIds, business_id: business.id, is_active: true } });
    const productById = new Map(products.map((product) => [product.id, product]));
    const allFields = await CustomField.findAll({
      where: { product_id: productIds, business_id: business.id },
      order: [["sort_order", "ASC"]],
    });

    const lines = [];
    for (const item of requested) {
      const product = productById.get(Number(item.product_id));
      if (!product || product.is_available === false) {
        return res.status(400).json({ success: false, message: "Produit indisponible pour ce commerce." });
      }
      const fields = allFields.filter((field) => field.product_id === product.id);
      const values = normalizeFieldValues(item.field_values);
      for (const field of fields) {
        const error = validateValueForField(field, values[String(field.id)]);
        if (error) {
          return res.status(400).json({ success: false, message: requested.length > 1 ? `${product.name} : ${error}` : error });
        }
      }
      lines.push({ product, quantity: Number(item.quantity ?? 1), fields, values });
    }

    const safePaymentMethod = payment_method ? truncateText(payment_method, 50) : null;
    const allowedPaymentMethods = getAllowedPaymentMethods(business.paymentSettings || {});
    if (safePaymentMethod && !allowedPaymentMethods.has(safePaymentMethod)) {
      return res.status(400).json({ success: false, message: "Methode de paiement indisponible pour cette boutique." });
    }

    const total = lines.reduce((sum, line) => sum + Number(line.product.price) * line.quantity, 0);

    const order = await sequelize.transaction(async (transaction) => {
      const created = await Order.create({
        business_id: business.id,
        product_id: lines[0].product.id,
        customer_name: truncateText(customer_name, 150),
        customer_phone: truncateText(customer_phone, 30),
        customer_email: customer_email ? truncateText(customer_email, 180) : null,
        customer_location: truncateText(customer_location, 200) || null,
        total_amount: total,
        status: ["wave", "wave_checkout"].includes(safePaymentMethod) ? "AWAITING_PAYMENT" : "PENDING",
        payment_status: "PENDING",
        payment_method: safePaymentMethod,
      }, { transaction });

      await recordStatusChange(created, {
        newStatus: created.status,
        newPayment: created.payment_status,
        actor: "customer",
        note: "Commande creee par le client.",
        transaction,
      });

      for (const line of lines) {
        const item = await OrderItem.create({
          order_id: created.id,
          product_id: line.product.id,
          product_name: line.product.name,
          unit_price: line.product.price,
          quantity: line.quantity,
          image_url: line.product.image_url,
        }, { transaction });

        for (const field of line.fields) {
          const rawValue = line.values[String(field.id)];
          if (rawValue !== undefined && rawValue !== null && String(rawValue).trim() !== "") {
            await OrderFieldValue.create({
              order_id: created.id,
              order_item_id: item.id,
              field_id: field.id,
              value: truncateText(rawValue, 1000),
            }, { transaction });
          }
        }
      }
      return created;
    });

    const fullOrder = await Order.findByPk(order.id, { include: orderIncludes() });
    res.status(201).json({
      success: true,
      order: serializeOrder(fullOrder),
      payment_settings: business.paymentSettings || null,
    });
  } catch (err) {
    next(err);
  }
};

exports.listByBusiness = async (req, res, next) => {
  try {
    const { businessId } = req.params;
    if (!canAccessBusiness(req.user, businessId)) {
      return res.status(403).json({ success: false, message: "Acces refuse a ce commerce." });
    }

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 30));
    const offset = (page - 1) * limit;

    const where = { business_id: businessId };
    if (req.query.status && ORDER_STATUSES.has(req.query.status)) where.status = req.query.status;

    const { count, rows } = await Order.findAndCountAll({
      where,
      include: orderIncludes(),
      order: [["created_at", "DESC"]],
      limit,
      offset,
      distinct: true,
    });
    res.json({ data: rows.map(serializeOrder), pagination: { page, limit, total: count, pages: Math.ceil(count / limit) } });
  } catch (err) {
    next(err);
  }
};

exports.getById = async (req, res, next) => {
  try {
    const order = await Order.findByPk(req.params.id, { include: orderIncludes() });
    if (!order) return res.status(404).json({ success: false, message: "Commande introuvable." });
    if (!canAccessBusiness(req.user, order.business_id)) {
      return res.status(403).json({ success: false, message: "Acces refuse a cette commande." });
    }
    res.json(serializeOrder(order));
  } catch (err) {
    next(err);
  }
};

exports.updateStatus = async (req, res, next) => {
  try {
    const order = await Order.findByPk(req.params.id);
    if (!order) return res.status(404).json({ success: false, message: "Commande introuvable." });
    if (!canAccessBusiness(req.user, order.business_id)) {
      return res.status(403).json({ success: false, message: "Acces refuse a cette commande." });
    }

    const oldStatus = order.status;
    const oldPayment = order.payment_status;
    const { status, payment_status, note } = req.body;

    if (status !== undefined) {
      if (!ORDER_STATUSES.has(status)) return res.status(400).json({ success: false, message: "Statut commande invalide." });
      order.status = status;
    }
    if (payment_status !== undefined) {
      if (!PAYMENT_STATUSES.has(payment_status)) return res.status(400).json({ success: false, message: "Statut paiement invalide." });
      order.payment_status = payment_status;
      if (payment_status === "PAID" && !order.paid_at) {
        order.paid_at = new Date();
      }
    }

    await order.save();

    await recordStatusChange(order, {
      oldStatus,
      newStatus: order.status,
      oldPayment,
      newPayment: order.payment_status,
      userId: req.user.id,
      actor: "merchant",
      note,
    });

    logActivity(req, { action: "update_order_status", module: "order", business_id: order.business_id, details: { order_id: order.id, status: order.status, payment_status: order.payment_status } });
    res.json(serializeOrder(await Order.findByPk(order.id, { include: orderIncludes() })));
  } catch (err) {
    next(err);
  }
};

exports.markPaymentSent = async (req, res, next) => {
  try {
    const order = await Order.findByPk(req.params.id);
    const customerPhone = req.body?.customer_phone ? truncateText(req.body.customer_phone, 30) : null;
    if (!order || !customerPhone || customerPhone !== order.customer_phone) {
      return res.status(404).json({ success: false, message: "Commande introuvable." });
    }
    if (["CANCELLED", "REFUNDED", "DELIVERED"].includes(order.status)) {
      return res.status(400).json({ success: false, message: "Cette commande ne peut plus recevoir de paiement." });
    }

    if (order.payment_status === "PAID") {
      return res.status(400).json({ success: false, message: "Cette commande est deja payee." });
    }

    const oldStatus = order.status;
    const oldPayment = order.payment_status;

    // Save payment proof
    if (req.body.reference) order.payment_proof_reference = truncateText(req.body.reference, 120);
    if (req.body.sender_name) order.payment_proof_sender = truncateText(req.body.sender_name, 120);
    if (req.body.note) order.payment_proof_note = truncateText(req.body.note, 500);

    order.status = "AWAITING_VERIFICATION";
    order.payment_status = "PROCESSING";
    await order.save();

    await recordStatusChange(order, {
      oldStatus,
      newStatus: order.status,
      oldPayment,
      newPayment: order.payment_status,
      actor: "customer",
      note: order.payment_proof_reference
        ? `Paiement envoye. Ref: ${order.payment_proof_reference}`
        : "Le client a indique avoir effectue le paiement.",
    });

    res.json({ success: true, order: publicOrderPayload(await Order.findByPk(order.id, { include: orderIncludes() })) });
  } catch (err) {
    next(err);
  }
};

exports.createWaveCheckout = async (req, res, next) => {
  try {
    const order = await Order.findByPk(req.params.id, { include: orderIncludes() });
    // Le telephone du client est obligatoire : sans lui, n'importe qui pourrait lire les commandes une par une.
    const customerPhone = req.body?.customer_phone ? truncateText(req.body.customer_phone, 30) : null;
    if (!order || !customerPhone || customerPhone !== order.customer_phone) {
      return res.status(404).json({ success: false, message: "Commande introuvable." });
    }

    if (order.payment_method !== "wave_checkout") {
      return res.status(400).json({ success: false, message: "Cette commande n'utilise pas Wave Checkout." });
    }

    if (order.payment_status === "PAID") {
      return res.status(400).json({ success: false, message: "Cette commande est deja payee." });
    }

    if (order.wave_launch_url && order.wave_checkout_session_id) {
      return res.json({
        success: true,
        order: publicOrderPayload(order),
        checkout: {
          id: order.wave_checkout_session_id,
          wave_launch_url: order.wave_launch_url,
        },
      });
    }

    const business = await Business.findByPk(order.business_id, {
      include: [{ model: MerchantPaymentSettings, as: "paymentSettings" }],
    });
    if (!business || !business.paymentSettings?.is_wave_checkout_enabled) {
      return res.status(400).json({ success: false, message: "Wave Checkout n'est pas active pour cette boutique." });
    }

    const session = await createCheckoutSession({ req, order });
    const waveLaunchUrl = session.wave_launch_url || session.launch_url || session.checkout_url;
    if (!waveLaunchUrl) {
      return res.status(502).json({ success: false, message: "Wave n'a pas retourne de lien de paiement." });
    }

    order.wave_checkout_session_id = session.id || session.session_id || null;
    order.wave_launch_url = waveLaunchUrl;
    order.status = "AWAITING_PAYMENT";
    order.payment_status = "PENDING";
    await order.save();

    res.json({
      success: true,
      order: publicOrderPayload(await Order.findByPk(order.id, { include: orderIncludes() })),
      checkout: {
        id: order.wave_checkout_session_id,
        wave_launch_url: waveLaunchUrl,
      },
    });
  } catch (err) {
    next(err);
  }
};

exports.trackPublic = async (req, res, next) => {
  try {
    const { order_id, customer_phone } = req.body;
    if (!isPositiveInteger(order_id)) {
      return res.status(400).json({ success: false, message: "Numero de commande invalide." });
    }
    if (!isValidPhone(customer_phone)) {
      return res.status(400).json({ success: false, message: "Telephone client invalide." });
    }

    const order = await Order.findOne({
      where: {
        id: Number(order_id),
        customer_phone: truncateText(customer_phone, 30),
      },
      include: orderIncludes(),
    });

    if (!order) {
      return res.status(404).json({ success: false, message: "Commande introuvable avec ces informations." });
    }

    res.json({ success: true, order: publicOrderPayload(order) });
  } catch (err) {
    next(err);
  }
};
