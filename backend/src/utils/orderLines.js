// Lignes d'une commande, sous une forme unique. Les commandes passees avant le panier n'ont pas
// de ligne enregistree : on en reconstitue une a partir du produit de la commande.
function orderLines(order) {
  if (order.items?.length) {
    return [...order.items]
      .sort((a, b) => a.id - b.id)
      .map((item) => ({
        id: item.id,
        product_id: item.product_id,
        name: item.product_name,
        category: item.product?.category || null,
        unit_price: Number(item.unit_price),
        quantity: item.quantity,
        line_total: Number(item.unit_price) * item.quantity,
        // Photo copiee a la commande ; a defaut (commandes plus anciennes), celle du produit.
        image_url: item.image_url || item.product?.image_url || null,
      }));
  }
  return [
    {
      id: null,
      product_id: order.product_id ?? order.product?.id ?? null,
      name: order.product?.name || "Produit supprime",
      category: order.product?.category || null,
      unit_price: Number(order.total_amount || 0),
      quantity: 1,
      line_total: Number(order.total_amount || 0),
      image_url: order.product?.image_url || null,
    },
  ];
}

// Commande renvoyee par l'API : ajoute "items", chacun avec ses champs personnalises.
function serializeOrder(order) {
  const json = order.toJSON();
  const values = json.fieldValues || [];
  json.items = orderLines(json).map(({ category, ...line }) => ({
    ...line,
    fieldValues: line.id === null ? values : values.filter((value) => value.order_item_id === line.id),
  }));
  return json;
}

// Classement des produits sur une liste de commandes (une commande compte une fois par produit).
function rankProducts(orders, limit) {
  const ranking = new Map();
  for (const order of orders) {
    const seen = new Set();
    for (const line of orderLines(order)) {
      if (!line.product_id) continue;
      const entry = ranking.get(line.product_id) || { id: line.product_id, name: line.name, orders: 0, revenue: 0, paid_revenue: 0 };
      if (!seen.has(line.product_id)) entry.orders += 1;
      seen.add(line.product_id);
      entry.revenue += line.line_total;
      if (order.payment_status === "PAID") entry.paid_revenue += line.line_total;
      ranking.set(line.product_id, entry);
    }
  }
  return [...ranking.values()].sort((a, b) => b.orders - a.orders || b.revenue - a.revenue).slice(0, limit);
}

module.exports = { orderLines, serializeOrder, rankProducts };
