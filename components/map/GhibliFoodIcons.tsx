import type { GhibliFoodType } from '@/lib/types';

export const GHIBLI_FOOD_CATALOG: Array<{
  id: GhibliFoodType;
  label: string;
  bg: string;
}> = [
  { id: 'ramen', label: 'Ramen', bg: '#fde8c8' },
  { id: 'burger', label: 'Burger', bg: '#fad7b0' },
  { id: 'pizza', label: 'Pizza', bg: '#fbd2c4' },
  { id: 'sushi', label: 'Sushi', bg: '#f9dcd4' },
  { id: 'onigiri', label: 'Onigiri', bg: '#e6f0dc' },
  { id: 'coffee', label: 'Café', bg: '#efe2d2' },
  { id: 'cake', label: 'Pastelería', bg: '#fce1e8' },
  { id: 'beer', label: 'Cerveza', bg: '#fcedbd' },
  { id: 'taco', label: 'Tacos', bg: '#fbe7c2' },
  { id: 'salad', label: 'Bowl', bg: '#dff2d8' },
];

/**
 * Ilustraciones vectoriales estilo Studio Ghibli (trazo tinta sepia cálida #3d2c24,
 * paleta acuarela pastel y vapor suave) para los pines del Mapa Gastronómico.
 */
export function GhibliFoodIcon({
  type,
  size = 38,
}: {
  type: GhibliFoodType;
  size?: number;
}) {
  const stroke = '#3d2c24';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {/* Medallón acuarela cálido estilo Ghibli */}
      <circle cx="24" cy="24" r="21" fill="#fdf8ee" stroke={stroke} strokeWidth="2.2" />
      <circle cx="24" cy="24" r="18" fill="#f7ebd4" opacity="0.65" />

      {type === 'ramen' && (
        <g stroke={stroke} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 11c0 2 1.5 2.5 1.5 4.5M24 10c0 2 1.5 2.5 1.5 4.5M30 11c0 2 1.5 2.5 1.5 4.5" opacity="0.65" />
          <ellipse cx="24" cy="22" rx="13" ry="4.5" fill="#e8a85c" />
          <ellipse cx="20" cy="21.5" rx="3.4" ry="2.2" fill="#fffdf7" />
          <circle cx="20" cy="21.5" r="1.2" fill="#e97730" stroke="none" />
          <circle cx="28" cy="21.8" r="2.6" fill="#f8d8dc" />
          <path d="M11 22c1 8.5 6 13 13 13s12-4.5 13-13H11Z" fill="#c84b31" />
          <path d="M19 35h10" />
        </g>
      )}

      {type === 'burger' && (
        <g stroke={stroke} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M13 22c0-6 4.8-9.5 11-9.5S35 16 35 22H13Z" fill="#dfa159" />
          <circle cx="20" cy="16.5" r="0.9" fill="#fdf8ee" stroke="none" />
          <circle cx="24.5" cy="15.5" r="0.9" fill="#fdf8ee" stroke="none" />
          <circle cx="28.5" cy="17" r="0.9" fill="#fdf8ee" stroke="none" />
          <path d="M11.5 24c2.5 1.5 4.5-1 7 0.5s4.5-1 7 0.5 4.5-1 7 0.5 2.5-0.5 4-0.5" stroke="#6aa84f" strokeWidth="2.4" />
          <rect x="12.5" y="25.2" width="23" height="3.6" rx="1.8" fill="#7a3e26" />
          <path d="M14 25.2l4 2.8 4-2.8" fill="#f6c445" />
          <rect x="13.5" y="29.5" width="21" height="4.5" rx="2.2" fill="#dfa159" />
        </g>
      )}

      {type === 'pizza' && (
        <g stroke={stroke} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M24 12L36 33c-3.8 2.2-8 3.2-12 3.2S15.8 35.2 12 33L24 12Z" fill="#f4c76c" />
          <path d="M12 32.5c3.8 2.2 8 3.2 12 3.2s8.2-1 12-3.2" strokeWidth="3.5" stroke="#d58b43" />
          <circle cx="24" cy="21" r="2.2" fill="#c84b31" />
          <circle cx="20.5" cy="27.5" r="2.1" fill="#c84b31" />
          <circle cx="28" cy="28" r="2" fill="#c84b31" />
          <ellipse cx="24.5" cy="25" rx="1.4" ry="0.9" fill="#6aa84f" />
        </g>
      )}

      {type === 'sushi' && (
        <g stroke={stroke} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <rect x="12" y="23" width="24" height="10" rx="5" fill="#fffdf7" />
          <path d="M11 22c2-4 7-5.5 13-5.5S35 18 37 22c-3 2-23 2-26 0Z" fill="#ef7b5c" />
          <rect x="21" y="16.5" width="6" height="16.5" fill="#2f3e2e" />
        </g>
      )}

      {type === 'onigiri' && (
        <g stroke={stroke} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path
            d="M21.2 13.8c1.3-2.2 4.3-2.2 5.6 0l8.8 15.2c1.3 2.2-.3 5-2.8 5H15.2c-2.5 0-4.1-2.8-2.8-5l8.8-15.2Z"
            fill="#fffdf7"
          />
          <rect x="19" y="25" width="10" height="9" rx="1.2" fill="#2f3e2e" />
          <circle cx="20.5" cy="21" r="0.9" fill={stroke} stroke="none" />
          <circle cx="27.5" cy="21" r="0.9" fill={stroke} stroke="none" />
          <circle cx="18.8" cy="22.5" r="1.1" fill="#f4a5a5" stroke="none" />
          <circle cx="29.2" cy="22.5" r="1.1" fill="#f4a5a5" stroke="none" />
        </g>
      )}

      {type === 'coffee' && (
        <g stroke={stroke} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 11.5c0 2 1.4 2.4 1.4 4.2M26 11c0 2 1.4 2.4 1.4 4.2" opacity="0.65" />
          <path d="M14 19h17v8.5c0 4.7-3.8 8.5-8.5 8.5S14 32.2 14 27.5V19Z" fill="#e6cbb1" />
          <ellipse cx="22.5" cy="19" rx="8.5" ry="2.4" fill="#6f4e37" />
          <path d="M31 21h2.5a3 3 0 0 1 0 6H31" />
          <path d="M12 36h21" />
        </g>
      )}

      {type === 'cake' && (
        <g stroke={stroke} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M13 23l11-6 11 6v11H13V23Z" fill="#fbe7c6" />
          <path d="M13 23c2.5 2 5 0 7.5 2s5-2 7.5 0 4.5-2 7 0" fill="#fffdf7" />
          <line x1="13" y1="28.5" x2="35" y2="28.5" stroke="#e97777" strokeWidth="2.2" />
          <circle cx="24" cy="15.5" r="2.8" fill="#d9434e" />
        </g>
      )}

      {type === 'beer' && (
        <g stroke={stroke} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <rect x="14" y="19" width="16" height="17" rx="2.5" fill="#f2b830" />
          <path d="M30 22h3.5a3 3 0 0 1 3 3v4a3 3 0 0 1-3 3H30" />
          <path
            d="M13.5 19c0-2.5 2-4 4.2-3.8 1-1.8 3.8-2.2 5.4-.6 1.8-1.2 4.5-.5 5.2 1.4 1.8.2 3 1.5 2.7 3H13.5Z"
            fill="#fffdf7"
          />
          <line x1="19" y1="24" x2="19" y2="32" opacity="0.45" />
          <line x1="24.5" y1="24" x2="24.5" y2="32" opacity="0.45" />
        </g>
      )}

      {type === 'taco' && (
        <g stroke={stroke} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="19" cy="22" r="3" fill="#6aa84f" />
          <circle cx="24" cy="20.5" r="3.2" fill="#c84b31" />
          <circle cx="29" cy="22" r="3" fill="#6aa84f" />
          <path d="M11.5 31c0-7.5 5.6-13 12.5-13s12.5 5.5 12.5 13H11.5Z" fill="#f3c669" />
        </g>
      )}

      {type === 'salad' && (
        <g stroke={stroke} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="18.5" cy="21" r="4" fill="#77b255" />
          <circle cx="24" cy="19.5" r="4.5" fill="#8cc665" />
          <circle cx="29.5" cy="21" r="4" fill="#77b255" />
          <circle cx="21" cy="21.5" r="1.8" fill="#d9434e" />
          <circle cx="27.5" cy="21.8" r="1.7" fill="#f2b830" />
          <path d="M11.5 24c1.2 7.5 5.8 11.5 12.5 11.5S35.3 31.5 36.5 24h-25Z" fill="#e6cbb1" />
        </g>
      )}
    </svg>
  );
}
