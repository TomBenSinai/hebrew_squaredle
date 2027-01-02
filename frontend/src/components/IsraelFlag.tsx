/** The flag of Israel, in its own colors on every theme. Size it by height in CSS. */
export function IsraelFlag({ className }: { className?: string }) {
  return (
    <svg className={["ilflag", className].filter(Boolean).join(" ")} viewBox="0 0 220 160" role="img" aria-label="דגל ישראל">
      <rect width="220" height="160" fill="#FFFFFF" />
      <path d="M0 15h220v25H0zM0 120h220v25H0z" fill="#0038B8" />
      <path d="M110 50.6 135.5 94.7h-51zM110 109.4 84.5 65.3h51z" fill="none" stroke="#0038B8" strokeWidth="5.5" />
    </svg>
  );
}
