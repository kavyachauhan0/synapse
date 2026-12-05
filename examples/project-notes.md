# Cedar project — weekly planning notes

The Cedar project is a small community library website. Its goal is to let visitors search the book catalog and reserve available books.

## Scope

The first release includes catalog search, member sign-in, and book reservations. Online payments and a mobile app are out of scope for the first release.

## Decisions

The team chose PostgreSQL for the book catalog because reservations need transactions. The frontend will use React. Accessibility is a release requirement: navigation must work with a keyboard and text must have readable contrast.

## Action items

- Priya must finish the catalog search prototype by December 4, 2026.
- Alex will review the keyboard navigation before December 6, 2026.
- Sam needs to prepare a sample catalog with 100 books. The due date is not specified.

## Risks

The team has not received the final book inventory. If the inventory is delayed, the first demo will use the sample catalog. The pilot budget is 15,000 INR.

## Success criteria

The pilot succeeds if five volunteers can search for a book and complete a reservation without help. The team will collect feedback after the pilot and decide what to build next.
