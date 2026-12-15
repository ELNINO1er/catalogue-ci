import { useEffect, useState } from "react";
import { Download, Images } from "lucide-react";
import Button from "../ui/Button";
import { createOrderRecap } from "../../utils/orderRecap";

// Envoie l'image de la commande par le menu de partage du telephone (WhatsApp) ;
// sur un appareil sans partage de fichiers, on la telecharge.
export default function OrderPhotoButton({ business, order }) {
  // L'image est preparee a l'avance : le partage doit partir des le toucher.
  const [file, setFile] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFile(null);
    setFailed(false);
    createOrderRecap({ business, order })
      .then((result) => active && setFile(result))
      .catch(() => active && setFailed(true));
    return () => { active = false; };
  }, [order.id]);

  if (failed) return null;
  const canShare = Boolean(file && navigator.canShare?.({ files: [file] }));

  async function send() {
    if (canShare) {
      try {
        await navigator.share({ files: [file], text: `Commande #${order.id} - ${order.customer_name}` });
      } catch {
        // Partage annule par le client : rien a faire.
      }
      return;
    }
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div>
      <Button className="w-full py-3" disabled={!file} onClick={send}>
        {file && !canShare ? <Download size={17} /> : <Images size={17} />}
        {!file ? "Preparation des photos..." : canShare ? "Envoyer les photos sur WhatsApp" : "Telecharger l'image de la commande"}
      </Button>
      {canShare ? (
        <p className="mt-1.5 text-center text-xs text-ink-500">Choisissez WhatsApp puis la boutique ({business.whatsapp_number}).</p>
      ) : null}
    </div>
  );
}
