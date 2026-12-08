import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError, errorText, UserError } from "../../apps/web/src/lib/errorText.ts";

test("a failed connection and each status read as German", () => {
  assert.equal(errorText(new ApiError(0, "Failed to fetch")), "Der Server ist nicht erreichbar.");
  assert.equal(errorText(new ApiError(400, "inverted range: priceEur")), "Die Eingaben sind ungültig.");
  assert.equal(errorText(new ApiError(403, "the key does not carry this scope")), "Dafür fehlt die Berechtigung.");
  assert.equal(errorText(new ApiError(404, "search not found")), "Der Eintrag ist nicht mehr vorhanden.");
  assert.equal(errorText(new ApiError(429, "too many requests")), "Zu viele Anfragen. Bitte kurz warten.");
  assert.equal(errorText(new ApiError(500, "request failed")), "Der Server meldet einen Fehler.");
  assert.equal(errorText(new ApiError(502, "Bad Gateway")), "Der Server meldet einen Fehler.");
  assert.equal(errorText(new ApiError(418, "teapot")), "Anfrage fehlgeschlagen.");
});

test("a German message stays, any other error text does not reach the page", () => {
  const words = "Der Suchtext darf höchstens 8 Wörter haben.";
  assert.equal(errorText(new ApiError(400, words)), words);
  assert.equal(errorText(new UserError("Die Suche ist zu lang zum Senden.")), "Die Suche ist zu lang zum Senden.");
  assert.equal(errorText(new TypeError("x is undefined")), "Anfrage fehlgeschlagen.");
  assert.equal(errorText("boom"), "Anfrage fehlgeschlagen.");
});
