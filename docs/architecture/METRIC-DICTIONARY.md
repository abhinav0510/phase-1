# Metric dictionary

Version 1, 9 December 2026. Meanings agreed by the client in writing (sign-off decision 3,
`DELIVERY-PHASES.md` §8.1). Goal B2: every number is defined once, here, and computed once, in the
database function named in the last column. No screen counts anything itself.

Changing a definition later is a change to one function: every screen (founder portal, investor
portal, CRM, daily report) follows at once. A change also recomputes past figures; if a figure
already sent to someone must stay as it was, keep a copy before the change.

All times are IST. "Now" is the database's clock, not the browser's.

| Number | Meaning agreed with the client | Exact rule | Computed in |
|---|---|---|---|
| **Scheduled meeting** | A meeting that is booked and is still to happen | `meetings.status = 'scheduled'` and `scheduled_at > now()` | `startup_meetings()` |
| **Second meeting** | The same investor and founder meet again after an earlier meeting. Counts **as soon as it is booked** | A meeting (`scheduled` or `held`) for a startup × investor pair that already has an earlier `held` meeting; stored as `meetings.is_second`, set by trigger | `startup_meetings()` |
| **Meeting held** | A meeting that took place | `meetings.status = 'held'` | `startup_meetings()` |
| **Reply** | The investor answered a shared deal, positively or negatively | A deal with at least one `deal_events` row of kind `reply`. Out-of-office auto-replies and bounces are not replies | `startup_summary()`, `daily_report()` |
| **Active deal** | A deal that is live: shared, not passed or closed, and with recent activity | `deals.status in ('active','replied','interested','meeting')` and `coalesce(last_contact_at, first_shared_at) >= now() - 60 days` | `deal_board()`, `startup_summary()` |
| **Investors shared with** | Firms that received the startup's first email | Distinct `deals.investor_id` with a `deal_messages` row of step `initial` and status `sent` | `startup_summary()` |

"Active deal" uses the proposed 60-day rule; the client confirmed on 9 Dec that it can be changed
later.

## Money

All amounts are stored in **INR crore** (columns ending `_cr`). Amounts that arrive in another
currency are converted at a fixed rate held in `app_config` (`fx_usd_inr = 100`, decision 7), and the
original amount and currency are kept next to the INR value (`original_amounts`, see
`DB-SCHEMA-DESIGN.md` §5.3). Screens show INR; the original is shown where it differs.
