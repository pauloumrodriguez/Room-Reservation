-- Creating or editing a booking reads its room and locks the row until the transaction
-- ends. FOR SHARE waits for a change to the room in progress (FOR UPDATE) and makes the
-- next change wait, so a booking never lands in a room that was deactivated or made
-- smaller in the meantime. Bookings of the same room still run side by side: the
-- EXCLUDE constraint settles those. The rooms policy only lets the building admin lock
-- a row, so the lock is taken by a function that runs as the owner.
SET ROLE app_owner;

-- VOLATILE, the default: a function that locks rows cannot be STABLE.
CREATE FUNCTION room_lock_for_booking(p_room_id uuid)
  RETURNS TABLE (id uuid, capacity smallint, is_active boolean)
  LANGUAGE sql SECURITY DEFINER SET search_path = public
  AS $$
    SELECT r.id, r.capacity, r.is_active
    FROM rooms r
    WHERE r.id = p_room_id
    FOR SHARE
  $$;

REVOKE ALL ON FUNCTION room_lock_for_booking(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION room_lock_for_booking(uuid) TO app_user;

RESET ROLE;
