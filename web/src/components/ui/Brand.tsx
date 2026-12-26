export function Bowl() {
  return (
    <svg className="bowl" viewBox="0 0 46 42" aria-hidden>
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth="2.9"
        strokeLinecap="round"
      >
        <path d="M14 14c-5-5 5-6 0-10M23 14c-5-5 5-7 0-12M32 14c-5-5 5-6 0-10" />
        <path d="M3 19h40M15 39h16" />
      </g>
      <path fill="currentColor" d="M4 20h38c-1 9-8 17-19 17S5 29 4 20Z" />
      <path
        d="M15 25q8 10 16 0"
        fill="none"
        stroke="var(--bg)"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}
export function Logo() {
  return (
    <div className="logo">
      <Bowl />
      <span>twiggy</span>
    </div>
  );
}
