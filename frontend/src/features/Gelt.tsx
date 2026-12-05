/** A chocolate coin of דמי חנוכה, in gold foil. Decorative unless given a `label`. */
export function GeltIcon({ className, label }: { className?: string; label?: string }) {
  return (
    <svg className={["gelt", className].filter(Boolean).join(" ")} viewBox="0 0 24 24"
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}>
      {/* gold foil in light and dark alike */}
      <circle cx="12" cy="12" r="10.5" fill="#E8A82A" />
      <circle cx="12" cy="12" r="7.6" fill="none" stroke="#8A5A00" strokeWidth="1.3" strokeDasharray="1.6 1.4" />
      {/* a small dreidel stamped in the middle */}
      <path d="M11.2 6.6h1.6v1.6h-1.6zM9 8.6h6v4.6L12 17.4 9 13.2z" fill="#8A5A00" />
      <path d="M7.2 6.8a6.6 6.6 0 0 1 4-2.2" fill="none" stroke="#FFF6DA" strokeWidth="1.2" strokeLinecap="round" opacity=".8" />
    </svg>
  );
}
