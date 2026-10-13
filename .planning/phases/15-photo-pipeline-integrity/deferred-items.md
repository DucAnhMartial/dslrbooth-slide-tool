# Phase 15 — deferred items

Out-of-scope discoveries logged by executors. Not fixed in the plan that found them.

## From 15-04

1. **Flaky timing in `mirror-request/test/notification-sweep-limit.test.ts` "test 3".** `expect(received).toBe(5)` runs after a fixed
   `sleep(30)` and counts requests on a loopback server; under load (four test files in parallel) it saw `4`. Passes alone and on rerun.
   Pre-existing, unrelated to the photo sweep. Fix would be to wait on the count (`vi.waitFor`) instead of a fixed sleep.

2. **A second sniffed extension for the same `jobId` leaves the older file on disk.** `PhotoAssetStore.fetchAndStore` writes
   `<jobId>.<ext>` by `rename`, so a re-fetch that sniffs a different kind (`.png` after `.jpg`) does not replace the old file.
   15-03's `deleteFor` clears every extension on a later delete, so nothing leaks past a delete. In 15-04 the sweep selects only rows
   whose `image_url` is NULL or non-local, i.e. rows that normally have no local file, so the overwrite case needs an anomaly (a
   successful store whose `setEventPhotoImageUrl` then did not land). Not closed here: it would modify 15-02's module outside this
   plan's `files_modified`. If it is ever wanted, the place is `fetchAndStore`, after the successful `rename`.

3. **Second timing flake, `mirror-request/test/queue-length-count.test.ts` "does not get slower as the queue gets longer".** Red once in a
   full-suite run that also contained the flake in item 1, green alone (3 of 3) and green on the immediately following full run
   (121 files / 1460 tests). A wall-clock ratio assertion; sensitive to machine load while ~120 files run in parallel. Pre-existing.
