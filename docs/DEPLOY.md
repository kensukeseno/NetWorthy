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

## 5. Secrets and the app's service account (Done, except the email password)

Every secret lives in Secret Manager. None is in the repository, the image or a workflow file.

| Secret | Holds | Read by |
|---|---|---|
| `database-url` | app database connection (pooled) | the app |
| `database-url-migrate` | migration connection | the deploy pipeline only |
| `nextauth-secret` | signs sign-in sessions | the app |
| `google-client-id` | Google sign-in client ID | the app |
| `google-client-secret` | Google sign-in client secret | the app |
| `allowed-emails` | emails allowed to sign up and sign in, separated by commas | the app |
| email password | password-reset email provider | the app (added with #79) |

The Cloud Run service runs as `networthy-app@networthy-auth.iam.gserviceaccount.com`. It can
read only the secrets marked "the app" above. Give it a new one with:

```
gcloud secrets add-iam-policy-binding NAME --project networthy-auth \
  --member="serviceAccount:networthy-app@networthy-auth.iam.gserviceaccount.com" \
  --role=roles/secretmanager.secretAccessor --condition=None
```

**Rotating a secret.** Add a new version, redeploy (Cloud Run reads `latest` when it
starts), then disable the old version.

- `nextauth-secret`: rotating it signs everyone out. Generate a new one without showing it:
  `node -e "process.stdout.write(require('crypto').randomBytes(48).toString('base64'))" | gcloud secrets versions add nextauth-secret --project networthy-auth --data-file=-`
- Database passwords: reset in Supabase (Project Settings, then Database), then store the new
  strings as described in section 4.
- Google sign-in: Google no longer shows an existing secret. In the console (APIs & Services,
  then Credentials, then the OAuth client) use **Add secret**, store the new value in
  `google-client-secret`, redeploy, then delete the old secret in Google's console.

## 6. Deploy pipeline (GitHub Actions)

`.github/workflows/deploy.yml` runs on every merge to `main` (never on pull requests):
build the image, push it to Artifact Registry, run `prisma migrate deploy` against Supabase,
then deploy to Cloud Run. Steps run in that order, so if the image build or the migration
fails, nothing is deployed and the running version is untouched. If the new version fails
to start, Cloud Run keeps sending traffic to the previous one.

**No key is stored anywhere.** GitHub proves its identity to Google with Workload Identity
Federation. Only workflows from `kensukeseno/NetWorthy` on the `main` branch are accepted.

Created once, with these commands (Done):

```
gcloud iam workload-identity-pools create github --location=global --project networthy-auth
gcloud iam workload-identity-pools providers create-oidc github-actions \
  --location=global --workload-identity-pool=github --project networthy-auth \
  --issuer-uri=https://token.actions.githubusercontent.com \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
  --attribute-condition="assertion.repository=='kensukeseno/NetWorthy' && assertion.ref=='refs/heads/main'"
gcloud iam service-accounts create networthy-deployer --project networthy-auth

D=networthy-deployer@networthy-auth.iam.gserviceaccount.com
A=networthy-app@networthy-auth.iam.gserviceaccount.com
gcloud projects add-iam-policy-binding networthy-auth --member=serviceAccount:$D --role=roles/run.admin --condition=None
gcloud artifacts repositories add-iam-policy-binding networthy --location=us-west1 --project networthy-auth --member=serviceAccount:$D --role=roles/artifactregistry.writer
gcloud iam service-accounts add-iam-policy-binding $A --project networthy-auth --member=serviceAccount:$D --role=roles/iam.serviceAccountUser
gcloud secrets add-iam-policy-binding database-url-migrate --project networthy-auth --member=serviceAccount:$D --role=roles/secretmanager.secretAccessor --condition=None
gcloud iam service-accounts add-iam-policy-binding $D --project networthy-auth --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/873669796875/locations/global/workloadIdentityPools/github/attribute.repository/kensukeseno/NetWorthy"
```

The deployer can deploy to Cloud Run, push images, act as the app's account, and read only
`database-url-migrate`. It cannot read the app's secrets.

**The service** is created by the first deploy, as `networthy` in `us-west1`, running as
`networthy-app`. It scales to zero, runs at most 2 instances, and is **private**: only
signed-in Google accounts with permission can reach it. To open it in a browser while it is
private:

```
gcloud run services proxy networthy --region us-west1 --project networthy-auth
```

(then open http://localhost:8080; sign-in will not fully work through the proxy because the
sign-in address differs, but the pages load). #80 makes it public when everything is ready.

**To roll back**, send traffic to an earlier revision:
`gcloud run services update-traffic networthy --to-revisions=REVISION=100 --region us-west1 --project networthy-auth`
(list them with `gcloud run revisions list --service networthy --region us-west1 --project networthy-auth`).

## 7. Sign-up allowlist

Only emails in the `allowed-emails` secret can sign up or sign in, by password or with Google.
The list is a secret, not a setting in the repository, because the repository is public.
It is compared without regard to capital letters. On the hosted site an **empty list allows
nobody** (a missing list must never leave the site open); in development an empty list
allows everyone.

To add or remove people, put the full new list (comma-separated, one line, no Enter at the end)
in a Notepad file and run:

```
gcloud secrets versions add allowed-emails --project networthy-auth --data-file=C:\path\emails.txt
Remove-Item C:\path\emails.txt
```

Then redeploy so the running service picks it up (merge any change to `main`, or run
`gcloud run services update networthy --region us-west1 --project networthy-auth --update-secrets ALLOWED_EMAILS=allowed-emails:latest`).
Removing someone stops them signing in from then on, but does not delete their data.

## 8. Branch protection (Done)

A GitHub ruleset named **Protect main** (Settings, then Rules, then Rulesets) applies to `main`:

- Changes must come through a pull request. No approving review is required, because there is
  one developer. Direct pushes are refused, for everyone including the owner.
- The `build` check (lint, type-check, tests, build and the container check) must pass before merging.
- `main` cannot be deleted or force-pushed.

Because every merge to `main` deploys, this keeps a broken change from being deployed.
There are no bypass users. To change the rules in an emergency, edit or switch off the
ruleset in GitHub, then switch it back on.

It was created with `gh api repos/kensukeseno/NetWorthy/rulesets --method POST --input ruleset.json`
using a rule list of: deletion, non_fast_forward, pull_request (0 approvals) and
required_status_checks (context `build`). Two older rulesets (MainBranchProtect and
MainBranchCodeReview) are switched off and apply to no branch. They date from when the project had
a team; the second one requires an approving review, so do not switch it on.

## 9. Daily exchange-rate update

Cloud Scheduler job `update-rates` (region `us-west1`) calls `POST /api/cron/rates` every day at
17:30 Europe/Berlin, shortly after the European Central Bank publishes its rates. The endpoint
fetches every day since the oldest balance and stores what is missing.

**Who may call it.** Only the scheduler. Each call carries a Google identity token for the
`networthy-scheduler` account. The app checks Google's signature, that the token was made for
the app's address, and that its email is the one in `CRON_SERVICE_ACCOUNT`. If that setting is
missing, every call is refused, so the endpoint is safe even once the site is public.

**If it fails** (the rate service is down, say), stored rates stay as they are, the error is
written to the Cloud Run logs and the scheduler records the run as failed. The dashboard still
works and tries to fetch missing rates itself when opened, so a missed day is made up.

Created with:

```
gcloud iam service-accounts create networthy-scheduler --project networthy-auth
gcloud run services add-iam-policy-binding networthy --region us-west1 --project networthy-auth \
  --member=serviceAccount:networthy-scheduler@networthy-auth.iam.gserviceaccount.com --role=roles/run.invoker
gcloud scheduler jobs create http update-rates --location us-west1 --project networthy-auth \
  --schedule="30 17 * * *" --time-zone="Europe/Berlin" --http-method=POST \
  --uri=https://networthy-873669796875.us-west1.run.app/api/cron/rates \
  --oidc-service-account-email=networthy-scheduler@networthy-auth.iam.gserviceaccount.com \
  --oidc-token-audience=https://networthy-873669796875.us-west1.run.app \
  --attempt-deadline=120s --max-retry-attempts=3
```

(The `run.invoker` grant is needed only while the service is private.) Run it now with
`gcloud scheduler jobs run update-rates --location us-west1 --project networthy-auth`, and read
the result with `gcloud run services logs read networthy --region us-west1 --project networthy-auth --limit 20`.

## Still to do

Each item is a GitHub issue in the "M5: Move to GCP" milestone: password-reset email (#79)
and opening the site (#80).
