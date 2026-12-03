-- Reducing the capacity of a room is refused while future bookings would no longer
-- fit, and the answer says how many there are. room_max_future_attendees only told
-- the largest head count, and no code calls it, so a function that counts takes its place.
SET ROLE app_owner;

-- How many CONFIRMED bookings of the room, starting after p_after, have more
-- participants (the organizer plus the guests) than p_capacity. It reads every
-- company's bookings, but only a number leaves it.
CREATE FUNCTION room_bookings_over_capacity(p_room_id uuid, p_capacity integer,
                                            p_after timestamptz)
  RETURNS integer
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
  AS $$
    SELECT count(*)::integer
    FROM bookings b
    WHERE b.room_id = p_room_id
      AND b.status = 'CONFIRMED'
      AND b.start_time > p_after
      AND 1 + (SELECT count(*) FROM booking_guests g WHERE g.booking_id = b.id) > p_capacity
  $$;

REVOKE ALL ON FUNCTION room_bookings_over_capacity(uuid, integer, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION room_bookings_over_capacity(uuid, integer, timestamptz) TO app_user;

DROP FUNCTION room_max_future_attendees(uuid);

RESET ROLE;
