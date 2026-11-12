# DB

The package that owns the database schema, migrations, and client.

## Language

**Driver seam**:
The boundary that lets one schema and one client interface be served by either the production database binding or a local database file, chosen at construction time.
_Avoid_: dual driver, database abstraction, adapter
