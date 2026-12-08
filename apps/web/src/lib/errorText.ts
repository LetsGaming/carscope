export class ApiError extends Error {
  /** 0 when no response arrived. */
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/** An error whose message is written for the person using the app. */
export class UserError extends Error {}

const FAILED = "Anfrage fehlgeschlagen.";
const SERVER_FAULT = "Der Server meldet einen Fehler.";

const BY_STATUS: Readonly<Record<number, string>> = {
  0: "Der Server ist nicht erreichbar.",
  400: "Die Eingaben sind ungültig.",
  403: "Dafür fehlt die Berechtigung.",
  404: "Der Eintrag ist nicht mehr vorhanden.",
  429: "Zu viele Anfragen. Bitte kurz warten.",
};

/** The server writes its messages for people in German, its other ones in English. */
const GERMAN = /[äöüÄÖÜß]/;

export function errorText(e: unknown): string {
  if (e instanceof UserError) return e.message;
  if (!(e instanceof ApiError)) return FAILED;
  if (GERMAN.test(e.message)) return e.message;
  return BY_STATUS[e.status] ?? (e.status >= 500 ? SERVER_FAULT : FAILED);
}
