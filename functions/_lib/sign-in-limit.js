// Slows down password guessing on the admin sign-in. Wrong tries are counted per
// network in R2, under sign-in/. A try is counted before its password is looked at,
// and only one request can take each count, so many at once can't get past it.
import { sign } from "./admin-auth.js";

export const SIGN_IN_PREFIX = "sign-in/";
export const MAX_TRIES = 5;
export const WAIT_MS = 15 * 60 * 1000;
const FORGET_MS = 24 * 60 * 60 * 1000;
const ROUNDS = 5;

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** An IPv4 address, or the first half of an IPv6 one: a single home has all the rest. */
export const networkOf = (address) => {
  if (!address) return "unknown";
  if (!address.includes(":")) return address;
  if (address.includes(".")) return address.slice(address.lastIndexOf(":") + 1); // IPv4 written as IPv6
  const [start, end] = address.toLowerCase().split("::").map((part) => (part ? part.split(":") : []));
  const groups = end ? [...start, ...Array(Math.max(0, 8 - start.length - end.length)).fill("0"), ...end] : start;
  return groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, "")).join(":");
};

/** Where a network's tries are kept. Signed, so the address can't be read back from it. */
export const triesKey = async (request, secret) =>
  SIGN_IN_PREFIX + await sign(`sign-in ${networkOf(request.headers.get("CF-Connecting-IP"))}`, secret);

/**
 * Takes one try. Returns { triesLeft } to go on, or { waitMs } when there are none:
 * after the fifth wrong one, one more is allowed every 15 minutes until a day passes
 * without any, or the right password is given.
 */
export const takeTry = async (bucket, key) => {
  for (let round = 0; round < ROUNDS; round += 1) {
    if (round) await pause(100 + Math.random() * 300 * round);
    const saved = await bucket.get(key);
    const { tries = 0, last = 0 } = saved ? await saved.json() : {};
    const now = Math.max(last, Date.now());
    const used = now - last > FORGET_MS ? 0 : tries;
    const waitMs = used >= MAX_TRIES ? last + WAIT_MS - now : 0;
    if (waitMs > 0) return { waitMs };
    // Saved only if nobody else took a try since it was read. R2 also turns away quick
    // writes to one key, which comes to the same.
    const onlyIf = saved ? { etagMatches: saved.etag } : new Headers({ "If-None-Match": "*" });
    const taken = await bucket.put(key, JSON.stringify({ tries: used + 1, last: now }), { onlyIf }).catch(() => null);
    if (taken !== null) return { triesLeft: Math.max(0, MAX_TRIES - used - 1) };
  }
  return { waitMs: 1000 };
};

/** After the right password: forgets this network's tries, and old ones of others. */
export const forgetTries = async (bucket, key) => {
  await bucket.delete([key]).catch(async () => { await pause(1200); await bucket.delete([key]); });
  const { objects } = await bucket.list({ prefix: SIGN_IN_PREFIX });
  const old = objects.filter(({ uploaded }) => Date.now() - uploaded.getTime() > FORGET_MS).map((object) => object.key);
  if (old.length) await bucket.delete(old);
};
