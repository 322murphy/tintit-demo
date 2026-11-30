/** Template-based response suggestion. Staff edit it; nothing is sent or published automatically. */
export function suggestResponse(input: { rating: number; firstName: string | null; companyName: string; companyPhone: string }) {
  const hi = input.firstName ? `Hi ${input.firstName},` : "Hi,";
  const sign = `— The ${input.companyName} team`;
  const call = input.companyPhone ? `call us at ${input.companyPhone}` : "reply to this message";
  if (input.rating >= 4) {
    return `${hi}\n\nThank you for taking the time to share your feedback — we really appreciate it. We're glad the installation met your expectations, and we're here if you ever need anything for your film or warranty.\n\n${sign}`;
  }
  if (input.rating === 3) {
    return `${hi}\n\nThank you for the honest feedback. We'd like to understand what would have made your visit better so we can improve. If you're open to it, please ${call} — we'd value hearing more.\n\n${sign}`;
  }
  return `${hi}\n\nI'm sorry your experience didn't meet expectations, and thank you for telling us. We'd like to make this right. Please ${call} so we can look into it directly — if it's a film issue, we'll arrange an inspection at no cost under your warranty terms.\n\n${sign}`;
}
