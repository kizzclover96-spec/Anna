// components/AnimeOrb.tsx
interface AnimeOrbProps {
  variant: "pill" | "floating";
}

export function AnimeOrb({ variant }: AnimeOrbProps) {
  return (
    <div className={`anna-orb anna-anime-orb anna-anime-orb--${variant}`}>
      <div className="anna-orb-inner" />
      <svg className="anna-anime-face" viewBox="0 0 100 100" aria-hidden="true">
        {/* ears */}
        <ellipse cx="17" cy="56" rx="4.5" ry="6.5" fill="#c17c42" />
        <ellipse cx="83" cy="56" rx="4.5" ry="6.5" fill="#c17c42" />

        {/* skin base */}
        <circle cx="50" cy="56" r="33" fill="#dc9a58" />
        <circle cx="50" cy="56" r="33" fill="url(#anna-face-shade)" />

        {/* curly bun + fringe */}
        <g fill="#4a2416">
          <circle cx="50" cy="17" r="15" />
          <circle cx="37" cy="21" r="10" />
          <circle cx="63" cy="21" r="10" />
          <circle cx="50" cy="9" r="10" />
          <circle cx="28" cy="30" r="8" />
          <circle cx="72" cy="30" r="8" />
          <circle cx="22" cy="42" r="7" />
          <circle cx="78" cy="42" r="7" />
          <circle cx="33" cy="32" r="6.5" />
          <circle cx="67" cy="32" r="6.5" />
        </g>
        <path
          d="M20 46 C 24 30, 38 24, 50 24 C 62 24, 76 30, 80 46 C 74 36, 62 32, 50 32 C 38 32, 26 36, 20 46 Z"
          fill="#4a2416"
        />

        {/* eyebrows */}
        <path d="M32 46 Q39 41 46 45" stroke="#3a1c10" strokeWidth="2.4" fill="none" strokeLinecap="round" />
        <path d="M54 45 Q61 41 68 46" stroke="#3a1c10" strokeWidth="2.4" fill="none" strokeLinecap="round" />

        {/* eyes */}
        <ellipse cx="39" cy="55" rx="6.4" ry="5.2" fill="#fff" />
        <ellipse cx="61" cy="55" rx="6.4" ry="5.2" fill="#fff" />
        <circle cx="39.5" cy="55.5" r="3.6" fill="#5c3a1e" />
        <circle cx="61.5" cy="55.5" r="3.6" fill="#5c3a1e" />
        <circle cx="40.5" cy="54" r="1.1" fill="#fff" />
        <circle cx="62.5" cy="54" r="1.1" fill="#fff" />
        <path d="M33 51 l-3 -2 M35 49.5 l-2 -2.6 M37.5 48.8 l-1 -2.8" stroke="#2a140a" strokeWidth="1" strokeLinecap="round" />
        <path d="M67 51 l3 -2 M65 49.5 l2 -2.6 M62.5 48.8 l1 -2.8" stroke="#2a140a" strokeWidth="1" strokeLinecap="round" />

        {/* glasses */}
        <g fill="none" stroke="#b8863f" strokeWidth="2">
          <circle cx="39" cy="55" r="10.5" />
          <circle cx="61" cy="55" r="10.5" />
          <line x1="49.5" y1="55" x2="50.5" y2="55" />
          <line x1="28.5" y1="53" x2="19" y2="52" />
          <line x1="71.5" y1="53" x2="81" y2="52" />
        </g>

        {/* blush */}
        <ellipse cx="31" cy="64" rx="5.5" ry="3" fill="#e0673f" opacity="0.28" />
        <ellipse cx="69" cy="64" rx="5.5" ry="3" fill="#e0673f" opacity="0.28" />

        {/* lips */}
        <path d="M43 71 Q50 75 57 71 Q50 74.5 43 71 Z" fill="#c9573f" />

        <defs>
          <radialGradient id="anna-face-shade" cx="35%" cy="30%" r="75%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.18" />
            <stop offset="55%" stopColor="#ffffff" stopOpacity="0" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0.12" />
          </radialGradient>
        </defs>
      </svg>
    </div>
  );
}
