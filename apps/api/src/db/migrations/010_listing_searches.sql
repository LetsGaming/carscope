CREATE TABLE listing_searches (
  listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  search_id TEXT NOT NULL,
  missed_at TEXT,
  PRIMARY KEY (listing_id, search_id)
);
CREATE INDEX idx_listing_searches_search ON listing_searches (search_id);
