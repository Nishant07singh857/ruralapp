# Cron scheduler (GitHub Actions)
Render cron is paid/commented out in render.yaml. Add workflow file
`.github/workflows/cron-tick.yml` (needs a token with workflow scope
or repo owner UI) with schedule */15 * * * *, secrets CRON_SECRET +
APP_BASE_URL, step: node scripts/cron-tick.mjs. Until then refill/
settlement/cleanup ticks do not run automatically.
