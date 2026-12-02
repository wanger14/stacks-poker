import { checkAge, REGIONS, validateDisplayName, validateUsername, type Region } from "@poker/core";
import { useEffect, useMemo, useState } from "react";
import { ScrollView, TextInput, View } from "react-native";
import { useAuth } from "../src/auth/AuthProvider";
import { Body, Button, Card, Chip, H2, inputStyle, Muted, styles } from "../src/components/ui";
import { completeOnboarding, friendlyError, signOut, usernameAvailable } from "../src/lib/api";
import { colors, space } from "../src/theme";

type UsernameState = { kind: "idle" } | { kind: "checking" } | { kind: "ok" } | { kind: "bad"; message: string };

export default function Onboarding() {
  const { refreshProfile } = useAuth();
  const [country, setCountry] = useState<Region["country"]>("CA");
  const [region, setRegion] = useState<string | null>(null);
  const [regionFilter, setRegionFilter] = useState("");
  const [year, setYear] = useState("");
  const [month, setMonth] = useState("");
  const [day, setDay] = useState("");
  const [username, setUsername] = useState("");
  const [uState, setUState] = useState<UsernameState>({ kind: "idle" });
  const [displayName, setDisplayName] = useState("");
  const [currency, setCurrency] = useState<"CAD" | "USD">("CAD");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const regions = REGIONS.filter((r) => r.country === country && r.name.toLowerCase().includes(regionFilter.toLowerCase()));
  const birthDate = year.length === 4 && month && day ? `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}` : null;

  // Age gate: checked here for instant feedback; the server checks again.
  const age = useMemo(() => {
    if (!birthDate || !region) return null;
    try {
      return checkAge(birthDate, region, new Date());
    } catch (e) {
      return { ok: false, message: (e as Error).message, age: 0, minimumAge: 0 };
    }
  }, [birthDate, region]);

  // Username: local rules first, then a debounced availability check.
  useEffect(() => {
    if (!username) return setUState({ kind: "idle" });
    const v = validateUsername(username);
    if (!v.ok) return setUState({ kind: "bad", message: v.message });
    setUState({ kind: "checking" });
    const t = setTimeout(() => {
      usernameAvailable(username)
        .then((ok) => setUState(ok ? { kind: "ok" } : { kind: "bad", message: "That username is taken." }))
        .catch(() => setUState({ kind: "idle" }));
    }, 400);
    return () => clearTimeout(t);
  }, [username]);

  const name = validateDisplayName(displayName);
  const canSubmit = age?.ok && uState.kind === "ok" && name.ok && !busy;

  const submit = async () => {
    if (!canSubmit || !birthDate || !region || !name.ok) return;
    setBusy(true);
    setError(null);
    try {
      await completeOnboarding({ username: username.trim(), displayName: name.value, birthDate, region, currency });
      await refreshProfile();
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Card>
        <H2>Where do you live?</H2>
        <View style={styles.row}>
          <Chip label="Canada" on={country === "CA"} onPress={() => { setCountry("CA"); setRegion(null); setCurrency("CAD"); }} />
          <Chip label="United States" on={country === "US"} onPress={() => { setCountry("US"); setRegion(null); setCurrency("USD"); }} />
        </View>
        {country === "US" && (
          <TextInput value={regionFilter} onChangeText={setRegionFilter} placeholder="Search states" placeholderTextColor={colors.muted} style={inputStyle} accessibilityLabel="Search states" />
        )}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
          {regions.map((r) => <Chip key={r.code} label={r.name} on={region === r.code} onPress={() => setRegion(r.code)} />)}
        </View>
      </Card>

      <Card>
        <H2>Date of birth</H2>
        <Muted>Used only to confirm your age. Never shown to anyone.</Muted>
        <View style={styles.row}>
          <TextInput value={year} onChangeText={(t) => setYear(t.replace(/\D/g, "").slice(0, 4))} placeholder="YYYY" placeholderTextColor={colors.muted} keyboardType="number-pad" style={[inputStyle, { flex: 2 }]} accessibilityLabel="Birth year" />
          <TextInput value={month} onChangeText={(t) => setMonth(t.replace(/\D/g, "").slice(0, 2))} placeholder="MM" placeholderTextColor={colors.muted} keyboardType="number-pad" style={[inputStyle, { flex: 1 }]} accessibilityLabel="Birth month" />
          <TextInput value={day} onChangeText={(t) => setDay(t.replace(/\D/g, "").slice(0, 2))} placeholder="DD" placeholderTextColor={colors.muted} keyboardType="number-pad" style={[inputStyle, { flex: 1 }]} accessibilityLabel="Birth day" />
        </View>
        {age && !age.ok && <Body style={{ color: colors.red }} accessibilityLiveRegion="polite">{age.message}</Body>}
        {!region && birthDate && <Muted>Pick where you live first.</Muted>}
      </Card>

      {age && !age.ok && age.minimumAge > 0 ? (
        <Button kind="secondary" label="Sign out" onPress={() => signOut()} />
      ) : (
        <>
          <Card>
            <H2>Username</H2>
            <TextInput value={username} onChangeText={setUsername} placeholder="e.g. leo_w" placeholderTextColor={colors.muted} autoCapitalize="none" autoCorrect={false} style={inputStyle} accessibilityLabel="Username" />
            {uState.kind === "checking" && <Muted>Checking…</Muted>}
            {uState.kind === "ok" && <Muted style={{ color: colors.green }}>✓ Available</Muted>}
            {uState.kind === "bad" && <Muted style={{ color: colors.red }}>{uState.message}</Muted>}
            <Muted>Friends find you by this. 3-20 letters, numbers or underscores.</Muted>

            <H2>Display name</H2>
            <TextInput value={displayName} onChangeText={setDisplayName} placeholder="What your friends call you" placeholderTextColor={colors.muted} style={inputStyle} accessibilityLabel="Display name" />
            {displayName.length > 0 && !name.ok && <Muted style={{ color: colors.red }}>{name.message}</Muted>}

            <H2>Home currency</H2>
            <View style={styles.row}>
              <Chip label="CAD" on={currency === "CAD"} onPress={() => setCurrency("CAD")} />
              <Chip label="USD" on={currency === "USD"} onPress={() => setCurrency("USD")} />
            </View>
          </Card>
          {error && <Body style={{ color: colors.red }} accessibilityLiveRegion="polite">{error}</Body>}
          <Button big label={busy ? "Saving…" : "Create profile"} disabled={!canSubmit} onPress={submit} />
        </>
      )}
    </ScrollView>
  );
}
