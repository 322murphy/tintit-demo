"use client";

import Script from "next/script";
import { useEffect, useState } from "react";
import { captureAttribution } from "./track";

const CONSENT_KEY = "tt_analytics_consent";
type Choice = "granted" | "denied" | null;

/**
 * Loads GTM / GA4 only when an ID is configured, and — when consent is
 * required — only after the visitor accepts. Events carry no PII.
 */
export function Analytics({ gaId, gtmId, requireConsent }: { gaId: string; gtmId: string; requireConsent: boolean }) {
  const [choice, setChoice] = useState<Choice>(null);
  const [ready, setReady] = useState(false);
  const configured = Boolean(gaId || gtmId);

  useEffect(() => {
    captureAttribution();
    try {
      const v = localStorage.getItem(CONSENT_KEY);
      if (v === "granted" || v === "denied") setChoice(v);
    } catch {
      // storage unavailable — treat as undecided
    }
    setReady(true);
  }, []);

  const decide = (v: Exclude<Choice, null>) => {
    setChoice(v);
    try {
      localStorage.setItem(CONSENT_KEY, v);
    } catch {
      // ignore
    }
  };

  if (!configured || !ready) return null;
  const allowed = !requireConsent || choice === "granted";

  return (
    <>
      {allowed && gtmId ? (
        <Script id="gtm" strategy="afterInteractive">
          {`(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer',${JSON.stringify(gtmId)});`}
        </Script>
      ) : null}
      {allowed && gaId && !gtmId ? (
        <>
          <Script src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`} strategy="afterInteractive" />
          <Script id="ga4" strategy="afterInteractive">
            {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config',${JSON.stringify(gaId)},{anonymize_ip:true});`}
          </Script>
        </>
      ) : null}
      {requireConsent && choice === null ? (
        <div role="region" aria-label="Analytics consent" className="fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-50 rounded-sm border border-border bg-surface/95 p-4 shadow-2xl backdrop-blur-xl sm:left-6 sm:right-auto sm:max-w-sm md:bottom-6">
          <p className="text-sm font-semibold text-fg">Analytics cookies</p>
          <p className="mt-1 text-xs leading-relaxed text-muted">We use analytics to understand which pages help visitors. No names, emails or phone numbers are sent. You can change this anytime by clearing site data.</p>
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={() => decide("granted")} className="min-h-11 flex-1 rounded-sm bg-brand px-4 text-sm font-semibold text-brand-ink hover:brightness-110">
              Accept
            </button>
            <button type="button" onClick={() => decide("denied")} className="min-h-11 flex-1 rounded-sm border border-white/20 px-4 text-sm font-semibold text-fg hover:border-white/50">
              Decline
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
