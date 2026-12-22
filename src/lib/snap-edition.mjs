import { createHash } from 'node:crypto';

/** A replay's address is its content, so a published file can never change under a reader.
 * @param {unknown} game */
export const snapGamePath = (game) => `analysis/v1/snaps/${createHash('sha256').update(JSON.stringify(game)).digest('hex')}.json`;

const record = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
const instant = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value));
const score = (value) => Number.isInteger(value) && value >= 0 && value <= 150;
const fail = () => { throw new Error('Invalid replay edition'); };

/** The edition lists each finished game's replay beside the final it was verified against. */
export function validateRuntimeSnaps(value, season) {
  const owned = (id) => new RegExp(`^${season}_\\d{2}_(?:NYJ_[A-Z]{2,3}|[A-Z]{2,3}_NYJ)$`).test(id);
  if (!record(value) || !record(value.games) || Object.keys(value.games).length > 30 || !['ready', 'retained'].includes(value.status)
    || !instant(value.checkedAt) || !instant(value.attemptedAt) || Date.parse(value.attemptedAt) < Date.parse(value.checkedAt)
    || !Array.isArray(value.pendingGameIds) || new Set(value.pendingGameIds).size !== value.pendingGameIds.length
    || value.pendingGameIds.some((id) => !owned(id) || Object.hasOwn(value.games, id))) return fail();
  for (const [id, game] of Object.entries(value.games)) {
    if (!owned(id) || !record(game) || !/^analysis\/v1\/snaps\/[a-f0-9]{64}\.json$/.test(game.path)
      || !/^\d{4}-\d{2}-\d{2}$/.test(game.date) || !score(game.jetsScore) || !score(game.oppScore)) return fail();
  }
  return value;
}
