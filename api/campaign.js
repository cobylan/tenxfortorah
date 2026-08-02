// Live campaign totals for the TEN-X FOR TORAH dashboard.
//
// The Chesed Fund has no public API, but every campaign page ships its own
// server state in a __NEXT_DATA__ script tag. We read the numbers straight out
// of that blob and hand them to the front end as clean JSON.
//
// "Teens joined" has no source on The Chesed Fund — teams are disabled on the
// campaign, so there is no sign-up count to read. It comes from a Google Sheet
// instead, so it can be updated from a phone without touching any code.
//
// ---------------------------------------------------------------------------
// WHAT GOES IN THE SHEET
//
//   Column A  how many teens have joined — just the number, e.g. 12
//   Column B  Platinum sponsors, one name per row
//   Column C  Gold sponsors, one name per row
//   Column D  Silver sponsors, one name per row
//
// Start the names at row 1 and go down. Up to 5 names per column; anything
// past the fifth is ignored. Leave a column empty and that tier disappears
// from the site. Empty all three and the whole sponsors block disappears.
//
// TO SET THE SHEET UP (once):
//   1. File > Share > Publish to web.
//   2. Choose "Comma-separated values (.csv)", click Publish.
//   3. Paste the URL it gives you between the quotes below, and save.
//
// After that, editing the sheet updates the site within a minute or two, with
// no redeploy and no code change. Leave the URL empty and the site falls back
// to the TEENS_JOINED number at the top of index.html and shows no sponsors.
// ---------------------------------------------------------------------------
const TEENS_SHEET_CSV_URL = process.env.TEENS_SHEET_CSV_URL
  || 'https://docs.google.com/spreadsheets/d/e/2PACX-1vS7f7KRoGEjVrj7mE8JnGIQ9t0Hq-rIb6OGPg2nlUKKHjlFriwTGW2f-K3uE80PTZxQDeWghEwWndvy/pub?output=csv';

const CAMPAIGN_URL = 'https://thechesedfund.com/kollelzichrondanielmordechailansky/the-10-giving-challenge';
const GOAL_FALLBACK_CENTS = 2000000;
const STATE_RE = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/;

const MAX_SPONSORS_PER_TIER = 5;
const TIERS = [['platinum', 1], ['gold', 2], ['silver', 3]];

// Real CSV, not a split on commas — sponsor names like "Cohen, Avi" arrive
// quoted and would otherwise be torn in half.
const parseCsv = (text) => {
  const rows = [[]];
  let field = '';
  let quoted = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (text[i + 1] === '"') { field += '"'; i += 1; }
      else quoted = false;
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      rows[rows.length - 1].push(field); field = '';
    } else if (ch === '\n') {
      rows[rows.length - 1].push(field); field = ''; rows.push([]);
    } else if (ch !== '\r') {
      field += ch;
    }
  }
  rows[rows.length - 1].push(field);
  return rows;
};

// Column A only, so sponsor names can never be mistaken for the count. Scans
// down the column so a header like "Teens" in A1 does no harm.
const readTeens = (rows) => {
  for (const row of rows) {
    const value = (row[0] || '').trim();
    if (/^\d+$/.test(value)) return Number(value);
  }
  return null;
};

const readTier = (rows, index, tier) => rows
  .map(row => (row[index] || '').trim())
  .filter(name => name && name.toLowerCase() !== tier)
  .slice(0, MAX_SPONSORS_PER_TIER);

const readSheet = async () => {
  if (!TEENS_SHEET_CSV_URL) return { teensJoined: null, sponsors: null };
  try {
    const response = await fetch(TEENS_SHEET_CSV_URL, { redirect: 'follow' });
    if (!response.ok) return { teensJoined: null, sponsors: null };

    const rows = parseCsv(await response.text());
    const sponsors = {};
    for (const [tier, index] of TIERS) sponsors[tier] = readTier(rows, index, tier);

    return { teensJoined: readTeens(rows), sponsors };
  } catch {
    // Sheet unreachable — the page keeps its own fallback count and hides
    // the sponsors block rather than showing a half-built one.
    return { teensJoined: null, sponsors: null };
  }
};

module.exports = async (req, res) => {
  const { teensJoined, sponsors } = await readSheet();

  try {
    const response = await fetch(CAMPAIGN_URL, {
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; TenXForTorah/1.0; +https://github.com/cobylan/tenxfortorah)' }
    });
    if (!response.ok) throw new Error(`upstream responded ${response.status}`);

    const match = STATE_RE.exec(await response.text());
    if (!match) throw new Error('campaign state not found in page');

    const cause = JSON.parse(match[1]).props.initialState.donationActiveCause;
    if (!cause || typeof cause !== 'object') throw new Error('campaign payload missing');

    res.setHeader('cache-control', 's-maxage=60, stale-while-revalidate=300');
    res.status(200).json({
      amountRaised: (cause.amount_funded_cents || 0) / 100,
      donationCount: cause.captured_donations_count || 0,
      goalAmount: (cause.goal_amount_cents || GOAL_FALLBACK_CENTS) / 100,
      ...(teensJoined === null ? {} : { teensJoined }),
      ...(sponsors === null ? {} : { sponsors }),
      source: 'thechesedfund'
    });
  } catch (error) {
    // Never fail the dashboard — the page keeps whatever it already rendered.
    res.setHeader('cache-control', 'no-store');
    res.status(200).json({
      amountRaised: 0,
      donationCount: 0,
      goalAmount: GOAL_FALLBACK_CENTS / 100,
      ...(teensJoined === null ? {} : { teensJoined }),
      ...(sponsors === null ? {} : { sponsors }),
      source: 'fallback',
      error: error.message
    });
  }
};
