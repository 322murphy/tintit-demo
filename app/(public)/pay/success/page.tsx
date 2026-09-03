export default function PaySuccess() {
  return (
    <div className="mx-auto max-w-md px-4 py-20 text-center">
      <h1 className="text-2xl font-black">Payment submitted</h1>
      <p className="mt-3 text-white/60">
        Stripe confirms payment via webhook. If keys are not configured, staff can record a manual payment on the job.
      </p>
      <a href="/portal" className="mt-6 inline-block text-[#F5C400]">
        Back to portal
      </a>
    </div>
  );
}
