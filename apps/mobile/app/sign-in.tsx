import * as AppleAuthentication from "expo-apple-authentication";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, TextInput, View } from "react-native";
import { Body, Button, H1, Muted, styles } from "../src/components/ui";
import { APP_NAME } from "../src/config";
import { friendlyError, sendEmailCode, signInWithApple, signInWithGoogle, verifyEmailCode } from "../src/lib/api";
import { colors, radius, space } from "../src/theme";

export default function SignIn() {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [appleAvailable, setAppleAvailable] = useState(false);

  useEffect(() => {
    if (Platform.OS === "ios") AppleAuthentication.isAvailableAsync().then(setAppleAvailable).catch(() => {});
  }, []);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      // Apple throws ERR_REQUEST_CANCELED when the user closes the sheet; that isn't an error.
      if (!(e instanceof Error && /CANCELED/i.test((e as { code?: string }).code ?? ""))) setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const validEmail = /^\S+@\S+\.\S+$/.test(email.trim());

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: 96 }]} keyboardShouldPersistTaps="handled">
        <H1>{APP_NAME}</H1>
        <Body>Track your home game. Settle up. See your scores.</Body>

        {appleAvailable && (
          <AppleAuthentication.AppleAuthenticationButton
            buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
            buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE}
            cornerRadius={radius.sm}
            style={{ height: 48 }}
            onPress={() => run(signInWithApple)}
          />
        )}
        <Button kind="secondary" label="Continue with Google" disabled={busy} onPress={() => run(signInWithGoogle)} />

        <Muted style={{ textAlign: "center" }}>or use your email</Muted>
        {step === "email" ? (
          <View style={{ gap: space.sm }}>
            <TextInput
              value={email} onChangeText={setEmail} placeholder="you@example.com" placeholderTextColor={colors.muted}
              autoCapitalize="none" autoComplete="email" keyboardType="email-address" accessibilityLabel="Email address" style={input}
            />
            <Button label="Email me a code" disabled={!validEmail || busy} onPress={() => run(async () => { await sendEmailCode(email); setStep("code"); })} />
          </View>
        ) : (
          <View style={{ gap: space.sm }}>
            <Body>We sent a 6-digit code to {email.trim()}.</Body>
            <TextInput
              value={code} onChangeText={(t) => setCode(t.replace(/\D/g, "").slice(0, 6))} placeholder="123456" placeholderTextColor={colors.muted}
              keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" accessibilityLabel="Sign-in code" style={[input, { letterSpacing: 8, fontSize: 24 }]}
            />
            <Button label="Sign in" disabled={code.length !== 6 || busy} onPress={() => run(() => verifyEmailCode(email, code))} />
            <Muted style={{ color: colors.blue }} onPress={() => { setStep("email"); setCode(""); }}>Use a different email</Muted>
          </View>
        )}
        {error && <Body style={{ color: colors.red }} accessibilityLiveRegion="polite">{error}</Body>}

        <Muted style={{ textAlign: "center", marginTop: space.xl }}>
          {APP_NAME} is a ledger and stats app. It doesn't facilitate gambling or move money. Follow the laws where you live.
        </Muted>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const input = { backgroundColor: colors.cardAlt, color: colors.text, borderRadius: radius.sm, padding: space.md, fontSize: 17, borderWidth: 1, borderColor: colors.border };
