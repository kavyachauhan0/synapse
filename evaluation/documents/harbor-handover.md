# Harbor campus equipment desk: handover notes

This is fictional sample data for the Harbor project. It supplements the project plan.

## Responsibilities

Mira maintains the reservation interface. Dev maintains the reminder service. Noor performs acceptance testing. Noor must complete the acceptance checklist by July 9, 2027.

## Release gates

The release cannot proceed until keyboard navigation, reservation conflicts, and the return flow pass acceptance testing. The staff guide must explain how to mark an item as damaged and remove it from availability. Payment collection is not part of acceptance testing because the pilot has no payment feature.

## Handling email outages

If the email provider is unavailable, the reminder service queues messages and retries after five minutes. Dev investigates failed reminder deliveries. The system must not cancel existing reservations because an email could not be delivered. Staff can contact borrowers manually if repeated delivery attempts fail.

## Recovery

Reservation data is backed up daily at 02:00 UTC. The documented recovery target is four hours. Noor verifies a restore using sample reservations before the launch. Backup completion alone does not count as a successful restore test.

## Future work

The team may add barcode scanning after reviewing pilot feedback. No barcode scanner brand or purchase price has been selected. The mobile app is a future possibility, with no committed delivery date.
