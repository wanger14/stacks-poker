/**
 * Every call the app makes to Supabase goes through this file, so screens stay
 * simple and tests can mock one module. Rules (age gate, friend logic, privacy)
 * are enforced by the database RPCs, not here.
 */
import * as AppleAuthentication from "expo-apple-authentication";
import { makeRedirectUri } from "expo-auth-session";
import * as WebBrowser from "expo-web-browser";
import { requireSupabase } from "./supabase";

export type Visibility = "only_me" | "my_rooms" | "friends" | "everyone";
export type FriendState = "none" | "friends" | "request_sent" | "request_received" | "blocked";

export interface Profile {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  home_currency: "CAD" | "USD";
  region: string;
}
export interface PrivacySettings {
  scores_visibility: Visibility;
  amounts_visibility: Visibility;
  lifetime_stats_visibility: Visibility;
  appear_on_leaderboards: boolean;
}
export interface PersonRow {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  state: FriendState;
}
export interface GuestClaim {
  claim_id: string;
  guest_name: string;
  room_name: string;
  claimant_username: string;
  waiting_on: "claimant" | "host";
}

/** Turn database errors into sentences people can act on. */
export function friendlyError(e: unknown): string {
  const msg = e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e);
  if (/too young/.test(msg)) return "You're under the minimum age for your region.";
  if (/username unavailable/.test(msg)) return "That username is taken. Try another.";
  if (/user not found/.test(msg)) return "We couldn't find that person.";
  if (/already onboarded/.test(msg)) return "Your profile is already set up.";
  if (/Token has expired|invalid/i.test(msg)) return "That code didn't work. Check it, or request a new one.";
  if (/network|fetch/i.test(msg)) return "Can't reach the server. Check your connection and try again.";
  return msg;
}

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await requireSupabase().rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

// ---- Auth -------------------------------------------------------------------
export async function sendEmailCode(email: string): Promise<void> {
  const { error } = await requireSupabase().auth.signInWithOtp({ email: email.trim().toLowerCase(), options: { shouldCreateUser: true } });
  if (error) throw new Error(error.message);
}

export async function verifyEmailCode(email: string, token: string): Promise<void> {
  const { error } = await requireSupabase().auth.verifyOtp({ email: email.trim().toLowerCase(), token: token.trim(), type: "email" });
  if (error) throw new Error(error.message);
}

export async function signInWithApple(): Promise<void> {
  const cred = await AppleAuthentication.signInAsync({
    requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
  });
  if (!cred.identityToken) throw new Error("Apple didn't return a sign-in token.");
  const { error } = await requireSupabase().auth.signInWithIdToken({ provider: "apple", token: cred.identityToken });
  if (error) throw new Error(error.message);
}

/** Google via Supabase OAuth in an in-app browser (works in Expo Go and real builds). */
export async function signInWithGoogle(): Promise<void> {
  const sb = requireSupabase();
  const redirectTo = makeRedirectUri({ path: "auth-callback" });
  const { data, error } = await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo, skipBrowserRedirect: true } });
  if (error || !data.url) throw new Error(error?.message ?? "Couldn't start Google sign-in.");
  const res = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (res.type !== "success") return; // user closed the browser
  const code = new URL(res.url).searchParams.get("code");
  if (!code) throw new Error("Google sign-in was cancelled.");
  const ex = await sb.auth.exchangeCodeForSession(code);
  if (ex.error) throw new Error(ex.error.message);
}

export async function signOut(): Promise<void> {
  await requireSupabase().auth.signOut();
}

// ---- Profile & onboarding ---------------------------------------------------
export async function getMyProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await requireSupabase()
    .from("profiles")
    .select("id, username, display_name, avatar_url, home_currency, region")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as Profile | null;
}

export const usernameAvailable = (name: string) => rpc<boolean>("username_available", { name });

export function completeOnboarding(input: { username: string; displayName: string; birthDate: string; region: string; currency: "CAD" | "USD" }) {
  return rpc<Profile>("complete_onboarding", {
    p_username: input.username,
    p_display_name: input.displayName,
    p_birth_date: input.birthDate,
    p_region: input.region,
    p_home_currency: input.currency,
  });
}

export async function updateDisplayName(userId: string, displayName: string): Promise<void> {
  const { error } = await requireSupabase().from("profiles").update({ display_name: displayName }).eq("id", userId);
  if (error) throw new Error(error.message);
}

// ---- Privacy ------------------------------------------------------------------
export async function getPrivacy(): Promise<PrivacySettings> {
  const { data, error } = await requireSupabase()
    .from("privacy_settings")
    .select("scores_visibility, amounts_visibility, lifetime_stats_visibility, appear_on_leaderboards")
    .single();
  if (error) throw new Error(error.message);
  return data as PrivacySettings;
}

export async function updatePrivacy(userId: string, patch: Partial<PrivacySettings>): Promise<void> {
  const { error } = await requireSupabase().from("privacy_settings").update(patch).eq("user_id", userId);
  if (error) throw new Error(error.message);
}

// ---- Friends --------------------------------------------------------------------
export const searchProfiles = (q: string) => rpc<PersonRow[]>("search_profiles", { q });
export const myFriends = () => rpc<PersonRow[]>("my_friends");
export const sendFriendRequest = (username: string) => rpc<FriendState>("send_friend_request", { target_username: username });
export const respondFriendRequest = (requester: string, accept: boolean) => rpc<FriendState>("respond_friend_request", { requester, accept });
export const removeFriend = (other: string) => rpc<void>("remove_friend", { other });
export const blockUser = (other: string) => rpc<void>("block_user", { other });
export const unblockUser = (other: string) => rpc<void>("unblock_user", { other });
export const reportUser = (other: string, reason: string) => rpc<void>("report_user", { other, reason });

// ---- Guests ----------------------------------------------------------------------
export const myPendingGuestClaims = () => rpc<GuestClaim[]>("my_pending_guest_claims");
export const confirmGuestClaim = (claimId: string) => rpc<boolean>("confirm_guest_claim", { claim_id: claimId });

// ---- Your data -------------------------------------------------------------------
export const exportMyData = () => rpc<Record<string, unknown>>("export_my_data");
export const deleteMyAccount = () => rpc<void>("delete_my_account");
