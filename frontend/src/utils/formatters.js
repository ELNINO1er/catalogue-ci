export function fmt(value) {
  return Number(value || 0).toLocaleString("fr-FR");
}

// Resume des articles d'une commande : "2 × Robe, 1 × Sac".
export function orderTitle(order) {
  if (!order?.items?.length) return order?.product?.name || "Produit";
  return order.items.map((item) => `${item.quantity} × ${item.name}`).join(", ");
}
