import fs from 'node:fs'
import path from 'node:path'
import { config } from '../lib/config.js'
import { openSqlite, type SqliteDb } from './db.js'

function migrateLegacyDemoDb() {
  if (config.dataProfile !== 'demo') return
  const legacy = path.resolve(path.dirname(config.dbPath), 'app.sqlite')
  if (fs.existsSync(config.dbPath) || !fs.existsSync(legacy)) return
  fs.copyFileSync(legacy, config.dbPath)
  for (const suffix of ['-wal', '-shm']) {
    const from = legacy + suffix
    if (fs.existsSync(from)) fs.copyFileSync(from, config.dbPath + suffix)
  }
}

function tryAlter(db: SqliteDb, sql: string) {
  try {
    db.exec(sql)
  } catch {
    /* already exists */
  }
}

export async function openDb(): Promise<SqliteDb> {
  fs.mkdirSync(path.dirname(config.dbPath), { recursive: true })
  migrateLegacyDemoDb()
  const db = await openSqlite(config.dbPath, config.sqliteDriver)
  db.pragma('journal_mode = WAL')
  db.exec(`
    CREATE TABLE IF NOT EXISTS practices (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      stage_tags TEXT NOT NULL,
      problem TEXT NOT NULL,
      approach TEXT NOT NULL,
      conditions TEXT NOT NULL,
      effect TEXT NOT NULL,
      source_type TEXT NOT NULL,
      author_id TEXT NOT NULL,
      author_display TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      status TEXT NOT NULL,
      reject_reason TEXT,
      like_count INTEGER NOT NULL DEFAULT 0,
      comment_count INTEGER NOT NULL DEFAULT 0,
      is_seed INTEGER NOT NULL DEFAULT 0,
      kind TEXT NOT NULL DEFAULT 'good_practice',
      related_topic_id TEXT,
      major_event_enabled INTEGER NOT NULL DEFAULT 0,
      major_event_level TEXT NOT NULL DEFAULT 'milestone',
      major_event_visibility TEXT NOT NULL DEFAULT 'public',
      major_event_expires_at TEXT,
      major_event_preset TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS news (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      source_url TEXT,
      source_label TEXT NOT NULL,
      submitter_id TEXT NOT NULL,
      submitter_display TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      status TEXT NOT NULL,
      reject_reason TEXT,
      like_count INTEGER NOT NULL DEFAULT 0,
      comment_count INTEGER NOT NULL DEFAULT 0,
      is_seed INTEGER NOT NULL DEFAULT 0,
      major_event_enabled INTEGER NOT NULL DEFAULT 0,
      major_event_level TEXT NOT NULL DEFAULT 'milestone',
      major_event_visibility TEXT NOT NULL DEFAULT 'public',
      major_event_expires_at TEXT,
      major_event_preset TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS comments (
      id TEXT PRIMARY KEY,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      body TEXT NOT NULL,
      author_id TEXT NOT NULL,
      author_display TEXT NOT NULL,
      created_at TEXT NOT NULL,
      status TEXT NOT NULL,
      reject_reason TEXT
    );

    CREATE TABLE IF NOT EXISTS engagements (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      created_at TEXT NOT NULL,
      window_key TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_log (
      id TEXT PRIMARY KEY,
      at TEXT NOT NULL,
      actor_id TEXT,
      action TEXT NOT NULL,
      detail TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS content_history (
      id TEXT PRIMARY KEY,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      at TEXT NOT NULL,
      actor_id TEXT,
      action TEXT NOT NULL,
      from_status TEXT,
      to_status TEXT,
      note TEXT
    );

    CREATE UNIQUE INDEX IF NOT EXISTS ux_engagement_dedupe
      ON engagements(user_id, target_type, target_id, event_type, window_key);

    CREATE TABLE IF NOT EXISTS catalog_docs (
      key TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      is_example INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL,
      updated_by TEXT,
      source TEXT,
      data_as_of TEXT,
      batch TEXT
    );

    CREATE TABLE IF NOT EXISTS catalog_drafts (
      key TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      is_example INTEGER NOT NULL DEFAULT 1,
      source TEXT,
      data_as_of TEXT,
      batch TEXT,
      updated_at TEXT NOT NULL,
      updated_by TEXT
    );

    CREATE TABLE IF NOT EXISTS catalog_batches (
      id TEXT PRIMARY KEY,
      key TEXT NOT NULL,
      batch TEXT NOT NULL,
      payload TEXT NOT NULL,
      is_example INTEGER NOT NULL DEFAULT 1,
      source TEXT,
      data_as_of TEXT,
      action TEXT NOT NULL,
      note TEXT,
      at TEXT NOT NULL,
      by TEXT
    );

    CREATE TABLE IF NOT EXISTS topics (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      applicability TEXT NOT NULL,
      boundary TEXT NOT NULL,
      body TEXT NOT NULL,
      related_practice_ids TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL,
      is_seed INTEGER NOT NULL DEFAULT 0,
      is_example INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL,
      updated_by TEXT
    );

    CREATE TABLE IF NOT EXISTS cost_grants (
      subject_id TEXT PRIMARY KEY,
      granted_by TEXT,
      granted_at TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS sessions (
      sid TEXT PRIMARY KEY,
      sess TEXT NOT NULL,
      expire INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS page_visits (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      user_display TEXT NOT NULL,
      dept TEXT NOT NULL,
      role TEXT NOT NULL,
      route TEXT NOT NULL,
      enter_at TEXT NOT NULL,
      active_seconds INTEGER NOT NULL DEFAULT 0,
      is_sensitive INTEGER NOT NULL DEFAULT 0,
      ip_masked TEXT NOT NULL DEFAULT '10.18.*.*'
    );

    CREATE TABLE IF NOT EXISTS industry_reports (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      org TEXT NOT NULL,
      publish_year INTEGER NOT NULL,
      page_count INTEGER NOT NULL DEFAULT 0,
      file_format TEXT NOT NULL DEFAULT 'PDF',
      visibility TEXT NOT NULL DEFAULT 'internal',
      summary TEXT NOT NULL DEFAULT '',
      highlights_json TEXT NOT NULL DEFAULT '[]',
      benchmark_json TEXT,
      body TEXT NOT NULL DEFAULT '',
      file_storage_name TEXT,
      file_original_name TEXT,
      file_mime TEXT,
      file_size INTEGER,
      status TEXT NOT NULL DEFAULT 'draft',
      reject_reason TEXT,
      is_example INTEGER NOT NULL DEFAULT 0,
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      published_at TEXT
    );

    CREATE TABLE IF NOT EXISTS methodology_docs (
      key TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      batch TEXT,
      updated_at TEXT NOT NULL,
      updated_by TEXT
    );

    CREATE TABLE IF NOT EXISTS methodology_drafts (
      key TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      batch TEXT,
      updated_at TEXT NOT NULL,
      updated_by TEXT
    );

    CREATE TABLE IF NOT EXISTS methodology_batches (
      id TEXT PRIMARY KEY,
      key TEXT NOT NULL,
      batch TEXT NOT NULL,
      payload TEXT NOT NULL,
      action TEXT NOT NULL,
      note TEXT,
      at TEXT NOT NULL,
      by TEXT
    );

    CREATE TABLE IF NOT EXISTS methodology_files (
      id TEXT PRIMARY KEY,
      storage_name TEXT NOT NULL,
      original_name TEXT NOT NULL,
      format TEXT NOT NULL,
      kind TEXT NOT NULL,
      mime TEXT NOT NULL,
      size INTEGER NOT NULL,
      created_by TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS seed_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS ix_sessions_expire ON sessions(expire);
    CREATE INDEX IF NOT EXISTS ix_page_visits_enter ON page_visits(enter_at);
    CREATE INDEX IF NOT EXISTS ix_page_visits_route ON page_visits(route);
    CREATE INDEX IF NOT EXISTS ix_industry_reports_status ON industry_reports(status);
    CREATE INDEX IF NOT EXISTS ix_industry_reports_category ON industry_reports(category);
    CREATE INDEX IF NOT EXISTS ix_industry_reports_year ON industry_reports(publish_year);
  `)
  // 兼容旧库：逐列补齐
  tryAlter(db, `ALTER TABLE practices ADD COLUMN related_topic_id TEXT`)
  tryAlter(db, `ALTER TABLE practices ADD COLUMN kind TEXT NOT NULL DEFAULT 'good_practice'`)
  tryAlter(db, `ALTER TABLE catalog_docs ADD COLUMN source TEXT`)
  tryAlter(db, `ALTER TABLE catalog_docs ADD COLUMN data_as_of TEXT`)
  tryAlter(db, `ALTER TABLE catalog_docs ADD COLUMN batch TEXT`)
  tryAlter(db, `ALTER TABLE topics ADD COLUMN stage_id TEXT DEFAULT ''`)
  tryAlter(db, `ALTER TABLE topics ADD COLUMN metrics_json TEXT DEFAULT '[]'`)
  tryAlter(db, `ALTER TABLE topics ADD COLUMN steps_json TEXT DEFAULT '[]'`)
  tryAlter(db, `ALTER TABLE topics ADD COLUMN hero_icon TEXT DEFAULT 'open-top'`)
  tryAlter(db, `ALTER TABLE topics ADD COLUMN hero_image_data TEXT`)
  tryAlter(db, `ALTER TABLE topics ADD COLUMN attachments_json TEXT DEFAULT '[]'`)
  for (const table of ['practices', 'news']) {
    tryAlter(db, `ALTER TABLE ${table} ADD COLUMN major_event_enabled INTEGER NOT NULL DEFAULT 0`)
    tryAlter(db, `ALTER TABLE ${table} ADD COLUMN major_event_level TEXT NOT NULL DEFAULT 'milestone'`)
    tryAlter(db, `ALTER TABLE ${table} ADD COLUMN major_event_visibility TEXT NOT NULL DEFAULT 'public'`)
    tryAlter(db, `ALTER TABLE ${table} ADD COLUMN major_event_expires_at TEXT`)
    tryAlter(db, `ALTER TABLE ${table} ADD COLUMN major_event_preset TEXT NOT NULL DEFAULT ''`)
  }
  return db
}
