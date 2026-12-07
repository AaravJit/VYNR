import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { basename, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Consistent online backups of the SQLite files with `VACUUM INTO`, which
 * copies a transactionally consistent snapshot while the server keeps running.
 * Every copy is opened and checked (`PRAGMA integrity_check`) before it is
 * kept, so a backup is never trusted unless it can actually be restored.
 * Upload the backup folder to object storage with your host's tooling.
 */
export interface BackupResult {
  source: string;
  file: string;
  bytes: number;
  integrity: 'ok' | string;
}

export function backupDatabase(source: string, dir: string, now = new Date()): BackupResult {
  if (!existsSync(source)) throw new Error(`No database at ${source}`);
  mkdirSync(dir, { recursive: true });
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const file = join(dir, `${basename(source, '.sqlite')}-${stamp}.sqlite`);
  const db = new DatabaseSync(source);
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    db.prepare('VACUUM INTO ?').run(file);
  } finally {
    db.close();
  }
  const integrity = verifyBackup(file);
  if (integrity !== 'ok') {
    unlinkSync(file);
    throw new Error(`Backup of ${source} failed its integrity check: ${integrity}`);
  }
  return { source, file, bytes: statSync(file).size, integrity };
}

/** Opens a backup read-only and runs SQLite's integrity check. */
export function verifyBackup(file: string): 'ok' | string {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const row = db.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
    return row.integrity_check === 'ok' ? 'ok' : row.integrity_check;
  } finally {
    db.close();
  }
}

/** Deletes backups of `prefix` older than `keepDays`, always keeping the newest `keepMin`. */
export function pruneBackups(dir: string, prefix: string, keepDays: number, now = Date.now(), keepMin = 3): string[] {
  if (!existsSync(dir)) return [];
  const files = readdirSync(dir)
    .filter((f) => f.startsWith(`${prefix}-`) && f.endsWith('.sqlite'))
    .map((f) => ({ f, t: statSync(join(dir, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  const removed: string[] = [];
  files.forEach(({ f, t }, i) => {
    if (i >= keepMin && now - t > keepDays * 86_400_000) {
      unlinkSync(join(dir, f));
      removed.push(f);
    }
  });
  return removed;
}
