const LATE = new Set(['retained', 'overdue']);

/**
 * The one media outlet that is behind while every other outlet is ready, or null.
 * One publisher blocking us is that publisher's problem, so it is reported without
 * failing the site. Two or more late outlets, an outlet that has never been checked
 * and a collection with nothing ready are treated as an outage.
 * @param {Record<string, {status?: string, checkedAt?: string|null}|undefined>|null|undefined} sources
 * @returns {string|null}
 */
export function singleLateOutlet(sources) {
  const entries = Object.entries(sources ?? {});
  const behind = entries.filter(([, source]) => source?.status !== 'ready');
  if (behind.length !== 1 || entries.length < 2) return null;
  const [id, source] = behind[0];
  return LATE.has(source?.status ?? '') && Number.isFinite(Date.parse(source?.checkedAt ?? '')) ? id : null;
}
