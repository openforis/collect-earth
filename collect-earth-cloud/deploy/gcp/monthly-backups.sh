#!/usr/bin/env bash
# Collect Earth Cloud — long-term copies of the database, beside Cloud SQL's own backups (DEPLOY.md, "Backups").
#
# Cloud SQL keeps 7 daily backups and 7 days of point-in-time recovery: a mistake noticed after a week is beyond them.
# This script adds a monthly copy kept a year (by default), in a Cloud Storage bucket of the same project and region:
#   1. creates the bucket (no public access; each copy is a file of its own, named after its date and time, deleted
#      once it is older than --keep-months);
#   2. lets the database server write to it;
#   3. makes a first copy now;
#   4. with --schedule, asks Cloud Scheduler to make one on the 1st of every month at 03:00 UTC. Scheduler starts the
#      Cloud Workflows workflow monthly-backup.workflow.yaml (this enables the Workflows API): it names the file,
#      waits for the export and tries again up to 3 times; a copy that still fails shows as a failed execution
#      (DEPLOY.md, "Backups", says how to be emailed about it).
# Run it again at any time: what exists is kept, and it makes one more copy. It changes nothing in the server or its
# database.
#
# NOT YET RUN: written without access to Google Cloud. Check its first run (the bucket, the first copy, the
# scheduler job) in the console, start the job once by hand (DEPLOY.md, "Backups"), and restore a copy once, as
# DEPLOY.md's restore drill says.
#
#   deploy/gcp/monthly-backups.sh --project <PROJECT> [--region <the database's region>] [--keep-months 12] [--schedule]
set -Eeuo pipefail

SQL_INSTANCE=ce-cloud-db
DB_NAME=collect_earth_cloud
SCHEDULER_SA=ce-backup-scheduler
PROJECT=""
REGION=""
KEEP_MONTHS=12
SCHEDULE=false
while [[ $# -gt 0 ]]; do
  case "$1" in
    --project) PROJECT="$2"; shift 2 ;;
    --region) REGION="$2"; shift 2 ;;
    --keep-months) KEEP_MONTHS="$2"; shift 2 ;;
    --schedule) SCHEDULE=true; shift ;;
    -h|--help) sed -n '2,21p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1 (see --help)" >&2; exit 2 ;;
  esac
done
[[ -n "$PROJECT" ]] || { echo "Give the Google Cloud project: --project <PROJECT>" >&2; exit 2; }
[[ "$KEEP_MONTHS" =~ ^0*[1-9][0-9]*$ ]] || { echo "--keep-months must be a whole number of months" >&2; exit 2; }
KEEP_MONTHS=$((10#$KEEP_MONTHS))  # base 10: bash reads 08 as octal
command -v gcloud >/dev/null || { echo "gcloud is needed (Cloud Shell has it)" >&2; exit 2; }
[[ -n "$REGION" ]] || REGION="$(gcloud sql instances describe "$SQL_INSTANCE" --project="$PROJECT" --format='value(region)')"

BUCKET="gs://${PROJECT}-ce-backups"
# Named as the workflow names its copies: Cloud SQL refuses to export over an existing file
COPY="$BUCKET/${SQL_INSTANCE}-$(date -u +%Y-%m-%dT%H%M%S).sql.gz"
KEEP_DAYS=$((KEEP_MONTHS * 31))

echo "1. The bucket $BUCKET (region $REGION), copies kept $KEEP_MONTHS months"
if ! gcloud storage buckets describe "$BUCKET" --project="$PROJECT" >/dev/null 2>&1; then
  gcloud storage buckets create "$BUCKET" --project="$PROJECT" --location="$REGION" \
    --uniform-bucket-level-access --public-access-prevention
fi
LIFECYCLE="$(mktemp)"
trap 'rm -f "$LIFECYCLE"' EXIT
cat >"$LIFECYCLE" <<EOF
{"rule": [{"action": {"type": "Delete"}, "condition": {"age": $KEEP_DAYS}}]}
EOF
gcloud storage buckets update "$BUCKET" --lifecycle-file="$LIFECYCLE"

echo "2. The database server may write to it"
SQL_SA="$(gcloud sql instances describe "$SQL_INSTANCE" --project="$PROJECT" --format='value(serviceAccountEmailAddress)')"
gcloud storage buckets add-iam-policy-binding "$BUCKET" --member="serviceAccount:$SQL_SA" --role=roles/storage.objectAdmin >/dev/null

echo "3. A first copy now (a few minutes; the server keeps working meanwhile)"
gcloud sql export sql "$SQL_INSTANCE" "$COPY" --database="$DB_NAME" --project="$PROJECT"

if [[ "$SCHEDULE" == true ]]; then
  echo "4. A copy on the 1st of every month, 03:00 UTC (Cloud Scheduler)"
  gcloud services enable cloudscheduler.googleapis.com workflows.googleapis.com --project="$PROJECT"
  SA="$SCHEDULER_SA@$PROJECT.iam.gserviceaccount.com"
  if ! gcloud iam service-accounts describe "$SA" --project="$PROJECT" >/dev/null 2>&1; then
    gcloud iam service-accounts create "$SCHEDULER_SA" --project="$PROJECT" --display-name="Collect Earth Cloud monthly backup"
  fi
  # This account starts the workflow, which runs as it. Exporting needs cloudsql.instances.export: Cloud SQL Admin
  # has it. A custom role with that one permission is narrower, for whoever prefers to make it and give it to this
  # account instead.
  gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$SA" --role=roles/cloudsql.admin --condition=None >/dev/null
  gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$SA" --role=roles/workflows.invoker --condition=None >/dev/null
  gcloud workflows deploy ce-monthly-backup --location="$REGION" --project="$PROJECT" --service-account="$SA" \
    --source="$(dirname "$0")/monthly-backup.workflow.yaml" \
    --set-env-vars="BUCKET=${BUCKET#gs://},INSTANCE=$SQL_INSTANCE,DB=$DB_NAME"
  BODY='{}'
  URL="https://workflowexecutions.googleapis.com/v1/projects/$PROJECT/locations/$REGION/workflows/ce-monthly-backup/executions"
  # Retried only when the workflow cannot be started; the workflow retries the export itself
  RETRY=(--max-retry-attempts=3 --min-backoff=10m --max-backoff=1h)
  if gcloud scheduler jobs describe ce-monthly-backup --location="$REGION" --project="$PROJECT" >/dev/null 2>&1; then
    gcloud scheduler jobs update http ce-monthly-backup --location="$REGION" --project="$PROJECT" \
      --schedule="0 3 1 * *" --time-zone=UTC --uri="$URL" --http-method=POST --message-body="$BODY" \
      --update-headers=Content-Type=application/json --oauth-service-account-email="$SA" "${RETRY[@]}"
  else
    gcloud scheduler jobs create http ce-monthly-backup --location="$REGION" --project="$PROJECT" \
      --schedule="0 3 1 * *" --time-zone=UTC --uri="$URL" --http-method=POST --message-body="$BODY" \
      --headers=Content-Type=application/json --oauth-service-account-email="$SA" "${RETRY[@]}"
  fi
fi

echo "Done. The copies: gcloud storage ls $BUCKET"
