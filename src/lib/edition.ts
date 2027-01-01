/** Die Shop-Edition ist dieselbe Software, gestartet mit SOLUTA_EDITION=shop: eigener Name, nur Dropshipping-Bereiche, Start auf /shop. */
export const isShopEdition = () => process.env.SOLUTA_EDITION === "shop";
export const brandName = () => (isShopEdition() ? "Soluta Shop" : "Soluta");
export const homePath = () => (isShopEdition() ? "/shop" : "/dashboard");
