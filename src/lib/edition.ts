/** Die Shop-Edition ist dieselbe Software, gestartet mit SOLUTA_EDITION=shop: eigener Name, nur Dropshipping-Bereiche, Start auf /shop. */
export const isShopEdition = () => process.env.SOLUTA_EDITION === "shop";
export const brandName = () => (isShopEdition() ? "Soluta Shop" : "Soluta");
export const homePath = () => (isShopEdition() ? "/shop" : "/dashboard");

/** In der Shop-Edition ist die Registrierung nur für das erste Konto offen. Alle weiteren kommen per Einladung. */
export const registrationAlwaysOpen = () => !isShopEdition() || process.env.REGISTRATION_OPEN === "true";
