import type Database from 'better-sqlite3';

/**
 * The read-only half of the STO-05 retention pair, as a function of a bare
 * connection so that scripts/retention.ts can run a DRY RUN on a
 * { readonly: true } handle. `new LocalStore(path)` opens read-write and runs
 * bootstrap(), migrate() and createIndexes(), which on the production file is
 * a real mutation and would also checkpoint its WAL; a mode whose whole
 * promise is "touches nothing" must not do that. Importing this module also
 * does not load config.ts or the logger, so a dry run does not need a valid
 * service .env.
 *
 * LocalStore.countRetentionCandidates() delegates here, so the two cannot
 * drift apart.
 *
 * `registrations` counts rows with received_at < cutoffMs. received_at is the
 * INTEGER moment THIS service accepted the row; registered_at is the source's
 * own TEXT timestamp, can disagree with this host's clock and timezone, and
 * would turn the comparison into a string comparison dressed up as a date
 * one. A row whose received_at is NULL is never counted: the migration
 * backfills it, and retention must not delete a row it cannot date.
 *
 * `orphanJobs` counts queue_job rows with no registration. This is the number
 * STO-05's criterion needs to be 0. Measured on production on 2026-10-04 it was
 * already 0, so a 0 is only evidence after a loose delete made it non-zero.
 */
export function countRetentionCandidates(
  db: Database.Database,
  cutoffMs: number
): { registrations: number; orphanJobs: number } {
  const registrations = (
    db.prepare('SELECT COUNT(*) AS n FROM registration WHERE received_at < ?').get(cutoffMs) as { n: number }
  ).n;
  const orphanJobs = (
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM queue_job
         WHERE NOT EXISTS (SELECT 1 FROM registration r WHERE r.id = queue_job.registration_id)`
      )
      .get() as { n: number }
  ).n;
  return { registrations, orphanJobs };
}
