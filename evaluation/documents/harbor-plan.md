# Harbor campus equipment desk: project plan

Harbor is a fictional equipment lending service for a university campus. Students can reserve cameras, microphones, and projectors. This document is sample data, not a real university policy.

## Budget and launch

The Harbor pilot budget is 42,500 INR. The launch date is July 12, 2027. Mira owns the reservation interface. Dev owns the reminder service.

## Lending rules

Each student can borrow at most two items at once. The normal loan duration is three days. A renewal adds two days and is allowed only when nobody else has reserved the item. Overdue items cannot be renewed. There is no payment or late-fee feature in this pilot.

## Notifications and access

The reminder service sends an email 24 hours before an item is due. Text-message reminders are out of scope. Staff can mark equipment as unavailable when it needs repair. Students must sign in before making a reservation, but they can browse equipment without signing in.

## Reservations and storage

Reservation creation and stock reduction happen in the same database transaction. This prevents two students from reserving the final available item at the same time. PostgreSQL stores equipment, students, and reservations. Redis caches the equipment listing for 60 seconds. Cached listings are advisory: the transaction checks current stock again before confirming a reservation.

## Evaluation and risks

The team will run a pilot with eight volunteers. Each volunteer must reserve and return one item without staff help. The team will record failed reservations and ask volunteers about confusing screens. An email-provider outage can delay reminders, but existing reservations must remain usable. The project plan does not name a hosting vendor.
