# Publishing a crossword

Competition answer keys live in the restricted BMB Crossword spreadsheet's `Puzzles` tab. The public website receives only clues and a grid made from `#` blocks and `.` empty squares. Apps Script grades the submitted grid and releases the solution only after the matching `Weeks.submissionsCloseAt` timestamp.

1. Generate the crossword and finalize clues in a private master JSON **outside this GitHub repository**. Keep the completed `layout` and `solution` in that private file.
2. From this repository run `python3 tools/prepare_puzzle.py /path/outside/repository/master.json --private-dir /path/outside/repository/private-keys`.
3. Open the generated `.sheet-row.tsv` as text and paste its row into the next empty row of `Puzzles`, columns A:G: `weekId`, `title`, `rows`, `cols`, `layoutJSON`, `solutionString`, `openAtISO`. Keep exactly one row per week. Do not replace or reorder the headers.
4. Add/configure the matching `Weeks` row as before. Keep existing campaign IDs and schedules. For `solutionImageUrl`, use the existing Apps Script web-app URL followed by `?action=solution&weekId=YOUR_WEEK_ID`.
5. Run `validatePrivateCrosswordSetup` in Apps Script. It checks private grids and sends no mail. Run `python3 tools/prepare_puzzle.py --check` locally, then commit the public puzzle JSON and ordinary site changes.

Do not upload a solution image or a completed master JSON to GitHub before closing. Closed practice archives may retain previously released answers. Current masked puzzles can be added to the practice manifest after closing; practice checking retrieves the released answer from Apps Script if the archive JSON is masked.

The release/resend/results trigger and existing Mailchimp campaign IDs remain unchanged. The private lookup also supplies exact answers for the prize-draw eligibility check. Pause/time calculations remain in the existing submission handler.

Previously published answers can remain in Git history or caches. Removing them from the current site cannot make an already exposed crossword secret again.

In Code.gs also rename only function fetchSolutionString(weekId) to function legacyPublicSolutionString_(weekId). SecureCrossword.gs supplies the private replacement for the existing submission helper.
