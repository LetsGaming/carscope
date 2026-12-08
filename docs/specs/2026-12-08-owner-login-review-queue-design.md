# Owner login and review queue

## Intent

The instance is reachable from the internet. Visitors may look. Only the owner may
change data or make carscope contact a portal. A visitor may propose a new saved
search, which the owner accepts or rejects.

## Not goals

No user accounts, roles, registration, password reset or email. No analytics on
visitors. No new npm dependency.

## Approaches

| Approach | Trade-off | Result |
|---|---|---|
| Owner password with a server-side session | Some new code | **Chosen** |
| Admin API key pasted into the browser | Permanent secret in browser storage, no real logout | Rejected |
| Login at the reverse proxy | The proxy must know every owner-only route | Rejected |

## Who may do what

| Action | Visitor | Owner |
|---|---|---|
| List saved searches, cars, car detail, price history, market, photos | yes | yes |
| Filter the stored cars | yes | yes |
| Submit a search for review | yes | not needed |
| Collect from portals (button and routes) | no | yes |
| Create, edit, delete saved searches | no | yes |
| Hide, restore, release cars; see held cars | no | yes |
| Portal state and time of the last run | yes | yes |
| Source error texts and switches, job progress, webhooks, review queue | no | yes |

`/api/public/v1/*` does not change. API keys keep working for scripts: a `write`
key counts as the owner, and webhooks still need `admin`.

## Login

- `OWNER_PASSWORD` in `.env`. Shorter than 12 characters stops the server at start.
  Unset means nobody can log in, and the server says so in the log.
- Passwords are compared with `scrypt` and `timingSafeEqual`.
- A login creates a random token in a cookie: `HttpOnly`, `SameSite=Strict`,
  `Secure` when `HTTPS=true`, valid 30 days.
- A new `sessions` table stores only an HMAC of the token, keyed by the password.
  Logout deletes the row. A changed password ends every session.
- A write with a cookie also needs the header `x-carscope-request`. Another site
  cannot send it, which blocks cross-site requests.
- 5 login tries per 15 minutes per address. Behind a proxy this needs
  `TRUST_PROXY`, or all visitors share one count and can lock the owner out.

**Breaking change:** writes are always protected. `API_KEYS_REQUIRED` goes away.
Local development and tests need a password or a key.

## Review queue

- A new `search_submissions` table (name, criteria, time). It is separate from
  `searches`, so nothing in it can reach the scheduler or the public list.
- The sender's address is not stored.
- `POST /api/submissions` is open: same validation as a saved search, 3 per hour
  per address, 20 waiting at most, then refused.
- Owner only: list, accept (creates the saved search, removes the entry), reject
  (removes it). The schedule collects an accepted search.

## Also in this plan

- Cap the search text at 8 words and rate limit anonymous reads. Viewing stays
  open, so a login alone does not stop the server stall.
- Remove postal code and radius from saved searches shown to visitors. Stored
  cars are not filtered by them, so the view stays the same.

## Web

German text. A login form and logout. Visitors see no owner controls; "Suchen"
filters stored cars, and "Zur Prüfung senden" takes the place of saving. The owner
sees the queue with a count. The API key field goes away.

## Order

After redesign step 5 and its merge, before redesign steps 6 to 8. The new
controls follow [../design.md](../design.md).

## Left to the builder

File layout, component split, exact wording and the read rate limit value.
