# 36C local development on Windows

Use Git and Node.js 22 or newer. If you don't already have the repository:

```powershell
git clone https://github.com/YungZanji/alliance-tracker.git
cd alliance-tracker
```

If you received the setup patch, extract the ZIP and run this from the repository root (use the actual extracted path):

```powershell
git apply --check "C:\path\to\36c-local-dev.patch"
git apply "C:\path\to\36c-local-dev.patch"
```

Open this repository folder in your local Codex workspace. In its terminal:

```powershell
cd cloudflare
npm install
npm run dev:36c
```

Open http://localhost:8787. Enter demo UID `3600000000000001` for the member view.
Leave the PIN field blank for that demo member session. To open Admin for the
first time, use the same UID with the generated `password` from
`cloudflare/.36c-local/credentials.json` in the PIN field. In **Admin → Security
& Activity → Owner sign-in**, use the current password to set a six-digit PIN
for subsequent Admin sign-ins.
The local database has synthetic Power readings and can accept test uploads.
Keep the terminal running. After editing source, stop with Ctrl+C, run
`npm run dev:36c` again to rebuild, and refresh the page. No GitHub push is needed.

The generated config and credentials are separate from production. The database
persists between runs in `cloudflare/.36c-local/state`. Keep deployment and
production upload tokens out of the local setup. If testing desktop uploads, use a separate desktop
profile or settings for localhost and use the generated `uploadToken`; restore
your production settings before sending real captures.

## Preview production data from a Cloudflare MCP snapshot

Ask Codex to refresh the 36C snapshot through the Cloudflare MCP connection.
The refresh reads Power, roster, and Duel records from `alliance-tracker-36c-db`
and replaces `cloudflare/.36c-local/mcp-snapshot.json` after the pull completes.
The snapshot omits production credentials, sessions, and login audit data.
The banner shows the pull time. Restart the dev server from `cloudflare` to
load the latest saved copy:

```powershell
npm.cmd run dev:36c -- --snapshot
```

Use the demo UID with a blank PIN for a member session, or with the owner PIN
for an Admin session. Test saves go to the local
demo database. To see those saves, restart with `npm.cmd run dev:36c`.

### Invite members and recover access locally

In snapshot mode, sign in with the demo UID and owner credential, then open
**Admin → Member Access → Invitations**. Issue a PIN for one approved
member or generate PINs for all members who still need an invitation. Temporary
PINs contain six digits and expire five days after issuance.

Each invitation has separate buttons to copy personalized instructions, the main
site link, the member's UUID, and the temporary PIN in that order. Copy the PINs
before leaving the panel. Use
**Mark sent** after delivering the messages manually. The tracker stores PIN
verifiers and displays newly generated codes only in the issuing panel.

The invitation queue lists delivery and temporary PIN status separately. An
invitation can be marked sent and later expire. **Activated** means the member
set a personal PIN. **Marked sent** reflects the administrator's delivery record.
Use the search and filters to find specific members or statuses.

For bulk work, click **Select not issued** to select members in the filtered
queue who have never had an invitation. With no group selected, generation uses
all members who have never had an invitation. Issued members stay in the queue
after expiry. To replace a PIN for a member who hasn't activated, click the
member's name, choose **Reissue PIN**, and confirm. The old PIN stops working
and the new PIN gets its own five-day window.
Generate temporary PINs, then click **Export Message Lab JSON** before leaving
Admin. The file contains four separate messages per member in Message Lab's
version 1 format: instructions, link, UUID, and temporary PIN. The export
includes only current, unsent PINs available in the open panel. It leaves the
delivery status as-is.

In Player Message Lab, load a player snapshot with those UIDs, then choose
**Load message plan JSON…** under **Recipient list** to review the drafts.
The downloaded plan contains temporary PINs. Keep it private.

At sign-in, the member enters their Last Z Player UID in **Username (UUID)** and
pastes the temporary PIN. They then choose and confirm a private six-digit PIN.
The setup form carries the username and new PIN together for password managers.

Under **Recovery**, issue a new 24-hour PIN for an activated member. Using it to
save a private PIN ends the member's previous sessions. A snapshot refresh
revokes local member access for players who leave the approved roster. Demo
sign-in, member credentials, sessions, and test saves use local D1.

## Live read-only preview

Create a dedicated Cloudflare API token with **Account → D1 → Read** for the
account that owns `alliance-tracker-36c-db`. Save only the token in the ignored
file `cloudflare/.36c-local/live-read-token.txt`. Keep the token out of chat and
source control. From `cloudflare`, run:

```powershell
npm.cmd run dev:36c -- --live-read
```

Power Rankings, the Power roster in Admin, and Alliance Duel history fetch
current production data when requested. Use the same generated demo credentials.
The demo identity has no production player match for personal Power charts.
Sign-in, sessions, and test saves use local D1 in both modes. Restart with
`npm.cmd run dev:36c` to see the local test saves and restore demo-only reads.

Local development uses a localhost server. Alliance members still use the live
website, and publishing a reviewed release remains a separate action. Tell
Codex: “Make and test changes locally. Only push or deploy when I ask.”
