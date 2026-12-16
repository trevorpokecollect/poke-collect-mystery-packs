#!/bin/sh
# Draft cardbit.com (Trevor, Dec 5 2026: "a draft website like how Shopify does it"). Runs ONLY in a Railway
# environment of cardbit-mystery-packs that is NOT the live `site` environment, on a forked copy of the site
# database, behind the coming-soon gate (open with ?preview=<CARDBIT_PREVIEW_KEY>).
# Everything that reaches the outside world is cut off here, whatever the environment's variables say:
# no Stripe/Coinflow payments (except Stripe TEST mode via DRAFT_STRIPE_*, below), no Klaviyo email/SMS, no Discord, no Shippo labels or webhooks, no Card Broker
# calls, no ad pixels or server-side conversions, no founder backfill. Email goes only to CARDBIT_DRAFT_MAIL_ONLY.
set -eu
if [ "${RAILWAY_PROJECT_ID:-}" != "c64fd4e8-87ee-486c-add4-e19daa64cbfc" ]; then
  echo "The draft site runs only in the cardbit-mystery-packs project." >&2; exit 1
fi
if [ "${RAILWAY_ENVIRONMENT_ID:-}" = "4356cf43-d584-4844-981f-dd6276eed503" ] || [ "${RAILWAY_ENVIRONMENT_NAME:-}" = "site" ] || [ "${RAILWAY_ENVIRONMENT_NAME:-}" = "production" ]; then
  echo "The draft site never runs in the live site or production environment." >&2; exit 1
fi
if [ "${CARDBIT_DRAFT_SITE:-}" != "on" ]; then
  echo "Set CARDBIT_DRAFT_SITE=on for a draft environment." >&2; exit 1
fi
case "${DATABASE_URL:-}" in
  *postgres*) ;;
  *) echo "The draft needs its own Postgres (DATABASE_URL)." >&2; exit 1 ;;
esac
# A forked environment reaches its OWN copy of the database only over its private network (*.railway.internal).
# A public proxy address could be the live database, so the draft refuses to start on one.
for u in "${DATABASE_URL:-}" "${DATABASE_DIRECT_URL:-}"; do
  [ -z "$u" ] && continue
  host=$(printf '%s' "$u" | sed -E 's#^[a-z]+://[^@]*@([^:/?]+).*#\1#')
  case "$host" in
    *.railway.internal) ;;
    *) echo "The draft only uses a database on its own private network (got $host)." >&2; exit 1 ;;
  esac
done
for v in SITE_STRIPE_SECRET_KEY SITE_STRIPE_PUBLISHABLE_KEY SITE_STRIPE_WEBHOOK_SECRET SITE_STRIPE_LIVE_APPROVED \
  STRIPE_SECRET_KEY CARDBIT_STRIPE_LIVE_APPROVED COINFLOW_API_KEY COINFLOW_WEBHOOK_SECRET COINFLOW_MERCHANT_ID \
  KLAVIYO_PRIVATE_KEY KLAVIYO_EMAIL_LIST_ID KLAVIYO_WAITLIST_LIST_ID KLAVIYO_SMS_LIST_ID CARDBIT_DESK_SECRET MARKET_VERIFY_SECRET CRON_SECRET \
  DISCORD_BOT_TOKEN DISCORD_PULLS_WEBHOOK_URL DISCORD_CLIENT_SECRET DISCORD_DROPS_WEBHOOK_URL DISCORD_GIVEAWAY_WEBHOOK_URL DISCORD_ADVENT_WEBHOOK_URL \
  SHIPPO_API_TOKEN SHIPPO_LIVE_API_TOKEN SHIPPO_WEBHOOK_TOKEN EASYPOST_API_KEY EASYPOST_WEBHOOK_SECRET EASYPOST_WEBHOOK_TOKEN \
  CARDBROKER_API_KEY CARDBROKER_API_URL CARDBIT_SITE_INTAKE_SECRET PC_BUYLIST_SECRET SUPPORT_TASKS_SECRET SLAB_RENDER_WORKER_TOKEN \
  CARDBIT_SITE_META_PIXEL_ID CARDBIT_SITE_META_CAPI_TOKEN CARDBIT_SITE_TIKTOK_PIXEL_ID \
  CARDBIT_SITE_GOOGLE_ADS_ID CARDBIT_SITE_GOOGLE_ADS_LEAD_LABEL CARDBIT_SITE_GOOGLE_ADS_PURCHASE_LABEL \
  SITE_FOUNDING_STARTER_BACKFILL SITE_EARLY_BUYBACK CARDBIT_GIVEAWAY_KLAVIYO_PRIVATE_KEY CARDBIT_GIVEAWAY_RESEND_API_KEY APPLE_PRIVATE_KEY SHOPIFY_API_KEY SHOPIFY_API_SECRET; do
  unset "$v"
done
if [ -z "${CARDBIT_DRAFT_MAIL_ONLY:-}" ]; then unset CARDBIT_SITE_RESEND_API_KEY; fi
# Stripe TEST mode only (Trevor, Dec 5 2026: test purchases without real charges). DRAFT_STRIPE_* must be test-mode keys
# (sk_test_/rk_test_, pk_test_, whsec_ from a test-mode webhook pointed at this draft); anything else is ignored.
case "${DRAFT_STRIPE_SECRET_KEY:-}" in
  sk_test_*|rk_test_*)
    case "${DRAFT_STRIPE_WEBHOOK_SECRET:-}" in
      whsec_*)
        export SITE_STRIPE_SECRET_KEY="$DRAFT_STRIPE_SECRET_KEY" SITE_STRIPE_WEBHOOK_SECRET="$DRAFT_STRIPE_WEBHOOK_SECRET"
        case "${DRAFT_STRIPE_PUBLISHABLE_KEY:-}" in pk_test_*) export SITE_STRIPE_PUBLISHABLE_KEY="$DRAFT_STRIPE_PUBLISHABLE_KEY" ;; esac
        echo "Draft: Stripe TEST mode on (no real charges)." ;;
    esac ;;
esac
unset DRAFT_STRIPE_SECRET_KEY DRAFT_STRIPE_WEBHOOK_SECRET DRAFT_STRIPE_PUBLISHABLE_KEY
# Draft-only support-tasks secret (Mail Day automation tests). Never the live SUPPORT_TASKS_SECRET.
if [ "${#DRAFT_SUPPORT_TASKS_SECRET}" -ge 32 ]; then export SUPPORT_TASKS_SECRET="$DRAFT_SUPPORT_TASKS_SECRET"; echo "Draft: support-tasks endpoint on (draft secret)."; fi
unset DRAFT_SUPPORT_TASKS_SECRET
# The Shopify library needs values at start-up; the draft never calls Shopify, so these are placeholders.
export SHOPIFY_API_KEY=draft-disabled
export SHOPIFY_API_SECRET=draft-disabled
export CARDBIT_SITE=on
export DAILY_SCHEDULER=off
export CARDBIT_WAITLIST=on
export COINFLOW_ENV=sandbox
export KLAVIYO_SYNC=off
export SITE_DISCORD_PULLS=off
export SITE_DISCORD_ROLES=off
export SITE_TRACKING_SYNC=off
export CARDBIT_SITE_INDEXING=off
export SITE_REVIEW_ASK=off
# Draft pools stay as staged (no hourly restock/rebalance moving cards); background mail-outs stay off.
export SITE_AUTO_RESTOCK="${DRAFT_AUTO_RESTOCK:-off}"
export SITE_AUTO_REBALANCE=off
export SITE_GIFT_DELIVERY=off
export SITE_GIFT_PACKS_CLOCK=off
export SITE_WANT_ALERTS=off
export SITE_WELCOME_EXPIRY=off
export SITE_FOUNDING_BACKFILL=off
export SITE_NEXUS_ALERTS=off
export SITE_LEDGER_CHECK=off
export SITE_SLAB_AUTO_RENDER=off
export SITE_CHAT_TIPS=off
if [ -n "${DATABASE_DIRECT_URL:-}" ]; then
  DATABASE_URL="$DATABASE_DIRECT_URL" npm run setup
else
  npm run setup
fi
if [ "${DRAFT_SEED_BOX_HUNT:-}" = "on" ]; then node scripts/draft/seed-box-hunt.mjs || true; fi
if [ -n "${DRAFT_SEED_MAILDAY:-}" ]; then node scripts/draft/seed-mailday.mjs || true; fi
if [ -n "${DRAFT_SEED_EXPORT:-}" ]; then node scripts/draft/seed-export.mjs || true; fi
if [ -n "${DRAFT_SEED_EVENTS:-}" ]; then node scripts/draft/seed-events.mjs || true; fi
if [ -n "${DRAFT_SEED_PREVIEW_SESSION:-}" ]; then node scripts/draft/seed-preview-account.mjs || true; fi
exec node scripts/site/serve.mjs build/server/index.js
