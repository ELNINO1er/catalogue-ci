const MAX_SIDE = 1280;
const QUALITY = 0.82;

// Reduit une photo dans le navigateur avant l'envoi : les photos de telephone depassent
// souvent la limite serveur de 3 Mo et coutent cher en donnees mobiles.
// Retourne le fichier d'origine s'il n'y a rien a gagner (GIF, petite image, format illisible).
export async function compressImage(file) {
  if (!file || file.type === "image/gif") return file;

  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return file;
  }

  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);

  const context = canvas.getContext("2d");
  // Le JPEG n'a pas de transparence : fond blanc plutot que noir.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", QUALITY));
  if (!blob || blob.size >= file.size) return file;

  return new File([blob], `${file.name.replace(/\.[^.]+$/, "")}.jpg`, { type: "image/jpeg" });
}
