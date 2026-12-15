import { fmt } from "../../utils/formatters";

// Detail d'une commande : une ligne par article, avec quantite, montant et champs saisis.
export default function OrderLines({ items = [], className = "" }) {
  return (
    <ul className={`divide-y divide-surface-border ${className}`}>
      {items.map((item, index) => (
        <li key={item.id ?? index} className="py-2 first:pt-0 last:pb-0">
          <div className="flex items-start justify-between gap-3">
            <span className="min-w-0 break-words font-medium text-ink-800">
              {item.quantity} × {item.name}
            </span>
            <span className="shrink-0 text-ink-600">{fmt(item.line_total)} FCFA</span>
          </div>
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
        </li>
      ))}
    </ul>
  );
}
