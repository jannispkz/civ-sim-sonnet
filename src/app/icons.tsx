/** The few drawn signs the interface uses. They take the colour of the text round them. */
import type { ComponentChildren } from 'preact';

function Icon({ children, size = 16 }: { children: ComponentChildren; size?: number }) {
  return (
    <svg class="icon" width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      {children}
    </svg>
  );
}

export const PauseIcon = () => (
  <Icon>
    <rect x="3.5" y="3" width="3" height="10" rx="0.6" />
    <rect x="9.5" y="3" width="3" height="10" rx="0.6" />
  </Icon>
);
export const PlayIcon = () => (
  <Icon>
    <path d="M5 2.8v10.4l8-5.2z" />
  </Icon>
);
export const FastIcon = () => (
  <Icon>
    <path d="M2 3.2v9.6l6-4.8zM8.4 3.2v9.6l6-4.8z" />
  </Icon>
);
export const FlatOutIcon = () => (
  <Icon>
    <path d="M1 3.6v8.8L5.4 8zM5.8 3.6v8.8L10.2 8zM10.6 3.6v8.8L15 8z" />
  </Icon>
);
export const CloseIcon = () => (
  <Icon size={14}>
    <path d="M3.2 2.2 8 7l4.8-4.8 1 1L9 8l4.8 4.8-1 1L8 9l-4.8 4.8-1-1L7 8 2.2 3.2z" />
  </Icon>
);
export const FindIcon = () => (
  <Icon>
    <path d="M6.8 2a4.8 4.8 0 0 1 3.8 7.7l3.6 3.6-1 1-3.6-3.6A4.8 4.8 0 1 1 6.8 2m0 1.5a3.3 3.3 0 1 0 0 6.6 3.3 3.3 0 0 0 0-6.6" />
  </Icon>
);
export const MenuIcon = () => (
  <Icon>
    <rect x="2" y="3.5" width="12" height="1.4" rx="0.7" />
    <rect x="2" y="7.3" width="12" height="1.4" rx="0.7" />
    <rect x="2" y="11.1" width="12" height="1.4" rx="0.7" />
  </Icon>
);
export const DiceIcon = () => (
  <Icon>
    <path d="M4 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2m0 1.4a.6.6 0 0 0-.6.6v8c0 .3.3.6.6.6h8c.3 0 .6-.3.6-.6V4a.6.6 0 0 0-.6-.6z" />
    <circle cx="5.7" cy="5.7" r="1.1" />
    <circle cx="8" cy="8" r="1.1" />
    <circle cx="10.3" cy="10.3" r="1.1" />
  </Icon>
);
export const MoreIcon = () => (
  <Icon>
    <circle cx="3.4" cy="8" r="1.3" />
    <circle cx="8" cy="8" r="1.3" />
    <circle cx="12.6" cy="8" r="1.3" />
  </Icon>
);
export const SoundIcon = ({ off }: { off: boolean }) => (
  <Icon>
    <path d="M2 5.8h2.6L8.4 2.6v10.8L4.6 10.2H2z" />
    {off ? (
      <path d="m10 6 1-1 1.5 1.5L14 5l1 1-1.5 1.5L15 9l-1 1-1.5-1.5L11 10l-1-1 1.5-1.5z" />
    ) : (
      <path d="M10.2 5.4a3.6 3.6 0 0 1 0 5.2l-.8-.9a2.4 2.4 0 0 0 0-3.4zm1.8-1.9a6.3 6.3 0 0 1 0 9l-.8-.9a5 5 0 0 0 0-7.2z" />
    )}
  </Icon>
);
