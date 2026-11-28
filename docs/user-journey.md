# TinyScope user journey

A user journey follows one person from first hearing about TinyScope to getting real value from it.
It records what they do, how they feel, where they get stuck, and what TinyScope does about it.
It is a design tool first: every screen we build should trace back to a stage below.

## Persona (fill in from real interviews)

> TO FILL: one real person (a classmate or junior who has deployed an app). Name or initials, what they build,
> how they find out today when something breaks, and which tools they use now.

## Journey

| # | Stage | What they do | Feeling / pain point | What TinyScope does | Where it lives |
|---|-------|--------------|----------------------|---------------------|----------------|
| 1 | Set up | Clones the repo, runs one command | "Will this eat my whole day?" | One process, no extra services | README, `pnpm dev:server` |
| 2 | Sign in | Opens the dashboard and logs in | Fear of lockouts and confusing errors | Plain inline errors, explained lockout wait, no hints about which emails exist | Login page |
| 3 | Connect an app | Copies the SDK snippet and API key | "Is it working?" Silence is stressful | Quickstart with a copyable snippet; live "first event arrived" once the query API exists (M4) | Quickstart |
| 4 | Daily use | Glances at overview and pipeline health | Wants an answer in 5 seconds: is everything OK? | Pinned pipeline strip, one hero metric, status in words and not colour alone | Overview (M8) |
| 5 | Something breaks | An alert fires; they search logs | Panic, need the cause fast | Alerts that do not flap, log search with a detail drawer, bounded queries | Alerts, Logs Explorer (M7, M8) |
| 6 | Trust and recovery | Server restarts or disk fills | "Did I lose data?" | WAL flight recorder shows the backlog catching up; tested no-loss, no-duplicates | Pipeline Health (M3, M8) |
| 7 | Feedback | Says what confused them | Wants to be heard | Feedback round with 3 to 5 classmates, fixes tracked | Weeks 11 to 12 |

## Moments that matter

- **First 2 minutes:** from login to a sent test event. This is the quickstart's job.
- **First incident:** how fast can someone find the cause? This decides whether they trust the tool.
- **After a crash:** the user must be able to see, not just be told, that nothing was lost.

## How we measure it (measured, never invented)

| Measure | How | Result |
|---------|-----|--------|
| Time from login to first accepted event, for a new person | Stopwatch with 3 to 5 testers, no help given | TO FILL |
| Number of testers who finished stages 1 to 4 unaided | Observation | TO FILL |
| Top 3 confusing moments | Tester notes | TO FILL |
| Fixes made after feedback | Git commits | TO FILL |

## Evidence log (add one line per interview or test)

- TO FILL: date, who, what they said, what we changed.
