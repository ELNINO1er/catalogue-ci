import { absoluteMediaUrl } from "./media";
import { fmt } from "./formatters";
import { resolveApiBaseUrl } from "../services/api";

// wa.me n'accepte que des chiffres, indicatif pays inclus, sans "+" ni "00".
// Sans indicatif, le numero est considere comme ivoirien et recoit le 225.
export function waNumber(value) {
  const text = String(value || "").trim();
  let digits = text.replace(/\D/g, "").replace(/^00/, "");
  // "+225 (0)7..." ou 225 suivi d'un numero auquel manque le 0 initial.
  if (/^225[157]\d{8}$/.test(digits)) digits = `2250${digits.slice(3)}`;
  // Indicatif saisi explicitement : on le respecte.
  if (/^(\+|00)/.test(text)) return digits;
  if (/^[02][157]\d{8}$/.test(digits)) return `225${digits}`;
  // Zero initial oublie (ex. 702150689).
  if (/^[157]\d{8}$/.test(digits)) return `2250${digits}`;
  return digits;
}

export function waLink(number, text) {
  const base = `https://wa.me/${waNumber(number)}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}

// Lien externe saisi par un commercant : seuls http(s) sont autorises (bloque javascript:, data:...).
export function safeHref(url) {
  try {
    const parsed = new URL(String(url || ""));
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null;
  } catch {
    return null;
  }
}

// Statistique "clics WhatsApp" : ne doit jamais bloquer le client.
export function trackWhatsAppClick({ businessId, productId, message }) {
  try {
    fetch(`${resolveApiBaseUrl()}/tracking/whatsapp-click`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ business_id: businessId, product_id: productId || null, customer_message: message || undefined }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // ignore
  }
}

export function buildOrderWhatsAppMessage({ business, order }) {
  const lines = ["Bonjour, je veux commander :"];
  for (const item of order.items || []) {
    lines.push(`- ${item.quantity} x ${item.name} : ${fmt(item.line_total)} FCFA`);
    for (const value of item.fieldValues || []) lines.push(`   ${value.field?.label || "Champ"} : ${value.value}`);
    const photo = absoluteMediaUrl(item.image_url);
    if (photo) lines.push(`   Photo : ${photo}`);
  }
  lines.push(`Total : ${fmt(order.total_amount)} FCFA`, `Nom : ${order.customer_name}`, `Telephone : ${order.customer_phone}`);
  if (order.customer_location) lines.push(`Lieu : ${order.customer_location}`);
  if (order.payment_status) lines.push(`Statut paiement : ${order.payment_status}`);
  return waLink(business.whatsapp_number, lines.join("\n"));
}

export function buildCustomerWhatsAppLink(order) {
  return waLink(order.customer_phone, `Bonjour ${order.customer_name}, concernant votre commande #${order.id}.`);
}
