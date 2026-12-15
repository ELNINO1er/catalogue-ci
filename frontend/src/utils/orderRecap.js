// "Bon de commande" en une seule image : toutes les photos commandees, avec quantites et montants.
// Un lien WhatsApp ne montre qu'un apercu ; cette image s'envoie comme une vraie photo.
import { fmt } from "./formatters";
import { mediaUrl } from "./media";

const WIDTH = 1080;
const MARGIN = 40;
const GAP = 24;
const FONT = "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Arial, sans-serif";

function loadImage(path) {
  const src = mediaUrl(path);
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

// Coupe le texte avec "..." pour qu'il tienne dans la largeur.
function fit(context, text, width) {
  let value = String(text || "");
  if (context.measureText(value).width <= width) return value;
  while (value && context.measureText(`${value}...`).width > width) value = value.slice(0, -1);
  return `${value}...`;
}

function write(context, text, x, y, { size = 30, weight = 400, color = "#111827", width = WIDTH - 2 * MARGIN } = {}) {
  context.font = `${weight} ${size}px ${FONT}`;
  context.fillStyle = color;
  context.fillText(fit(context, text, width), x, y);
}

export async function createOrderRecap({ business, order }) {
  const items = order.items || [];
  const images = await Promise.all(items.map((item) => loadImage(item.image_url)));

  // Grandes photos pour peu d'articles, plus petites quand la commande est longue.
  const columns = items.length === 1 ? 1 : items.length <= 6 ? 2 : items.length <= 18 ? 3 : 4;
  const cell = (WIDTH - 2 * MARGIN - GAP * (columns - 1)) / columns;
  const scale = columns <= 2 ? 1 : columns === 3 ? 0.8 : 0.65;
  const fieldRows = Math.max(0, ...items.map((item) => item.fieldValues?.length || 0));
  const cellHeight = cell + (100 + fieldRows * 34) * scale + 20;

  const info = [
    `Client : ${order.customer_name}`,
    `Telephone : ${order.customer_phone}`,
    order.customer_location ? `Lieu : ${order.customer_location}` : null,
  ].filter(Boolean);
  const headerHeight = 150 + info.length * 44;
  const rows = Math.ceil(items.length / columns);

  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = Math.round(headerHeight + rows * (cellHeight + GAP) + 110);
  const context = canvas.getContext("2d");
  context.fillStyle = "#FFFFFF";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.textBaseline = "top";

  write(context, business.name, MARGIN, 36, { size: 44, weight: 700 });
  write(context, `Commande #${order.id}`, MARGIN, 94, { size: 32, color: "#4B5563" });
  info.forEach((line, index) => write(context, line, MARGIN, 140 + index * 44, { size: 32 }));

  items.forEach((item, index) => {
    const x = MARGIN + (index % columns) * (cell + GAP);
    const y = headerHeight + Math.floor(index / columns) * (cellHeight + GAP);
    context.fillStyle = "#F3F4F6";
    context.fillRect(x, y, cell, cell);

    const image = images[index];
    if (image) {
      // Photo entiere (sans recadrage) : on doit reconnaitre l'article.
      const ratio = Math.min(cell / image.naturalWidth, cell / image.naturalHeight);
      const width = image.naturalWidth * ratio;
      const height = image.naturalHeight * ratio;
      context.drawImage(image, x + (cell - width) / 2, y + (cell - height) / 2, width, height);
    } else {
      write(context, "Pas de photo", x + 20, y + cell / 2 - 14, { size: 26, color: "#9CA3AF", width: cell - 40 });
    }

    // Numero de l'article, pour en parler facilement au telephone.
    context.fillStyle = "#111827";
    context.fillRect(x, y, 64 * scale, 56 * scale);
    write(context, String(index + 1), x + 18 * scale, y + 12 * scale, { size: 32 * scale, weight: 700, color: "#FFFFFF" });

    let line = y + cell + 14;
    write(context, `${item.quantity} x ${item.name}`, x, line, { size: 34 * scale, weight: 700, width: cell });
    line += 44 * scale;
    write(context, `${fmt(item.line_total)} FCFA`, x, line, { size: 30 * scale, color: "#047857", width: cell });
    line += 40 * scale;
    for (const value of item.fieldValues || []) {
      write(context, `${value.field?.label || "Champ"} : ${value.value}`, x, line, { size: 26 * scale, color: "#4B5563", width: cell });
      line += 34 * scale;
    }
  });

  const count = items.reduce((sum, item) => sum + item.quantity, 0);
  context.fillStyle = "#111827";
  context.fillRect(0, canvas.height - 100, WIDTH, 100);
  write(context, `Total (${count} article${count > 1 ? "s" : ""}) : ${fmt(order.total_amount)} FCFA`, MARGIN, canvas.height - 72, { size: 40, weight: 700, color: "#FFFFFF" });

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
  if (!blob) throw new Error("Image de commande impossible a creer.");
  return new File([blob], `commande-${order.id}.jpg`, { type: "image/jpeg" });
}
