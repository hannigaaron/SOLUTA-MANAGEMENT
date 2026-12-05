/** Fehler mit nutzerverständlicher Nachricht. */
export class UserError extends Error {
  constructor(message: string, public hint?: string) {
    super(message);
    this.name = "UserError";
  }
}
