// Demo data for the fake Supabase in server.mjs. Every name is made up and every
// address is on the reserved .test domain. Nothing here reaches the real database.
export const PASSWORD = "demo-password-1";

export const STARTUP = { alpha: 101, beta: 102, gamma: 103, delta: 104, epsilon: 105, zeta: 106, eta: 107, theta: 108 };
export const INVESTOR = { capital: 201, passed: 202, paused: 203, queued: 204, betaOnly: 205, dollar: 206, northbridge: 207 };

// Phase 2 investor portal: Google accounts the mock sign-in offers.
export const GOOGLE = { investor: "investor@northbridge.test", stranger: "stranger@gmail.test", noAccess: "hidden.partner@demo-capital.test" };

/** Text that belongs only to Demo Beta. Founder Alpha must never see it. */
export const BETA_SECRET = "BETA-SECRET-MARKER";
/** Investor contact details that must never reach a founder. */
export const INVESTOR_CONTACTS = ["hidden.partner@demo-capital.test", "Hidden Partner", "linkedin.com/in/hidden-partner", "98765 43210"];

const iso = (daysFromNow, hour = 10) => {
  const d = new Date(Date.now() + daysFromNow * 86400000);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString();
};
const date = (daysFromNow) => iso(daysFromNow).slice(0, 10);
const NOW = "2026-10-01T10:00:00Z";
/** An IST calendar day relative to today, as the PIPELINE sheet writes it. */
const istDay = (daysFromToday) => new Date(Date.now() + 5.5 * 3600e3 + daysFromToday * 86400000).toISOString().slice(0, 10);
/**
 * A sharing date relative to the day the row is READ, not the day the mock started. A CI run
 * that starts before midnight IST and reaches the "today" tests after it must still see these
 * rows as shared today. Writing the field turns it into a plain value.
 */
const istDayLive = (daysFromToday) => ({ istDayLive: daysFromToday });
const liveDate = (row, field) => {
  const offset = row[field]?.istDayLive;
  if (offset === undefined) return row;
  Object.defineProperty(row, field, {
    enumerable: true,
    configurable: true,
    get: () => istDay(offset),
    set(v) { Object.defineProperty(row, field, { value: v, writable: true, enumerable: true, configurable: true }); },
  });
  return row;
};
const pipe = (n, startup, investor, deal_shared, date_shared, extra = {}) => liveDate({
  deal_id: `D${String(n).padStart(5, "0")}`, row_no: n + 1, startup, owner: "Aditya", investor, investor_domains: [],
  match_type: "Exact match", deal_shared, date_shared, channel: "Email", thread_id: null, fu1_date: null, fu2_date: null, fu3_date: null,
  last_contact: null, next_action: null, investor_response: null, pass_reason: null, meeting_scheduled: null, meeting_date: null,
  meetings_held: null, meeting_outcome: null, deal_status: null, pause: null, current_stage: null, synced_at: new Date(Date.now() - 5 * 60000).toISOString(),
  ...extra,
}, "date_shared");

const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const USER = {
  team: uid(1),
  alpha: uid(101),
  beta: uid(102),
  gamma: uid(103),
  delta: uid(104),
  epsilon: uid(105),
  inactive: uid(106),
  zeta: uid(107),
  eta: uid(108),
  theta: uid(109),
};

function startup(id, name, extra = {}) {
  return {
    id, name, sector: "FoodTech", subsector: "Demo niche", stage: "Seed", bucket: "HOT10", owner_name: "Demo Owner", status: "live",
    ask_current_cr: 5, ask_reset_cr: null, reset_written_at: null, revenue_note: null, revenue_inr_l: null, burn_inr_l: null,
    runway_months: null, score: null, scored_at: null, rule_tier: null, mandate_signed_on: "2026-01-15", mandate_closed_on: null,
    notes: null, created_at: NOW, updated_at: NOW, ask_currency: "INR", ask_amount: 5, ask_as_written: "INR 5 Cr", ask_source: "demo call",
    ask_updated_on: "2026-09-04", allocation_left_amount: null, allocation_left_as_written: null, allocation_source: null, allocation_updated_on: null,
    lifecycle_status: "active", pause_reason: null, raise_inr_cr: 5,
    ...extra,
  };
}

function investor(id, name, extra = {}) {
  return {
    id, name, contact_person: "Hidden Partner", email: "hidden.partner@demo-capital.test", cc_email: null,
    linkedin_url: "https://linkedin.com/in/hidden-partner", type: "vc", status: "active", sectors: ["foodtech", "saas"],
    stage_pref: ["seed", "pre_series_a"], sector_mode: "LIST", stage_min: "SEED", stage_max: "PRE_SERIES_A", sectors_excluded: [], models_excluded: [],
    cheque_min_cr: 2, cheque_max_cr: 10, cheque_as_written: "INR 2-10 Cr", geography: "India",
    do_not_contact: false, suppressed: false, last_contacted_on: null, thesis_call_on: null, source: "demo", notes: "internal desk note",
    created_at: NOW, updated_at: NOW,
    ...extra,
  };
}

function meeting(id, startupId, title, at, extra = {}) {
  return {
    id, startup_id: startupId, investor_id: null, scheduled_at: at, held: null, is_second: false, source: "email", from_matcher: false,
    fireflies_id: null, meet_link: null, notes: title, created_at: NOW, startup_name: null, investor_name: null, in_book: true,
    ...extra,
  };
}

function crmBoard(dealId, code, startupId, startupName, investorId, investorName, ownerId, ownerName, status, extra = {}) {
  return {
    deal_id: dealId, deal_code: code, startup_id: startupId, startup_name: startupName, investor_id: investorId, investor_name: investorName,
    owner_id: ownerId, owner_name: ownerName, status, is_active: false, is_paused: false, first_shared_at: null, last_contact_at: null,
    days_since_contact: null, next_action: null, next_due: null, days_overdue: 0, next_message_step: null, next_message_on: null,
    replied: false, version: 1, ...extra,
  };
}

function report(id, startupId, weekStart, source, sentTo, extra = {}) {
  return {
    id, startup_id: startupId, startup_key: `s${startupId}`, startup_name: `S${startupId}`, week_start: weekStart, week_end: null,
    owner_name: "Demo Owner", founder_name: "Demo Founder", reached: 5, followups: 2, passed: 1, meetings: 1, feedback_count: 0,
    meeting_list: [], passed_list: [], feedback_list: [], subject: "Weekly update", report_html: null, sent_to: sentTo, source,
    created_at: NOW, updated_at: NOW,
    ...extra,
  };
}

// ---------------------------------------------------------------- demo mode
// MOCK_DEMO=1 (the preview servers, never the tests) fills every demo startup with a
// complete, team-approved profile, monthly figures and rounds, so the investor portal
// can be seen in full. The tests keep the sparse data their checks rely on.
const DEMO_PROFILES = {
  101: { revenue: 250, alloc: 2, founders: "Asha Rao (CEO), Vikram Shah (COO)", one: "Cloud kitchens for corporate cafeterias, run on our own ordering software", model: "B2B services", city: "Bengaluru", year: "2021", team: "42", raise: "INR 5 Cr", inst: "CCPS", val: "INR 40 Cr pre-money", committed: "INR 1.5 Cr from existing angels", use: "Open 6 new kitchens in Pune and Hyderabad, and grow the sales team.", prev: "INR 1 Cr pre-seed (2025)", desc: "We run kitchens inside office parks and feed 18,000 employees a day across 40 corporate clients. Our software takes orders, plans menus and cuts food waste by 30%. Contracts are 2–3 years, so revenue is predictable." },
  103: { revenue: 90, alloc: 3, founders: "Karan Mehta (CEO), Dr. Leela Nair (CTO)", one: "Warehouse picking robots that pay for themselves in 14 months", model: "Hardware / DeepTech", city: "Pune", year: "2022", team: "26", raise: "INR 8 Cr", inst: "Equity", val: "INR 60 Cr pre-money", committed: "INR 2 Cr from a strategic investor", use: "Build 40 robots for three signed pilots and certify the next model.", prev: "INR 2.5 Cr seed (2024)", desc: "Our robots pick and pack mixed orders in existing warehouses without new racking. Three 3PLs run pilots today; two have signed purchase orders for the next batch." },
  104: { revenue: 410, alloc: 1.5, founders: "Neha Kapoor (CEO)", one: "Ayurvedic skincare sold direct to 300,000 customers", model: "D2C brand", city: "Mumbai", year: "2020", team: "35", raise: "INR 6 Cr", inst: "CCPS", val: "INR 55 Cr pre-money", committed: "INR 1 Cr", use: "Retail expansion into 400 pharmacies and two new product lines.", prev: "INR 3 Cr seed (2023)", desc: "A D2C skincare brand with 38% repeat purchase. 70% of sales come from our own site and app, the rest from marketplaces and 120 pharmacies." },
  105: { revenue: 520, alloc: 4, founders: "Rohan Gupta (CEO), Sara Thomas (CTO)", one: "Working-capital loans for small retailers, underwritten from their sales data", model: "Lending / financial services", city: "Gurugram", year: "2021", team: "58", raise: "INR 15 Cr", inst: "Equity", val: "INR 120 Cr pre-money", committed: "INR 5 Cr from the lead", use: "Grow the loan book with two bank partners and launch in three new states.", prev: "INR 6 Cr seed (2023)", desc: "We lend to kirana stores and small retailers using their POS and UPI data. Defaults are under 1.8% across 22,000 loans." },
  106: { revenue: 180, alloc: 0.6, founders: "Aditi Rao (CEO)", one: "Electric three-wheeler fleets leased to last-mile delivery companies", model: "B2B services", city: "Chennai", year: "2022", team: "30", raise: "US$1.5M", inst: "SAFE / iSAFE", val: "Open", committed: "US$500K", use: "Add 300 vehicles and two charging hubs.", prev: "US$2M seed note (2025)", desc: "We lease 600 electric three-wheelers to e-commerce and grocery delivery fleets, with charging and maintenance included." },
  108: { revenue: 300, alloc: 2.5, founders: "Priya Menon (CEO), Arjun Das (CTO)", one: "Spreadsheet-native FP&A for Indian mid-market finance teams", model: "B2B SaaS", city: "Hyderabad", year: "2022", team: "24", raise: "INR 5 Cr", inst: "CCPS", val: "INR 45 Cr pre-money", committed: "INR 1 Cr", use: "Sales team for the US market and two new integrations (Tally, Zoho).", prev: "INR 1.5 Cr pre-seed (2024)", desc: "Finance teams plan and report inside the spreadsheets they already use; we connect them to their ERP and bank data. 140 paying customers, 128% net revenue retention." },
};

function applyDemo(tables) {
  const months = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(2025, 10 + i, 1));
    return d.toISOString().slice(0, 7);
  });
  tables.startup_profiles = tables.startup_profiles.filter((p) => !DEMO_PROFILES[p.startup_id]);
  for (const [id, d] of Object.entries(DEMO_PROFILES)) {
    const sid = Number(id);
    const st = tables.startups.find((x) => x.id === sid);
    st.revenue_inr_l = d.revenue;
    if (st.ask_currency !== "USD") st.allocation_left_amount = d.alloc;
    const answers = {
      one_liner: d.one, description: d.desc, website: `https://${st.name.toLowerCase().replace(/[^a-z]+/g, "")}.example`, sector: st.sector, subsector: st.subsector,
      business_model: d.model, markets: ["India"], hq_city: d.city, founded_year: d.year, founders: d.founders, women_led: /Asha|Leela|Neha|Sara|Aditi|Priya/.test(d.founders) ? "Yes" : "No",
      team_size: d.team, revenue_inr_l: String(d.revenue), raise_amount: d.raise, instrument: d.inst, valuation: d.val, committed: d.committed,
      use_of_funds: d.use, previous_funding: d.prev,
    };
    tables.startup_profiles.push({
      id: 100 + sid, startup_id: sid, status: "approved", answers, approved_answers: answers, submitted_at: iso(-20), reviewed_at: iso(-18),
      reviewed_by: USER.team, reviewed_by_email: "team@sidana.test", review_note: null, updated_by: null, created_at: NOW, updated_at: NOW,
    });
    const base = d.revenue / 12;
    months.forEach((m, i) => {
      const rev = Math.round(base * (0.7 + i * 0.05) * 10) / 10;
      tables.startup_financial_months.push({ id: sid * 100 + i, startup_id: sid, month: m, revenue_inr_l: rev, mrr_inr_l: rev, expenses_inr_l: Math.round(rev * 1.15 * 10) / 10 });
    });
  }
  // Northbridge's past deals: two passes with reasons, one that didn't close, two never answered.
  tables.startups.push(startup(109, "Demo Iota Health", { sector: "HealthTech", stage: "Seed", status: "closed", revenue_inr_l: 140 }));
  const NB = INVESTOR.northbridge;
  tables.mail_log.push(
    { id: 901, startup_id: 105, investor_id: NB, sent_at: iso(-40), reply_kind: null, subject: "Demo Epsilon Fintech", reply_gist: null },
    { id: 902, startup_id: 105, investor_id: NB, sent_at: iso(-38), reply_kind: "pass", subject: "Re: Demo Epsilon Fintech", reply_gist: "Lending is outside our mandate this year; we'd look again at Series B." },
    { id: 903, startup_id: 103, investor_id: NB, sent_at: iso(-30), reply_kind: null, subject: "Demo Gamma Robotics", reply_gist: null },
    { id: 904, startup_id: 103, investor_id: NB, sent_at: iso(-27), reply_kind: "pass", subject: "Re: Demo Gamma Robotics", reply_gist: "Too early on hardware revenue. Happy to revisit once two pilots convert." },
    { id: 905, startup_id: 109, investor_id: NB, sent_at: iso(-60), reply_kind: null, subject: "Demo Iota Health", reply_gist: null },
    { id: 906, startup_id: 109, investor_id: NB, sent_at: iso(-57), reply_kind: "interested", subject: "Re: Demo Iota Health", reply_gist: "Interested. Please share the cohort data and the hospital contracts." },
    { id: 907, startup_id: 104, investor_id: NB, sent_at: iso(-20), reply_kind: null, subject: "Demo Delta Retail", reply_gist: null },
    { id: 908, startup_id: 106, investor_id: NB, sent_at: iso(-15), reply_kind: null, subject: "Demo Zeta Mobility", reply_gist: null },
    // The deal whose reply opened portal access, and a newer one not answered yet.
    { id: 909, startup_id: 101, investor_id: NB, sent_at: iso(-5), reply_kind: null, subject: "Demo Alpha Foods", reply_gist: null },
    { id: 910, startup_id: 101, investor_id: NB, sent_at: iso(-2), reply_kind: "invite", subject: "Re: Demo Alpha Foods", reply_gist: "Happy to meet. Please send the deck and the kitchen-level P&L." },
    { id: 911, startup_id: 108, investor_id: NB, sent_at: iso(-3), reply_kind: null, subject: "Demo Theta Sheets", reply_gist: null },
    { id: 912, startup_id: 110, investor_id: NB, sent_at: iso(-90), reply_kind: null, subject: "Demo Kappa Logistics", reply_gist: null },
  );
  tables.startups.push(startup(110, "Demo Kappa Logistics", { sector: "Logistics", stage: "Seed", status: "mandate_closed" }));

  // More of Northbridge's history: a fuller Past deals tab.
  {
    tables.startups.push(
      startup(111, "Demo Lambda Agritech", { sector: "AgriTech", stage: "Seed", status: "closed", revenue_inr_l: 220 }),
      startup(112, "Demo Mu Payments", { sector: "FinTech", stage: "Series A", status: "closed", revenue_inr_l: 610 }),
      startup(113, "Demo Nu Edtech", { sector: "EdTech", stage: "Pre-seed", status: "silent", revenue_inr_l: 35 }),
      startup(114, "Demo Xi Cleantech", { sector: "CleanTech", stage: "Seed", status: "mandate_closed", revenue_inr_l: 90 }),
      startup(115, "Demo Omicron SaaS", { sector: "SaaS", stage: "Seed", status: "closed", revenue_inr_l: 180 }),
      startup(116, "Demo Pi Wellness", { sector: "HealthTech", stage: "Seed", status: "closed", revenue_inr_l: 75 }),
    );
    tables.mail_log.push(
      { id: 951, startup_id: 111, investor_id: NB, sent_at: iso(-120), reply_kind: null, subject: "Demo Lambda Agritech", reply_gist: null },
      { id: 952, startup_id: 111, investor_id: NB, sent_at: iso(-117), reply_kind: "pass", subject: "Re: Demo Lambda Agritech", reply_gist: "Agri supply chains are outside our current thesis. Strong team though." },
      { id: 953, startup_id: 112, investor_id: NB, sent_at: iso(-100), reply_kind: null, subject: "Demo Mu Payments", reply_gist: null },
      { id: 954, startup_id: 112, investor_id: NB, sent_at: iso(-96), reply_kind: "interested", subject: "Re: Demo Mu Payments", reply_gist: "Interested. Can we see the TPV by merchant cohort and the take rate trend?" },
      { id: 955, startup_id: 113, investor_id: NB, sent_at: iso(-80), reply_kind: null, subject: "Demo Nu Edtech", reply_gist: null },
      { id: 956, startup_id: 114, investor_id: NB, sent_at: iso(-75), reply_kind: null, subject: "Demo Xi Cleantech", reply_gist: null },
      { id: 957, startup_id: 114, investor_id: NB, sent_at: iso(-71), reply_kind: "invite", subject: "Re: Demo Xi Cleantech", reply_gist: "Let's set up a call with the founders next week." },
      { id: 958, startup_id: 115, investor_id: NB, sent_at: iso(-65), reply_kind: null, subject: "Demo Omicron SaaS", reply_gist: null },
      { id: 959, startup_id: 115, investor_id: NB, sent_at: iso(-62), reply_kind: "pass", subject: "Re: Demo Omicron SaaS", reply_gist: "Valuation is ahead of where we can get to at this ARR." },
      { id: 960, startup_id: 116, investor_id: NB, sent_at: iso(-50), reply_kind: null, subject: "Demo Pi Wellness", reply_gist: null },
    );
  }
  return tables;
}

// The agents' STARTUP_PROFILE codes for each demo startup, as SYNC-MATCH-PROFILE copies them.
const SECTOR_CODE = {
  FoodTech: "FNB_PACKAGED_FOOD", HealthTech: "HEALTHTECH_DIGITAL", DeepTech: "MANUFACTURING_INDUSTRIAL", D2C: "D2C_HOME_LIFESTYLE",
  FinTech: "FINTECH_PAYMENTS", Mobility: "EV_CLEAN_MOBILITY", SaaS: "SAAS_ENTERPRISE", Logistics: "LOGISTICS_SUPPLY_CHAIN",
  AgriTech: "AGRITECH", EdTech: "EDTECH_K12_TESTPREP", CleanTech: "CLIMATE_ENERGY",
};
const STAGE_CODE = { "Pre-seed": "PRE_SEED", Seed: "SEED", "Series A": "SERIES_A" };

function matchProfiles(startups) {
  return startups
    .filter((st) => SECTOR_CODE[st.sector])
    .map((st) => ({
      startup_name: st.name, active: true, confirmed: "AUTO", sector_codes: [SECTOR_CODE[st.sector]], business_model: "B2B_SAAS",
      stage_code: STAGE_CODE[st.stage] ?? null, raise_cr: st.ask_current_cr, arr_cr: null, geography: "India", synced_at: NOW,
    }));
}

export function buildSeed() {
  const built = buildBaseSeed();
  if (process.env.MOCK_DEMO === "1") applyDemo(built.tables);
  built.tables.startup_match_profile = matchProfiles(built.tables.startups);
  return built;
}

function buildBaseSeed() {
  const startups = [
    startup(STARTUP.alpha, "Demo Alpha Foods", {
      revenue_inr_l: 250, burn_inr_l: 12, runway_months: 14, revenue_note: "Demo run-rate note; INR 6L MRR",
      allocation_left_as_written: "INR 2 Cr", score: 80, rule_tier: "A",
    }),
    startup(STARTUP.beta, "Demo Beta Labs", { sector: "HealthTech", notes: BETA_SECRET, revenue_note: BETA_SECRET, status: "blocked", ask_as_written: "INR 99 Cr" }),
    startup(STARTUP.gamma, "Demo Gamma Robotics", { sector: "DeepTech", lifecycle_status: "paused", pause_reason: "Founder asked to wait for the new deck", bucket: "C" }),
    startup(STARTUP.delta, "Demo Delta Retail", { sector: "D2C" }),
    startup(STARTUP.epsilon, "Demo Epsilon Fintech", { sector: "FinTech", stage: "Series A" }),
    startup(STARTUP.zeta, "Demo Zeta Mobility", {
      sector: "Mobility", ask_currency: "USD", ask_amount: 1.5, ask_as_written: "US$1.5M", allocation_left_as_written: "US$500K",
      revenue_note: "ARR US$250K", notes: "Raising alongside a US$2M note",
    }),
    startup(STARTUP.eta, "Demo Eta Empty", { sector: null, stage: null, owner_name: null, ask_as_written: null, ask_amount: null, ask_current_cr: null, ask_updated_on: null }),
    // Only the uploaded-figures spec uses Theta, so nothing about it is ever cached beforehand.
    startup(STARTUP.theta, "Demo Theta Sheets", { sector: "SaaS" }),
  ];

  const users = [
    { id: USER.team, email: "team@sidana.test", password: PASSWORD, app_metadata: {} },
    { id: USER.alpha, email: "s101@founders.sidana.local", password: PASSWORD, app_metadata: {} },
    { id: USER.beta, email: "s102@founders.sidana.local", password: PASSWORD, app_metadata: {} },
    { id: USER.gamma, email: "s103@founders.sidana.local", password: PASSWORD, app_metadata: { must_reset: true } },
    { id: USER.delta, email: "s104@founders.sidana.local", password: PASSWORD, app_metadata: {} },
    { id: USER.epsilon, email: "s105@founders.sidana.local", password: PASSWORD, app_metadata: {} },
    { id: USER.inactive, email: "inactive@sidana.test", password: PASSWORD, app_metadata: {} },
    { id: USER.zeta, email: "s106@founders.sidana.local", password: PASSWORD, app_metadata: {} },
    { id: USER.eta, email: "s107@founders.sidana.local", password: PASSWORD, app_metadata: {} },
    { id: USER.theta, email: "s108@founders.sidana.local", password: PASSWORD, app_metadata: {} },
  ];

  const appUser = (id, email, role, startupId, active = true) => ({
    id, email, full_name: email.split("@")[0], role, startup_id: startupId, investor_id: null, active, created_at: NOW,
  });

  return {
    users,
    tables: {
      startups,
      app_users: [
        appUser(USER.team, "team@sidana.test", "owner", null),
        appUser(USER.alpha, "s101@founders.sidana.local", "founder", STARTUP.alpha),
        appUser(USER.beta, "s102@founders.sidana.local", "founder", STARTUP.beta),
        appUser(USER.gamma, "s103@founders.sidana.local", "founder", STARTUP.gamma),
        appUser(USER.delta, "s104@founders.sidana.local", "founder", STARTUP.delta),
        appUser(USER.epsilon, "s105@founders.sidana.local", "founder", STARTUP.epsilon),
        appUser(USER.inactive, "inactive@sidana.test", "owner", null, false),
        appUser(USER.zeta, "s106@founders.sidana.local", "founder", STARTUP.zeta),
        appUser(USER.eta, "s107@founders.sidana.local", "founder", STARTUP.eta),
        appUser(USER.theta, "s108@founders.sidana.local", "founder", STARTUP.theta),
      ],
      investors: [
        investor(INVESTOR.capital, "Demo Capital"),
        investor(INVESTOR.passed, "Passed Partners", { type: "family_office", sectors: ["D2C_HOME_LIFESTYLE"], geography: "Global" }),
        investor(INVESTOR.paused, "Paused Fund Internal"),
        investor(INVESTOR.queued, "Queue Ventures"),
        investor(INVESTOR.betaOnly, `Beta Only Ventures`),
        investor(INVESTOR.dollar, "Demo Dollar Fund", { cheque_min_cr: 8.5, cheque_max_cr: 17, cheque_as_written: "US$1-2M (INR 8.5-17 Cr)" }),
        investor(INVESTOR.northbridge, "Northbridge Demo Fund", {
          contact_person: "Rhea Investor", email: "investor@northbridge.test", sectors: ["FNB_PACKAGED_FOOD", "SAAS_ENTERPRISE"], stage_pref: ["Seed"],
          stage_min: "SEED", stage_max: "SEED",
          cheque_min_cr: 1, cheque_max_cr: 5, cheque_as_written: "INR 1-5 Cr",
        }),
      ],
      matches: [
        { id: 1, startup_id: STARTUP.alpha, investor_id: INVESTOR.capital, type: "exact", state: "sent", score: 90, stage_fit: true, cheque_fit: true, priority: 1, created_at: NOW },
        { id: 2, startup_id: STARTUP.alpha, investor_id: INVESTOR.passed, type: "exact", state: "sent", score: 70, stage_fit: true, cheque_fit: false, priority: 2, created_at: NOW },
        { id: 3, startup_id: STARTUP.alpha, investor_id: INVESTOR.paused, type: "stage_off", state: "paused", score: 40, stage_fit: false, cheque_fit: false, priority: 3, created_at: NOW },
        { id: 4, startup_id: STARTUP.alpha, investor_id: INVESTOR.queued, type: "exact", state: "queued", score: 60, stage_fit: true, cheque_fit: true, priority: 4, created_at: NOW },
        { id: 6, startup_id: STARTUP.zeta, investor_id: INVESTOR.dollar, type: "exact", state: "sent", score: 75, stage_fit: true, cheque_fit: true, priority: 1, created_at: NOW },
        { id: 5, startup_id: STARTUP.beta, investor_id: INVESTOR.betaOnly, type: "exact", state: "sent", score: 60, stage_fit: true, cheque_fit: true, priority: 1, created_at: NOW },
      ],
      mail_log: [
        { id: 1, startup_id: STARTUP.alpha, investor_id: INVESTOR.capital, sent_at: iso(-3), reply_kind: "invite", subject: "Re: Demo Alpha", reply_gist: "Happy to meet. Write to hidden.partner@demo-capital.test, call +91 98765 43210 or see linkedin.com/in/hidden-partner" },
        { id: 2, startup_id: STARTUP.alpha, investor_id: INVESTOR.passed, sent_at: iso(-5), reply_kind: "pass", subject: "Re: Demo Alpha", reply_gist: "Too early for our fund right now" },
        { id: 3, startup_id: STARTUP.alpha, investor_id: INVESTOR.queued, sent_at: iso(-1), reply_kind: null, subject: "Outbound", reply_gist: null },
        { id: 4, startup_id: STARTUP.beta, investor_id: INVESTOR.betaOnly, sent_at: iso(-2), reply_kind: "pass", subject: "Re: Beta", reply_gist: BETA_SECRET },
        // The CRM deal page's thread for D90001 (no startup or investor on purpose, see deal_board).
        { id: 90001, startup_id: null, investor_id: null, thread_id: "demo-thread-9001", sent_at: iso(-12), mailbox: "demo-sender@sidanaventures.com", from_email: "demo-sender@sidanaventures.com",
          reply_kind: null, subject: "Demo Alpha Foods | Packaged food", snippet: "Hi, sharing a deal that fits Demo Capital&#39;s thesis.", reply_gist: null },
        { id: 90002, startup_id: null, investor_id: null, thread_id: "demo-thread-9001", sent_at: iso(-3), mailbox: "demo-sender@sidanaventures.com", from_email: "partner@demo-capital.test",
          reply_kind: "interested", subject: "Re: Demo Alpha Foods | Packaged food", snippet: "Interesting. Can you share the data room?", reply_gist: "Wants the data room" },
      ],
      // The team calendar copy. The first two are intro calls; the rest must never show as one.
      cal_events: [
        { ical_uid: "cal-intro-soon", summary: "Asha (Demo Newco) and Sidana Ventures", start_at: iso(5, 12), status: "confirmed", meet_link: "https://meet.example.test/intro", attendees: "demo-sender@sidanaventures.com,asha@demo-newco.test" },
        { ical_uid: "cal-intro-past", summary: "Demo Oldco and Sidana Ventures LLP", start_at: iso(-6), status: "confirmed", meet_link: null, attendees: "demo-sender@sidanaventures.com,hello@demo-oldco.test,cfo@demo-oldco.test" },
        { ical_uid: "cal-internal", summary: "Demo team plan (internal)", start_at: iso(5, 13), status: "confirmed", meet_link: null, attendees: "demo-sender@sidanaventures.com,guest@demo-newco.test" },
        { ical_uid: "cal-team-only", summary: "Demo desk review", start_at: iso(5, 14), status: "confirmed", meet_link: null, attendees: "demo-sender@sidanaventures.com" },
        { ical_uid: "cal-known-meeting", summary: "Demo Alpha Foods <> Demo Capital | Sidana Ventures", start_at: iso(5), status: "confirmed", meet_link: null, attendees: "demo-sender@sidanaventures.com,partner@demo-capital.test" },
      ],
      meetings: [
        // Upcoming, with a join link.
        meeting(1, STARTUP.alpha, "Demo Alpha Foods <> Demo Capital | Sidana Ventures", iso(5), { investor_id: INVESTOR.capital, meet_link: "https://meet.example.test/abc", ical_uid: "cal-known-meeting" }),
        // The same meeting stored twice: one named, one not.
        meeting(2, STARTUP.alpha, "Demo Alpha Foods <> Twice Saved Ventures and Sidana Ventures", iso(-10), { investor_id: INVESTOR.capital, investor_name: "Demo Capital" }),
        meeting(3, STARTUP.alpha, "Demo Alpha Foods <> Twice Saved Ventures and Sidana Ventures", iso(-10), { investor_id: INVESTOR.capital }),
        // Investor on the left of the title, with a stray "I" for the pipe.
        meeting(4, STARTUP.alpha, "Left Side Capital <> Demo Alpha Foods I Sidana Ventures", iso(-12), { investor_id: INVESTOR.capital }),
        // Real investor who is not in the investor list.
        meeting(5, STARTUP.alpha, "Demo Alpha Foods <> Not Listed Fund and Sidana Ventures", iso(-14), { in_book: false }),
        // No usable title: the name comes from the investor list.
        meeting(6, STARTUP.alpha, "", iso(-16), { investor_id: INVESTOR.queued }),
        // Never shown to a founder.
        meeting(7, STARTUP.alpha, "Demo Alpha Foods (Internal S.V Team Discussion) and Sidana Ventures", iso(-18), { in_book: false, investor_name: "Internal S.V Team" }),
        meeting(8, STARTUP.alpha, "Demo Alpha Foods and SV SHARKS 5.0", iso(-19), { in_book: false, investor_name: "SHARKS 5.0" }),
        meeting(9, STARTUP.alpha, "Canceled: Demo Alpha Foods <> Cancelled Capital and Sidana Ventures", iso(-20), { investor_id: INVESTOR.capital }),
        meeting(10, STARTUP.alpha, "Demo Alpha Foods <> Mr. Rakesh Sidana", iso(-21), { in_book: false }),
        // Held meeting.
        meeting(11, STARTUP.alpha, "Demo Alpha Foods <> Held Ventures", iso(-25), { investor_id: INVESTOR.capital, held: true }),
        // Belongs to another startup.
        meeting(12, STARTUP.beta, `Demo Beta Labs <> ${BETA_SECRET}`, iso(-2), { investor_id: INVESTOR.betaOnly }),
      ],
      weekly_reports: [
        report(1, STARTUP.alpha, "2026-10-19", "weekly", "alpha.founder@demo.test", {
          week_end: "2026-10-23", reached: 12, followups: 3, passed: 1, meetings: 2, feedback_count: 1,
          meeting_list: ["Demo Capital"], passed_list: ["Passed Partners"], feedback_list: ["Liked the traction"],
        }),
        report(2, STARTUP.alpha, "2026-10-05", "backfill-recomputed", null, { week_end: "2026-10-09", reached: 7 }),
        report(3, STARTUP.alpha, "2026-10-26", "weekly-dashboard-only", null, { reached: 999 }),
        report(4, STARTUP.alpha, "2026-09-28", "backfill-dashboard-only", null, { reached: 998 }),
        report(5, STARTUP.beta, "2026-10-19", "weekly", "beta@demo.test", { reached: 777, feedback_list: [BETA_SECRET] }),
      ],
      // The Pilot sheet's PIPELINE tab, as n8n SYNC-PIPELINE mirrors it.
      pipeline_deals: [
        pipe(1, "Demo Alpha Foods", "Demo Capital - Partner A", "Yes", istDayLive(0), { investor_response: "Interested / Reviewing" }),
        pipe(2, "Demo Alpha Foods", "Passed Partners", "Yes", istDayLive(0), { investor_response: "Pass", pass_reason: "Too early" }),
        pipe(3, "Demo Beta Labs", "Queue Ventures", "Yes", istDayLive(0)),
        // The same firm again today: still one deal shared.
        pipe(4, "Demo Alpha Foods", "Demo Capital - Partner B", "Yes", istDayLive(0)),
        pipe(5, "Demo Gamma Robotics", "Lok Capital", "Yes", istDayLive(-1), { investor_response: "Meeting requested" }),
        pipe(6, "Demo Delta Retail", "Peak XV", "Yes", "2026-09-14", { investor_response: "Passed - not in thesis" }),
        pipe(7, "Demo Delta Retail", "12 Flags VC", "Yes", "2026-09-14"),
        // Not shared: never counted.
        pipe(8, "Demo Delta Retail", "Inflection Point", "No", istDayLive(0)),
        // First shared in September and sent again today: counts on 2 September, not today.
        pipe(9, "Demo Beta Labs", "Peak XV", "Yes", "2026-09-02", { investor_response: "Questions" }),
        pipe(10, "Demo Beta Labs", "Peak XV", "Yes", istDayLive(0)),
        pipe(11, "Demo Beta Labs", "Beta Only Ventures", "Yes", "2026-09-20", { investor_response: "Pass" }),
        pipe(12, "Demo Zeta Mobility", "Demo Dollar Fund", "Yes", "2026-09-25"),
        // Matched but not shared: one queued, one dropped. The team sees both on the admin
        // startup page; the founder sees only "1 more lined up", never the names.
        pipe(13, "Demo Alpha Foods", "Queue Fund Alpha - Partner Q", "No", "", { next_action: "Initial" }),
        pipe(14, "Demo Alpha Foods", "Paused Fund Internal", "No", "", { next_action: "DROPPED - not per strategy" }),
      ],
      // v1 CRM (Phase 3): the team-only Deals board and deal page. deal_board holds what the
      // database function returns; the mock's rpc handler filters it. Mail rows carry no startup or
      // investor, so no founder or investor page ever counts them.
      team_members: [
        { id: 1, display_name: "Owner One", active: true, owns_startups: true, user_id: null, is_super_admin: false },
        { id: 2, display_name: "Owner Two", active: true, owns_startups: true, user_id: null, is_super_admin: false },
        // The signed-in team account, for editing in the CRM (off until crm_editing is true).
        { id: 3, display_name: "Demo Team Lead", active: true, owns_startups: false, user_id: USER.team, is_super_admin: true },
      ],
      team_permissions: [],
      audit_log: [],
      startup_drafts: [],
      setting_rules: [
        { key: "global_pause", sheet_key: "GLOBAL_PAUSE", kind: "switch", min_value: null, max_value: null, is_cap: false, permission: "controls.pause",
          used_by: "WF1, WF2, reply agent", grp: "Pause", sort: 1, label: "Pause all deal sharing", help: "Stops matching and sending until switched back." },
        { key: "daily_new_sends_per_mailbox", sheet_key: "DAILY_NEW_SENDS", kind: "int", min_value: 0, max_value: 500, is_cap: true, permission: "controls.caps",
          used_by: "WF2", grp: "Sending", sort: 10, label: "New investors per mailbox per day", help: null },
        { key: "followup_gaps_days", sheet_key: "FU1_DAYS, FU2_DAYS, FU3_DAYS", kind: "gaps", min_value: 1, max_value: 60, is_cap: false, permission: "controls.caps",
          used_by: "WF2", grp: "Follow-ups", sort: 20, label: "Follow-up days from the first email", help: null },
        { key: "manual_startups", sheet_key: "MANUAL_STARTUPS", kind: "list", min_value: null, max_value: null, is_cap: false, permission: "records.edit",
          used_by: "WF1, WF2, reply agent", grp: "Lists", sort: 30, label: "Startups shared by hand", help: "Automation skips these startups." },
        { key: "blocked_investors", sheet_key: "BLOCKED_INVESTORS", kind: "list", min_value: null, max_value: null, is_cap: false, permission: "records.edit",
          used_by: "WF2, reply agent", grp: "Lists", sort: 31, label: "Investors never emailed", help: null },
      ],
      deal_board: [
        crmBoard(9001, "D90001", STARTUP.alpha, "Demo Alpha Foods", INVESTOR.capital, "Demo Capital", 1, "Aditya", "interested",
          { is_active: true, replied: true, days_since_contact: 3, next_action: "Send the data room link", next_due: date(-2), days_overdue: 2, first_shared_at: iso(-12), last_contact_at: iso(-3) }),
        crmBoard(9002, "D90002", STARTUP.alpha, "Demo Alpha Foods", INVESTOR.passed, "Passed Partners", 1, "Aditya", "passed",
          { is_active: false, replied: true, days_since_contact: 40, next_due: date(-30), days_overdue: 30, first_shared_at: iso(-45), last_contact_at: iso(-40) }),
        crmBoard(9003, "D90003", STARTUP.beta, "Demo Beta Labs", INVESTOR.queued, "Queue Ventures", 2, "Shradha", "active",
          { is_active: true, days_since_contact: 1, next_action: "Follow-up 1", next_due: date(2), first_shared_at: iso(-1), last_contact_at: iso(-1), next_message_step: "fu1", next_message_on: date(2) }),
      ],
      deals: [
        { id: 9001, deal_code: "D90001", startup_id: STARTUP.alpha, investor_id: INVESTOR.capital, match_type: "Exact match", channel: "email", current_stage: "BRIEFED",
          response_kind: "interested", response_text: "Wants the data room", pass_reason: null, committed_cr: null, is_paused: false, pause_reason: null,
          notes: "Partner call went well.", updated_at: iso(-1) },
        { id: 9002, deal_code: "D90002", startup_id: STARTUP.alpha, investor_id: INVESTOR.passed, match_type: "Exact match", channel: "email", current_stage: null,
          response_kind: "pass", response_text: null, pass_reason: "Too early for the fund", committed_cr: null, is_paused: false, pause_reason: null, notes: null, updated_at: iso(-40) },
        { id: 9003, deal_code: "D90003", startup_id: STARTUP.beta, investor_id: INVESTOR.queued, match_type: "Exact match", channel: "email", current_stage: null,
          response_kind: null, response_text: null, pass_reason: null, committed_cr: null, is_paused: false, pause_reason: null, notes: null, updated_at: iso(-1) },
      ],
      investor_contacts: [
        { id: 1, investor_id: INVESTOR.capital, name: "Crm Contact", email: "crm.contact@demo-capital.test", cc_emails: [], linkedin_url: null, is_primary: true, status: "active" },
      ],
      deal_messages: [
        { id: 1, deal_id: 9001, step: "initial", status: "sent", scheduled_for: null, sent_at: iso(-12), thread_id: "demo-thread-9001", hold_reason: null, error: null },
        { id: 2, deal_id: 9001, step: "fu1", status: "sent", scheduled_for: null, sent_at: iso(-8), thread_id: "demo-thread-9001", hold_reason: null, error: null },
        { id: 3, deal_id: 9003, step: "initial", status: "sent", scheduled_for: null, sent_at: iso(-1), thread_id: null, hold_reason: null, error: null },
        { id: 4, deal_id: 9003, step: "fu1", status: "queued", scheduled_for: date(2), sent_at: null, thread_id: null, hold_reason: null, error: null },
      ],
      deal_events: [
        { id: 1, deal_id: 9001, at: iso(-12), kind: "shared", actor: "sheet-loader", payload: { step: "initial", source: "sheet" } },
        { id: 2, deal_id: 9001, at: iso(-8), kind: "followup_sent", actor: "sheet-loader", payload: { step: "fu1", source: "sheet" } },
        { id: 3, deal_id: 9001, at: iso(-3), kind: "reply", actor: "sheet-loader", payload: { text: "Wants the data room", reply_kind: "interested", source: "sheet" } },
        { id: 4, deal_id: 9001, at: iso(-30), kind: "note", actor: "sheet-loader", payload: { legacy: { merged_into: "D90001" }, source: "sheet", date_unknown: true } },
        { id: 5, deal_id: 9002, at: iso(-40), kind: "passed", actor: "sheet-loader", payload: { pass_reason: "Too early for the fund", source: "sheet" } },
      ],
      // The rest of the read-only CRM: criteria, CONFIG, TEMPLATES, DEAL_OPS and the shared daily
      // report (one row per owner per IST day; the mock's rpc handler picks the day asked for).
      investor_criteria: [
        { investor_id: INVESTOR.capital, status: "ACTIVE", sector_mode: "LIST", sectors_in: ["FNB_PACKAGED_FOOD", "SAAS_ENTERPRISE"], sectors_excluded: ["CRYPTO"],
          models_in: ["B2B_SAAS"], models_excluded: [], stage_min: "SEED", stage_max: "PRE_SERIES_A", cheque_min_cr: 2, cheque_max_cr: 10, arr_min_cr: 1,
          revenue_required: true, women_only: false, geography_scope: "India", thesis_summary: "Backs packaged food and SaaS with early revenue.", confidence: "HIGH", review_reason: null },
      ],
      app_config: [
        { key: "global_pause", value: false, description: null, updated_at: iso(-1) },
        { key: "daily_new_sends_per_mailbox", value: 25, description: null, updated_at: iso(-1) },
        { key: "send_window", value: { tz: "Asia/Kolkata", start: "09:30", end: "18:30", days: [1, 2, 3, 4, 5] }, description: null, updated_at: iso(-1) },
        { key: "followup_gaps_days", value: [2, 6, 10], description: null, updated_at: iso(-1) },
        { key: "manual_startups", value: [], description: null, updated_at: iso(-1) },
        { key: "blocked_investors", value: [], description: null, updated_at: iso(-1) },
        { key: "safe_ceiling_per_mailbox", value: 120, description: null, updated_at: iso(-1) },
        { key: "crm_editing", value: false, description: null, updated_at: iso(-1) },
      ],
      // Made-up copies of the TEMPLATES rows the sender uses (plain text; ONBOARDING_INTRO is HTML).
      email_templates: [
        { key: "INITIAL", subject: "{{StartupName}} | {{Sector}} | Raising {{FundraiseAmount}}", version: 3, updated_at: iso(-20), notes: null,
          body_html: "Hi {{ContactPerson}},\n\n{{WhyLine}}\n\n{{MemoBody}}\n{{DeckLine}}\nHappy to set up a short call with the founder." },
        { key: "FU1", subject: "Following up on {{StartupName}}", version: 1, updated_at: iso(-20), notes: null,
          body_html: "Hi {{ContactPerson}},\n\nDid you get a chance to look at {{StartupName}}?" },
        { key: "FU2", subject: "Following up on {{StartupName}}", version: 1, updated_at: iso(-20), notes: null,
          body_html: "Hi {{ContactPerson}},\n\nAny thoughts on {{StartupName}}?" },
        { key: "COLD_INITIAL", subject: "{{BlindSubject}}", version: 2, updated_at: iso(-20), notes: null,
          body_html: "Hi {{ContactPerson}},\n\n{{WhyLine}}\n\nI am {{SenderName}} from Sidana Ventures.\n\n{{MemoBody}}\n\nIf this fits your focus, reply and I will share the company name and deck." },
        { key: "COLD_FU1", subject: "{{BlindSubject}}", version: 1, updated_at: iso(-20), notes: null,
          body_html: "Hi {{ContactPerson}},\n\nFollowing up on {{BlindHook}}." },
        { key: "ONBOARDING_INTRO", subject: "Introducing Sidana Ventures to {{Firm}}", version: 1, updated_at: iso(-20), notes: null,
          body_html: "<p onclick=\"alert(1)\">Hi {{FirstName}},</p><script>window.__tplRan = 1</script><p>{{WhyParagraph}}</p><a href=\"javascript:alert(1)\">bad link</a>" },
        { key: "Marked PILOT TEST so a stray send is obvious", subject: null, version: 1, updated_at: iso(-20), notes: "inactive in the sheet", body_html: null },
      ],
      // Made-up STARTUPS cells in the sheet copy, read by founder_investor_email (migration 0024).
      sheet_startups: [
        { startup_id: STARTUP.alpha, cells: {
          startup: "Demo Alpha Foods", sector: "Food & Beverage", raise_inr_cr: "5 Cr", deck_link: "https://bit.ly/demo-alpha",
          brief_html: "<p><b>Demo Alpha Foods</b> makes ready meals for offices.</p><ul><li>Revenue doubled this year</li></ul><p>Deck: <a href=\"https://bit.ly/demo-alpha\">https://bit.ly/demo-alpha</a></p><img src=x onerror=\"window.__briefRan=1\">",
          brief_noraise_html: "<p><b>Demo Alpha Foods</b> makes ready meals for offices (no raise shown).</p>",
          blind_subject: "An office ready-meals company | Raising 5 Cr",
          blind_html: "<p>An office ready-meals company growing fast.</p>",
          blind_hook: "the office ready-meals company",
        } },
      ],
      workflow_controls: [],
      followups: [],
      doc_requests: [
        { id: 1, deal_id: 9001, startup_id: STARTUP.alpha, investor_id: INVESTOR.capital, kind: "data_room", item: "Data room access", asked_on: date(-3),
          status: "chasing", chases: 1, sent_on: null, notes: null },
      ],
      daily_report: [
        { on_day: istDay(0), owner_id: 1, owner_name: "Aditya", first_emails: 3, followups: 2, replies: 1, passes: 0, meetings_booked: 0, meetings_held: 0 },
        { on_day: istDay(0), owner_id: 2, owner_name: "Shradha", first_emails: 1, followups: 0, replies: 0, passes: 0, meetings_booked: 0, meetings_held: 0 },
        { on_day: istDay(-1), owner_id: 2, owner_name: "Shradha", first_emails: 2, followups: 1, replies: 1, passes: 1, meetings_booked: 1, meetings_held: 0 },
      ],
      pipeline_sync_runs: [
        { id: 1, started_at: new Date(Date.now() - 5 * 60000).toISOString(), finished_at: new Date(Date.now() - 4 * 60000).toISOString(), rows_read: 10, rows_written: 10, rows_removed: 0, ok: true, error: null },
      ],
      startup_decks: [
        { id: 1, startup_id: STARTUP.alpha, sheet_name: "Demo Alpha Foods", deck_link: "https://bit.ly/demo-alpha", resolved_url: "https://drive.google.com/file/d/DEMOFILEID12345/view", drive_file_id: "DEMOFILEID12345", link_kind: "google", synced_at: NOW, created_at: NOW },
        { id: 2, startup_id: STARTUP.delta, sheet_name: "Demo Delta", deck_link: "https://example.test/deck.pdf", resolved_url: null, drive_file_id: null, link_kind: "external", synced_at: NOW, created_at: NOW },
      ],
      startup_contacts: [
        { id: 1, startup_id: STARTUP.alpha, email: "alpha.founder@demo.test", founder_name: "Alpha Founder" },
        { id: 2, startup_id: STARTUP.alpha, email: "alpha.cofounder@demo.test", founder_name: "Alpha Founder" },
        { id: 3, startup_id: STARTUP.beta, email: "beta.founder@demo.test", founder_name: "Beta Founder" },
        { id: 4, startup_id: STARTUP.delta, email: "delta.founder@demo.test", founder_name: "Delta Founder" },
        // One address on two startups can't be used to sign in.
        { id: 5, startup_id: STARTUP.alpha, email: "shared@demo.test", founder_name: "Shared" },
        { id: 6, startup_id: STARTUP.beta, email: "shared@demo.test", founder_name: "Shared" },
      ],
      contact_sync_runs: [{ id: 1, ran_at: iso(-1), trigger: "schedule", rows_read: 6, matched_startups: 3, emails: 6, unmatched: [{ name: "Ghost Startup", emails: 1 }] }],
      startup_profiles: [
        {
          id: 1, startup_id: STARTUP.epsilon, status: "submitted", submitted_at: iso(-1), reviewed_at: null, reviewed_by: null, reviewed_by_email: null, review_note: null,
          updated_by: USER.epsilon, created_at: NOW, updated_at: NOW, approved_answers: null,
          answers: { one_liner: "Demo fintech one-liner", revenue_inr_l: "75", sector: "FinTech" },
        },
      ],
      startup_branding: [],
      // What `npm run import:prefill` loads from the Sidana team's spreadsheet.
      startup_profile_prefill: [
        {
          startup_id: STARTUP.eta, source: "demo.xlsx", imported_at: NOW,
          answers: { one_liner: "Eta team pitch", website: "https://eta.example.test", sector: "Fintech", founders: "Eta Founder (CEO)", business_model: "Not a real model" },
        },
        { startup_id: STARTUP.epsilon, source: "demo.xlsx", imported_at: NOW, answers: { one_liner: "Team pitch for Epsilon", hq_city: "Pune" } },
        { startup_id: STARTUP.theta, source: "demo.xlsx", imported_at: NOW, answers: { one_liner: "Theta memo one-liner", description: "Theta memo overview from the deal memo.", hq_city: "Chennai" } },
      ],
      startup_mis_files: [],
      startup_financial_months: [],
      startup_financial_years: [],
      funding_rounds: [
        { id: 3, startup_id: STARTUP.zeta, closed_on: "2025-06-01", amount: 2, currency: "USD", as_written: "US$2M", instrument: "SAFE", round_name: "Zeta seed", lead_investor_id: null, lead_investor_name: null, notes: null, source: "demo", created_at: NOW },
        { id: 1, startup_id: STARTUP.alpha, closed_on: "2025-06-01", amount: 1, currency: "INR", as_written: "INR 1 Cr", instrument: "SAFE", round_name: "Pre-seed", lead_investor_id: null, lead_investor_name: "Demo Lead Angel", notes: null, source: "demo", created_at: NOW },
        { id: 2, startup_id: STARTUP.beta, closed_on: "2025-06-01", amount: 9, currency: "INR", as_written: BETA_SECRET, instrument: "SAFE", round_name: "Beta round", lead_investor_id: null, lead_investor_name: null, notes: null, source: "demo", created_at: NOW },
      ],
      docs: [
        { id: 1, startup_id: STARTUP.alpha, investor_id: INVESTOR.capital, doc_type: "MIS", requested_at: iso(-4), received_at: null, classification: null, classify_note: null, chaser_count: 2, last_chased_at: iso(-1), created_at: NOW },
        { id: 2, startup_id: STARTUP.alpha, investor_id: INVESTOR.capital, doc_type: "Cap table", requested_at: iso(-9), received_at: iso(-2), classification: null, classify_note: null, chaser_count: 0, last_chased_at: null, created_at: NOW },
      ],
      announcements: [
        { id: 1, title: "Demo live announcement", body: "Visible to founders", kind: "info", audience: "all", is_active: true, publish_at: iso(-2), expires_at: null, created_by: USER.team, created_by_email: "team@sidana.test", created_at: NOW },
        { id: 2, title: "Demo expired announcement", body: "Should be hidden", kind: "info", audience: "all", is_active: true, publish_at: iso(-9), expires_at: iso(-1), created_by: USER.team, created_by_email: "team@sidana.test", created_at: NOW },
        { id: 3, title: "Demo team-only announcement", body: "Should be hidden from founders", kind: "info", audience: "team", is_active: true, publish_at: iso(-2), expires_at: null, created_by: USER.team, created_by_email: "team@sidana.test", created_at: NOW },
        { id: 4, title: "Demo inactive announcement", body: "Should be hidden", kind: "info", audience: "all", is_active: false, publish_at: iso(-2), expires_at: null, created_by: USER.team, created_by_email: "team@sidana.test", created_at: NOW },
      ],
      // Everyone has already seen the live notices, except Founder Beta, who tests the
      // popup. Otherwise the popup would sit on top of every other test's clicks.
      announcement_dismissals: [USER.team, USER.alpha, USER.gamma, USER.delta, USER.epsilon, USER.zeta, USER.eta, USER.theta, USER.inactive].flatMap((user_id, i) =>
        [1, 3].map((announcement_id) => ({ id: i * 10 + announcement_id, user_id, announcement_id })),
      ),
      email_broadcasts: [],
      email_broadcast_recipients: [],

      // ---------------------------------------------------------------- Phase 2: investor portal
      // Northbridge replied asking for Alpha's deck, so access is open and interest recorded.
      investor_portal_access: [
        { investor_id: INVESTOR.northbridge, granted_via: "documents", deal_id: "D-1", startup_id: STARTUP.alpha, invite_status: "sent", invite_sent_at: iso(-1), login_emails: [], granted_at: iso(-1), granted_by: "system", first_signin_at: null, revoked_at: null, revoked_by: null },
      ],
      investor_thesis: [],
      investor_interest: [{ id: 1, investor_id: INVESTOR.northbridge, startup_id: STARTUP.alpha, source: "email_reply", created_at: iso(-1) }],
      // A call booked from the portal, not yet picked up by the calendar sync.
      portal_meetings: [
        { id: 1, investor_id: INVESTOR.northbridge, startup_id: STARTUP.alpha, scheduled_at: iso(4, 11), duration_min: 30, meet_link: "https://meet.google.com/nb-alpha", calendar_event_id: "evt-1", ical_uid: "evt-1@google.com", status: "scheduled", created_by: null, created_at: iso(-1) },
      ],
      chat_threads: [],
      chat_messages: [],
      meeting_conclusions: [
        { ff_id: "ff-twice", meeting_id: 2, meeting_date: iso(-10), title: "Demo Alpha Foods <> Twice Saved Ventures", attendees: null, startup_guess: "Demo Alpha Foods", investor_guess: "Twice Saved Ventures", overview: "Liked the repeat-order numbers; asked for unit economics by city.", action_items: "Send unit economics", ff_url: null, synced_at: iso(-9), linked_by: "auto" },
        { ff_id: "ff-orphan", meeting_id: null, meeting_date: iso(-30), title: "Unknown call", attendees: null, startup_guess: "Nobody Ltd", investor_guess: null, overview: "An unlinked call summary.", action_items: null, ff_url: null, synced_at: iso(-29), linked_by: null },
      ],
      portal_activity: [],
      investor_passes: [],
      investor_deal_triggers: [],
      investor_notifications: [],
      portal_engaged_unresolved: [{ deal_id: "D-9", thread_id: "t-9", startup_name: "Mystery Startup", investor_name: "Unknown Angels", via: "documents", investor_id: null, startup_id: null }],
    },
  };
}

export { date };
