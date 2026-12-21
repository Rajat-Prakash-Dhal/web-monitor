-- One global counter only, no visitor identifiers or submitted URLs are stored.
CREATE TABLE IF NOT EXISTS quick_check_budget (
 id INTEGER PRIMARY KEY CHECK(id=1),
 day INTEGER NOT NULL,
 used INTEGER NOT NULL,
 last_at INTEGER NOT NULL
);
