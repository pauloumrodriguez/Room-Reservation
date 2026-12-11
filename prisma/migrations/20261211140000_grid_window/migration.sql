-- The grid of a day asks for the confirmed bookings of some rooms in a window of time.
-- No index started with the room, so the query read every booking the building ever had.
--
-- There is no SET ROLE here, unlike in the migrations that create a function or a table:
-- a constraint and an index belong to their table, so they are app_owner's whoever adds
-- them. The CHECK comes first because it is the one statement that existing rows can
-- refuse, and a migration is not undone when one of its statements fails.

-- An index on the start only narrows the query from both sides if the start has a lower
-- bound as well. A booking stays within one day of the building, so the grid looks one
-- day back from its window and no further. This CHECK is what lets it: the database
-- itself holds no booking longer than a day, whatever wrote it.
ALTER TABLE bookings
  ADD CONSTRAINT bookings_max_duration_ck CHECK (end_time - start_time <= interval '1 day');

-- Exactly what the grid asks for: confirmed bookings, by room and by start.
CREATE INDEX bookings_room_start_confirmed_idx ON bookings (room_id, start_time)
  WHERE status = 'CONFIRMED';
