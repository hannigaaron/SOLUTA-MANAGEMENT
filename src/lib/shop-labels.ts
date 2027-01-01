export const FULFILL_LABEL: Record<string, string> = { new: "Neu", ordered: "Beim Lieferanten bestellt", shipped: "Unterwegs", delivered: "Zugestellt", problem: "Problem" };
export const FULFILL_ORDER = ["new", "ordered", "shipped", "delivered", "problem"] as const;
export const CREATIVE_STATUS: Record<string, string> = { idea: "Idee", produced: "Produziert", live: "Läuft", paused: "Pausiert", winner: "Gewinner", loser: "Verlierer" };
export const CREATIVE_KIND: Record<string, string> = { video: "Video", image: "Bild", text: "Text" };
