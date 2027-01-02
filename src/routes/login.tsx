import { useCallback, useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, BadgeCheck, LogOut, ShieldCheck, Smartphone } from "lucide-react";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/SiteFooter";
import {
  OTP_LENGTH,
  createAccount,
  maskMobile,
  profileFor,
  sendOtp,
  signIn,
  signInWithOAuthProfile,
  signOut,
  useCustomerSession,
  verifyOtp,
} from "@/lib/account-store";
import { supabaseClient } from "@/lib/supabase";
import { TurnstileWidget, useTurnstileWidget } from "@/components/site/TurnstileWidget";
import { CAPTCHA_FAILED_MESSAGE } from "@/lib/turnstile";

const TITLE = "Login or Create Your Account | Motor Wallah";
const DESCRIPTION =
  "Sign in to Motor Wallah with your mobile number to track saved vehicles, offers, listings and every application you have submitted.";

/**
 * Only same-origin paths come back from `?redirect=`: anything else (a full
 * URL, a protocol-relative `//host`, or the login page itself) is dropped so
 * the parameter cannot be used as an open redirect.
 */
const internalPath = (value: unknown): string | undefined => {
  if (typeof value !== "string") return undefined;
  if (!value.startsWith("/") || value.startsWith("//")) return undefined;
  if (value.startsWith("/login")) return undefined;
  return value.slice(0, 500);
};

type LoginSearch = { redirect?: string | undefined };

export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>): LoginSearch => ({
    redirect: internalPath(search["redirect"]),
  }),
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: LoginPage,
});

type Step = "mobile" | "otp" | "details";

const STEP_LABELS: { id: Step; label: string }[] = [
  { id: "mobile", label: "Mobile" },
  { id: "otp", label: "Verify" },
  { id: "details", label: "Details" },
];

function LoginPage() {
  const { ready, customer } = useCustomerSession();
  const navigate = Route.useNavigate();
  const { redirect } = Route.useSearch();

  /* Back to the form the visitor was blocked from, or the dashboard. */
  const afterLogin = useCallback(() => {
    if (redirect) {
      window.location.assign(redirect);
      return;
    }
    navigate({ to: "/account" });
  }, [redirect, navigate]);

  const [step, setStep] = useState<Step>("mobile");
  const [mobileInput, setMobileInput] = useState("");
  const [mobile, setMobile] = useState("");
  const [code, setCode] = useState("");
  const [profile, setProfile] = useState({ name: "", email: "", city: "" });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [otpBusy, setOtpBusy] = useState(false);
  const turnstile = useTurnstileWidget("customer_login", !customer);

  // Returning from Google: Supabase reads the callback URL, then we bridge the
  // verified identity into the local customer profile and open the dashboard.
  useEffect(() => {
    const client = supabaseClient();
    if (!client) return;
    let active = true;
    let handled = false;

    const finish = (email: string | undefined, name: string | undefined) => {
      if (!active || handled || !email) return;
      const providerSession = client.auth.getSession();
      void providerSession.then(({ data }) => {
        const provider = data.session?.user.app_metadata?.provider;
        if (provider && provider !== "google") return;
        const result = signInWithOAuthProfile({ email, name });
        if (!result.ok) {
          setError(result.error ?? "Could not complete Google sign-in.");
          setGoogleBusy(false);
          return;
        }
        handled = true;
        afterLogin();
      });
    };

    void client.auth.getSession().then(({ data }) => {
      const user = data.session?.user;
      if (user?.app_metadata?.provider === "google") {
        finish(
          user.email,
          (user.user_metadata?.["full_name"] as string) ?? user.user_metadata?.["name"],
        );
      }
    });

    const { data: subscription } = client.auth.onAuthStateChange((event, session) => {
      if (event !== "SIGNED_IN" || session?.user.app_metadata?.provider !== "google") return;
      const user = session.user;
      finish(
        user.email,
        (user.user_metadata?.["full_name"] as string) ?? user.user_metadata?.["name"],
      );
    });

    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, [afterLogin, navigate]);

  const handleGoogle = async () => {
    const client = supabaseClient();
    if (!client) {
      setError("Google sign-in needs the database configuration. Please try the mobile login.");
      return;
    }
    const token = turnstile.token;
    if (!token) {
      setError(CAPTCHA_FAILED_MESSAGE);
      return;
    }
    setError(null);
    setGoogleBusy(true);
    const oauthOptions = {
      redirectTo: `${window.location.origin}/login`,
      captchaToken: token,
    };
    const { error: oauthError } = await client.auth.signInWithOAuth({
      provider: "google",
      // The installed supabase-js type omits captchaToken for OAuth, but the
      // option is passed through by versions that read it.
      options: oauthOptions as unknown as { redirectTo?: string },
    });
    if (oauthError) {
      setError(oauthError.message);
      setGoogleBusy(false);
      turnstile.reset();
    }
  };

  const stepIndex = STEP_LABELS.findIndex((item) => item.id === step);

  const handleSend = async (event: React.FormEvent) => {
    event.preventDefault();
    if (otpBusy) return;
    const token = turnstile.token;
    if (!token) {
      setError(CAPTCHA_FAILED_MESSAGE);
      return;
    }
    setError(null);
    setOtpBusy(true);
    const result = await sendOtp(mobileInput, token);
    setOtpBusy(false);
    turnstile.reset();
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setMobile(result.mobile);
    setCode("");
    setError(null);
    setNotice(`${result.message} Sent to ${maskMobile(result.mobile)}.`);
    setStep("otp");
  };

  const resendCode = async () => {
    if (otpBusy) return;
    const token = turnstile.token;
    if (!token) {
      setError(CAPTCHA_FAILED_MESSAGE);
      return;
    }
    setError(null);
    setOtpBusy(true);
    const result = await sendOtp(mobile, token);
    setOtpBusy(false);
    turnstile.reset();
    setCode("");
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    setNotice(`A new code was sent to ${maskMobile(mobile)}.`);
  };

  const handleVerify = async (event: React.FormEvent) => {
    event.preventDefault();
    if (otpBusy) return;
    setOtpBusy(true);
    const result = await verifyOtp(mobile, code);
    setOtpBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    if (profileFor(mobile)) {
      const signed = signIn(mobile);
      if (!signed.ok) {
        setError(signed.error ?? "Could not sign in on this device.");
        return;
      }
      afterLogin();
      return;
    }
    setNotice(null);
    setStep("details");
  };

  const handleCreate = (event: React.FormEvent) => {
    event.preventDefault();
    const result = createAccount({ mobile, ...profile });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    afterLogin();
  };

  return (
    <div className="mw-sell mw-acct mw-acct-authpage">
      <SiteHeader pills />
      <main className="mw-acct-auth-main">
        <div className="mw-acct-auth-wrap">
          <section className="mw-acct-auth-intro">
            <p className="mw-sell-hero-kicker">
              <span /> Customer account
            </p>
            <h1 className="mw-acct-auth-title">
              One login for <em>everything</em> you do on Motor Wallah.
            </h1>
            <p className="mw-acct-auth-text">
              Your saved vehicles, seller chats, offers, listings and every application — finance,
              insurance, service or franchise — stay together in one dashboard.
            </p>
            <ul className="mw-acct-auth-perks">
              <li>
                <BadgeCheck size={17} aria-hidden="true" /> No password to remember — verify your
                mobile once.
              </li>
              <li>
                <ShieldCheck size={17} aria-hidden="true" /> One account type only. You are always
                simply a customer.
              </li>
              <li>
                <Smartphone size={17} aria-hidden="true" /> Cards, offers and applications are
                stored on this device.
              </li>
            </ul>
          </section>

          <div className="mw-acct-auth-card" data-testid="login-card">
            <div className="mw-acct-auth-brand">
              <span className="mw-acct-wordmark">
                MOTOR <em>WALLAH</em>
              </span>
              <span className="mw-acct-auth-brand-note">Customer login</span>
            </div>

            {ready && customer ? (
              <div className="mw-acct-signedin" data-testid="already-signed-in">
                <span className="mw-acct-avatar" aria-hidden="true">
                  {customer.name.slice(0, 1).toUpperCase()}
                </span>
                <h2 className="mw-acct-signedin-name">{customer.name}</h2>
                <p className="mw-acct-signedin-meta">
                  {maskMobile(customer.mobile)} · {customer.city}
                </p>
                <Link to="/account" className="mw-acct-cta">
                  Continue to dashboard <ArrowRight size={16} aria-hidden="true" />
                </Link>
                <button
                  type="button"
                  className="mw-acct-linkbtn"
                  onClick={() => {
                    signOut();
                    setStep("mobile");
                    setMobileInput("");
                    setMobile("");
                    setCode("");
                    setNotice(null);
                    setError(null);
                  }}
                >
                  <LogOut size={14} aria-hidden="true" /> Sign out
                </button>
              </div>
            ) : (
              <>
                {!customer && (
                  <>
                    <button
                      type="button"
                      className="mw-acct-google"
                      onClick={() => void handleGoogle()}
                      disabled={googleBusy}
                      data-testid="google-login"
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true" width="18" height="18">
                        <path
                          fill="#4285F4"
                          d="M23.5 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.86c2.26-2.08 3.58-5.15 3.58-8.81Z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 24c3.24 0 5.95-1.08 7.93-2.92l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.1-6.71-4.93H1.29v3.1A12 12 0 0 0 12 24Z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.29 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.29a12 12 0 0 0 0 10.8l4-3.1Z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12 4.77c1.76 0 3.34.6 4.58 1.79l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.6l4 3.1C6.23 6.87 8.88 4.77 12 4.77Z"
                        />
                      </svg>
                      {googleBusy ? "Opening Google…" : "Continue with Google"}
                    </button>
                    <div className="mw-acct-divider" aria-hidden="true">
                      <span>or continue with mobile</span>
                    </div>
                    <TurnstileWidget widget={turnstile} testId="login-turnstile" />
                  </>
                )}

                <ol className="mw-acct-auth-steps" aria-label="Login progress">
                  {STEP_LABELS.map((item, index) => (
                    <li
                      key={item.id}
                      className="mw-acct-auth-step"
                      data-state={
                        index < stepIndex ? "done" : index === stepIndex ? "active" : "todo"
                      }
                    >
                      <span className="mw-acct-auth-step-dot">{index + 1}</span>
                      {item.label}
                    </li>
                  ))}
                </ol>

                {step === "mobile" && (
                  <form className="mw-acct-auth-form" onSubmit={handleSend} noValidate>
                    <h2 className="mw-acct-auth-h">Login or sign up</h2>
                    <p className="mw-acct-auth-sub">
                      Enter your mobile number. New numbers get a profile in the next step — there
                      is no password to remember and nothing else to pick.
                    </p>
                    <label className="mw-acct-label" htmlFor="login-mobile">
                      Mobile number
                    </label>
                    <div className="mw-acct-phone">
                      <span aria-hidden="true">+91</span>
                      <input
                        id="login-mobile"
                        data-testid="login-mobile"
                        className="mw-acct-input"
                        inputMode="numeric"
                        autoComplete="username"
                        maxLength={10}
                        placeholder="98765 43210"
                        value={mobileInput}
                        onChange={(event) => {
                          setMobileInput(event.target.value.replace(/\D/g, "").slice(0, 10));
                          setError(null);
                        }}
                      />
                    </div>
                    {error && (
                      <p className="mw-acct-error" role="alert" data-testid="login-error">
                        {error}
                      </p>
                    )}
                    <button
                      type="submit"
                      className="mw-acct-cta"
                      data-testid="send-otp"
                      disabled={otpBusy}
                    >
                      {otpBusy ? "Sending code…" : "Send OTP"}{" "}
                      <ArrowRight size={16} aria-hidden="true" />
                    </button>
                    <p className="mw-acct-demo" data-testid="demo-otp">
                      The code is sent by SMS to this number. If SMS login is unavailable, the
                      page tells you — the code is never shown here.
                    </p>
                  </form>
                )}

                {step === "otp" && (
                  <form className="mw-acct-auth-form" onSubmit={handleVerify} noValidate>
                    <h2 className="mw-acct-auth-h">Verify your number</h2>
                    <p className="mw-acct-auth-sub">
                      Enter the {OTP_LENGTH}-digit code for {maskMobile(mobile)}.
                    </p>
                    <label className="mw-acct-label" htmlFor="otp-code">
                      Verification code
                    </label>
                    <input
                      id="otp-code"
                      data-testid="otp-code"
                      className="mw-acct-input mw-acct-otp"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={OTP_LENGTH}
                      placeholder="••••"
                      value={code}
                      onChange={(event) => {
                        setCode(event.target.value.replace(/\D/g, "").slice(0, OTP_LENGTH));
                        setError(null);
                      }}
                    />
                    {notice && (
                      <p className="mw-acct-note" data-testid="otp-notice">
                        {notice}
                      </p>
                    )}
                    {error && (
                      <p className="mw-acct-error" role="alert" data-testid="login-error">
                        {error}
                      </p>
                    )}
                    <button
                      type="submit"
                      className="mw-acct-cta"
                      data-testid="verify-otp"
                      disabled={otpBusy}
                    >
                      {otpBusy ? "Checking code…" : "Verify & continue"}{" "}
                      <ArrowRight size={16} aria-hidden="true" />
                    </button>
                    <div className="mw-acct-row-between">
                      <button
                        type="button"
                        className="mw-acct-linkbtn"
                        data-testid="resend-code"
                        onClick={() => void resendCode()}
                      >
                        Resend code
                      </button>
                      <button
                        type="button"
                        className="mw-acct-linkbtn"
                        data-testid="change-number"
                        onClick={() => {
                          setStep("mobile");
                          setCode("");
                          setError(null);
                          setNotice(null);
                        }}
                      >
                        Change number
                      </button>
                    </div>
                  </form>
                )}

                {step === "details" && (
                  <form className="mw-acct-auth-form" onSubmit={handleCreate} noValidate>
                    <h2 className="mw-acct-auth-h">Create your profile</h2>
                    <p className="mw-acct-auth-sub">
                      {maskMobile(mobile)} is new here. Add your details once — your dashboard opens
                      right after.
                    </p>
                    <label className="mw-acct-label" htmlFor="signup-name">
                      Full name
                    </label>
                    <input
                      id="signup-name"
                      data-testid="signup-name"
                      className="mw-acct-input"
                      autoComplete="name"
                      placeholder="Your full name"
                      value={profile.name}
                      onChange={(event) => {
                        setProfile({ ...profile, name: event.target.value });
                        setError(null);
                      }}
                    />
                    <label className="mw-acct-label" htmlFor="signup-email">
                      Email
                    </label>
                    <input
                      id="signup-email"
                      data-testid="signup-email"
                      className="mw-acct-input"
                      type="email"
                      autoComplete="email"
                      placeholder="you@example.com"
                      value={profile.email}
                      onChange={(event) => {
                        setProfile({ ...profile, email: event.target.value });
                        setError(null);
                      }}
                    />
                    <label className="mw-acct-label" htmlFor="signup-city">
                      City
                    </label>
                    <input
                      id="signup-city"
                      data-testid="signup-city"
                      className="mw-acct-input"
                      autoComplete="address-level2"
                      placeholder="Indore"
                      value={profile.city}
                      onChange={(event) => {
                        setProfile({ ...profile, city: event.target.value });
                        setError(null);
                      }}
                    />
                    {error && (
                      <p className="mw-acct-error" role="alert" data-testid="login-error">
                        {error}
                      </p>
                    )}
                    <button type="submit" className="mw-acct-cta" data-testid="create-account">
                      Create my account <ArrowRight size={16} aria-hidden="true" />
                    </button>
                    <p className="mw-acct-note">
                      One account type only — every Motor Wallah account is simply a customer.
                    </p>
                  </form>
                )}

                <p className="mw-acct-legal">
                  By continuing you agree to Motor Wallah&apos;s terms and privacy policy.
                </p>
                <p className="mw-acct-authswitch" data-testid="other-logins">
                  Partner or staff? <Link to="/dealer-login">Partner login</Link> ·{" "}
                  <Link to="/employee-login">Employee login</Link>
                </p>
              </>
            )}
          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
