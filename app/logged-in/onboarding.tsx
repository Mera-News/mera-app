import ErrorBoundary from "@/components/custom/ErrorBoundary";
import { FullScreenErrorFallback } from "@/components/custom/ErrorFallback";
import OnboardingScreen from "@/components/custom/onboarding/OnboardingScreen";
import { finishLanding } from "@/components/custom/onboarding/onboarding-landing";
import { Box } from "@/components/ui/box";
import LoadingMark from "@/components/custom/onboarding/mark/LoadingMark";
import { authClient } from "@/lib/auth-client";
import { getSetting } from "@/lib/database/services/setting-service";
import { effectiveSessionUserId, readPendingAuthUserId } from "@/lib/security/identity-gate";
import { useColors } from "@/lib/theme/tokens";
import { Redirect, router } from "expo-router";
import { useCallback, useEffect, useState } from "react";

export default function Onboarding() {
    // useSession is a non-blocking ENHANCEMENT, never a gate — the same contract
    // as app/index.tsx and app/logged-in/index.tsx.
    //
    // This route used to run `if (!session) return <Redirect href="/login" />`.
    // A failed or slow /get-session settles isPending=false with `session ===
    // undefined`, so that line fired for users who were perfectly signed in —
    // and login.tsx does not bounce back (the session is falsy there too), so
    // AuthScreen read cached_user_id and rendered the
    // sign-in gate over a network blip. Identity is a LOCAL fact.
    const { data: session } = authClient.useSession();
    const colors = useColors();
    const [userId, setUserId] = useState<string | null>(null);
    const [resolved, setResolved] = useState(false);

    useEffect(() => {
        let cancelled = false;

        (async () => {
            // try/finally rather than an early return on throw: app/login.tsx
            // sends EVERY successful login here, so this is the happy path of
            // every sign-in. A throwing getSetting on a cold DB must not leave
            // `resolved` false and strand the user on a spinner forever.
            let localUserId: string | null = null;
            try {
                localUserId = await getSetting('cached_user_id');
            } catch {
                localUserId = null;
            } finally {
                if (!cancelled) {
                    // Session atom → this process's recorded sign-in → disk.
                    //
                    // The middle term is the fix. The email deep link (since
                    // removed) replaced straight to this route the instant OTP
                    // succeeded, so the
                    // atom is still `undefined` here and this used to fall
                    // through to the on-disk owner — which on a device holding
                    // user A's data IS user A. OnboardingScreen would then wipe
                    // "for" A (a no-op, the ids match), stamp A, count A's
                    // facts, decide onboarding was already done, and hand the
                    // wizard A as the owner of everything B did next.
                    //
                    // `sessionUserId` below still gets the RAW atom. The two
                    // props must stay distinct or resolveIdentity's mismatch
                    // check compares a value against itself.
                    setUserId(
                        effectiveSessionUserId(session?.user?.id, readPendingAuthUserId()) ??
                            localUserId ??
                            null,
                    );
                    setResolved(true);
                }
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [session?.user?.id]);

    // ── BOTH HANDLERS STAY STABLE ──────────────────────────────────────
    //
    // They were plain inline functions, so every render of this route handed
    // OnboardingScreen four brand-new identities. Its gate effect listed
    // `onComplete` as a dependency, and the session atom above changes at least
    // twice on a cold start — so the effect kept tearing itself down and
    // restarting the bounded entitlement wait from zero, which is half of the
    // 2026-08-06 regression. OnboardingScreen now reads its handlers through a
    // ref (that is the actual fix, and it holds for callers this file does not
    // control), but stable identities here are the cheap half and stop the
    // needless re-mounting on its own terms.
    //
    // reauth:'1' is load-bearing. The onboarding gate calls this when session
    // and local identity are unresolvably out of sync, and the session is still
    // live — without the param, login.tsx short-circuits on that session and
    // redirects straight back into the app, an infinite bounce.
    const handleLoginRedirect = useCallback(() => {
        router.replace({ pathname: "/login", params: { reauth: "1" } });
    }, []);

    if (!resolved) {
        return (
            <Box className="flex-1" style={{ backgroundColor: colors.base }}>
                <LoadingMark />
            </Box>
        );
    }

    // The ONLY remaining route to /login from here: no identity anywhere, local
    // or live. That is a first-install / logged-out state, never a network one.
    if (!userId) {
        return <Redirect href="/login" />;
    }

    return (
        <ErrorBoundary level="screen" FallbackComponent={FullScreenErrorFallback}>
            <OnboardingScreen
                userId={userId}
                sessionUserId={session?.user?.id}
                onLoginRedirect={handleLoginRedirect}
                onComplete={finishLanding}
            />
        </ErrorBoundary>
    );
}
