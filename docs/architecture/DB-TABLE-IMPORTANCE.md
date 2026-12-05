# Importance of each table (final database)

Companion to `DB-SCHEMA-DESIGN.md` and the visual page `DB-SCHEMA-VISUAL.html`. 64 tables: 30 exist today, 34 are new.

**Critical**: deal sharing or a portal breaks without it. **Core**: a main feature depends on it. **Support**: useful, not on the main path.

## A. Identity & team

| Table | Level | Used by | Why it matters | If it goes wrong |
|---|---|---|---|---|
| `app_users` | Critical | All portals, CRM | Every login (team, founder, investor) has one row here with its role and the startup or firm it belongs to. Every access rule in the database starts by looking up this row, so it decides what each person is allowed to see. | A founder could see another startup, or nobody can log in. |
| `investor_portal_access` | Core | Investor portal, CRM | Decides which investor logins may open the investor portal and for which firm. It is the on/off gate for portal access, used when access is granted or paused. | Investors are locked out, or the wrong firm sees startups. |
| `team_members` | Critical | n8n, CRM, reports | One row per team member, replacing the five different ways the sheet names people. Every deal, startup and mailbox points at it, so the daily report, ownership and workload by person all come from one list. | Deals lose their owner; reports by person are wrong. |
| `mailboxes` | Critical | n8n senders, Control Center | Each sending address with its owner, provider, daily caps and an on/off switch. Senders choose a mailbox from here and respect its caps, which protects Gmail reputation. | Over-sending from one address, or emails sent from the wrong person. |

## B. Startups

| Table | Level | Used by | Why it matters | If it goes wrong |
|---|---|---|---|---|
| `startups` | Critical | Everything | The master record of each startup: name, stage, sector, raise, owner and status (active, paused, closed). Almost every other table links to startup_id, so it is the anchor of the founder side. | Nothing about a startup can be found; sharing for a paused startup could continue. |
| `startup_contacts` | Core | Founder portal, n8n, CRM | Founders and how to reach them. Used for founder logins, founder emails and the CRM contact view. | Founders miss updates or cannot be invited to the portal. |
| `startup_aliases` | Core | n8n, agents | Other spellings of a startup's name ("Acme", "Acme Pvt Ltd"). When an email or agent mentions a name, this table turns it into the right startup_id. | Replies and documents are not matched to the startup; today half of ERROR LOG is "startup not found". |
| `startup_match_profile` | Critical | Matcher (n8n), CRM | The structured matching attributes: sector codes, stage, cheque size, geography. The matcher reads it for every startup to decide which investors fit. | Wrong investors receive the deal, or good matches are missed. |
| `startup_pitch` | Critical | n8n senders, investor portal | The text investors actually receive: blind teaser, memo and brief, built from templates. Today it is 10 columns of pasted HTML in STARTUPS. | Investors receive outdated or broken emails. |
| `startup_documents` | Core | Founder portal, n8n, investor portal | One row per file (deck, MIS, financials) with its type. Document requests are answered from here and founders upload into it. | Investors get the wrong file or none; requests stay open. |
| `startup_profiles` | Core | Founder portal, investor portal, CRM | The profile a founder fills in the portal. Founder data is final, so this is the source for everything the founder wrote about the company. | Founders' own information is lost or overwritten. |
| `startup_financial_months` | Support | Founder portal, investor portal | Monthly figures the founder enters (revenue, burn and so on). Shown to the team and to investors with access. | Financial history is incomplete; investors see gaps. |
| `startup_financial_years` | Support | Founder portal, investor portal | The same figures at year level. | Annual view missing. |
| `startup_profile_prefill` | Support | Founder portal | Suggested answers that pre-fill a founder's profile form. Saves founders time; never overrides what they save. | Founders type more by hand; nothing else breaks. |
| `startup_branding` | Support | Portals | Logo and colours shown on portal pages. | Pages look plainer; nothing else breaks. |
| `funding_rounds` | Support | Founder portal, investor portal | Rounds the startup has already raised. Context for investors. | Investors lack funding history. |

## C. Investors

| Table | Level | Used by | Why it matters | If it goes wrong |
|---|---|---|---|---|
| `investors` | Critical | Everything on the investor side | One row per firm. Matches, deals, meetings, prospects and portal access all point at investor_id. Splitting the firm from the person ends the "Firm - Person" mix-up in the sheet. | The same firm could be emailed twice for one startup; counts by firm are wrong. |
| `investor_contacts` | Critical | n8n senders, reply reader, CRM | The people at each firm and their emails, stored once. A deal points at the exact person emailed, and replies are matched by these addresses. | Emails go to an old address; replies are not matched (536 rows drift today). |
| `investor_criteria` | Critical | Matcher (n8n), investor portal, CRM | Each investor's thesis in structured form: stages, sectors, cheque size, geography, with a version number. The matcher reads it; any change bumps the version and queues a re-match. | Deals go to investors whose thesis no longer fits. |
| `investor_criteria_history` | Core | CRM, audit | Every earlier version of a thesis, written automatically on each change. Answers "what changed, when and who changed it". | No way to explain why an investor was or was not matched in the past. |
| `thesis_change_proposals` | Core | Agents, CRM | Thesis changes suggested by agents or research wait here for a team member to approve or reject. Investor and team edits skip it and apply directly. | Agents could silently rewrite a thesis from a misread email. |
| `email_suppressions` | Critical | n8n senders | Addresses that must never be emailed: bounced, do-not-contact, unsubscribed. Senders check it before every email. | Repeated bounces hurt sending reputation; people who asked to stop are emailed again. |

## D. Matching

| Table | Level | Used by | Why it matters | If it goes wrong |
|---|---|---|---|---|
| `matches` | Critical | Matcher, n8n senders, CRM, investor portal | Every startup x investor pair with its score, fit flags and state (candidate, queued, shared, excluded). It decides who receives which deal, and excluded pairs stay excluded. | Wrong investors receive deals, or a firm the team excluded is emailed. |
| `rematch_queue` | Core | Matcher (n8n) | Startups and investors whose profile or thesis changed since the last match run. The matcher works only on this list instead of re-checking everyone. | Changes are ignored until a full re-run, or every run re-checks everything and wastes time. |

## E. Deals

| Table | Level | Used by | Why it matters | If it goes wrong |
|---|---|---|---|---|
| `deals` | Critical | Everything | One deal per startup x investor contact: status, stage, owner, mailbox, next action. Every screen (CRM, founder portal, investor portal, reports) counts from this table, which is why they all show the same numbers. | The whole deal flow stops; counts disagree between screens. |
| `deal_messages` | Critical | n8n senders, CRM, Control Center | Every email on a deal (initial, three follow-ups, replies) and the send queue itself. Each message has a unique key, so the database refuses to send the same email twice. Messages can be held or cancelled from the CRM. | Double sends or missed follow-ups, the worst failures for the business. |
| `deal_events` | Critical | CRM, founder portal, investor portal, live updates | An append-only timeline of each deal: shared, replied, meeting booked, passed, document asked. Each event says whether founders or investors may see it. It feeds dashboards and the live updates on every screen. | Screens stop updating; founders and the team see different stories. |

## F. Meetings

| Table | Level | Used by | Why it matters | If it goes wrong |
|---|---|---|---|---|
| `meetings` | Critical | n8n, CRM, founder portal, investor portal | Every meeting with date, people, round (first or second) and status. "3 scheduled, 2 second meetings" is counted from this one table for everyone. | Meeting counts disagree; double bookings or missed calls. |
| `meeting_notes` | Core | CRM, agents | Notes and conclusions from each meeting (Fireflies or team). Drives next steps after a call. | Follow-ups after calls are forgotten. |
| `cal_events` | Support | Calendar sync (n8n) | Raw calendar events before they are matched to a meeting. A holding area only. | New meetings are not picked up from calendars. |

## G. Work queues

| Table | Level | Used by | Why it matters | If it goes wrong |
|---|---|---|---|---|
| `doc_requests` | Core | n8n agents, founder portal, CRM | Documents an investor asked for and their state (asked, sent, received). Agents chase them and founders see them. | Investor requests go unanswered and the deal cools. |
| `deal_triggers` | Core | n8n, CRM | Re-engagement rules, for example "tell this investor when revenue passes a level". Brings passed or paused deals back at the right moment. | Re-engagement chances are missed. |
| `followups` | Core | n8n, CRM | Scheduled follow-up tasks with due dates. The team's to-do list on deals and investors. | Promised follow-ups are not done. |
| `thesis_asks` | Support | n8n, CRM | "Has your thesis changed?" messages to investors and their replies. Keeps theses fresh. | Theses go stale slowly; matching quality drops. |
| `thesis_ask_deals` | Support | n8n | Which deals were named in each thesis ask. | The ask loses its context. |
| `prospects` | Core | n8n, CRM | Investors not yet in the network, being approached by email or LinkedIn, with one lifecycle stage. When one joins, it links to investors. | The network stops growing; the same firm is approached twice. |
| `prospect_messages` | Support | n8n, CRM | Each outreach message sent to a prospect. | History of the approach is lost. |

## H. Communication

| Table | Level | Used by | Why it matters | If it goes wrong |
|---|---|---|---|---|
| `mail_log` | Critical | Reply reader (n8n), CRM | Every email in and out of the team's Gmail, linked to its deal. Reply detection and "who owes a reply" read it. It is the largest table. | Replies are missed and investors are left waiting. |
| `email_templates` | Critical | n8n senders, CRM | The templates every outgoing email is rendered from. | Emails go out with wrong or empty text. |
| `chat_threads` | Core | Founder portal, investor portal, CRM | Chat threads between the team and a founder or an investor. | Portal chat stops working. |
| `chat_messages` | Core | Founder portal, investor portal, CRM | The chat messages themselves, pushed live to the screen. | Messages are lost or arrive late. |
| `notifications` | Core | All portals | The bell-icon notices for any user, pushed live. One system for both portals. | People miss new matches, meetings and requests. |

## I. System

| Table | Level | Used by | Why it matters | If it goes wrong |
|---|---|---|---|---|
| `app_config` | Critical | n8n, Control Center | Global settings: global pause, send window, follow-up gaps, safe sending limits. Every automation function reads it first. | The pause does not stop sending; follow-ups go out at the wrong time. |
| `automation_runs` | Critical | Monitoring, CRM | One row per workflow run with what it read, sent and skipped. Monitoring compares it with the schedule to spot a missed or failed run within 15 minutes. | A stopped automation goes unnoticed for days. |
| `automation_errors` | Core | Monitoring, team | Workflow errors with context, so problems can be fixed without digging through n8n. | Errors repeat silently. |
| `audit_log` | Critical | CRM, team, recovery | Every insert, update and delete on core tables: who, when, before and after. Gives undo, "who changed this" and rollback after a bad change. Replaces the backup tabs. | A wrong edit cannot be traced or undone. |
| `task_heartbeat` | Support | Monitoring | The last pulse from each background job. | A dead job is noticed late. |
| `ai_log` | Support | Team | Log of AI calls made by portal features, for cost and debugging. | AI cost and failures are invisible. |

## J. Portal & reports

| Table | Level | Used by | Why it matters | If it goes wrong |
|---|---|---|---|---|
| `investor_interest` | Core | Investor portal, CRM | An investor marked a startup as interesting in the portal. A strong signal for the team to act on. | Warm leads are missed. |
| `investor_passes` | Core | Investor portal, n8n, CRM | An investor passed on a startup in the portal. Senders must not follow up after a pass. | Investors who said no keep getting emails. |
| `investor_deal_triggers` | Support | Investor portal | Alerts an investor set for themselves (for example "new fintech deals"). | Investors miss deals they asked for. |
| `portal_activity` | Support | CRM, reports | Who did what in the portals: logins, views, clicks. | No insight into engagement. |
| `weekly_reports` | Core | Founder portal, CRM | The weekly report each founder receives. Their main summary of progress. | Founders lose their weekly update. |
| `announcements` | Support | Portals | Messages shown at the top of the portals. | Announcements not shown. |
| `announcement_dismissals` | Support | Portals | Who has dismissed which announcement. | Dismissed announcements reappear. |
| `email_broadcasts` | Support | CRM | Bulk emails sent from the admin panel. | Broadcast history lost. |
| `email_broadcast_recipients` | Support | CRM | Who received each broadcast. | Cannot tell who was emailed. |
| `outreach` | Support | Legacy | An older outreach log. May overlap with prospects: check before build whether it is still needed. | Probably nothing; to be confirmed. |

## K. Control Center

| Table | Level | Used by | Why it matters | If it goes wrong |
|---|---|---|---|---|
| `workflow_controls` | Critical | Control Center, n8n | One row per automation with on/off and batch size. Every database function n8n calls checks its row, so the team can stop any automation from the CRM. | An automation that should be off keeps running. |
| `send_limits` | Critical | Control Center, n8n senders | Daily caps per overall, startup, mailbox or sender, with optional temporary boosts and pauses. This is how the team raises or lowers deal sharing without touching n8n. | Sharing runs too fast (reputation risk) or too slow (lost deals). |

## L. Founder visibility

| Table | Level | Used by | Why it matters | If it goes wrong |
|---|---|---|---|---|
| `visibility_sections` | Core | Founder portal, CRM | The list of things that can be shown or hidden from founders. Adding a new hideable thing is one row. | Visibility controls have nothing to point at. |
| `visibility_template` | Core | Founder portal, CRM | The default: what every founder sees. | All founders see the wrong default. |
| `startup_visibility` | Core | Founder portal, CRM | Per-founder override of the default. | A founder sees something the team hid for them. |
| `founder_hidden_items` | Core | Founder portal, CRM | Hide one deal, investor, meeting or document from one founder. Hidden rows never leave the database. | A specific item the team hid is shown to the founder. |

Totals: 22 critical, 24 core, 18 support.
