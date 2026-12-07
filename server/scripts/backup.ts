/**
 * Backs up the quota and economy databases and checks each copy.
 *
 *   node scripts/backup.ts [backupDir] [keepDays]
 *
 * Reads STATE_FILE and ECONOMY_STATE_FILE like the server. Schedule it hourly
 * (cron, or your host's scheduled jobs) and copy backupDir to object storage.
 * Restore: stop the server, copy a checked backup over the state file, start.
 */
import { basename } from 'node:path';

import { backupDatabase, pruneBackups } from '../src/backup.ts';

const dir = process.argv[2] ?? './backups';
const keepDays = Number(process.argv[3] ?? 30);
const sources = [process.env.STATE_FILE || './data/vynr-state.sqlite', process.env.ECONOMY_STATE_FILE || './data/vynr-economy.sqlite'];

let failed = false;
for (const source of sources) {
  try {
    const r = backupDatabase(source, dir);
    const removed = pruneBackups(dir, basename(source, '.sqlite'), keepDays);
    console.log(`ok ${r.file} (${r.bytes} bytes, integrity ${r.integrity}; pruned ${removed.length})`);
  } catch (e) {
    failed = true;
    console.error(`FAILED ${source}: ${e instanceof Error ? e.message : String(e)}`);
  }
}
process.exit(failed ? 1 : 0);
