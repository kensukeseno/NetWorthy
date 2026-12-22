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

## Still to do

Each item is a GitHub issue in the "M5: Move to GCP" milestone: the Supabase
database (#72), Secret Manager (#73), the Cloud Run service (#74), the deploy
pipeline (#75), branch protection (#76), the scheduled rate update (#77), the
sign-up allowlist (#78), password-reset email (#79) and opening the site (#80).
