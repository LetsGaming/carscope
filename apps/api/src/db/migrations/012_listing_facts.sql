-- What one advert itself states. Which car an advert belongs to is worked out
-- from these rows, never the other way round: a car is a group of adverts, and
-- a group can be formed again whenever a rule gets better.
CREATE TABLE listing_facts (
  listing_id         TEXT PRIMARY KEY REFERENCES listings (id) ON DELETE CASCADE,
  make               TEXT NOT NULL,
  model              TEXT NOT NULL,
  variant            TEXT,
  first_registration TEXT,
  mileage_km         INTEGER,
  power_w            INTEGER,
  gearbox            TEXT,
  seller_type        TEXT,
  seller_name        TEXT,
  market             TEXT NOT NULL,
  postal_code        TEXT,
  city               TEXT,
  -- The latest price this advert stated, in the base currency. 0 when it stated none.
  price_base         INTEGER NOT NULL DEFAULT 0,
  price_at           TEXT,
  -- 1 while the row still holds what the car knew when this table was introduced,
  -- which may be another advert's figures. The next sighting replaces it.
  inherited          INTEGER NOT NULL DEFAULT 0,
  updated_at         TEXT NOT NULL
) WITHOUT ROWID;

INSERT INTO listing_facts (
  listing_id, make, model, variant, first_registration, mileage_km, power_w, gearbox,
  seller_type, seller_name, market, postal_code, city, price_base, price_at, inherited, updated_at
)
SELECT
  l.id, v.make, v.model, v.variant, v.first_registration, v.mileage_km, v.power_w, v.gearbox,
  v.seller_type, v.seller_name, v.market, v.postal_code, v.city,
  COALESCE((SELECT ps.base_amount FROM price_snapshots ps
            WHERE ps.vehicle_id = v.id AND ps.source_id = l.source_id
            ORDER BY ps.observed_at DESC LIMIT 1), 0),
  (SELECT ps.observed_at FROM price_snapshots ps
   WHERE ps.vehicle_id = v.id AND ps.source_id = l.source_id
   ORDER BY ps.observed_at DESC LIMIT 1),
  1, l.last_seen_at
FROM listings l JOIN vehicles v ON v.id = l.vehicle_id;
