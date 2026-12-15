import { ImageOff } from "lucide-react";
import { fmt } from "../../utils/formatters";
import { mediaUrl } from "../../utils/media";

// Detail d'une commande : une ligne par article, avec photo, quantite, montant et champs saisis.
export default function OrderLines({ items = [], className = "" }) {
  return (
    <ul className={`divide-y divide-surface-border ${className}`}>
      {items.map((item, index) => (
        <li key={item.id ?? index} className="flex items-start gap-3 py-2 first:pt-0 last:pb-0">
          {item.image_url ? (
            <a href={mediaUrl(item.image_url)} target="_blank" rel="noreferrer" aria-label={`Voir la photo de ${item.name}`} className="shrink-0">
              <img src={mediaUrl(item.image_url)} alt={item.name} loading="lazy" className="h-16 w-16 rounded-lg border border-surface-border bg-white object-cover" />
            </a>
          ) : (
            <span className="grid h-16 w-16 shrink-0 place-items-center rounded-lg border border-dashed border-surface-border bg-white text-ink-400" title="Pas de photo">
              <ImageOff size={18} aria-hidden="true" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="break-words font-medium text-ink-800">{item.quantity} × {item.name}</p>
            <p className="text-ink-600">{fmt(item.line_total)} FCFA</p>
            {item.fieldValues?.length ? (
              <dl className="mt-1 space-y-0.5 text-xs">
                {item.fieldValues.map((value) => (
                  <div key={value.id} className="flex justify-between gap-3">
                    <dt className="text-ink-500">{value.field?.label}</dt>
                    <dd className="min-w-0 truncate text-right font-medium text-ink-800">{value.value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}
