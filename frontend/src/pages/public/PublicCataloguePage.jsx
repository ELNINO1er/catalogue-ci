import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ShoppingBag } from "lucide-react";
import { PageLoading } from "../../components/ui/LoadingSpinner";
import CheckoutModal from "../../components/modals/CheckoutModal";
import Storefront, { ProductSheet } from "../../components/shop/Storefront";
import MobileStorefront from "../../components/shop/MobileStorefront";
import { useIsPhone } from "../../utils/useIsPhone";
import { getPublicCatalogue } from "../../services/businessService";
import { trackWhatsAppClick } from "../../utils/whatsappMessage";
import toast, { Toaster } from "react-hot-toast";

function readCart(slug) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(`catalogueci_cart_${slug}`) || "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

export default function PublicCataloguePage({ slug, onBack, setPublicPage, setQrBusiness }) {
  const [business, setBusiness] = useState(null);
  const [error, setError] = useState("");
  // Panier : une ligne par article (ou par choix de taille, couleur...).
  const [cart, setCart] = useState(() => readCart(slug));
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const nextKey = useRef(cart.reduce((max, line) => Math.max(max, line.key + 1), 0));
  const isPhone = useIsPhone();
  const [detailsProduct, setDetailsProduct] = useState(null);

  useEffect(() => {
    getPublicCatalogue(slug)
      .then((data) => {
        // Les articles gardes dans le panier reprennent les prix et le stock du moment.
        const current = new Map((data.products || []).map((product) => [product.id, product]));
        setCart((lines) => lines
          .filter((line) => current.get(line.product.id) && current.get(line.product.id).is_available !== false)
          .map((line) => ({ ...line, product: current.get(line.product.id) })));
        setBusiness(data);
      })
      .catch((err) => setError(err.response?.data?.message || "Catalogue introuvable."));
  }, [slug]);

  useEffect(() => {
    try {
      sessionStorage.setItem(`catalogueci_cart_${slug}`, JSON.stringify(cart));
    } catch {
      // Stockage indisponible : le panier reste en memoire.
    }
  }, [cart, slug]);

  if (error) {
    return (
      <main className="grid min-h-screen place-items-center bg-gradient-to-b from-[#FFF8F3] to-surface p-5 font-landing">
        <div className="w-full max-w-sm animate-fade-up rounded-[1.75rem] border border-surface-border bg-white p-8 text-center shadow-card">
          <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-brand-50 text-brand-500"><ShoppingBag size={30} /></span>
          <h2 className="mt-5 text-xl font-bold text-ink-900">Catalogue introuvable</h2>
          <p className="mt-2 text-sm text-ink-500">{error}</p>
          <button type="button" onClick={onBack} className="mx-auto mt-6 inline-flex items-center gap-2 rounded-full bg-ink-900 px-6 py-3 text-sm font-medium text-white transition hover:-translate-y-0.5">
            <ArrowLeft size={15} /> Retour
          </button>
        </div>
      </main>
    );
  }

  if (!business) return <PageLoading message="Chargement du catalogue..." />;

  function trackWhatsApp(product, message) {
    trackWhatsAppClick({ businessId: business.id, productId: product?.id, message });
  }

  const newLine = (product) => ({ key: nextKey.current++, product, quantity: 1, fieldValues: {} });

  function addToCart(product) {
    setCart((current) => {
      const index = current.findIndex((line) => line.product.id === product.id);
      if (index === -1) return [...current, newLine(product)];
      return current.map((line, i) => (i === index ? { ...line, quantity: Math.min(99, line.quantity + 1) } : line));
    });
    toast.success(`${product.name} ajoute a la commande`, { id: "cart", duration: 1500 });
  }

  const cartSummary = {
    image: cart[cart.length - 1]?.product.image_url,
    count: cart.reduce((sum, line) => sum + line.quantity, 0),
    total: cart.reduce((sum, line) => sum + Number(line.product.price) * line.quantity, 0),
    quantities: cart.reduce((map, line) => ({ ...map, [line.product.id]: (map[line.product.id] || 0) + line.quantity }), {}),
  };

  async function share() {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title: business.name, url });
      else {
        await navigator.clipboard?.writeText(url);
        toast.success("Lien de la boutique copie !");
      }
    } catch {
      // Partage annule par l'utilisateur : rien a faire
    }
  }

  return (
    <main>
      {isPhone ? (
        <MobileStorefront
          business={business}
          cart={cartSummary}
          onOpenCart={() => (cart.length ? setCheckoutOpen(true) : toast("Votre panier est vide", { id: "cart" }))}
          onAdd={addToCart}
          onDetails={setDetailsProduct}
          onBack={onBack}
          onTrack={() => setPublicPage?.("track-order")}
          onQr={setQrBusiness ? () => setQrBusiness(business) : undefined}
          onShare={share}
          onWhatsApp={trackWhatsApp}
        />
      ) : (
        <Storefront
          business={business}
          mode="live"
          onBack={onBack}
          onTrack={() => setPublicPage?.("track-order")}
          onQr={setQrBusiness ? () => setQrBusiness(business) : undefined}
          onShare={share}
          onDetails={setDetailsProduct}
          onOrder={addToCart}
          onWhatsApp={trackWhatsApp}
          cart={cartSummary}
          onOpenCart={() => setCheckoutOpen(true)}
        />
      )}

      {detailsProduct ? (
        <ProductSheet
          business={business}
          product={detailsProduct}
          onClose={() => setDetailsProduct(null)}
          onOrder={() => { addToCart(detailsProduct); setDetailsProduct(null); }}
          onWhatsApp={trackWhatsApp}
        />
      ) : null}
      {checkoutOpen ? (
        <CheckoutModal
          business={business}
          slug={slug}
          lines={cart}
          onChangeLines={setCart}
          onAddVariant={(product) => setCart((current) => [...current, newLine(product)])}
          onOrdered={() => setCart([])}
          onClose={() => setCheckoutOpen(false)}
        />
      ) : null}
      <Toaster position="top-center" />
    </main>
  );
}
