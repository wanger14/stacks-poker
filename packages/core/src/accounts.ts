/**
 * Account rules shared by the app and (mirrored in SQL) the database:
 * age gate, usernames, display names, invite links.
 *
 * The database re-checks the age gate and username in complete_onboarding(),
 * so these checks are for instant feedback, not the only line of defence.
 */

export interface Region {
  code: string; // "CA-BC", "US-NY"
  country: "CA" | "US";
  name: string;
}

const CA: [string, string][] = [
  ["AB", "Alberta"], ["BC", "British Columbia"], ["MB", "Manitoba"], ["NB", "New Brunswick"], ["NL", "Newfoundland and Labrador"],
  ["NS", "Nova Scotia"], ["NT", "Northwest Territories"], ["NU", "Nunavut"], ["ON", "Ontario"], ["PE", "Prince Edward Island"],
  ["QC", "Quebec"], ["SK", "Saskatchewan"], ["YT", "Yukon"],
];
const US: [string, string][] = [
  ["AL", "Alabama"], ["AK", "Alaska"], ["AZ", "Arizona"], ["AR", "Arkansas"], ["CA", "California"], ["CO", "Colorado"], ["CT", "Connecticut"],
  ["DE", "Delaware"], ["DC", "District of Columbia"], ["FL", "Florida"], ["GA", "Georgia"], ["HI", "Hawaii"], ["ID", "Idaho"], ["IL", "Illinois"],
  ["IN", "Indiana"], ["IA", "Iowa"], ["KS", "Kansas"], ["KY", "Kentucky"], ["LA", "Louisiana"], ["ME", "Maine"], ["MD", "Maryland"],
  ["MA", "Massachusetts"], ["MI", "Michigan"], ["MN", "Minnesota"], ["MS", "Mississippi"], ["MO", "Missouri"], ["MT", "Montana"],
  ["NE", "Nebraska"], ["NV", "Nevada"], ["NH", "New Hampshire"], ["NJ", "New Jersey"], ["NM", "New Mexico"], ["NY", "New York"],
  ["NC", "North Carolina"], ["ND", "North Dakota"], ["OH", "Ohio"], ["OK", "Oklahoma"], ["OR", "Oregon"], ["PA", "Pennsylvania"],
  ["RI", "Rhode Island"], ["SC", "South Carolina"], ["SD", "South Dakota"], ["TN", "Tennessee"], ["TX", "Texas"], ["UT", "Utah"],
  ["VT", "Vermont"], ["VA", "Virginia"], ["WA", "Washington"], ["WV", "West Virginia"], ["WI", "Wisconsin"], ["WY", "Wyoming"],
];

export const REGIONS: Region[] = [
  ...CA.map(([c, name]) => ({ code: `CA-${c}`, country: "CA" as const, name })),
  ...US.map(([c, name]) => ({ code: `US-${c}`, country: "US" as const, name })),
];

/**
 * Minimum age to use the app. Spec: 19+ across Canada (one simple rule, even though
 * AB/MB/QC allow gambling at 18), and 21+ across the US until per-state rules are
 * reviewed. Override a single region here; keep supabase minimum_age() in sync.
 */
export const AGE_RULES = {
  countryDefault: { CA: 19, US: 21 } as Record<Region["country"], number>,
  overrides: {} as Record<string, number>,
};

export class AccountError extends Error {
  override name = "AccountError";
}

export function minimumAge(regionCode: string): number {
  const region = REGIONS.find((r) => r.code === regionCode);
  if (!region) throw new AccountError(`Unknown region ${regionCode}`);
  return AGE_RULES.overrides[regionCode] ?? AGE_RULES.countryDefault[region.country];
}

function parseDate(iso: string): { y: number; m: number; d: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) throw new AccountError("Enter the date as YYYY-MM-DD");
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) throw new AccountError("That date doesn't exist");
  return { y, m: mo, d };
}

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/**
 * Whole years old on `today` (using today's local calendar date as given in UTC parts).
 * Feb 29 birthdays count as reached on Mar 1 in non-leap years.
 */
export function ageOn(birthDate: string, today: Date): number {
  const b = parseDate(birthDate);
  const t = { y: today.getUTCFullYear(), m: today.getUTCMonth() + 1, d: today.getUTCDate() };
  if (b.y > t.y || (b.y === t.y && (b.m > t.m || (b.m === t.m && b.d > t.d)))) throw new AccountError("Birth date can't be in the future");
  let bm = b.m;
  let bd = b.d;
  if (bm === 2 && bd === 29 && !isLeap(t.y)) {
    bm = 3;
    bd = 1;
  }
  const hadBirthday = t.m > bm || (t.m === bm && t.d >= bd);
  return t.y - b.y - (hadBirthday ? 0 : 1);
}

export interface AgeCheck {
  ok: boolean;
  age: number;
  minimumAge: number;
  message: string;
}

export function checkAge(birthDate: string, regionCode: string, today: Date): AgeCheck {
  const age = ageOn(birthDate, today);
  const min = minimumAge(regionCode);
  return age >= min
    ? { ok: true, age, minimumAge: min, message: "" }
    : { ok: false, age, minimumAge: min, message: `You need to be ${min} or older to use this app where you live.` };
}

const RESERVED = new Set(["admin", "administrator", "support", "help", "stacks", "official", "moderator", "mod", "system", "guest", "root", "me", "null", "undefined"]);

export type Validation = { ok: true } | { ok: false; message: string };

/** Same rule as the database: 3-20 letters, numbers or underscores. Case-insensitive unique. */
export function validateUsername(input: string): Validation {
  const u = input.trim();
  if (u.length < 3) return { ok: false, message: "Use at least 3 characters." };
  if (u.length > 20) return { ok: false, message: "Use 20 characters or fewer." };
  if (!/^[a-zA-Z0-9_]+$/.test(u)) return { ok: false, message: "Use only letters, numbers and underscores." };
  if (RESERVED.has(u.toLowerCase())) return { ok: false, message: "That username is taken." };
  return { ok: true };
}

export function validateDisplayName(input: string): { ok: true; value: string } | { ok: false; message: string } {
  const v = input.trim().replace(/\s+/g, " ");
  if (!v) return { ok: false, message: "Enter a name your friends will recognize." };
  if (v.length > 40) return { ok: false, message: "Use 40 characters or fewer." };
  return { ok: true, value: v };
}

// ---- Invite links --------------------------------------------------------

export type Invite = { type: "friend"; username: string } | { type: "room"; code: string };

/** Path part of an invite link. The app turns it into a full URL with Linking.createURL(). */
export function buildInvitePath(invite: Invite): string {
  return invite.type === "friend" ? `add/${invite.username.toLowerCase()}` : `join/${invite.code}`;
}

/** Works with stacks://, exp://…/--/ (Expo Go) and https:// links. */
export function parseInviteUrl(url: string): Invite | null {
  const m = /(?:^[a-z][a-z0-9+.-]*:\/\/(?:[^/]*\/)*?(?:--\/)?|\/)(add|join)\/([^/?#]+)/i.exec(url);
  if (!m) return null;
  const [, kind, raw] = m;
  const value = decodeURIComponent(raw!);
  if (kind!.toLowerCase() === "add") return validateUsername(value).ok ? { type: "friend", username: value.toLowerCase() } : null;
  return /^[a-f0-9]{12}$/.test(value) ? { type: "room", code: value } : null;
}
