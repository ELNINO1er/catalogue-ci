import { useEffect, useState } from "react";
import { CheckCircle2, Clock, Copy, CreditCard, MessageCircle, Minus, Plus, Search, Trash2, Truck } from "lucide-react";
import Button from "../ui/Button";
import { createPublicOrder, createWaveCheckoutSession, markPaymentSent } from "../../services/orderService";
import { fmt } from "../../utils/formatters";
import { buildOrderWhatsAppMessage, safeHref, trackWhatsAppClick } from "../../utils/whatsappMessage";
import { navigate } from "../../utils/navigation";
import Dropdown from "../ui/Dropdown";
import OrderLines from "../common/OrderLines";
import OrderPhotoButton from "../common/OrderPhotoButton";
import { mediaUrl } from "../../utils/media";

const statusLabels = {
  PENDING: "En attente",
  AWAITING_PAYMENT: "En attente de paiement",
  AWAITING_VERIFICATION: "Paiement envoye, en attente de verification",
  PAID: "Paye",
  CONFIRMED: "Confirmee",
  IN_PROGRESS: "En cours",
  READY: "Prete",
  DELIVERED: "Livree",
  CANCELLED: "Annulee",
  REFUNDED: "Remboursee",
};

const paymentStatusLabels = {
  PENDING: "En attente",
  PROCESSING: "Verification en cours",
  PAID: "Paye",
  FAILED: "Echoue",
  CANCELLED: "Annule",
  REFUNDED: "Rembourse",
};

function parseOptions(optionsJson) {
  if (!optionsJson) return [];
  try {
    return JSON.parse(optionsJson);
  } catch {
    return [];
  }
}

function FieldInput({ field, value, onChange }) {
  const baseClass = "w-full rounded-lg border border-ink-300 bg-white px-3 py-2 text-ink-800 outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-100";
  const options = parseOptions(field.options_json);

  if (field.field_type === "textarea" || field.field_type === "address") {
    return <textarea value={value} onChange={(event) => onChange(event.target.value)} rows={2} className={`${baseClass} resize-none`} />;
  }

  if (["select", "radio"].includes(field.field_type)) {
    return (
      <Dropdown
        value={value}
        onChange={onChange}
        ariaLabel={field.label}
        options={[{ value: "", label: "Choisir" }, ...options.map((option) => ({ value: option, label: option }))]}
      />
    );
  }

  if (field.field_type === "checkbox") {
    return (
      <div className="flex flex-wrap gap-2">
        {options.map((option) => {
          const current = value ? String(value).split(",").map((item) => item.trim()) : [];
          const checked = current.includes(option);
          return (
            <label key={option} className="flex items-center gap-2 rounded-lg border border-surface-border px-3 py-2 text-sm">
              <input
                type="checkbox"
                checked={checked}
                onChange={(event) => {
                  const next = event.target.checked
                    ? [...current, option]
                    : current.filter((item) => item !== option);
                  onChange(next.join(", "));
                }}
                className="h-4 w-4 accent-brand-500"
              />
              {option}
            </label>
          );
        })}
      </div>
    );
  }

  const typeMap = {
    number: "number",
    phone: "tel",
    email: "email",
    date: "date",
    time: "time",
    file: "text",
  };

  return (
    <input
      type={typeMap[field.field_type] || "text"}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={baseClass}
      placeholder={field.field_type === "file" ? "Lien du fichier ou reference" : ""}
    />
  );
}

// Panier : "lines" = [{ key, product, quantity, fieldValues }], tenu par la page boutique.
export default function CheckoutModal({ business, lines, onChangeLines, onAddVariant, slug, onClose, onOrdered }) {
  const [customer, setCustomer] = useState({ name: "", phone: "", location: "" });
  const settings = business.paymentSettings || {};
  const defaultPaymentMethod = settings.is_wave_checkout_enabled
    ? "wave_checkout"
    : settings.is_wave_enabled
      ? "wave"
      : settings.is_cod_enabled
        ? "cod"
        : "whatsapp";
  const [paymentMethod, setPaymentMethod] = useState(defaultPaymentMethod);
  const [createdOrder, setCreatedOrder] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [waveError, setWaveError] = useState("");
  const [waveLoading, setWaveLoading] = useState(false);

  // Total affiche ; le serveur le recalcule avec les prix enregistres.
  const total = lines.reduce((sum, line) => sum + Number(line.product.price) * line.quantity, 0);
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);

  useEffect(() => {
    function onKey(e) { if (e.key === "Escape") onClose(); }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function updateLine(key, changes) {
    onChangeLines(lines.map((line) => (line.key === key ? { ...line, ...changes } : line)));
  }

  function removeLine(key) {
    const next = lines.filter((line) => line.key !== key);
    onChangeLines(next);
    if (!next.length) onClose();
  }

  function validateForm() {
    if (customer.name.trim().length < 2) return "Indiquez votre nom.";
    if (!/^[0-9+()\s.-]{8,30}$/.test(customer.phone.trim())) return "Numero de telephone invalide.";
    for (const line of lines) {
      const missing = (line.product.customFields || []).find((field) => field.is_required && !String(line.fieldValues[field.id] || "").trim());
      if (missing) return lines.length > 1 ? `${line.product.name} : ${missing.label} est obligatoire.` : `${missing.label} est obligatoire.`;
    }
    return "";
  }

  // Redirection vers Wave. En cas d'echec, la commande existe deja : on affiche l'erreur
  // dans le bloc Wave Checkout avec un bouton pour reessayer.
  async function startWaveCheckout(orderId) {
    setWaveLoading(true);
    setWaveError("");
    try {
      const checkout = await createWaveCheckoutSession(orderId, { customer_phone: customer.phone.trim() });
      const url = safeHref(checkout.checkout?.wave_launch_url);
      if (!url) throw new Error("Lien de paiement Wave invalide.");
      window.location.href = url;
    } catch (err) {
      setWaveError(err.response?.data?.message || err.message || "Paiement Wave indisponible pour le moment.");
    } finally {
      setWaveLoading(false);
    }
  }

  async function submitOrder(event) {
    event.preventDefault();
    const validationError = validateForm();
    if (validationError) {
      setError(validationError);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const data = await createPublicOrder(slug, {
        items: lines.map((line) => ({ product_id: line.product.id, quantity: line.quantity, field_values: line.fieldValues })),
        customer_name: customer.name.trim(),
        customer_phone: customer.phone.trim(),
        customer_location: customer.location.trim() || null,
        payment_method: paymentMethod,
      });
      setCreatedOrder(data.order);
      onOrdered();
      if (paymentMethod === "wave_checkout") await startWaveCheckout(data.order.id);
    } catch (err) {
      setError(err.response?.data?.message || "Creation de la commande impossible.");
    } finally {
      setLoading(false);
    }
  }

  const [paymentSentLoading, setPaymentSentLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [proof, setProof] = useState({ reference: "", sender_name: "", note: "" });

  async function confirmPaymentSent() {
    setPaymentSentLoading(true);
    setError("");
    try {
      const data = await markPaymentSent(createdOrder.id, {
        customer_phone: customer.phone.trim(),
        reference: proof.reference,
        sender_name: proof.sender_name,
        note: proof.note,
      });
      setCreatedOrder(data.order);
    } catch (err) {
      setError(err.response?.data?.message || "Impossible de confirmer le paiement.");
    } finally {
      setPaymentSentLoading(false);
    }
  }

  function copyToClipboard(text) {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }).catch(() => {});
  }

  const whatsappLink = createdOrder ? buildOrderWhatsAppMessage({ business, order: createdOrder }) : "#";
  const paymentLabel = {
    wave_checkout: "Wave Checkout (automatique)",
    wave: "Wave manuel",
    cod: "Paiement a la livraison",
    whatsapp: "WhatsApp",
  }[createdOrder?.payment_method] || createdOrder?.payment_method || "Non definie";

  const isPaymentVerifying = createdOrder?.payment_status === "PROCESSING";
  const isPaymentDone = createdOrder?.payment_status === "PAID";

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink-950/60 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Votre commande" className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-lg bg-white shadow-xl" onClick={(event) => event.stopPropagation()}>
        <div className="border-b border-surface-border p-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-emerald-700">Commande</p>
              <h2 className="mt-1 text-xl font-bold text-ink-900">
                {createdOrder ? `Commande #${createdOrder.id}` : `${count} article${count > 1 ? "s" : ""}`}
              </h2>
              <p className="mt-1 font-bold text-emerald-700">{fmt(createdOrder ? createdOrder.total_amount : total)} FCFA</p>
            </div>
            <Button tone="ghost" onClick={onClose}>Fermer</Button>
          </div>
        </div>

        {!createdOrder ? (
          <form onSubmit={submitOrder} className="space-y-5 p-5" noValidate>
            <section>
              <h3 className="mb-3 font-bold text-ink-900">Articles</h3>
              <ul className="space-y-3">
                {lines.map((line) => {
                  const fields = line.product.customFields || [];
                  return (
                    <li key={line.key} className="rounded-lg border border-surface-border p-3">
                      <div className="flex items-start gap-3">
                        {line.product.image_url ? <img src={mediaUrl(line.product.image_url)} alt="" className="h-14 w-14 shrink-0 rounded-lg object-cover" /> : null}
                        <div className="min-w-0 flex-1">
                          <p className="break-words font-semibold text-ink-900">{line.product.name}</p>
                          <p className="text-sm text-ink-500">{fmt(line.product.price)} FCFA</p>
                        </div>
                        <button type="button" onClick={() => removeLine(line.key)} aria-label={`Retirer ${line.product.name}`} className="rounded-lg p-1.5 text-ink-400 hover:bg-rose-50 hover:text-rose-600">
                          <Trash2 size={17} />
                        </button>
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-1">
                          <button type="button" onClick={() => updateLine(line.key, { quantity: line.quantity - 1 })} disabled={line.quantity <= 1} aria-label={`Moins de ${line.product.name}`} className="grid h-9 w-9 place-items-center rounded-lg border border-ink-300 disabled:opacity-30">
                            <Minus size={16} />
                          </button>
                          <span className="w-9 text-center font-bold" aria-label="Quantite">{line.quantity}</span>
                          <button type="button" onClick={() => updateLine(line.key, { quantity: line.quantity + 1 })} disabled={line.quantity >= 99} aria-label={`Plus de ${line.product.name}`} className="grid h-9 w-9 place-items-center rounded-lg border border-ink-300 disabled:opacity-30">
                            <Plus size={16} />
                          </button>
                        </div>
                        <span className="font-bold text-ink-900">{fmt(Number(line.product.price) * line.quantity)} FCFA</span>
                      </div>
                      {fields.length ? (
                        <div className="mt-3 grid gap-3 border-t border-surface-border pt-3">
                          {fields.map((field) => (
                            <label key={field.id} className="grid gap-1 text-sm font-semibold text-ink-700">
                              <span>{field.label} {field.is_required ? <span className="text-rose-600">*</span> : null}</span>
                              <FieldInput field={field} value={line.fieldValues[field.id] || ""} onChange={(value) => updateLine(line.key, { fieldValues: { ...line.fieldValues, [field.id]: value } })} />
                            </label>
                          ))}
                          <button type="button" onClick={() => onAddVariant(line.product)} className="justify-self-start text-sm font-semibold text-brand-600 underline">
                            Ajouter le meme article avec un autre choix
                          </button>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
              <button type="button" onClick={onClose} className="mt-3 text-sm font-semibold text-brand-600 underline">Ajouter d'autres articles</button>
            </section>

            <section>
              <h3 className="mb-3 font-bold text-ink-900">Client</h3>
              <div className="grid gap-3">
                <input value={customer.name} onChange={(event) => setCustomer({ ...customer, name: event.target.value })} placeholder="Nom" aria-label="Nom" autoComplete="name" required className="rounded-lg border border-ink-300 px-3 py-2" />
                <input type="tel" value={customer.phone} onChange={(event) => setCustomer({ ...customer, phone: event.target.value })} placeholder="Telephone (ex. 0700000000)" aria-label="Telephone" autoComplete="tel" required className="rounded-lg border border-ink-300 px-3 py-2" />
                <input value={customer.location} onChange={(event) => setCustomer({ ...customer, location: event.target.value })} placeholder="Lieu (quartier, commune)" aria-label="Lieu" autoComplete="street-address" maxLength={200} className="rounded-lg border border-ink-300 px-3 py-2" />
              </div>
            </section>

            <section>
              <h3 className="mb-3 font-bold text-ink-900">Paiement</h3>
              <div className="grid gap-2">
                {settings.is_wave_checkout_enabled ? (
                  <label className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-3">
                    <span>
                      <span className="block font-semibold text-ink-900">Payer maintenant avec Wave</span>
                      <span className="text-xs text-ink-600">Paiement securise, confirmation automatique.</span>
                    </span>
                    <input type="radio" checked={paymentMethod === "wave_checkout"} onChange={() => setPaymentMethod("wave_checkout")} className="h-4 w-4 accent-brand-500" />
                  </label>
                ) : null}
                {settings.is_wave_enabled ? (
                  <label className="flex items-center justify-between rounded-lg border border-surface-border px-3 py-3">
                    <span className="font-semibold">Wave manuel</span>
                    <input type="radio" checked={paymentMethod === "wave"} onChange={() => setPaymentMethod("wave")} className="h-4 w-4 accent-brand-500" />
                  </label>
                ) : null}
                {settings.is_cod_enabled ? (
                  <label className="flex items-center justify-between rounded-lg border border-surface-border px-3 py-3">
                    <span className="font-semibold">Paiement a la livraison</span>
                    <input type="radio" checked={paymentMethod === "cod"} onChange={() => setPaymentMethod("cod")} className="h-4 w-4 accent-brand-500" />
                  </label>
                ) : null}
                {settings.is_whatsapp_enabled !== false ? (
                  <label className="flex items-center justify-between rounded-lg border border-surface-border px-3 py-3">
                    <span className="font-semibold">Contacter sur WhatsApp</span>
                    <input type="radio" checked={paymentMethod === "whatsapp"} onChange={() => setPaymentMethod("whatsapp")} className="h-4 w-4 accent-brand-500" />
                  </label>
                ) : null}
              </div>
            </section>

            {error ? <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p> : null}

            <p className="text-xs leading-relaxed text-ink-500">
              Vos coordonnees sont transmises a {business.name} pour traiter votre commande.{" "}
              <a href="/confidentialite" target="_blank" rel="noreferrer" className="font-semibold text-brand-600 underline">En savoir plus</a>
            </p>

            <div className="flex items-center justify-between border-t border-surface-border pt-4">
              <span className="font-bold text-ink-900">Total ({count} article{count > 1 ? "s" : ""})</span>
              <span className="text-xl font-bold text-emerald-700">{fmt(total)} FCFA</span>
            </div>

            <Button type="submit" className="w-full py-3" disabled={loading}>
              {loading ? "Envoi de la commande..." : "Creer la commande"}
            </Button>
          </form>
        ) : (
          <div className="space-y-4 p-5">
            <div className="rounded-lg bg-emerald-50 p-4">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 shrink-0 text-emerald-700" size={22} />
                <div>
                  <p className="font-bold text-emerald-900">Commande #{createdOrder.id} recue !</p>
                  <p className="text-sm text-emerald-800">Le commercant a ete notifie.</p>
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-surface-border p-4 text-sm">
              <OrderLines items={createdOrder.items} className="mb-3 border-b border-surface-border pb-3" />
              <div className="grid grid-cols-2 gap-y-2 text-ink-600">
                {createdOrder.customer_location ? (
                  <>
                    <span className="font-semibold text-ink-800">Lieu</span>
                    <span className="break-words">{createdOrder.customer_location}</span>
                  </>
                ) : null}
                <span className="font-semibold text-ink-800">Montant</span>
                <span className="font-bold text-emerald-700">{fmt(createdOrder.total_amount)} FCFA</span>
                <span className="font-semibold text-ink-800">Methode</span>
                <span>{paymentLabel}</span>
                <span className="font-semibold text-ink-800">Paiement</span>
                <span className={isPaymentDone ? "font-semibold text-emerald-700" : isPaymentVerifying ? "font-semibold text-amber-600" : "text-ink-600"}>
                  {paymentStatusLabels[createdOrder.payment_status] || createdOrder.payment_status}
                </span>
                <span className="font-semibold text-ink-800">Commande</span>
                <span>{statusLabels[createdOrder.status] || createdOrder.status}</span>
              </div>
            </div>

            {createdOrder.payment_method === "wave" && !isPaymentVerifying && !isPaymentDone ? (
              <div className="rounded-lg border-2 border-blue-200 bg-blue-50 p-4">
                <p className="flex items-center gap-2 text-lg font-bold text-blue-900">
                  <CreditCard size={20} /> Comment payer avec Wave
                </p>

                <ol className="mt-3 space-y-3 text-sm text-blue-900">
                  <li className="flex gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-200 text-xs font-bold">1</span>
                    <span>Ouvrez l'application <strong>Wave</strong> sur votre telephone</span>
                  </li>
                  <li className="flex gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-200 text-xs font-bold">2</span>
                    <div>
                      <span>Envoyez <strong>{fmt(createdOrder.total_amount)} FCFA</strong> au numero :</span>
                      <div className="mt-1 flex items-center gap-2">
                        <span className="rounded-lg bg-white px-3 py-2 font-mono text-lg font-bold text-blue-950">{settings.wave_phone_number || "Non renseigne"}</span>
                        {settings.wave_phone_number ? (
                          <button onClick={() => copyToClipboard(settings.wave_phone_number)} className="rounded-lg bg-white p-2 text-blue-600 transition hover:bg-blue-100" title="Copier le numero">
                            <Copy size={16} />
                          </button>
                        ) : null}
                        {copied ? <span className="text-xs font-semibold text-emerald-600">Copie !</span> : null}
                      </div>
                      {settings.wave_account_name ? <p className="mt-1 text-xs text-blue-700">Nom du compte : <strong>{settings.wave_account_name}</strong></p> : null}
                    </div>
                  </li>
                  <li className="flex gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-200 text-xs font-bold">3</span>
                    <span>Une fois le paiement envoye, revenez ici et cliquez sur <strong>"J'ai envoye le paiement"</strong></span>
                  </li>
                </ol>

                {settings.payment_instructions ? (
                  <div className="mt-3 rounded-lg bg-white p-3 text-sm text-blue-800">
                    <p className="font-semibold">Instructions du commercant :</p>
                    <p className="mt-1">{settings.payment_instructions}</p>
                  </div>
                ) : null}

                <div className="mt-4 space-y-2">
                  <p className="text-sm font-semibold text-blue-900">Preuve de paiement (optionnel)</p>
                  <input
                    value={proof.reference}
                    onChange={(e) => setProof({ ...proof, reference: e.target.value })}
                    placeholder="Reference de transaction Wave"
                    className="w-full rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-400"
                  />
                  <input
                    value={proof.sender_name}
                    onChange={(e) => setProof({ ...proof, sender_name: e.target.value })}
                    placeholder="Nom du compte Wave (expediteur)"
                    className="w-full rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-400"
                  />
                  <textarea
                    value={proof.note}
                    onChange={(e) => setProof({ ...proof, note: e.target.value })}
                    placeholder="Commentaire (optionnel)"
                    rows={2}
                    className="w-full resize-none rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-400"
                  />
                </div>

                {error ? <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p> : null}

                <Button className="mt-4 w-full py-3" onClick={confirmPaymentSent} disabled={paymentSentLoading}>
                  {paymentSentLoading ? "Envoi en cours..." : "J'ai envoye le paiement"}
                </Button>
              </div>
            ) : null}

            {createdOrder.payment_method === "wave" && isPaymentVerifying ? (
              <div className="rounded-lg border-2 border-amber-200 bg-amber-50 p-4">
                <div className="flex items-start gap-3">
                  <Clock className="mt-0.5 shrink-0 text-amber-600" size={22} />
                  <div>
                    <p className="font-bold text-amber-900">Paiement envoye !</p>
                    <p className="mt-1 text-sm text-amber-800">Le commercant va verifier votre paiement Wave et confirmer votre commande. Vous recevrez une notification.</p>
                    <p className="mt-2 text-sm text-amber-700">Conservez votre numero de commande : <strong>#{createdOrder.id}</strong></p>
                  </div>
                </div>
              </div>
            ) : null}

            {createdOrder.payment_method === "wave" && isPaymentDone ? (
              <div className="rounded-lg border-2 border-emerald-200 bg-emerald-50 p-4">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 shrink-0 text-emerald-600" size={22} />
                  <div>
                    <p className="font-bold text-emerald-900">Paiement confirme !</p>
                    <p className="mt-1 text-sm text-emerald-800">Votre paiement a ete valide par le commercant.</p>
                  </div>
                </div>
              </div>
            ) : null}

            {createdOrder.payment_method === "wave_checkout" ? (
              <div className="rounded-lg border-2 border-emerald-200 bg-emerald-50 p-4">
                <p className="flex items-center gap-2 font-bold text-emerald-950"><CreditCard size={18} /> Paiement Wave Checkout</p>
                <p className="mt-1 text-sm text-emerald-800">
                  {waveLoading ? "Redirection vers Wave..." : "Finalisez le paiement securise sur Wave."}
                </p>
                {waveError ? <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{waveError}</p> : null}
                {!isPaymentDone ? (
                  <Button className="mt-3 w-full py-3" disabled={waveLoading} onClick={() => startWaveCheckout(createdOrder.id)}>
                    {waveLoading ? "Patientez..." : "Payer avec Wave maintenant"}
                  </Button>
                ) : null}
              </div>
            ) : null}

            {createdOrder.payment_method === "cod" ? (
              <div className="rounded-lg border-2 border-surface-border bg-surface p-4">
                <p className="flex items-center gap-2 font-bold text-ink-900"><Truck size={18} /> Paiement a la livraison</p>
                <p className="mt-1 text-sm text-ink-600">Vous payerez <strong>{fmt(createdOrder.total_amount)} FCFA</strong> au livreur quand vous recevrez votre commande.</p>
                <p className="mt-2 text-sm text-ink-500">Le commercant va confirmer votre commande et organiser la livraison.</p>
              </div>
            ) : null}

            <div className="space-y-2 pt-2">
              {settings.is_whatsapp_enabled !== false ? <OrderPhotoButton business={business} order={createdOrder} /> : null}
              {settings.is_whatsapp_enabled !== false ? (
                <a href={whatsappLink} target="_blank" rel="noreferrer" onClick={() => trackWhatsAppClick({ businessId: business.id, productId: createdOrder.items?.[0]?.product_id })}>
                  <Button className="w-full">
                    <MessageCircle size={18} />
                    Contacter le commercant sur WhatsApp
                  </Button>
                </a>
              ) : null}
              <Button tone="secondary" className="w-full" onClick={() => navigate(`/suivi-commande?order=${createdOrder.id}`)}>
                <Search size={16} />
                Suivre ma commande
              </Button>
              <Button tone="ghost" className="w-full" onClick={onClose}>Retour a la boutique</Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
