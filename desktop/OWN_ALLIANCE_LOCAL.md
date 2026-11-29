# Own Alliance Power — local-only iteration (1.8.6)

## Run it

Install the new Windows build, launch Alliance Tracker, and use **Overview →
ALLIANCE POWER / ROSTER · LOCAL ONLY**. The existing Duel and Glory buttons retain
their existing behavior. This feature never calls CloudClient or a messaging API.

The monitored default is 36C, State 261, exact alliance ID
`0beb659cf5274a96952d91401ae41698`. An explicitly configured ID is saved separately
from the cloud endpoint. The scan never silently follows the account to another
alliance. Keep Last Z active. Close other tools that attach to its process.

**Pull roster + power** uses the one existing attachment/main-thread queue:
`al.rank(exactAllianceId)`, then `get.new.user.info(exactUid)` for validated roster
members. Batches are bounded at 20, with a four-second response window, a
half-second pause and one retry for unresolved profiles. Roster timeout is 15
seconds per attempt, at most two attempts. Stop saves a partial local session.
A restart/detach needs a fresh capture, not a second simultaneously attached tool.

**Import mining JSONL** streams matching `alliance_id` records only. Import older
files first to build comparisons, then newer ones. It keeps `minedAt`, exact UID
strings, names and source values. It never imports unrelated state records.
Imported field coverage is not proof that a historical mining roster was complete.

## Local outputs

Each session ZIP includes a `power` directory:

- `alliance-members.json`: accepted roster or matching imported member records.
- `member-uids.txt`: deduplicated exact UID strings.
- `player-profiles.jsonl`: keyed response envelopes and raw profiles, including
  explicit no-response, incomplete and unrequested results.
- `alliance-power.json`: separate roster/profile values, migration positions,
  metric coverage, membership mismatches and weekly comparisons.
- `activation-recipients.json`: names/UIDs requiring review; NOT an activation
  credential export and NOT a sendable Message Lab plan.

Live raw responses remain in the normal session recorder. A failed roster does
not replace the previous valid roster. A missing profile means unknown, not zero
power or a deleted account. Profile alliance mismatches are marked and excluded
from migration ranking and recipient candidates. A departed UID remains in old
captures. Absence from a later roster is labeled unseen, not a proven departure.

The table displays roster power/role separately from profile power, maximum
power, building, science, army, hero, tank, migration power and kills. Profile
fields not returned remain unknown. Migration positions use competition ranks
(1, 1, 3 for ties) within known, matching observations, not official game ranks.
UIDs remain strings, including values larger than JavaScript's safe integer range.

Comparisons cover up to four weeks, matching observations within 3.5 days of each
weekly target and no more than 28 days old. Actual baseline timestamps are shown.
Only like-for-like non-null profile fields for shared UIDs are subtracted;
negative changes are allowed. No baseline means no invented delta. Immutable
session/history files are retained locally; this iteration does not delete
archives or upload historical power data.

## Local evidence and limits

The supplied November 12 scans each contain 99 exact-ID 36C records, and November
20 contains 98. All matched rows have the requested component powers and kills.
There are 54 shared UIDs between the first and last files. The importer and
weekly comparison were exercised against those files. Private full datasets are
not committed to GitHub.

The request bridge, UID correlation, batching and local exports have offline
checks. Windows CI constructs/resizes all pages. Actual live `al.rank` and profile
requests from this new integration still need one on-PC trial; no game is
available in the build environment. Command + returned UID + arrival window
correlation cannot distinguish every delayed response from an earlier request.
A scan is not an atomic snapshot. Roster completeness remains explicitly unknown.

## PIN and messaging follow-up (not activated)

After a fresh roster capture, build server-issued, unique, expiring activation
links bound to those UIDs, with restricted first-time setup sessions. Enable
six-digit PIN hashing, distributed throttling, session invalidation and
administrator recovery before changing authentication. Add admin controls for
activation status, link reissue/revocation, unlock, PIN reset and audit events.
Existing UID sessions must not bypass that gate; administrator-secret login
remains separately protected. None of these website changes ship in this local
capture iteration.

`own_alliance.build_message_plan` prepares the supplied Message Lab format:
`{"version":1,"messages":[{"uid":"...","body":"..."}]}`. It requires a unique
real 36C HTTPS link per recipient and a template containing `{activation_link}`;
`{name}` and `{first_name}` are supported. It validates the 1,000-message and
2,000,000-byte bounds. No links are generated and no messages are sent here.
A future authenticated administrator export must generate real credentials
server-side and require recipient/body review before using the separate sender.
