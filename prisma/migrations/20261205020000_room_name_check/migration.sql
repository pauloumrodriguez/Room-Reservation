-- The name of a room has 2 to 60 characters after the trim, the same rule the domain
-- keeps in RoomName and measured the same way: char_length counts Unicode characters.
-- varchar(60) only held the ceiling.
SET ROLE app_owner;

ALTER TABLE rooms
  ADD CONSTRAINT rooms_name_ck CHECK (char_length(btrim(name)) BETWEEN 2 AND 60);

RESET ROLE;
