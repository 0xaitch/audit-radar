# Audit Radar

A private lead tracker for security-audit business development at [Hexens](https://hexens.io). Every day it reads public data about crypto projects and finds the ones whose code is changing in ways that usually lead to an audit: new code since the last audit, launch branches, new versions, fresh funding. It ranks them for Hexens and holds a small CRM and outreach planner, so leads can be worked from first sighting to a signed audit.

It is a single-user tool: one password, plus passkeys (Windows Hello, Face ID / Touch ID, an Android fingerprint). It never sends messages itself. It drafts outreach, and you send each message yourself.

---

## Architecture at a glance

```mermaid
flowchart LR
  subgraph Sources["Public sources"]
    LL[DefiLlama<br/>protocols, TVL, audit links]
    GH[GitHub<br/>search, repos, commits,<br/>branches, releases]
    AI[Public audit report lists<br/>Cyfrin, Pashov, Trail of Bits,<br/>Hexens, Code4rena, Sherlock]
    BB[Immunefi · Cantina<br/>bounties and contests]
    HK[DefiLlama hacks<br/>recent exploits]
    WS[Project websites<br/>security.txt, team channels]
  end

  subgraph Daily["GitHub Actions · wakes every 30 min, runs on your local schedule"]
    T[scripts/tick.ts<br/>what is due now?]
    C[Collector<br/>scripts/collect.ts]
  end

  subgraph Store["Neon Postgres"]
    DB[(projects · events · contacts<br/>reports · sequences · tasks<br/>settings · runs · passkeys)]
  end

  subgraph Web["Vercel · Next.js dashboard"]
    UI[Leads inbox<br/>Outreach · Settings]
  end

  CP[security-gtm-copilot<br/>/api/analyze]
  TG[Telegram bot<br/>morning digest · evening update]

  LL --> C
  GH --> C
  AI --> C
  BB --> C
  HK --> C
  WS --> C
  C -->|score, diff, save| DB
  C -->|up to 10 auto scans| CP
  T -->|collector time| C
  T -->|7am · 7pm| TG
  CP -->|report, people, funding| DB
  DB <--> UI
  UI -->|Scan button| CP
  You((You)) -->|password or passkey| UI
```

Four parts, each on a free tier:

| Part | Runs on | What it does |
|---|---|---|
| **Collector** | GitHub Actions (daily cron, or started by hand) | Finds projects, reads their code activity, detects audits, scores and saves them, runs a few copilot scans |
| **Database** | Neon Postgres (PGlite on disk when developing) | Holds every lead, its history, people, scan reports, outreach and settings |
| **Dashboard** | Vercel (Next.js 16, App Router) | The inbox you work leads from, behind a login |
| **Copilot** | [security-gtm-copilot](https://github.com/0xaitch/gtm_copilot), a separate app | Deep scan of one project: services that fit, decision makers, funding, draft outreach |

The collector and the dashboard share the same code in `lib/`. The collector writes to the database, the dashboard reads it, and you make changes from the dashboard. They never call each other directly.

---

## 1. Daily collection

`.github/workflows/collect.yml` runs `node scripts/collect.ts` once a day at the collector time set in Settings (default 5am in your time zone). It can also be started from **Actions → Collect leads → Run workflow**, with a different number of scans; a manual run always collects.

**The schedule** (`lib/schedule.ts`, `scripts/tick.ts`). GitHub's scheduler only knows UTC and often starts runs late, so the workflow wakes every 30 minutes (at :04 and :34, off the hour because on-the-hour schedules are delayed most). Each wake-up first runs `scripts/tick.ts`, which reads the schedule and says what's due now in your time zone: the collector, the morning digest (default 7am) or the evening outreach update (default 7pm). Each runs once per local day, at the first wake-up after its time. A message missed by more than 3 hours is skipped rather than sent late; the collector stays due until the end of your day, since a late run is still worth having. Most wake-ups do nothing and finish in under a minute; Actions minutes are free for a public repo.
- **Time zone:** Telegram doesn't tell a bot where you are, so the dashboard does. Each time it's opened it sends the browser's time zone (`TimeZoneSync` in `nav.tsx`), which is saved while Settings says *Follow this browser*. Pick a zone there to pin it instead. Summer time is handled by the zone itself.
- **Times:** Settings → Telegram digest sets the collector, morning and evening times, on the hour or half hour. Set the collector before the morning digest so the digest covers that day's run.
- **Records:** the schedule is the `schedule` setting; the local date each slot last ran is `slots`. The collector is marked as run before it starts, so a failing collector is tried once a day, not every half hour; its failure reaches you in the next digest. The messages mark themselves once sent.
- **"Today"** on the dashboard and in the messages is your local date, so steps due "today" match your calendar. A run takes about 5–15 minutes; the logic lives in `lib/collect.ts`.

**Step 1: gather candidates and signals.** These sources are fetched in parallel:
- **DefiLlama** `/protocols` (`lib/sources/defillama.ts`): every listed protocol with a GitHub org, TVL, 7-day TVL change, chains, category, the audit links it lists, and whether it is a fork. Protocols are grouped by GitHub owner.
- **GitHub discovery** (`lib/sources/github.ts → discover`): repository search by contract language and topic, e.g. Solidity, Vyper, Move, Cairo, Circom, Noir, Rust with solana/zk/rollup topics, Go with ethereum topics. It keeps organisations only, and drops known non-products such as tooling or security firms.
- **Audit index** (`auditIndex`): names of projects in public audit report lists from Cyfrin, Pashov, Trail of Bits, Hexens' own reports, Code4rena and Sherlock contests. Used later to tell whether a project has been audited, and by whom.
- **Bug bounties and contests** (`lib/sources/bounties.ts`): Immunefi's public bounty list and Cantina's open bounties and contests. Matched to projects by GitHub owner, then website domain.
- **Exploits** (`hacks` in `lib/sources/defillama.ts`): DefiLlama's list of hacks in the last 90 days, matched by DefiLlama protocol id.

**Step 2: choose who to read this run.** Candidates are DefiLlama owners (incumbents only if they are Hexens clients), discovered orgs and every project already tracked. Orgs marked as not crypto are skipped for 30 days. Each run reads at most `OWNER_BUDGET` owners (400), in this order:
- New projects first.
- Watchlist projects ("too early") every 7 days, and incumbents every 14 days.
- Everything else daily.

**Step 3: read the code.** For each owner, one batched GitHub GraphQL query reads the main repos:
- commits in the last 30 and 90 days, and active developers;
- recent branches, keeping only launch-like ones (`v2`, `mainnet`, `launch`, `audit-fix`, `pre-audit` and similar, never bot branches);
- feature releases (patch-only and nightly releases are ignored);
- an `audits/` folder and flags in the README (testnet, beta, mainnet);
- topics and languages;
- committers in the last 30 days, ranked by commits, with their commit emails;
- the top of the contract folders (`contracts/`, `src/`, `programs/`, …), to notice new contract files;
- deployment records: hardhat-deploy `deployments/<network>`, Foundry `broadcast/<script>/<chainId>` and Ignition `chain-<id>` folders, to notice new networks;
- `SECURITY.md`, for a security contact.

Orgs that turn out not to be crypto, and aren't on DefiLlama, are marked and skipped.

**Step 4: work out the audit position.** The last public audit comes from the repo's `audits/` folder, DefiLlama's audit links and the audit index. A match by name alone is marked *possible* (shown with a `?`). From the audit date, the collector counts **commits since audit** across the main repos. Live public audit contests (Code4rena, Sherlock, Cantina) are detected too, because a project in a contest is less likely to buy a private audit.

**Step 5: score, compare, save.** Each project is scored (see below) and compared with its previous state. Meaningful changes become **events**, e.g. a new launch branch, a feature release, a new README flag, a commit spike, a TVL jump, moving up a band, a newly found audit, or crossing 100 commits since the last audit. Timing signals add more (`lib/signals.ts`):
- **New contract code:** contract files or folders that weren't there at the last reading. Tests, mocks and scripts don't count, and a restructure that moves dozens of files at once is ignored.
- **New deployment networks:** a mainnet the deploy records didn't have before. Testnets are noted on the timeline without moving the lead.
- **A new bug bounty:** launched in the last 60 days. It means a security budget, and code that is live or about to be.
- **An exploit:** the project's own in the last 90 days, or one in the last 30 days of a protocol it forked, which often shares the bug.
- **A competitor's new audit** (`auditChange` in `lib/collect.ts`): on a lead you're working (Researching to Proposal) any newly found audit counts, even a name-only match, because you may have lost it or can pitch a fix review or the next release. It goes to the top of the digest. On other leads only a confirmed audit dated within 120 days counts, since a new report source can surface old audits. Hexens' own audits never alert.

The first reading of a repo is a baseline: nothing in it counts as new, so old projects don't all look as if they just shipped. Significant events move the lead to the top of the *Changed* queue. Run statistics go into `runs` (without project names, because the repo and its Action logs are public).

**Step 5b: find people.** For every lead (growth, emerging, scaling or client):
- **GitHub:** the top four committers' public profiles give their name, X handle, company, bio and public org memberships. The bio gives a role ("Co-founder & CTO"). Someone whose company is another firm is marked as a likely contractor. A commit email counts only when it's on the project's own domain, i.e. a work address.
- **The website:** the homepage and `/.well-known/security.txt` give team inboxes (partnerships, hello, security), the project's Telegram group and its X account. Hiring, legal and press inboxes and announcement channels are left out. Each site is read at most once every 30 days, 80 sites per run.

Each person gets a confidence: **strong** for a founder or lead tied to the project, **weak** for a likely contractor. People you remove stay hidden on later runs.

**Step 6: automatic scans.** Up to `AUTO_SCANS` (default 10) of the best leads are sent to the copilot for a full scan: growth, emerging or scaling bands, score 45 or more, not scanned in the last 30 days. See [Scans](#3-scans-through-the-copilot).

**Step 7: the Telegram messages.** Your bot, [@auditradarbot](https://t.me/auditradarbot), sends two messages a day (`scripts/digest.ts`, `lib/digest.ts`).

The **morning digest**, at the morning time:
- leads with significant changes since the last digest, exploits, new bounties and new deploys first, each with what changed and a link that opens it in the dashboard (`/?lead=<id>`);
- outreach steps due today or overdue, with platform, person and step;
- CRM next steps that are due;
- one line on the run, or a warning at the top if the run failed.

The **evening update** (`--evening`), at the evening time, lists every running sequence, and any that got a reply or finished that day, grouped by the lead's CRM stage (Proposal, In talks, Contacted, Researching, New). For each it gives the person, steps done (e.g. 2/4) and a note on the day: sent today, replied, still to send (or how many steps behind), the last step gone out with no reply yet, and what's next. A summary line counts today's sends and replies and tomorrow's steps. Nothing is sent on a day with no sequence running or touched.

Both run even when collection fails, so failures reach you. Without the Telegram secrets they are skipped quietly. To send one by hand, run the workflow and pick *morning* or *evening* under "Telegram message to send". `node scripts/digest.ts --dry` (add `--evening` for the evening one) prints it instead of sending.

---

## 2. Scoring: what makes a good lead for Hexens

The rubric is built from Hexens' 228 public audit reports. Most new Hexens clients are funded, growth-stage teams shipping new versions, and about 43% come back for another audit. The rubric therefore favours the middle of the market: big enough to pay for an audit, not so big that every firm is chasing them. The code is in `lib/rubric.ts` and `lib/scoring.ts`; the thresholds can be edited in **Settings → Stage rubric**.

**Stage bands**

| Band | Rule of thumb | Treatment |
|---|---|---|
| **Growth** | Funded, $5M–$500M TVL or a sizeable team, shipping new versions | The sweet spot |
| **Emerging** | Backed or $500K+ TVL, 3+ active devs, pre-mainnet or new | Cheapest point to win a long-term client |
| **Scaling infra** | L1/L2, ZK, bridges, or $500M–$2B TVL | Large deals, longer cycle |
| **Hexens client** | Already audited by Hexens (110 names, plus any you add) | Flagged when new code makes a re-audit due |
| **Too early** (watchlist) | No funding signal, 1–2 devs, or an unchanged fork | Watched, not ranked |
| **Incumbent** (watchlist) | Over ~$2B TVL or a household name | Every firm chases these |

**Score, 0–100**

| Part | Points | What earns them |
|---|---|---|
| Stage | 25 | How close the band is to the sweet spot |
| Code since audit | 20 | Many commits since the last public audit, or no public audit at all |
| Activity | 15 | Commits and active developers in the last 30 days |
| Fit | 15 | Languages and categories Hexens wants most (Rust, Move, Cairo, Circom, Noir, Go, Vyper; Solidity in restaking, bridges and similar) |
| Timing | 15 | Launch branches, feature releases, README launch words, TVL jumps, new contract code (+5), a new mainnet deploy (+6, testnet +3), a bounty launched in 90 days (+4), its own exploit in 90 days (+8) or its fork source's in 30 days (+5) |
| Reach | 10 | A website, an X account and people we can message (an X handle, email or Telegram; a GitHub login alone counts 1) |
| Penalties | negative | A live public contest (−15), an audit in the last 90 days (−10) |

Each lead shows this breakdown, with the reason for every part, under **Overview → Why this score**. The one-line **why now** at the top of each lead is built from the strongest of these signals.

---

## 3. Scans through the copilot

A scan is a deep look at one project by the separate security-gtm-copilot app. It is started automatically by the collector, or with the **Scan** button on a lead (`lib/scanning.ts`, `lib/copilot.ts`).

1. Audit Radar sends `POST {COPILOT_URL}/api/analyze` with the project's website (or X account), Hexens' firm profile (`lib/hexens.ts`: services, languages, deal sizes, competitors) and the header `x-scan-key`.
2. The copilot checks that key against its own `SCAN_KEY`, which marks Audit Radar as a trusted caller. Without the header the copilot behaves exactly as it does for public visitors; a wrong key is refused.
3. It answers within about 10–60 seconds (Audit Radar waits at most 150) with:
   - the project's stage, segments and funding;
   - dated triggers;
   - a score for each Hexens service;
   - decision makers;
   - draft outreach.
4. Audit Radar keeps a slimmed copy of the report (the latest 3 per lead), adds the people it found to **People**, records funding and links, logs an event, and re-scores the lead.

---

## 4. The dashboard

A Next.js 16 app (`app/`). Pages are rendered on the server from the database. Changes go through server actions (`app/actions.ts`), and every action re-checks the login.

**Leads** (`app/(app)/page.tsx`, `app/_components/inbox.tsx`) is a triage inbox:
- **The list (left):** every lead shows the reason it matters, its stack, TVL, commits in the last 30 days and a score ring. A dot marks leads that changed since you last opened them; this is kept in your browser.
- **Queues:** Leads (best first), Changed, Re-audit due (100+ commits since audit), Pipeline, Starred, Hexens clients and Watchlist. Search, sort and stack, last-auditor (or *No public audit*) and stage filters sit above the list. Picking an auditor sorts by most code since that audit, for re-audit pitches against a competitor's old work.
- **Keyboard:** `j`/`k` or the arrow keys move, `s` stars, `/` searches.
- **The detail (right)** (`lead-panel.tsx`):
  - the why-now line, key facts and the score breakdown;
  - code activity and signals;
  - a timeline of events and your notes;
  - people, with a POC flag;
  - scan reports.
- **The Pipeline sidebar** holds the CRM stage, the next step with its due date, outreach and free-form notes.
- **Column widths:** drag the divider between the list and the lead, or between the lead and the Pipeline sidebar (`ColumnResizer` in `bits.tsx`). The lead always keeps at least 440px. Widths are saved in the browser (`localStorage`); the arrow keys nudge a focused divider and a double-click resets it. The dividers hide once the layout stacks on narrow screens.

**Outreach** (`app/(app)/outreach/page.tsx`, `outreach.tsx`): the steps due today with their drafts filled in, the next 14 days, running sequences, and the sequence templates editor. In the editor, the **Insert field** buttons put a placeholder such as `{{project}}` at the cursor; hovering one says what it fills in.

**Settings** (`settings.tsx`): the stage rubric (saving re-scores every lead), your outreach sign-off, the firm profile used for scans, extra clients and incumbents, passkeys, the Telegram digest and recent collector runs. The digest card says when each message last went out and what it held (`digestState`, `eveningState` in `lib/digest.ts`), sets your time zone and the collector, morning and evening times, and says how to send one by hand. The bot is [@auditradarbot](https://t.me/auditradarbot) (`TELEGRAM_BOT` in `lib/channels.ts`); the Telegram icon in the top bar opens it, and its dot is green when a digest went out in the last 26 hours.

The look is dark by default, with a light theme from the sun/moon button. The choice is kept in the `ar_theme` cookie.

---

## 5. Outreach sequences

A sequence is a template of timed steps, e.g. *Founder · 4 touches*: Email on day 0, X on day 3, Telegram on day 7, Email on day 14 (`lib/outreach.ts`).

- **Starting:** you start one from a lead's Pipeline sidebar, for a chosen person.
- **Choosing platforms:** under **Send via** you can keep the plan, use *Reachable*, which swaps steps to platforms we actually have a handle for, send everything on one platform, or change any single step.
- **Drafting:** each step becomes a dated task with its draft filled in from the lead's own data:
  - the trigger (`{{trigger_sentence}}`): the newest why-now event from the lead's latest scan when there is one, else the tracker's own signals (a launch branch, commits since audit, a raise, TVL growth, a release);
  - commits since audit and who did the last audit;
  - the stack;
  - similar Hexens clients;
  - the milestone (mainnet or next release);
  - your sign-off.
- **Scan facts** (`lib/scan-facts.ts`): a scan under 30 days old adds to the drafts. Only checkable facts get in:
  - `{{trigger_sentence}}` / `{{why_now}}`: the newest event dated within 60 days that has a source and reads like a headline. Unverified or scraped snippets are skipped, and so are incidents and regulation, which need a human touch. A launch branch newer than the event still wins.
  - `{{service}}`: the scan's best-fit service, e.g. "penetration test".
  - `{{coverage_sentence}}`: "I couldn't find a public audit for it yet." Scans miss audits, so no built-in template uses it. Add it to your own only if you check first.
  - The facts a sequence used are saved with it (`enrollments.basis`). Each step shows them under **Built from**, with links to the sources, plus the scan's call-prep questions. The lead's Pipeline sidebar previews them before you start.
  - Nothing ever says or implies that an issue was found in their code: scans don't audit code.
- **DM versions:** an email step sent as a DM gets a short DM version. The built-in steps have hand-written ones; your own emails are shortened automatically to the opening point and the ask, around 280 characters. A step moved to email gets a subject line.
- **Sending:** you copy the draft, send it in Gmail, X, Telegram or LinkedIn yourself, then mark it **sent**, **skipped** or **replied**. A reply stops the rest of the sequence.

---

## 6. Sign-in and security

- **Gate:** `proxy.ts` (Next.js 16's name for middleware) sends any request without a valid session cookie to `/login`. Server actions check the session again (`lib/session.ts`).
- **Password:** `DASHBOARD_PASSWORD`, compared in constant time, with a short delay after a wrong attempt.
- **Session:** an `ar_session` cookie holding an expiry time signed with HMAC-SHA256 using `AUTH_SECRET` (`lib/auth.ts`). It is httpOnly, secure and lasts 30 days.
- **Passkeys** (`lib/passkeys.ts`, `app/passkey-actions.ts`): WebAuthn through SimpleWebAuthn, with user verification required (fingerprint, face or PIN). They work the same on Windows Hello, iPhone and iPad (Face ID / Touch ID, saved in iCloud Keychain), Android (fingerprint, saved in Google Password Manager) and Mac (Touch ID); the buttons name the method of the device in use (`app/_components/device.ts`). To add a phone: sign in there with the password once, then Settings → set up Face ID / fingerprint. A computer can also sign in with a phone's passkey through the browser's "Use a phone or tablet" QR option. If the phone blocks the automatic prompt on the login page, the button stays and nothing is shown as an error. The one-time challenge is sealed in a signed cookie that lasts 5 minutes and is deleted on use. Only public keys are stored. A passkey works only on the web address where it was created; the password always remains as a backup.
- **Redirects:** after sign-in you return to the page you asked for, but only if it's a path on this site (`safeNext` in `lib/auth.ts`), so a crafted login link can't send you to another website.
- **Headers** (`next.config.ts`): the site can't be shown inside another site's frame, forms only post to itself, no referrer is sent with outgoing links, and search engines are told not to index it.
- **Scan key:** a shared secret that lets the copilot recognise Audit Radar. Stored as `SCAN_KEY` in Vercel, in the GitHub Actions secrets and in the copilot's own settings.
- **Secrets:** none are in the repo. `.env*` and `.data/` are git-ignored and excluded from Vercel uploads. The collector logs counts, never project names, because the Action logs of a public repo are public.

---

## 7. Data

Neon Postgres in production. Locally, with no `DATABASE_URL`, an embedded PGlite database in `.data/pglite` (`lib/db.ts`). The schema is a list of numbered migrations in `lib/schema.ts`, applied automatically on first connection and tracked in `schema_version`.

| Table | Holds |
|---|---|
| `projects` | One row per project (key `gh:<owner>`): links, TVL, chains, languages, repos summary (with contract entries and deploy networks), band, score and breakdown, why-now, audit, commits since audit, contest, bounty, exploit, DefiLlama ids and fork sources, funding, CRM stage, next step, notes, star or hidden flags |
| `events` | What changed and when; significant ones drive the *Changed* queue |
| `contacts` | People per project from scans, GitHub profiles, the project's website or added by you; one can be the POC; found people you remove are kept as hidden so they don't come back |
| `reports` | Slimmed copilot scan reports (latest 3 per project) |
| `sequences` | Outreach templates (steps with day, platform, subject, body) |
| `enrollments` / `tasks` | A sequence started for a person (with the scan facts its drafts used), and its dated steps with drafts |
| `activity` | Your notes and actions, shown on the timeline |
| `settings` | Rubric thresholds, sign-off, firm profile, extra clients or incumbents |
| `runs` | Collector run log: start, finish, counts, error |
| `audit_index` | Project names from public audit report lists |
| `passkeys` | Registered passkeys: id, public key, counter, name, last used |

---

## 8. Code map

```
.github/workflows/collect.yml   wakes every 30 minutes: collector and Telegram messages on your schedule
scripts/tick.ts                 what's due now in your time zone (collect, morning, evening)
scripts/collect.ts              collector entry point (npm run collect)
scripts/digest.ts               Telegram messages (npm run digest; --evening for the evening update, --dry to print, --chats to find your chat id)
scripts/migrate.ts              apply migrations (npm run migrate)
proxy.ts                        login gate for every page

lib/
  collect.ts                    the daily pipeline: candidates → read → audit → score → events → scans
  sources/github.ts             GitHub search, batched GraphQL reads, launch-branch rules, audit index
  sources/defillama.ts          DefiLlama protocols, grouping by GitHub owner, auditor names, hacks
  sources/bounties.ts           Immunefi and Cantina bounties and contests
  sources/site.ts               team channels from a project's homepage and security.txt
  signals.ts                    bounty, exploit, new-code and deploy matching; suggested people
  digest.ts                     the Telegram messages: gather, format, send
  schedule.ts                   local times: time zone, slot times, what's due (pure, safe in the browser)
  rubric.ts, scoring.ts         bands, score parts, re-scoring
  hexens.ts                     Hexens client list, incumbents, firm profile for scans
  names.ts                      name normalising for matching projects across sources
  copilot.ts, scanning.ts       copilot scan call and saving its results
  outreach.ts                   sequences, draft rendering, DM shortening, tasks
  scan-facts.ts                 checkable facts from the latest scan for drafts and call prep
  store.ts                      typed reads and writes used by the pages
  crm.ts, channels.ts           CRM stages and platform labels (safe for the browser)
  db.ts, schema.ts              database connection and migrations
  auth.ts, session.ts           signed cookies and login checks
  passkeys.ts                   WebAuthn registration and sign-in

app/
  (app)/page.tsx                Leads
  (app)/outreach/page.tsx       Outreach
  (app)/settings/page.tsx       Settings
  login/                        sign-in page (password and passkey)
  actions.ts, passkey-actions.ts  server actions
  _components/                  inbox, lead panel, outreach, settings, shared bits, icons
  globals.css                   the whole design system (dark and light tokens)
```

---

## 9. Running it

Needs Node 22.18 or newer (the workflow uses 24), which runs the TypeScript scripts directly.

```bash
npm install
npm run dev            # dashboard on http://127.0.0.1:3000 (uses .data/pglite)
npm run collect        # one collector run against the same database
npm test               # unit tests (rubric, matching, collector diffing, signals, people, outreach drafts, scan facts)
npm run typecheck
```

Copy `.env.example` to `.env.local` and fill in what you need. For local use, `DASHBOARD_PASSWORD`, `AUTH_SECRET` and a `GITHUB_TOKEN` (read-only public data) are enough. PGlite allows one process at a time, so stop the dev server before running `npm run collect` locally.

**Configuration**

| Variable | Where | Purpose |
|---|---|---|
| `DATABASE_URL` | Vercel, GitHub secret | Neon connection string (pooled) |
| `DASHBOARD_PASSWORD` | Vercel | The login password |
| `AUTH_SECRET` | Vercel | 32+ random characters; signs session and challenge cookies |
| `SCAN_KEY` | Vercel, GitHub secret | Private key the copilot recognises |
| `COPILOT_URL` | Vercel, workflow | The copilot's address |
| `GITHUB_TOKEN` | workflow (built in) | GitHub reads; the Action's own token is used |
| `AUTO_SCANS` | workflow | Copilot scans per run (default 10) |
| `OWNER_BUDGET` | workflow | Owners read per run (default 400) |
| `SITE_BUDGET` | workflow | Project websites read per run for contacts (default 80) |
| `READ_ALL` | workflow input *read_all* | Read every project now, even ones read today, leads first (still capped by `OWNER_BUDGET`) |
| `TELEGRAM_BOT_TOKEN` | GitHub secret | Your bot's token from @BotFather |
| `TELEGRAM_CHAT_ID` | GitHub secret | Where the digest goes (`node scripts/digest.ts --chats` lists it) |
| `DASHBOARD_URL` | GitHub secret | The dashboard's address, for links in the digest (a secret so it stays out of this public repo) |
| `OWNERS` | by hand | Comma-separated GitHub owners: read only those, to check a change |

**Setting up the digest.**
1. In Telegram, message **@BotFather**, send `/newbot`, pick a name and a username. It replies with a token.
2. Open your new bot and press **Start**, so it is allowed to message you.
3. Find your chat id: `TELEGRAM_BOT_TOKEN=<token> node scripts/digest.ts --chats`.
4. Add three repository secrets (`gh secret set NAME`, or Settings → Secrets → Actions): `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` and `DASHBOARD_URL`.
5. Test it: **Actions → Collect leads → Run workflow** with *morning* picked under "Telegram message to send" and scans set to 0.
6. Open the dashboard once, so it learns your time zone (Settings → Telegram digest shows it).

**Deploying.** The dashboard is deployed with `vercel deploy --prod` from this folder; the Vercel project uses the Next.js preset (`vercel.json`). The collector needs no deploy step, because GitHub Actions runs the code on `master`.

---

## 10. Limits and costs

Everything runs on free tiers: GitHub Actions on a public repo, Vercel Hobby (personal, non-commercial use), and Neon's free plan.

- **GitHub:** the Action's built-in token allows 1,000 GraphQL points an hour; a 150-owner read uses about 60. Search is limited to 30 requests a minute; discovery makes about a dozen per run.
- **DefiLlama:** only free endpoints. Funding rounds (a paid endpoint) come from copilot scans instead.
- **Immunefi, Cantina, websites:** free public pages, read once a day; project websites at most once a month each.
- **Telegram:** the Bot API is free; two messages a day.
- **Actions:** 48 short wake-ups a day, free for a public repo.
- **Contributor profiles:** about one GraphQL point per 40 people. Profile emails need a token scope the Action's token doesn't have, so emails come from commits on the project's domain, websites and `security.txt`.
- **Scans** each take 10–60 seconds of the copilot's time. Ten a day keeps it well within its free hosting.
