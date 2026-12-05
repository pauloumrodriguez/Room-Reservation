# Domain Specification and Business Rules — Workplace Room Booking

## Overview

Backend system for managing and booking meeting rooms on a commercial floor (WeWork style), where external companies (tenants) rent shared rooms for their employees.

## Actors and Permissions (RBAC + ACL)

1. **BUILDING_ADMIN** (Building Administrator — fixed/seed account, no companyId):
   - Can: create, edit, activate and deactivate rooms (Room); create and deactivate companies (Company); create and deactivate COMPANY_ADMIN and EMPLOYEE users of any company.
   - Cannot: create, edit or cancel bookings, or see booking details. Sees only room occupancy.
2. **COMPANY_ADMIN** (Client Company Administrator):
   - Can: create and deactivate EMPLOYEE users of their own company (cannot create or deactivate another COMPANY_ADMIN); create bookings; edit and cancel any booking of their own company; change allowGuestsToEdit; view all bookings of their own company.
3. **EMPLOYEE** (Client Company Employee):
   - Can: create bookings; view all bookings of their own company; list active coworkers of their own company (id, name, email) to pick guests; edit and cancel the bookings they organize.
   - **Guest ACL:** if listed as a guest on a booking with allowGuestsToEdit = true, can edit that booking's time, room, title and guest list. Cannot change allowGuestsToEdit, cancel the booking or change the organizer. Can remove themselves from the list (and lose edit access).

General authorship rules:

- The organizer is always the user who creates the booking. There is no such thing as a booking created "on behalf of" someone else.
- allowGuestsToEdit is set by the organizer or by the COMPANY_ADMIN. Default: false.
- No one can deactivate themselves.

## Multi-Tenant Visibility and Privacy

- All companies see all active rooms on the floor.
- For bookings of the same company (booking.companyId === user.companyId): returns all details (title, organizer, guests, time, room).
- For bookings of other companies (booking.companyId !== user.companyId) and for the BUILDING_ADMIN: returns only the time block (availability: "OCCUPIED", roomId, startTime, endTime), hiding bookingId, company, organizer, title and guests.
- A resource from another company requested by id responds as if it did not exist, so the id is never confirmed.
- CANCELLED bookings do not show up as occupancy.

## Time and Time Zone

- Fixed building time zone: America/Sao_Paulo. Dates are stored in UTC and converted to the building time zone only to validate the time rules.
- "Now" always comes from the server clock (a Clock interface injected into the domain), never from the client.
- Intervals are half-open [startTime, endTime): a booking from 10:00 to 11:00 and another from 11:00 to 12:00 do not overlap.

## Booking Invariant Rules

1. **Building Hours:** every booking starts >= 08:00 and ends <= 23:00 on the same local day (America/Sao_Paulo). It cannot cross into the next day.
2. **Time Grid:** startTime and endTime are multiples of 15 minutes, with seconds set to zero (e.g., 09:00, 09:15, 09:30).
3. **Minimum Duration:** endTime - startTime >= 30 minutes. There is no maximum duration beyond the day window.
4. **Advance Booking:** there is no maximum advance booking limit.
5. **Real-Time Rule (No Past):** when a booking is created or its time is changed, startTime >= currentTimestamp (second precision: if now is 14:00:00, 14:00:00 is valid; if now is 14:00:01, 14:00:00 is invalid).
6. **Room Capacity:** 1 (organizer) + total unique guests <= room.capacity. Duplicate guests in the list are counted only once.
7. **Guest Scope:** guests are optional (users can book for themselves). Every guest must exist, be active and belong to the same company (companyId) as the organizer. The organizer cannot be on their own guest list. External guests are not allowed.
8. **Time Conflict (No Overlap):** a room cannot have two CONFIRMED bookings with overlapping intervals (startA < endB && endA > startB), regardless of the company. When editing, the check ignores the booking itself.
9. **Room State:** bookings cannot be created in or moved to rooms with isActive = false.
10. **Immutable After Start:** once startTime <= now, the booking can no longer be edited or cancelled.
11. **Title:** 3 to 100 characters after trimming leading and trailing spaces. Characters are Unicode code points, the way PostgreSQL counts them: a simple emoji counts as one.
12. **Status:** CONFIRMED or CANCELLED. Cancelling changes the status and never deletes the booking. A booking that is already CANCELLED cannot be edited or cancelled again. "In progress" and "completed" are derived from the time, not stored as statuses.
13. **Concurrency:** editing and cancelling require the current version of the booking (optimistic locking). If someone else changed the booking first, the operation is rejected and the client must fetch the new version.

## Room Rules

- Unique name (case-insensitive), 2 to 60 characters after trimming. Integer capacity from 1 to 100.
- **Deactivate room:** blocked while the room has any future CONFIRMED booking.
- **Reduce capacity:** blocked only if some future CONFIRMED booking has more participants (organizer + guests) than the new capacity.

## Company and User Rules

- Companies, users and rooms use soft delete (isActive = false). Nothing is physically deleted, because past bookings reference these records.
- **Deactivate company:** deactivates all of its users, revokes their sessions and cascade-cancels all of the company's future bookings, in the same transaction.
- **Deactivate user:** revokes the user's sessions, cancels the future bookings they organize and removes them from the guest list of future bookings.
- A deactivated user, or anyone of a deactivated company, can do nothing more from the next request on, even with an access token issued before. A deactivation never leaves an active user in a deactivated company, nor a deactivated guest on a future booking, whatever runs at the same moment.
- Email is unique across the entire system, because login is by email.
- In the MVP, the first password is set by whoever creates the user (12 to 128 characters). Passwords are stored only as hashes.
- Login responds with the same generic message for a nonexistent email, a wrong password, a deactivated user and a deactivated company.
