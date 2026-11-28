// Living Venue Registry drift & freshness inspector.
// Offline mode (default): checks provenance TTL expiration, missing URLs, and OpenReview bindings.
// Online mode (--online): read-only GET queries against OpenReview API v2 Official_Review invitations
// and official CFP URL reachability (HEAD/GET with bounded timeout, zero writes).

export async function inspectRegistryFreshness(registry, options = {}) {
  const now = options.now ? new Date(options.now) : new Date();
  const online = Boolean(options.online);
  const fetchFn = options.fetch ?? globalThis.fetch;
  const maxOnlineChecks = options.maxOnlineChecks ?? 10;

  const stale = [];
  const missingOpenReview = [];
  const openReviewSchemas = [];
  const urlChecks = [];

  for (const venue of registry.venues.values()) {
    const verified = new Date(venue.provenance.verified_at);
    const ageDays = Number.isNaN(verified.getTime())
      ? 9999
      : Math.floor((now.getTime() - verified.getTime()) / (86400 * 1000));
    if (ageDays > venue.provenance.ttl_days) {
      stale.push({ id: venue.id, name: venue.name, ageDays, ttlDays: venue.provenance.ttl_days });
    }
    if (venue.review_process?.platform === 'openreview' && !venue.openreview_venue_id) {
      missingOpenReview.push(venue.id);
    }
  }

  if (online) {
    const orVenues = [...registry.venues.values()]
      .filter((v) => v.openreview_venue_id)
      .slice(0, maxOnlineChecks);

    for (const v of orVenues) {
      const invId = `${v.openreview_venue_id}/-/Official_Review`;
      const url = `https://api2.openreview.net/invitations?id=${encodeURIComponent(invId)}`;
      try {
        const resp = await fetchFn(url, {
          method: 'GET',
          headers: { 'User-Agent': 'VenueGate/0.2.0' },
          signal: AbortSignal.timeout(options.timeoutMs ?? 8000)
        });
        if (!resp.ok) {
          openReviewSchemas.push({ id: v.id, invitationId: invId, status: `HTTP ${resp.status}`, fields: [] });
          continue;
        }
        const data = await resp.json();
        const inv = data?.invitations?.[0];
        const fields = Object.keys(inv?.edit?.note?.content ?? {});
        openReviewSchemas.push({ id: v.id, invitationId: invId, status: inv ? 'ok' : 'not_yet_open', fields });
      } catch (err) {
        openReviewSchemas.push({ id: v.id, invitationId: invId, status: `error: ${err.message}`, fields: [] });
      }
    }

    const sampleVenues = [...registry.venues.values()].slice(0, maxOnlineChecks);
    for (const v of sampleVenues) {
      const firstSrc = v.provenance.sources?.[0];
      const url = typeof firstSrc === 'string' ? firstSrc : firstSrc?.url;
      if (!url) continue;
      try {
        const resp = await fetchFn(url, {
          method: 'HEAD',
          redirect: 'follow',
          headers: { 'User-Agent': 'VenueGate/0.2.0' },
          signal: AbortSignal.timeout(options.timeoutMs ?? 8000)
        });
        urlChecks.push({ id: v.id, url, status: resp.status, ok: resp.status >= 200 && resp.status < 400 });
      } catch (err) {
        urlChecks.push({ id: v.id, url, status: 0, ok: false, error: err.message });
      }
    }
  }

  return {
    checkedAt: now.toISOString(),
    online,
    totalVenues: registry.venues.size,
    staleCount: stale.length,
    stale,
    missingOpenReview,
    openReviewSchemas,
    urlChecks
  };
}
