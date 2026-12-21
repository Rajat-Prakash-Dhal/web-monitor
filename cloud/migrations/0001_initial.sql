CREATE TABLE IF NOT EXISTS monitors (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, url TEXT NOT NULL UNIQUE, created INTEGER NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending', paused INTEGER NOT NULL DEFAULT 0, next_due INTEGER NOT NULL DEFAULT 0,
 last TEXT, failures INTEGER NOT NULL DEFAULT 0, successes INTEGER NOT NULL DEFAULT 0, failure_type TEXT
);
CREATE INDEX IF NOT EXISTS monitors_due ON monitors(paused,next_due);
CREATE TABLE IF NOT EXISTS checks (
 monitor_id TEXT NOT NULL, ts INTEGER NOT NULL, status TEXT NOT NULL, code INTEGER, ms INTEGER, detail TEXT NOT NULL,
 valid INTEGER NOT NULL, reachable INTEGER NOT NULL, PRIMARY KEY(monitor_id,ts)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS checks_time ON checks(ts);
CREATE TABLE IF NOT EXISTS hourly_stats (
 monitor_id TEXT NOT NULL, bucket INTEGER NOT NULL, total INTEGER NOT NULL, valid INTEGER NOT NULL, reachable INTEGER NOT NULL, missed INTEGER NOT NULL DEFAULT 0,
 latency_sum INTEGER NOT NULL, latency_n INTEGER NOT NULL, min_ms INTEGER, max_ms INTEGER, PRIMARY KEY(monitor_id,bucket)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS hourly_time ON hourly_stats(bucket);
CREATE TABLE IF NOT EXISTS daily_stats (
 monitor_id TEXT NOT NULL, bucket INTEGER NOT NULL, total INTEGER NOT NULL, valid INTEGER NOT NULL, reachable INTEGER NOT NULL, missed INTEGER NOT NULL DEFAULT 0,
 latency_sum INTEGER NOT NULL, latency_n INTEGER NOT NULL, min_ms INTEGER, max_ms INTEGER, PRIMARY KEY(monitor_id,bucket)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS daily_time ON daily_stats(bucket);
CREATE TABLE IF NOT EXISTS providers(id TEXT PRIMARY KEY,next_due INTEGER NOT NULL DEFAULT 0,payload TEXT,updated INTEGER);
CREATE INDEX IF NOT EXISTS providers_due ON providers(next_due);
INSERT OR IGNORE INTO providers(id) VALUES ('github'),('cloudflare'),('openai'),('discord'),('vercel'),('supabase');
CREATE TABLE IF NOT EXISTS incidents (
 id TEXT PRIMARY KEY, monitor_id TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, started INTEGER NOT NULL,
 resolved INTEGER, status TEXT NOT NULL, summary TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS incident_start ON incidents(started,id);
CREATE INDEX IF NOT EXISTS incident_open ON incidents(resolved) WHERE resolved IS NULL;
CREATE INDEX IF NOT EXISTS incident_resolved ON incidents(resolved) WHERE resolved IS NOT NULL;
CREATE INDEX IF NOT EXISTS incident_monitor ON incidents(monitor_id,resolved);
CREATE UNIQUE INDEX IF NOT EXISTS incident_one_endpoint ON incidents(monitor_id) WHERE resolved IS NULL AND kind='http';
CREATE TABLE IF NOT EXISTS logs(id INTEGER PRIMARY KEY,ts INTEGER NOT NULL,level TEXT NOT NULL,source TEXT NOT NULL,message TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS logs_time ON logs(ts);
CREATE TABLE IF NOT EXISTS snapshots(id INTEGER PRIMARY KEY,payload TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS engine(id INTEGER PRIMARY KEY, last_started INTEGER, last_completed INTEGER, last_slot INTEGER DEFAULT -1, budget_day INTEGER DEFAULT 0,budget_used INTEGER DEFAULT 0,state TEXT DEFAULT 'pending',detail TEXT DEFAULT 'Waiting for first scheduled check');
INSERT OR IGNORE INTO engine(id) VALUES(1);
