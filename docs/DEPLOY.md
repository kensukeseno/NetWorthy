# Deploying NetWorthy to Google Cloud

This file records how the hosted version is set up, so it can be repeated or repaired.
Steps marked **Done** have already been carried out. The rest are filled in as the
M5 issues are completed.

| Setting | Value |
|---|---|
| GCP project ID | `networthy-auth` (display name "NetWorthy"; the ID cannot be changed) |
| Region | `us-west1` (Oregon) |
| Billing account | NetWorthy Billing account (CAD) |
| Database | Supabase PostgreSQL, West US (Oregon) |
| Image repository | `us-west1-docker.pkg.dev/networthy-auth/networthy` |

Always pass `--project networthy-auth` to `gcloud`. Do not rely on the default project.

## Cost

Expected: close to zero a month on Supabase's free plan. Cloud Run scales to zero,
and the other services stay inside their free allowances at one user.

A budget named "NetWorthy monthly budget" of **CAD 3 a month** emails the billing
admins at 50% and 100% of the budget and when spending is forecast to pass 100%.
It only warns; it does not stop spending. Create it again with:

```
gcloud billing budgets create --billing-account=01DC64-CC1AF4-BAC550 \
  --display-name="NetWorthy monthly budget" --budget-amount=3CAD \
  --filter-projects=projects/networthy-auth \
  --threshold-rule=percent=0.5 --threshold-rule=percent=1.0 \
  --threshold-rule=percent=1.0,basis=forecasted-spend \
  --billing-project=networthy-auth
```

## 1. GCP project (Done)

Link billing, then enable the services used:

```
gcloud billing projects link networthy-auth --billing-account=01DC64-CC1AF4-BAC550
gcloud services enable run.googleapis.com artifactregistry.googleapis.com \
  secretmanager.googleapis.com cloudscheduler.googleapis.com \
  iamcredentials.googleapis.com iam.googleapis.com sts.googleapis.com \
  cloudresourcemanager.googleapis.com billingbudgets.googleapis.com \
  --project networthy-auth
```

## 2. Image repository (Done)

```
gcloud artifacts repositories create networthy --repository-format=docker \
  --location=us-west1 --project networthy-auth
gcloud artifacts repositories set-cleanup-policies networthy --location=us-west1 \
  --project networthy-auth --policy=docs/artifact-cleanup.json --no-dry-run
```

The cleanup policy keeps the 5 newest images and deletes anything older than 30 days,
so storage stays inside the free allowance.

## 3. Build the image locally (optional)

```
docker build -t networthy .
docker run --rm -p 8080:8080 --env-file .env networthy
```

CI builds the image on every pull request and checks that it starts and refuses
requests that are not signed in. Nothing is pushed from a pull request.

## 4. Database: Supabase (Done)

A Supabase project in **West US (Oregon)** (AWS `us-west-2`), used only as a PostgreSQL
database. Supabase's sign-in and storage are not used; NextAuth handles sign-in.

Two connection strings are kept in Secret Manager (never in the repo):

| Secret | Used by | Connection |
|---|---|---|
| `database-url` | the running app | transaction pooler, port 6543, ends with `?pgbouncer=true` |
| `database-url-migrate` | `prisma migrate deploy` | session pooler, port 5432 |

The pooler is used for both because Supabase's direct connection may be IPv6-only,
which Cloud Run might not reach.

**Passwords.** Use only letters and numbers (28+ characters). Any of `? # @ / : & + !`
must be URL-encoded in a connection string, and it is easier to avoid them. To store or
change a secret without showing it, put the one-line string in a Notepad file (no Enter
at the end), then:

```
gcloud secrets versions add database-url --project networthy-auth --data-file=C:\path\db1.txt
Remove-Item C:\path\db1.txt
```

Then disable the previous version:
`gcloud secrets versions disable N --secret=database-url --project networthy-auth`.

**Creating the tables and reference data** (run from the repository, with the secret read
in the command so it is never printed):

```
DATABASE_URL="$(gcloud secrets versions access latest --secret=database-url-migrate --project networthy-auth)" npx prisma migrate deploy
DATABASE_URL="$(gcloud secrets versions access latest --secret=database-url-migrate --project networthy-auth)" npx tsx prisma/seed-reference.ts
```

`seed-reference.ts` adds only the currencies and categories, with no demo account, and is
safe to run again. Do **not** run `prisma db seed` against Supabase: it adds the demo user.

**Public API lock-down.** Supabase exposes every table in the `public` schema through a
web API for anyone holding its public key. The migration `lock_down_public_api` turns on
row-level security for every table and removes the API roles' access, including for
tables added later. Also turn the Data API off in the Supabase dashboard (Project
Settings, then Data API) if it is on. To check:

```sql
select count(*) filter (where relrowsecurity), count(*) from pg_class
 where relnamespace = 'public'::regnamespace and relkind = 'r';   -- both numbers equal
```

A new table added in a later migration also gets row security from the default
privileges, but run the check above after adding one.

**Free plan.** Supabase pauses a free project after about a week without activity, and it
must be restored by hand from their dashboard. The free plan has no automatic backups:
take a manual dump now and then, for example
`pg_dump "<database-url-migrate>" -Fc -f backup.dump`. The paid plan adds daily backups.

## Still to do

Each item is a GitHub issue in the "M5: Move to GCP" milestone: the Supabase
remaining secrets (#73), the Cloud Run service (#74), the deploy
pipeline (#75), branch protection (#76), the scheduled rate update (#77), the
sign-up allowlist (#78), password-reset email (#79) and opening the site (#80).
