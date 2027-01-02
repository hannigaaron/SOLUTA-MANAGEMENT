export const eur = (cents: number) => ((cents || 0) / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR" });
