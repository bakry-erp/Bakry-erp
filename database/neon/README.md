# Neon database preparation — Bakry ERP V9.3.11

This folder contains the SQL preparation script for the Neon database.

## Important status
- The JSON backup has **not** been restored/imported by this script.
- This script only prepares the schema.
- It does not deploy the backend or change production hosting.
- It does not import licensing secrets or cloud-backup credentials.
- It does not assign existing records to a tenant.

## Before running
1. Create a Neon backup/branch.
2. Confirm that the selected Neon database is the intended database.
3. Review existing tables and data before applying the script.
4. Review `001_schema_preparation.sql` before execution.
5. Run it only after confirming the backup and target database.

After execution, use the verification queries at the end of the SQL file.
Do not proceed to JSON restore until the schema checks pass and the import
plan has been reviewed.
