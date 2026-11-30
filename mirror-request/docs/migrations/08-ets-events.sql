-- Multi-event: the list of ets_web events the CMS offers when an operator links
-- a CMS event to its ets event. Picking from this list replaces typing the
-- event_code by hand, so a typo can no longer leave an open event that never
-- receives a guest. Run by the DB owner; read-only, like 07.
--
-- The server reads it with: SELECT id, event_code, name, start_time FROM ets_events.
-- Until this VIEW exists the CMS refuses to link a code and says why; the
-- rest of the server (intake, queue, TV) is unaffected.

CREATE OR REPLACE
  DEFINER = 'ets_web'@'127.0.0.1'
  SQL SECURITY DEFINER
  VIEW photobooth.ets_events AS
SELECT
    e.id,
    e.event_code,
    e.name,
    DATE_FORMAT(e.start_time, '%Y-%m-%d %H:%i') AS start_time
FROM ets_web.event_manager_event e
WHERE e.event_code IS NOT NULL AND TRIM(e.event_code) <> '';

-- Only if the service account's grant is per table rather than photobooth.*:
-- GRANT SELECT ON photobooth.ets_events TO '<service_user>'@'<host>';

-- Check: SELECT COUNT(*) FROM photobooth.ets_events;
