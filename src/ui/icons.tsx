import type { ComponentChildren } from 'preact';

function Icon({ children, size = 18 }: { children: ComponentChildren; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

export const PauseIcon = () => (
  <Icon>
    <path d="M9 5v14M15 5v14" />
  </Icon>
);
export const CloseIcon = () => (
  <Icon size={16}>
    <path d="M6 6l12 12M18 6L6 18" />
  </Icon>
);
export const ScrollIcon = () => (
  <Icon>
    <path d="M7 4h11v13a3 3 0 0 1-3 3H6a2 2 0 0 1-2-2v-2h11v2a2 2 0 0 0 2 2" />
    <path d="M7 4v12M10 8h5M10 12h5" />
  </Icon>
);
export const HomesIcon = () => (
  <Icon>
    <path d="M3 20h18M5 20v-8l5-4 5 4v8M15 20v-6l3-2 3 2v6M9 20v-4h2v4" />
  </Icon>
);
export const SparkIcon = () => (
  <Icon>
    <path d="M12 3c-3.3 0-6 2.5-6 5.8 0 2 1 3.300 2.2 4.5.8.800 1.3 1.6 1.3 2.7h5c0-1.100.5-1.9 1.3-2.7C17 12.1 18 10.800 18 8.8 18 5.500 15.300 3 12 3z" />
    <path d="M9.8 19h4.4M10.600 21.5h2.8" />
  </Icon>
);
export const GlobeIcon = () => (
  <Icon>
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" />
  </Icon>
);
export const SearchIcon = () => (
  <Icon size={15}>
    <circle cx="11" cy="11" r="6.500" />
    <path d="M20 20l-4.4-4.4" />
  </Icon>
);
export const PersonIcon = () => (
  <Icon>
    <circle cx="12" cy="7.500" r="3.500" />
    <path d="M5 20c.8-4 3.6-6 7-6s6.2 2 7 6" />
  </Icon>
);
export const WorldNewIcon = () => (
  <Icon>
    <path d="M12 21a9 9 0 1 1 9-9" />
    <path d="M3 12h9M12 3c3 3 3 7 3 9M12 3c-3 3-3 15 0 18M18 15v6M15 18h6" />
  </Icon>
);
export const HelpIcon = () => (
  <Icon>
    <circle cx="12" cy="12" r="9" />
    <path d="M9.500 9.5a2.500 2.500 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01" />
  </Icon>
);
export const EyeIcon = () => (
  <Icon size={16}>
    <path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z" />
    <circle cx="12" cy="12" r="2.800" />
  </Icon>
);
