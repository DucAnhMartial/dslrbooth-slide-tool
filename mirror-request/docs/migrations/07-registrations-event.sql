-- Multi-event: photobooth.registrations gains the ticket's ets_web event.
-- Hand-written from 06-registrations-view.sql (the definition in force); run
-- by the DB owner BEFORE deploying the multi-event server.
--
-- Backward compatible: only adds two columns (ets_event_id, ets_event_code).
-- Every existing column, join and filter is unchanged, so the old server keeps
-- running against this VIEW. registrations_name_audit is not touched.
--
-- Evidence, measured 2026-11-30 by the DB owner: 53/53 check-ins have
-- ticketing_ticket.event_id equal to the event_manager_session.event_id of
-- their check-in session (0 mismatches, none without a session), so the
-- event key is t.event_id.

CREATE OR REPLACE
  DEFINER = 'ets_web'@'127.0.0.1'
  SQL SECURITY DEFINER
  VIEW photobooth.registrations AS
SELECT d.id, d.name, d.email, d.phone, d.mode, d.registered_at, d.ets_event_id, d.ets_event_code
FROM (
SELECT
    t.ticket_code AS id,
    COALESCE(
      NULLIF(TRIM(CONCAT(COALESCE(p.first_name,''), ' ', COALESCE(p.last_name,''))), ''),
      NULLIF(p.display_name, ''),
      NULLIF(c.display_name, ''),
      NULLIF(c.username, ''),
      CONCAT('Khách • ', COALESCE(RIGHT(t.ticket_code, 4), ''))
    ) AS name,
    CASE
      WHEN NULLIF(TRIM(CONCAT(COALESCE(p.first_name,''), ' ', COALESCE(p.last_name,''))), '') IS NOT NULL THEN 'personalinfo_name'
      WHEN NULLIF(p.display_name, '') IS NOT NULL THEN 'personalinfo_display_name'
      WHEN NULLIF(c.display_name, '') IS NOT NULL THEN 'customer_display_name'
      WHEN NULLIF(c.username, '') IS NOT NULL THEN 'customer_username'
      ELSE 'synthetic'
    END AS name_source,
    COALESCE(NULLIF(p.email,''), c.email) AS email,
    COALESCE(p.phone, '') AS phone,
    'print' AS mode,
    DATE_FORMAT(a.created_at, '%Y-%m-%d %H:%i:%s.%f') AS registered_at,
    t.event_id AS ets_event_id,
    e.event_code AS ets_event_code,
    ROW_NUMBER() OVER (
      PARTITION BY t.id ORDER BY a.created_at ASC, a.id ASC
    ) AS rn
FROM ets_web.ticketing_ticket t
INNER JOIN ets_web.event_manager_attendance a ON a.ticket_id = t.id
INNER JOIN ets_web.ticketing_orderdetail od ON od.id = t.order_detail_id
INNER JOIN ets_web.ticketing_order o ON o.id = od.order_id
INNER JOIN ets_web.ticketing_customer c ON c.id = o.customer_id
LEFT JOIN ets_web.account_personalinfo p ON p.id = t.ticket_holder_id
LEFT JOIN ets_web.event_manager_event e ON e.id = t.event_id
WHERE t.status = 'valid' AND o.status = 'completed'
) d
WHERE d.rn = 1;
