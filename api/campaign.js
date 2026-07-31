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
// TO SET UP THE SHEET (once):
//   1. Make a new Google Sheet. Put the number in cell A1. Nothing else.
//   2. File > Share > Publish to web.
//   3. Choose "Comma-separated values (.csv)", click Publish.
//   4. Paste the URL it gives you between the quotes below, and save.
//
// After that, editing A1 updates the site within a minute or two, with no
// redeploy and no code change.
// Leave it as an empty string and the site falls back to the TEENS_JOINED
// number at the top of index.html.
// ---------------------------------------------------------------------------
const TEENS_SHEET_CSV_URL = process.env.TEENS_SHEET_CSV_URL
  || 'https://docs.google.com/spreadsheets/d/e/2PACX-1vS7f7KRoGEjVrj7mE8JnGIQ9t0Hq-rIb6OGPg2nlUKKHjlFriwTGW2f-K3uE80PTZxQDeWghEwWndvy/pub?output=csv';

const CAMPAIGN_URL = 'https://thechesedfund.com/kollelzichrondanielmordechailansky/the-10-giving-challenge';
const GOAL_FALLBACK_CENTS = 2000000;
const STATE_RE = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/;

// First plain whole number anywhere in the sheet wins, so a label in A1 and the
// count in B1 works just as well as the number on its own.
const parseTeens = (csv) => {
  for (const cell of csv.split(/[\r\n,]+/)) {
    const value = cell.trim().replace(/^"|"$/g, '');
    if (/^\d+$/.test(value)) return Number(value);
  }
  return null;
};

const readTeensSheet = async () => {
  if (!TEENS_SHEET_CSV_URL) return null;
  try {
    const response = await fetch(TEENS_SHEET_CSV_URL, { redirect: 'follow' });
    if (!response.ok) return null;
    return parseTeens(await response.text());
  } catch {
    return null; // sheet unreachable — the page keeps its own fallback number
  }
};

module.exports = async (req, res) => {
  const teensJoined = await readTeensSheet();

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
      source: 'fallback',
      error: error.message
    });
  }
};
