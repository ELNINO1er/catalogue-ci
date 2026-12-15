import { useEffect, useMemo, useState } from "react";
import {
  ArrowDownUp, ArrowLeft, ArrowRight, Clock, CreditCard, Heart, Home, Info, MapPin, MessageCircle, Navigation,
  Phone, Plus, QrCode, ReceiptText, Search, Share2, ShoppingBag, ShoppingCart, SlidersHorizontal, Store, Truck, Wallet,
} from "lucide-react";
import { alpha, themeOf, useBusinessFont } from "./Storefront";
import { fmt } from "../../utils/formatters";
import { mediaUrl } from "../../utils/media";
import { safeHref, waLink, waNumber } from "../../utils/whatsappMessage";
import { navigate } from "../../utils/navigation";

// Vitrine sur telephone : disposition "application" (accueil, liste d'articles, barre du bas).
const NEW_DAYS = 14;
const SORTS = [
  { value: "recent", label: "Plus recents" },
  { value: "price-asc", label: "Prix croissant" },
  { value: "price-desc", label: "Prix decroissant" },
];

function isNew(product) {
  return product.created_at && Date.now() - new Date(product.created_at).getTime() < NEW_DAYS * 86400000;
}

// Favoris gardes sur le telephone du client (pas de compte client).
function useFavorites(businessId) {
  const key = `catalogueci_fav_${businessId}`;
  const [ids, setIds] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  });

  function toggle(id) {
    setIds((current) => {
      const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // Stockage indisponible (navigation privee) : favoris gardes le temps de la visite.
      }
      return next;
    });
  }

  return [ids, toggle];
}

function ProductImage({ product, size = 28 }) {
  return product.image_url
    ? <img src={mediaUrl(product.image_url)} alt={product.name} loading="lazy" className="h-full w-full object-cover" />
    : <span className="grid h-full w-full place-items-center opacity-40"><ShoppingBag size={size} /></span>;
}

function Card({ product, theme, quantity, favorite, onFavorite, onDetails, onAdd, className = "" }) {
  const unavailable = product.is_available === false;
  return (
    <article className={`flex flex-col overflow-hidden rounded-2xl border shadow-[0_6px_18px_-12px_rgba(16,24,40,0.25)] ${className}`} style={{ backgroundColor: theme.card, borderColor: theme.border }}>
      <div className="relative aspect-square" style={{ backgroundColor: theme.soft }}>
        <button type="button" onClick={() => onDetails(product)} aria-label={`Voir ${product.name}`} className="block h-full w-full">
          <ProductImage product={product} />
        </button>
        {unavailable ? (
          <span className="pointer-events-none absolute inset-0 grid place-items-center bg-ink-900/55 text-xs font-bold uppercase tracking-wider text-white">Epuise</span>
        ) : isNew(product) ? (
          <span className="pointer-events-none absolute left-2 top-2 rounded-full px-2.5 py-1 text-[0.65rem] font-semibold text-white" style={{ backgroundColor: theme.primary }}>Nouveau</span>
        ) : null}
        <button type="button" onClick={() => onFavorite(product.id)} aria-pressed={favorite} aria-label={favorite ? `Retirer ${product.name} des favoris` : `Ajouter ${product.name} aux favoris`} className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full bg-white shadow-card">
          <Heart size={16} style={{ color: favorite ? theme.primary : "#374151" }} fill={favorite ? theme.primary : "none"} />
        </button>
        <button type="button" disabled={unavailable} onClick={() => onAdd(product)} aria-label={`Ajouter ${product.name}`} className="absolute bottom-2 right-2 grid h-10 w-10 place-items-center rounded-full border-2 border-white text-white shadow-card disabled:hidden" style={{ backgroundColor: theme.button }}>
          <Plus size={19} />
          {quantity ? <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-ink-900 px-1 text-[0.6rem] font-bold text-white">{quantity}</span> : null}
        </button>
      </div>
      <div className="p-3">
        <h3 className="truncate text-[0.8rem] font-medium" style={{ color: theme.text }}>{product.name}</h3>
        <p className="mt-1 whitespace-nowrap text-[0.95rem] font-bold" style={{ color: theme.text }}>{fmt(product.price)} <span className="text-[0.65rem] font-semibold">FCFA</span></p>
      </div>
    </article>
  );
}

function CartButton({ count, onClick, theme }) {
  return (
    <button type="button" onClick={onClick} aria-label={`Panier : ${count} article${count > 1 ? "s" : ""}`} className="relative grid h-11 w-11 shrink-0 place-items-center" style={{ color: theme.text }}>
      <ShoppingCart size={23} />
      {count ? <span className="absolute right-0 top-0 grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 text-[0.65rem] font-bold text-white" style={{ backgroundColor: theme.primary }}>{count}</span> : null}
    </button>
  );
}

export default function MobileStorefront({ business, cart, onOpenCart, onAdd, onDetails, onBack, onTrack, onQr, onShare, onWhatsApp }) {
  const theme = themeOf(business);
  useBusinessFont(business.font_family);

  const [view, setView] = useState("home"); // home | shop | favorites | info
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState("recent");
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [slide, setSlide] = useState(0);
  const [favorites, toggleFavorite] = useFavorites(business.id);

  useEffect(() => { window.scrollTo(0, 0); }, [view]);

  const all = business.products || [];
  const categories = useMemo(() => [...new Set(all.map((p) => p.category).filter(Boolean))], [all]);
  const listed = useMemo(() => {
    const q = query.trim().toLowerCase();
    const result = all.filter((p) => (
      (view !== "favorites" || favorites.includes(p.id))
      && (!category || p.category === category)
      && (!onlyAvailable || p.is_available !== false)
      && `${p.name} ${p.description || ""} ${p.category || ""}`.toLowerCase().includes(q)
    ));
    if (sort === "price-asc") result.sort((a, b) => Number(a.price) - Number(b.price));
    if (sort === "price-desc") result.sort((a, b) => Number(b.price) - Number(a.price));
    return result;
  }, [all, query, category, sort, onlyAvailable, view, favorites]);

  const ps = business.paymentSettings || {};
  const place = [business.commune, business.city].filter(Boolean).join(", ") || business.address;
  const tagline = business.category?.name || place;
  const phone = waNumber(business.phone_number);
  const mapsHref = safeHref(business.google_maps_url);
  const count = cart?.count || 0;
  const details = [
    place && { icon: MapPin, text: business.address && business.address !== place ? `${business.address} — ${place}` : place },
    business.opening_hours && { icon: Clock, text: business.opening_hours },
    business.delivery_policy && { icon: Truck, text: business.delivery_policy },
    business.terms_text && { icon: Info, text: business.terms_text },
    (ps.is_wave_enabled || ps.is_wave_checkout_enabled) && { icon: Wallet, text: "Paiement par Wave" },
    ps.is_cod_enabled && { icon: CreditCard, text: "Paiement a la livraison" },
  ].filter(Boolean);
  const showCartBar = view !== "home" && view !== "info" && count > 0;

  const cardProps = (product) => ({
    product,
    theme,
    quantity: cart?.quantities[product.id],
    favorite: favorites.includes(product.id),
    onFavorite: toggleFavorite,
    onDetails,
    onAdd,
  });

  function openShop(nextCategory = "") {
    setCategory(nextCategory);
    setView("shop");
  }

  // Bandeau : l'accueil de la boutique, puis les derniers articles en photo.
  const slides = [
    {
      key: "welcome",
      title: business.welcome_message || business.name,
      text: business.welcome_message ? business.name : business.description,
      image: business.banner_url || all.find((p) => p.image_url && p.is_available !== false)?.image_url,
      full: Boolean(business.banner_url),
      action: "Commander",
      onClick: () => openShop(),
    },
    ...all.filter((p) => p.image_url && p.is_available !== false).slice(0, 3).map((p) => ({
      key: p.id,
      title: p.name,
      text: `${fmt(p.price)} FCFA`,
      image: p.image_url,
      full: false,
      action: "Decouvrir",
      onClick: () => onDetails(p),
    })),
  ];

  const perks = [
    { show: ps.is_wave_enabled || ps.is_wave_checkout_enabled, icon: Wallet, title: "Paiement Wave", text: "Simple et rapide" },
    { show: ps.is_cod_enabled, icon: Truck, title: "A la livraison", text: "Payez a la reception" },
    { show: true, icon: ShoppingBag, title: "Sans compte", text: "Commande rapide" },
    { show: true, icon: MessageCircle, title: "WhatsApp", text: "Reponse directe" },
  ].filter((perk) => perk.show).slice(0, 3);

  const searchField = (placeholder) => (
    <label className="flex h-11 min-w-0 flex-1 items-center gap-2.5 rounded-2xl border px-3.5" style={{ backgroundColor: theme.card, borderColor: theme.border }}>
      <Search size={18} style={{ color: theme.muted }} aria-hidden="true" />
      <input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => { if (event.key === "Enter" && view === "home") openShop(); }}
        placeholder={placeholder}
        aria-label="Rechercher un article"
        enterKeyHint="search"
        className="w-full min-w-0 bg-transparent text-base outline-none placeholder:text-sm"
        style={{ color: theme.text }}
      />
    </label>
  );

  const chip = (label, active, onClick, key = label) => (
    <button
      key={key}
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className="shrink-0 rounded-full border px-4 py-2 text-[0.8rem] font-medium"
      style={active
        ? { backgroundColor: theme.primary, borderColor: theme.primary, color: "#fff" }
        : { backgroundColor: theme.card, borderColor: theme.border, color: theme.text }}
    >
      {label}
    </button>
  );

  const scroller = "-mx-4 flex gap-2.5 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";

  const empty = (title, text) => (
    <div className="mt-4 rounded-2xl border border-dashed p-10 text-center" style={{ borderColor: theme.border, backgroundColor: theme.card }}>
      <p className="font-semibold">{title}</p>
      <p className="mt-1 text-sm" style={{ color: theme.muted }}>{text}</p>
    </div>
  );

  const tabs = [
    { key: "home", label: "Accueil", icon: Home, onClick: () => setView("home") },
    { key: "shop", label: "Boutique", icon: ShoppingBag, onClick: () => openShop() },
    { key: "favorites", label: "Favoris", icon: Heart, onClick: () => { setCategory(""); setQuery(""); setView("favorites"); } },
    { key: "orders", label: "Commandes", icon: ReceiptText, onClick: onTrack },
    { key: "info", label: "Infos", icon: Info, onClick: () => setView("info") },
  ];

  return (
    <div
      className="min-h-screen px-4 pb-28"
      style={{ backgroundColor: theme.page, color: theme.text, fontFamily: business.font_family ? `"${business.font_family}", Inter, sans-serif` : undefined }}
    >
      {view === "home" ? (
        <>
          <header className="flex items-center justify-between gap-3 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              {business.logo_url
                ? <img src={mediaUrl(business.logo_url)} alt="" className="h-11 w-11 shrink-0 rounded-xl object-cover" />
                : <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-white" style={{ backgroundColor: theme.primary }}><Store size={22} /></span>}
              <div className="min-w-0">
                <h1 className="truncate text-lg font-bold leading-tight">{business.name}</h1>
                {tagline ? <p className="truncate text-[0.7rem]" style={{ color: theme.muted }}>{tagline}</p> : null}
              </div>
            </div>
            <div className="flex shrink-0 items-center">
              <a href={waLink(business.whatsapp_number)} target="_blank" rel="noreferrer" onClick={() => onWhatsApp?.(null)} aria-label="Ecrire a la boutique sur WhatsApp" className="grid h-11 w-11 place-items-center text-whatsapp">
                <MessageCircle size={23} />
              </a>
              <CartButton count={count} onClick={onOpenCart} theme={theme} />
            </div>
          </header>

          <div className="flex gap-2.5">
            {searchField("Rechercher un article...")}
            <button type="button" onClick={() => openShop()} aria-label="Filtrer les articles" className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border" style={{ backgroundColor: theme.card, borderColor: theme.border }}>
              <SlidersHorizontal size={18} />
            </button>
          </div>

          {categories.length ? (
            <div className={`mt-3 ${scroller}`}>
              {chip("Tout", true, () => openShop(), "all")}
              {categories.map((c) => chip(c, false, () => openShop(c)))}
            </div>
          ) : null}

          <div
            className="-mx-4 mt-4 flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            onScroll={(event) => setSlide(Math.round(event.currentTarget.scrollLeft / event.currentTarget.clientWidth))}
          >
            {slides.map((item) => (
              <div key={item.key} className="w-full shrink-0 snap-center px-4">
                <div className="relative flex h-44 overflow-hidden rounded-3xl text-white" style={{ background: `linear-gradient(120deg, ${theme.primary}, ${alpha(theme.primary, 0.72)})` }}>
                  {item.image ? (
                    <img src={mediaUrl(item.image)} alt="" className={`absolute inset-y-0 right-0 h-full object-cover ${item.full ? "w-full" : "w-1/2"}`} />
                  ) : null}
                  {item.image && item.full ? <span className="absolute inset-0" style={{ background: `linear-gradient(90deg, ${alpha(theme.primary, 0.92)} 30%, ${alpha(theme.primary, 0.25)})` }} /> : null}
                  <div className={`relative flex flex-col items-start justify-center p-5 ${item.full || !item.image ? "w-3/4" : "w-1/2"}`}>
                    <p className="line-clamp-2 text-xl font-bold leading-tight">{item.title}</p>
                    {item.text ? <p className="mt-1.5 line-clamp-2 text-xs text-white/85">{item.text}</p> : null}
                    <button type="button" onClick={item.onClick} className="mt-3 flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-bold text-ink-900">
                      {item.action} <ArrowRight size={14} />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
          {slides.length > 1 ? (
            <div className="mt-2 flex justify-center gap-1.5" aria-hidden="true">
              {slides.map((item, index) => <span key={item.key} className="h-1.5 rounded-full transition-all" style={{ width: index === slide ? 16 : 6, backgroundColor: index === slide ? theme.primary : alpha(theme.primary, 0.25) }} />)}
            </div>
          ) : null}

          <div className="mt-5 flex items-center justify-between">
            <h2 className="text-base font-bold">Nouveautes</h2>
            <button type="button" onClick={() => openShop()} className="py-1 text-xs font-medium" style={{ color: theme.muted }}>Voir tout</button>
          </div>
          {all.length ? (
            <div className={`mt-3 pb-1 ${scroller}`}>
              {all.slice(0, 8).map((product) => <Card key={product.id} {...cardProps(product)} className="w-[38vw] max-w-[180px] shrink-0" />)}
            </div>
          ) : empty("Le catalogue arrive bientot", "Ecrivez-nous sur WhatsApp pour commander.")}

          <ul className="mt-4 flex justify-between gap-2 rounded-2xl border p-3" style={{ backgroundColor: theme.card, borderColor: theme.border }}>
            {perks.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex min-w-0 flex-1 items-center gap-1.5">
                <Icon size={18} className="shrink-0" style={{ color: theme.primary }} />
                <div className="min-w-0">
                  <p className="text-[0.65rem] font-semibold leading-tight">{title}</p>
                  <p className="text-[0.6rem] leading-tight" style={{ color: theme.muted }}>{text}</p>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {view === "shop" || view === "favorites" ? (
        <>
          <header className="flex items-center gap-2 py-3">
            <button type="button" onClick={() => { setQuery(""); setCategory(""); setView("home"); }} aria-label="Retour a l'accueil" className="-ml-2 grid h-11 w-10 shrink-0 place-items-center">
              <ArrowLeft size={21} />
            </button>
            {searchField(category ? `Rechercher dans ${category}` : "Rechercher un article...")}
            <CartButton count={count} onClick={onOpenCart} theme={theme} />
          </header>

          <h1 className="text-xl font-bold">{view === "favorites" ? "Mes favoris" : category || "Tous les articles"}</h1>
          <p className="mt-0.5 text-xs" style={{ color: theme.muted }}>{listed.length} article{listed.length > 1 ? "s" : ""} chez {business.name}</p>

          <div className={`mt-3 ${scroller}`}>
            <label className="relative flex shrink-0 items-center gap-1.5 rounded-full border px-4 py-2 text-[0.8rem] font-medium" style={{ backgroundColor: theme.card, borderColor: theme.border }}>
              <ArrowDownUp size={14} aria-hidden="true" />
              {SORTS.find((option) => option.value === sort).label}
              <select value={sort} onChange={(event) => setSort(event.target.value)} aria-label="Trier les articles" className="absolute inset-0 opacity-0">
                {SORTS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
            {chip("Disponibles", onlyAvailable, () => setOnlyAvailable((value) => !value))}
            {view === "shop" && categories.length ? (
              <>
                {chip("Tout", !category, () => setCategory(""), "all")}
                {categories.map((c) => chip(c, category === c, () => setCategory(c)))}
              </>
            ) : null}
          </div>

          {listed.length ? (
            <div className="mt-4 grid grid-cols-2 gap-3">
              {listed.map((product) => <Card key={product.id} {...cardProps(product)} />)}
            </div>
          ) : view === "favorites" && !favorites.length
            ? empty("Aucun favori", "Touchez le coeur d'un article pour le retrouver ici.")
            : empty("Aucun article ne correspond", "Essayez un autre mot ou un autre filtre.")}
        </>
      ) : null}

      {view === "info" ? (
        <>
          <h1 className="py-4 text-xl font-bold">{business.name}</h1>
          {business.description ? <p className="text-sm leading-relaxed" style={{ color: theme.muted }}>{business.description}</p> : null}

          {details.length ? (
            <ul className="mt-4 space-y-3 rounded-2xl border p-4 text-sm" style={{ backgroundColor: theme.card, borderColor: theme.border }}>
              {details.map(({ icon: Icon, text }) => (
                <li key={text} className="flex gap-3"><Icon size={17} className="mt-0.5 shrink-0" style={{ color: theme.primary }} /><span className="min-w-0 break-words">{text}</span></li>
              ))}
            </ul>
          ) : null}

          <div className="mt-4 grid grid-cols-2 gap-2.5 text-sm font-semibold">
            <a href={waLink(business.whatsapp_number)} target="_blank" rel="noreferrer" onClick={() => onWhatsApp?.(null)} className="col-span-2 flex items-center justify-center gap-2 rounded-full bg-whatsapp py-3.5 text-white">
              <MessageCircle size={18} /> Ecrire sur WhatsApp
            </a>
            {[
              phone && { icon: Phone, label: "Appeler", href: `tel:+${phone}` },
              mapsHref && { icon: Navigation, label: "Itineraire", href: mapsHref },
              onShare && { icon: Share2, label: "Partager", onClick: onShare },
              onQr && { icon: QrCode, label: "QR Code", onClick: onQr },
            ].filter(Boolean).map(({ icon: Icon, label, href, onClick }) => {
              const Tag = href ? "a" : "button";
              return (
                <Tag key={label} {...(href ? { href, target: href.startsWith("tel:") ? undefined : "_blank", rel: "noreferrer" } : { type: "button", onClick })} className="flex items-center justify-center gap-2 rounded-full border py-3" style={{ backgroundColor: theme.card, borderColor: theme.border }}>
                  <Icon size={16} /> {label}
                </Tag>
              );
            })}
          </div>

          <p className="mt-6 text-center text-xs" style={{ color: theme.muted }}>Boutique propulsee par <strong className="text-brand-500">CatalogueCI</strong></p>
          <p className="mt-1.5 flex justify-center gap-3 text-xs underline" style={{ color: theme.muted }}>
            <button type="button" onClick={() => navigate("/cgu")}>Conditions</button>
            <button type="button" onClick={() => navigate("/confidentialite")}>Confidentialite</button>
            {onBack ? <button type="button" onClick={onBack}>Quitter la boutique</button> : null}
          </p>
        </>
      ) : null}

      <div className="fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {showCartBar ? (
          <div className="flex items-center gap-3 rounded-2xl border p-2.5 shadow-modal" style={{ backgroundColor: theme.card, borderColor: theme.border }}>
            <span className="h-12 w-12 shrink-0 overflow-hidden rounded-xl" style={{ backgroundColor: theme.soft }}>
              <ProductImage product={{ image_url: cart.image, name: "" }} size={20} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs" style={{ color: theme.muted }}>{count} article{count > 1 ? "s" : ""} au panier</p>
              <p className="text-base font-bold">{fmt(cart.total)} FCFA</p>
            </div>
            <button type="button" onClick={onOpenCart} className="flex shrink-0 items-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold text-white" style={{ backgroundColor: theme.button }}>
              Voir le panier <ArrowRight size={16} />
            </button>
          </div>
        ) : (
          <nav aria-label="Navigation de la boutique" className="grid grid-cols-5 rounded-2xl border py-2 shadow-modal" style={{ backgroundColor: theme.card, borderColor: theme.border }}>
            {tabs.map(({ key, label, icon: Icon, onClick }) => (
              <button key={key} type="button" onClick={onClick} aria-current={view === key ? "page" : undefined} className="flex flex-col items-center gap-1 py-1 text-[0.65rem] font-medium" style={{ color: view === key ? theme.primary : theme.muted }}>
                <Icon size={20} fill={view === key && key === "home" ? alpha(theme.primary, 0.2) : "none"} />
                {label}
              </button>
            ))}
          </nav>
        )}
      </div>
    </div>
  );
}
