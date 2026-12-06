# 36C / State 261 initial deployment

Domain: https://36c.state261.app
Worker: alliance-tracker-36c
D1: alliance-tracker-36c-db
Branch: feature/36c-state261

## Member access

The owner uses the same **Username (UUID)** and **PIN** form as members. At
first, use the existing owner password in the PIN field and set a six-digit
PIN in **Admin → Security & Activity → Owner sign-in**. From that point on,
use the owner PIN. The same Admin section has **View as member**. It ends the
current Admin session and returning to Admin requires signing in again.

Open **Admin → Member Access → Invitations** to issue five-day PINs to approved roster members. The
owner account is excluded from the member queue. Existing players with UID-only
access can keep signing in until their invitation is issued. After issuance,
they use the temporary PIN to set a personal PIN. Activating a personal PIN or
completing recovery revokes previous player sessions.

Use **Select not issued** before a group rollout and export the Message Lab
JSON from the issuing tab before leaving it. Issuing and exporting PINs do not
send messages. Replace an expired invitation with **Reissue PIN**. Use
**Recovery** for a player who already set a personal PIN.

## Roster access and Sunday Growth

On the Windows capture app, set Cloud Sync to `https://36c.state261.app/api/sync`
and use **Pull + Sync Duel / 36C Growth**. It verifies and uploads Duel first,
then reads the current 36C roster. On game Sundays it also reads player Growth
stats. Each Sunday keeps the latest capture. Game Sunday runs from 7 p.m.
Sunday to 7 p.m. Monday in Vancouver (02:00 UTC on Monday to 02:00 UTC on
Tuesday). A Duel ranking or an imported Power file alone does not change access.

Admin Overview separates current members from accounts with sign-in enabled.
The roster sync pauses access when someone leaves, signs out their open sessions,
and preserves their PIN and historical scores. They can sign in again when a
new roster contains them. The **Pause access** and **Restore access** controls
in **Admin → Member Access** manage a separate manual pause that survives roster
syncs. New members can be invited from this queue. Their accounts do not start
with UID-only access.

## This first stage
A separate branded build of the latest portal and its schema. WDZ sources,
deployment workflow, D1 and desktop settings remain unchanged. Public preview is
available at /#preview. The production database starts without player records,
history, credentials, or sessions. Only the three default event weights are seeded.
Captures and admin writes are explicitly disabled until identity setup is complete.
The website is not ready for normal tracking yet; the preview can be reviewed.

## Deploy
1. Merge this branch, or run its workflow on this branch if GitHub exposes it.
   GitHub exposes new manual workflows once they exist on the default branch.
2. Existing CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID secrets must authorize
   Workers, D1, and Workers custom domains for the account containing state261.app.
   Do not paste secrets into chat. A token without access to state261.app must be
   adjusted in GitHub/Cloudflare before attachment can succeed.
3. Run Deploy 36C tracker. Enable create_database only for initial provisioning.
   If the database exists already, inspect it before running; this is not a reset.
4. Verify /api/health identifies 36c-261 and uploadsEnabled is false.
5. Open /#preview. Do not point an unchanged desktop uploader at this site.

## Next stage before first capture
Confirm the 36C alliance game ID, administrator UID, first tracking date and Duel
cycle anchor using a new game capture. Add per-profile desktop storage and token,
configure server identity checks, provision a unique admin credential, and create
the new active season. Enable uploads only after WDZ-session rejection and 36C
Duel/Glory War/SVS tests pass. The URL alone is insufficient to repurpose the
existing WDZ capture app.

## Schema provenance
build-clean-baseline.py executes only CREATE/ALTER/DROP statements from legacy
migrations against an in-memory SQLite database, exports final schema, and
asserts every table is empty. It never runs WDZ data backfills. The clean migration
directory is separate from the WDZ migration chain. Future shared migrations
must be deliberately ported; do not point 36C at the legacy directory.
