-- The calendar screen (calendar screen spec): parents in existing households may set the
-- household's time zone, and kids may see the calendar. New households get both from
-- STARTER_ROLES. Roles are matched by name only because these are the starter roles;
-- a permission the role already holds is not added twice. No schema change, so the
-- previous release keeps working.
UPDATE "Role" SET "permissions" = COALESCE("permissions", ARRAY[]::TEXT[]) || ARRAY(
  SELECT p FROM unnest(ARRAY['update:household@household']) AS p
  WHERE NOT p = ANY(COALESCE("permissions", ARRAY[]::TEXT[])))
WHERE "name" = 'parent';

UPDATE "Role" SET "permissions" = COALESCE("permissions", ARRAY[]::TEXT[]) || ARRAY(
  SELECT p FROM unnest(ARRAY['read:calendar@household']) AS p
  WHERE NOT p = ANY(COALESCE("permissions", ARRAY[]::TEXT[])))
WHERE "name" = 'kid';
