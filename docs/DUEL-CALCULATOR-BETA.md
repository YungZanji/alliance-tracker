# 36C Points Calculator beta

The calculator is built into the 36C release. Open **Points Calculator · Beta** after **Alliance Duel** in the desktop navigation or phone menu.

## Member workflow

1. Add warehouse screenshots and scan them on your device. The progress indicator tracks the batch. Overlapping tiles are counted once, incomplete tiles are skipped, and conflicting counts stay in review.
2. Apply reviewed tiles to **My warehouse**. Correct any quantities under **Edit warehouse counts** and use **Submit warehouse to leaders** when ready. Only the inventory counts and revision are submitted.
3. Scroll to **Plan your Duel points** to choose a day and adjust quantities and point bonuses. The Solo Zombie Creep and Rally Zombie Boomer level selectors retain any counts entered at other levels.

## Admin workflow

Open **Admin → Warehouses**, choose a Duel day, or search for a member. The list uses the member’s latest counts and current saved bonuses. Open a member to inspect their counts, all six day estimates, and submission history. Past revisions use the bonuses captured when submitted. A backfilled revision has no historical bonus snapshot and shows base points. Estimates are per day, so shared inventory can appear in more than one estimate.

## Release scope

Cloudflare’s 36C workflow applies migrations before publishing the Worker and runs the scoring checks. Post-deploy checks cover the beta assets and sign-in gates. The warehouse and bonus endpoints use the Tracker’s existing sessions and roster access. The separate cross-alliance growth and Duel points estimator, its inputs, and its generated reports remain outside the website release.
