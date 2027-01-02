import { ACTION_LIST } from "./actions";

/** Serialisierbare Beschreibung der Schritte für die Oberfläche (ohne Funktionen). */
export const ACTION_META = ACTION_LIST.map(({ type, label, description, fields }) => ({ type, label, description, fields }));

export const RUN_TONE: Record<string, "ok" | "neutral" | "warn" | "danger"> = { succeeded: "ok", failed: "danger", waiting: "warn", running: "neutral", queued: "neutral", cancelled: "neutral" };
export const RUN_LABEL: Record<string, string> = { succeeded: "Erfolgreich", failed: "Fehlgeschlagen", waiting: "Wartet", running: "Läuft", queued: "In Warteschlange", cancelled: "Abgebrochen" };
