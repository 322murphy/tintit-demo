/** Hides the staff app chrome (sidebar, top bar, demo ribbon) when a document page is printed. */
export function PrintChrome() {
  return (
    <style>{`@media print {
  #admin-root aside, #admin-root header, #admin-root > [role="note"], #admin-root > div > button, .no-print { display: none !important; }
  #admin-root, #admin-root main { background: #fff !important; }
  #admin-root main { max-width: none !important; padding: 0 !important; }
}`}</style>
  );
}
