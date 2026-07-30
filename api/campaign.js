// Live campaign totals for the TEN-X FOR TORAH dashboard.
//
// The Chesed Fund has no public API, but every campaign page ships its own
// server state in a __NEXT_DATA__ script tag. We read the numbers straight out
// of that blob and hand them to the front end as clean JSON.
//
// "Teens joined" has no source on The Chesed Fund side (teams are disabled on
// this campaign), so it is a manual number: set TEENS_JOINED in the Vercel
// project env and redeploy, or leave it unset for 0.

const CAMPAIGN_URL = 'https://thechesedfund.com/kollelzichrondanielmordechailansky/the-10-giving-challenge';
const GOAL_FALLBACK_CENTS = 2000000;
const STATE_RE = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/;

module.exports = async (req, res) => {
  const teensJoined = Number(process.env.TEENS_JOINED) || 0;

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
      teensJoined,
      source: 'thechesedfund'
    });
  } catch (error) {
    // Never fail the dashboard — the page keeps whatever it already rendered.
    res.setHeader('cache-control', 'no-store');
    res.status(200).json({
      amountRaised: 0,
      donationCount: 0,
      goalAmount: GOAL_FALLBACK_CENTS / 100,
      teensJoined,
      source: 'fallback',
      error: error.message
    });
  }
};
