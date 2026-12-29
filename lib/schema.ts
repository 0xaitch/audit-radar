/**
 * Database schema as numbered migrations. Each entry is one version: a list of statements.
 * Never edit a shipped version; append a new one.
 */
export const SCHEMA: string[][] = [
  [
    `create table if not exists projects (
      id serial primary key,
      key text unique not null,              -- "gh:<owner>" (GitHub account, lower case)
      name text not null,
      llama_slug text,
      website text,
      twitter text,
      github_owner text,
      description text,
      category text,
      chains text[] not null default '{}',
      languages text[] not null default '{}',
      tvl double precision,
      tvl_change_7d double precision,
      is_fork boolean not null default false,
      funded boolean not null default false,
      funding_usd double precision,
      funding_at date,
      repos jsonb not null default '[]',
      activity jsonb not null default '{}',
      audit jsonb,                             -- last public audit found: {date, auditor, url, source, possible}
      commits_since_audit int,
      contest jsonb,                           -- live or recent public contest / bounty
      hexens_client boolean not null default false,
      band text not null default 'A',
      score int not null default 0,
      breakdown jsonb not null default '[]',
      why_now text not null default '',
      first_seen timestamptz not null default now(),
      last_checked timestamptz,
      last_event_at timestamptz,
      last_event text,
      last_scan_at timestamptz,
      crm_stage text not null default 'new',
      next_step text,
      next_step_due date,
      notes text not null default '',
      starred boolean not null default false,
      hidden boolean not null default false
    )`,
    `create index if not exists projects_event_idx on projects (last_event_at desc nulls last)`,
    `create index if not exists projects_check_idx on projects (last_checked asc nulls first)`,
    `create table if not exists events (
      id serial primary key,
      project_id int not null references projects(id) on delete cascade,
      kind text not null,
      title text not null,
      detail text,
      url text,
      significant boolean not null default false,
      at timestamptz not null default now()
    )`,
    `create index if not exists events_project_idx on events (project_id, at desc)`,
    `create table if not exists contacts (
      id serial primary key,
      project_id int not null references projects(id) on delete cascade,
      dedupe text not null,
      name text,
      role text,
      source text not null,                    -- copilot | github | security_contact | project | manual
      x text,
      github text,
      email text,
      telegram text,
      url text,
      confidence text,                         -- strong | medium | weak
      evidence text,
      is_poc boolean not null default false,
      created_at timestamptz not null default now(),
      unique (project_id, dedupe)
    )`,
    `create table if not exists reports (
      id serial primary key,
      project_id int not null references projects(id) on delete cascade,
      created_at timestamptz not null default now(),
      top_score int,
      data jsonb not null
    )`,
    `create index if not exists reports_project_idx on reports (project_id, created_at desc)`,
    `create table if not exists sequences (
      id serial primary key,
      name text not null,
      steps jsonb not null default '[]',
      created_at timestamptz not null default now()
    )`,
    `create table if not exists enrollments (
      id serial primary key,
      project_id int not null references projects(id) on delete cascade,
      contact_id int references contacts(id) on delete set null,
      sequence_id int references sequences(id) on delete set null,
      sequence_name text not null,
      status text not null default 'active',   -- active | replied | done | stopped
      started_on date not null default current_date,
      created_at timestamptz not null default now()
    )`,
    `create table if not exists tasks (
      id serial primary key,
      enrollment_id int not null references enrollments(id) on delete cascade,
      step int not null,
      steps_total int not null,
      channel text not null,
      due date not null,
      subject text,
      body text not null,
      status text not null default 'open',     -- open | done | skipped | cancelled
      done_at timestamptz
    )`,
    `create index if not exists tasks_due_idx on tasks (status, due)`,
    `create table if not exists activity (
      id serial primary key,
      project_id int not null references projects(id) on delete cascade,
      kind text not null,
      text text not null,
      at timestamptz not null default now()
    )`,
    `create index if not exists activity_project_idx on activity (project_id, at desc)`,
    `create table if not exists settings (key text primary key, value jsonb not null)`,
    `create table if not exists runs (
      id serial primary key,
      started_at timestamptz not null default now(),
      finished_at timestamptz,
      stats jsonb not null default '{}',
      error text
    )`,
    `create table if not exists audit_index (
      norm text not null,                      -- normalised project name the report is about
      auditor text not null,
      kind text not null,                      -- report | contest | bounty
      date date,
      url text,
      title text,
      primary key (norm, auditor, url)
    )`,
  ],
  [
    `create table if not exists passkeys (
      id text primary key,                     -- credential id (base64url)
      public_key text not null,                -- COSE public key (base64url); nothing secret
      counter bigint not null default 0,
      transports text[] not null default '{}',
      name text not null,
      created_at timestamptz not null default now(),
      last_used_at timestamptz
    )`,
  ],
  [
    // Timing signals: bug bounties, exploits (its own or of the code it forked), and the DefiLlama ids that match them.
    `alter table projects add column if not exists llama_ids text[] not null default '{}'`,
    `alter table projects add column if not exists forked_from text[] not null default '{}'`,
    `alter table projects add column if not exists bounty jsonb`,
    `alter table projects add column if not exists exploit jsonb`,
    `alter table projects add column if not exists site_checked_at timestamptz`,
    // Contact discovery: a found person you removed stays removed on later runs.
    `alter table contacts add column if not exists dismissed boolean not null default false`,
  ],
  [
    // Bots and AI agents saved as contributors before the collector filtered them: hide them (not added by hand).
    `update contacts set dismissed = true, is_poc = false
     where source <> 'manual' and github ~* '([-_]bot$|^bot[-_]|\\[bot\\]$|^(cursoragent|cursor-agent|copilot|copilot-swe-agent|claude|devin-ai-integration|openhands-agent|google-labs-jules|dependabot|renovate|github-actions|mergify|coderabbitai)$)'`,
  ],
  [
    // What each sequence's drafts were built from (scan facts with sources, call-prep questions).
    `alter table enrollments add column if not exists basis jsonb`,
  ],
];
