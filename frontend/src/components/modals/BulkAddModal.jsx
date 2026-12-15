import { useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, ImagePlus, Loader2, X } from "lucide-react";
import Button from "../ui/Button";
import Input from "../ui/Input";
import FormModal from "./FormModal";
import { createProduct, uploadProductImage } from "../../services/productService";
import { compressImage } from "../../utils/compressImage";
import { fmt } from "../../utils/formatters";

const DEFAULT_NAME = "Article";

// Premier numero libre pour "Pagne 1", "Pagne 2"... quand des articles portent deja ce nom.
function nextNumber(products, baseName) {
  const prefix = `${baseName.toLowerCase()} `;
  return products.reduce((next, product) => {
    const name = String(product.name || "").toLowerCase();
    const rest = name.slice(prefix.length);
    if (!name.startsWith(prefix) || !/^\d+$/.test(rest)) return next;
    return Math.max(next, Number(rest) + 1);
  }, 1);
}

// Ajout par lot : plusieurs photos, un seul prix. Chaque photo devient un article.
export default function BulkAddModal({ businessId, products, categories, initial = {}, onClose, onCreated }) {
  const [price, setPrice] = useState(initial.price || "");
  const [baseName, setBaseName] = useState(initial.name || "");
  const [category, setCategory] = useState(initial.category || "");
  const [items, setItems] = useState([]); // { id, file, preview, status, imageUrl, error }
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [published, setPublished] = useState(0);
  const nextId = useRef(0);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  // Photos deja choisies dans le formulaire simple ; les apercus sont liberes a la fermeture.
  useEffect(() => {
    if (initial.files) addFiles(initial.files);
    return () => itemsRef.current.forEach((item) => URL.revokeObjectURL(item.preview));
  }, []);

  const remaining = items.filter((item) => item.status !== "done");
  const failed = items.filter((item) => item.status === "error");
  const done = items.length - remaining.length;

  function addFiles(fileList) {
    const added = [...fileList]
      .filter((file) => file.type.startsWith("image/"))
      .map((file) => ({ id: nextId.current++, file, preview: URL.createObjectURL(file), status: "waiting" }));
    setItems((current) => (fileList === initial.files ? added : [...current, ...added]));
    setPublished(0);
    setError("");
  }

  function removeItem(target) {
    URL.revokeObjectURL(target.preview);
    setItems((current) => current.filter((item) => item.id !== target.id));
  }

  function patchItem(id, changes) {
    setItems((current) => current.map((item) => (item.id === id ? { ...item, ...changes } : item)));
  }

  async function publish(event) {
    event.preventDefault();
    if (sending || price === "" || !remaining.length || !businessId) return;
    setSending(true);
    setError("");

    const name = baseName.trim() || DEFAULT_NAME;
    let number = nextNumber(products, name);
    let success = 0;

    // Un article a la fois : l'ordre des photos est conserve et la limite du plan est respectee.
    for (const item of remaining) {
      patchItem(item.id, { status: "sending", error: "" });
      let { imageUrl } = item;
      try {
        // Si la photo est deja en ligne (echec apres l'envoi), on ne la renvoie pas.
        if (!imageUrl) imageUrl = await uploadProductImage(businessId, await compressImage(item.file));
        await createProduct(businessId, {
          name: `${name} ${number}`,
          price: Number(price),
          category: category.trim() || null,
          image_url: imageUrl,
          is_available: true,
        });
        number += 1;
        success += 1;
        patchItem(item.id, { status: "done", imageUrl });
      } catch (err) {
        const message = err.response?.data?.message || "Envoi impossible. Verifiez la connexion.";
        patchItem(item.id, { status: "error", imageUrl, error: message });
        setError(message);
        // Limite du plan : inutile d'essayer les suivantes.
        if (err.response?.data?.code === "PRODUCT_LIMIT_REACHED") break;
      }
    }

    setSending(false);
    if (success) await onCreated().catch(() => {});

    if (success === remaining.length) {
      // Lot termine : on vide les photos et le prix pour enchainer sur le lot suivant.
      itemsRef.current.forEach((item) => URL.revokeObjectURL(item.preview));
      setItems([]);
      setPrice("");
      // Tout le lot, y compris les photos parties avant un nouvel essai.
      setPublished(itemsRef.current.length);
    }
  }

  function close() {
    if (!sending) onClose();
  }

  return (
    <FormModal title="Ajouter plusieurs articles" description="Choisissez les photos des articles qui ont le meme prix." onClose={close}>
      <form onSubmit={publish} className="grid gap-5">
        {published ? (
          <p role="status" className="flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700">
            <CheckCircle2 size={18} /> {published} article{published > 1 ? "s publies" : " publie"}. Vous pouvez ajouter un autre lot.
          </p>
        ) : null}

        <div className="grid gap-4 md:grid-cols-3">
          <Input label="Prix du lot (FCFA)" type="number" inputMode="numeric" min="0" required disabled={sending} value={price} onChange={(event) => setPrice(event.target.value)} />
          <Input label="Nom de base" placeholder={DEFAULT_NAME} maxLength={140} disabled={sending} value={baseName} onChange={(event) => setBaseName(event.target.value)} />
          <Input label="Categorie" placeholder="Pagnes, Robes..." list="bulk-categories" disabled={sending} value={category} onChange={(event) => setCategory(event.target.value)} />
          <datalist id="bulk-categories">
            {categories.map((value) => <option key={value} value={value} />)}
          </datalist>
        </div>

        <label className={`flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-surface-border bg-surface px-4 py-6 text-center transition hover:border-brand-300 hover:bg-brand-50/50 ${sending ? "pointer-events-none opacity-50" : ""}`}>
          <ImagePlus size={28} className="text-brand-500" aria-hidden="true" />
          <span className="text-sm font-semibold text-ink-700">{items.length ? "Ajouter d'autres photos" : "Choisir les photos"}</span>
          <span className="text-xs text-gray-400">Vous pouvez en selectionner plusieurs a la fois</span>
          <input
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp,image/gif"
            disabled={sending}
            className="sr-only"
            onChange={(event) => {
              addFiles(event.target.files || []);
              event.target.value = "";
            }}
          />
        </label>

        {items.length ? (
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {items.map((item, index) => (
              <li key={item.id} title={item.error || item.file.name} className={`relative overflow-hidden rounded-xl border-2 ${item.status === "error" ? "border-rose-500" : "border-transparent"}`}>
                <img src={item.preview} alt={`Photo ${index + 1}`} className="aspect-square w-full object-cover" />
                {item.status === "sending" || item.status === "done" || item.status === "error" ? (
                  <span className="absolute inset-0 grid place-items-center bg-black/40 text-white">
                    {item.status === "sending" ? <Loader2 size={24} className="animate-spin" /> : null}
                    {item.status === "done" ? <CheckCircle2 size={24} /> : null}
                    {item.status === "error" ? <AlertCircle size={24} /> : null}
                  </span>
                ) : null}
                {!sending && item.status !== "done" ? (
                  <button type="button" onClick={() => removeItem(item)} aria-label={`Retirer la photo ${index + 1}`} className="absolute right-1 top-1 rounded-full bg-white/95 p-1 text-ink-700 shadow">
                    <X size={14} />
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}

        {error && !sending ? (
          <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {failed.length} photo{failed.length > 1 ? "s non envoyees" : " non envoyee"} : {error}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-surface-border pt-4">
          <p className="text-sm text-ink-500" aria-live="polite">
            {sending
              ? `${done} sur ${items.length} envoyees, gardez cette fenetre ouverte`
              : remaining.length && price !== ""
                ? `${remaining.length} article${remaining.length > 1 ? "s" : ""} a ${fmt(Number(price))} FCFA`
                : ""}
          </p>
          <div className="ml-auto flex gap-2">
            <Button tone="secondary" onClick={close} disabled={sending}>{published || done ? "Terminer" : "Annuler"}</Button>
            <Button type="submit" disabled={sending || !remaining.length}>
              {sending ? "Envoi..." : failed.length ? `Reessayer (${remaining.length})` : `Publier${remaining.length ? ` ${remaining.length} article${remaining.length > 1 ? "s" : ""}` : ""}`}
            </Button>
          </div>
        </div>
      </form>
    </FormModal>
  );
}
