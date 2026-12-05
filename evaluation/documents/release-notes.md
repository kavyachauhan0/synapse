# Lantern Release Notes

## Release 2.4
Release 2.4 was published on 18 September 2026. Incident ZX-9041 was closed by Meera. The incident affected CSV export, not PDF upload. The CSV export limit increased from 200 rows to 750 rows. Existing workspaces do not need a migration.

## Compatibility
The supported runtime is Node.js 24. The API path is /api/reports/export. The previous /api/export path is deprecated. UTF-8 CSV exports preserve non-English names. The system does not support XLSX exports.

## Follow-up tasks
Meera must update the export guide by 25 September 2026. Omar should review the sample CSV; no review deadline was specified. A rollback requires restoring release 2.3 and its configuration snapshot.

## Known limitations
An export can contain at most 750 rows. Binary spreadsheet uploads are unsupported. The release notes do not state an API availability percentage or a launch budget.
