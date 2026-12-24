# Backup and recovery

Cloudflare D1 Free includes automatic Time Travel recovery for the previous 7 days according to the current D1 documentation. This is useful for accidental SQL changes but is not a long-term independent backup.

For an independent export, install Wrangler and authenticate to the Cloudflare account, then run:

```bash
npx wrangler d1 export academic-records-db --remote --output=academic-records-backup.sql
```

Store the export privately in at least one location separate from the public GitHub repository. Never commit real student data, database exports, API secrets, or `.dev.vars` files to a public repository.

To restore an export to a database, create/select the intended D1 database and import the SQL using Wrangler's D1 execute/import workflow. Test a restore using a separate test database before relying on the backup procedure for production.

Do not treat Git history as a student-record backup: D1 records are not committed to the website repository.
