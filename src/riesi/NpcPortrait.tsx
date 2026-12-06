import { NpcEmotion, NpcPortraitAppearance } from './npcTypes';

interface NpcPortraitProps {
  portrait?: NpcPortraitAppearance;
  emotion: NpcEmotion;
  size?: number;
  isSpeaking?: boolean;
  className?: string;
}

export function NpcPortrait({
  portrait,
  emotion,
  size = 52,
  isSpeaking = false,
  className = '',
}: NpcPortraitProps) {
  const p: NpcPortraitAppearance = portrait ?? {
    gender: 'male',
    ageGroup: 'adult',
    hairStyle: 0,
    facialHair: 0,
    skinHex: '#e5b894',
    lipHex: '#b36b62',
    irisHex: '#3b2618',
    hairHex: '#2f221b',
    topHex: '#314f69',
    headShape: 0,
  };

  const bgAccent =
    emotion === 'rabbia'
      ? '#451a1a'
      : emotion === 'frustrazione'
      ? '#422618'
      : emotion === 'felicita'
      ? '#2d2616'
      : emotion === 'paura' || emotion === 'sorpresa'
      ? '#162836'
      : '#1c1917';

  const ringColor = isSpeaking
    ? '#f59e0b'
    : emotion === 'rabbia'
    ? 'rgba(248, 113, 113, 0.55)'
    : 'rgba(255, 255, 255, 0.14)';

  const browLift =
    emotion === 'sorpresa' || emotion === 'paura'
      ? -2.2
      : emotion === 'felicita'
      ? -0.8
      : 0;
  const browTilt =
    emotion === 'rabbia'
      ? 3.2
      : emotion === 'frustrazione'
      ? 2.0
      : emotion === 'tristezza'
      ? -2.0
      : 0;

  const mouthPath =
    emotion === 'felicita'
      ? 'M 25 41 Q 32 46.5 39 41'
      : emotion === 'rabbia'
      ? 'M 25 43.5 Q 32 39.5 39 43.5'
      : emotion === 'frustrazione' || emotion === 'tristezza'
      ? 'M 26 43 Q 32 40.5 38 43'
      : emotion === 'sorpresa' || emotion === 'paura'
      ? 'M 29 42 A 3 2.5 0 1 0 35 42 A 3 2.5 0 1 0 29 42'
      : 'M 26.5 41.5 Q 32 43.2 37.5 41.5';

  const faceRx = p.headShape === 1 ? 14.5 : 13.5;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className={`shrink-0 rounded-xl transition-colors ${className}`}
      style={{
        backgroundColor: bgAccent,
        border: `1.5px solid ${ringColor}`,
      }}
      aria-hidden="true"
    >
      {/* Shoulders / Top */}
      <path d="M 10 64 C 12 51 20 48 32 48 C 44 48 52 51 54 64 Z" fill={p.topHex} />
      {/* Collar V */}
      <path d="M 26 48 L 32 55 L 38 48 Z" fill="rgba(255,255,255,0.16)" />
      {/* Neck */}
      <rect x="27" y="42" width="10" height="9" rx="4" fill={p.skinHex} />
      <path d="M 27 45 Q 32 48 37 45" fill="rgba(0,0,0,0.14)" />

      {/* Back Hair for longer styles */}
      {(p.hairStyle === 3 || p.hairStyle === 4) && (
        <path
          d={
            p.hairStyle === 3
              ? 'M 15 28 C 14 44 17 53 22 54 L 42 54 C 47 53 50 44 49 28 Z'
              : 'M 16 26 C 15 39 18 45 22 46 L 42 46 C 46 45 49 39 48 26 Z'
          }
          fill={p.hairHex}
        />
      )}
      {p.hairStyle === 5 && <circle cx="32" cy="14" r="6" fill={p.hairHex} />}

      {/* Ears */}
      <ellipse cx="17.5" cy="31" rx="2.4" ry="4" fill={p.skinHex} />
      <ellipse cx="46.5" cy="31" rx="2.4" ry="4" fill={p.skinHex} />

      {/* Head */}
      <ellipse cx="32" cy="30" rx={faceRx} ry="16" fill={p.skinHex} />

      {/* Subtle age lines for elders */}
      {p.ageGroup === 'elder' && (
        <g stroke="rgba(90, 62, 45, 0.25)" strokeWidth="1" fill="none">
          <path d="M 24 21 Q 32 19.5 40 21" />
          <path d="M 23 35 Q 24 38 25.5 39.5" />
          <path d="M 41 35 Q 40 38 38.5 39.5" />
        </g>
      )}

      {/* Hair / Sicilian Coppola Cap */}
      {p.hairStyle === 6 ? (
        <g>
          {/* Coppola Cap Crown */}
          <path d="M 16 24 C 16 11 48 11 48 24 Z" fill={p.hairHex} />
          {/* Coppola Brim */}
          <path d="M 15 23 Q 32 27 49 23 Q 46 20 32 20.5 Q 18 20 15 23 Z" fill="#1c1917" opacity="0.65" />
        </g>
      ) : p.hairStyle === 2 ? (
        /* Receding */
        <path
          d="M 17.5 26 C 17 18 22 14.5 26 15.5 Q 32 18 38 15.5 C 42 14.5 47 18 46.5 26 C 44 21 41 19 32 19 C 23 19 20 21 17.5 26 Z"
          fill={p.hairHex}
        />
      ) : (
        <path
          d={
            p.hairStyle === 1
              ? 'M 17 27 C 16 12 46 10 47 26 C 42 19 24 18 17 27 Z'
              : 'M 17.5 27 C 17 13 47 13 46.5 27 C 43 20 21 20 17.5 27 Z'
          }
          fill={p.hairHex}
        />
      )}

      {/* Eyes */}
      <g>
        <ellipse cx="26.5" cy="29.5" rx="2.3" ry={emotion === 'paura' || emotion === 'sorpresa' ? 2.6 : 1.9} fill="#fafaf9" />
        <ellipse cx="37.5" cy="29.5" rx="2.3" ry={emotion === 'paura' || emotion === 'sorpresa' ? 2.6 : 1.9} fill="#fafaf9" />
        <circle cx="26.5" cy="29.5" r="1.45" fill={p.irisHex} />
        <circle cx="37.5" cy="29.5" r="1.45" fill={p.irisHex} />
        <circle cx="27" cy="29" r="0.45" fill="#ffffff" />
        <circle cx="38" cy="29" r="0.45" fill="#ffffff" />
      </g>

      {/* Eyebrows driven by live emotion */}
      <g stroke={p.hairStyle === 6 ? '#2f2620' : p.hairHex} strokeWidth="1.7" strokeLinecap="round">
        <line
          x1="23"
          y1={25.5 + browLift - browTilt * 0.45}
          x2="29.5"
          y2={25.5 + browLift + browTilt * 0.55}
        />
        <line
          x1="34.5"
          y1={25.5 + browLift + browTilt * 0.55}
          x2="41"
          y2={25.5 + browLift - browTilt * 0.45}
        />
      </g>

      {/* Nose */}
      <path d="M 32 29.5 L 30.8 35.2 L 33.4 35.6" fill="none" stroke="rgba(90, 56, 40, 0.35)" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />

      {/* Facial Hair */}
      {p.facialHair === 1 && (
        <path
          d="M 19.5 34 C 20 45 26 48 32 48 C 38 48 44 45 44.5 34 C 41 38 36 39 32 39 C 28 39 23 38 19.5 34 Z"
          fill={p.hairHex}
          opacity="0.9"
        />
      )}
      {p.facialHair === 2 && (
        <path
          d="M 25.5 38.5 Q 32 36.2 38.5 38.5 Q 35 40 32 39.2 Q 29 40 25.5 38.5 Z"
          fill={p.hairHex}
        />
      )}
      {p.facialHair === 3 && (
        <path d="M 28 43 Q 32 48 36 43 Q 32 45 28 43 Z" fill={p.hairHex} opacity="0.88" />
      )}

      {/* Mouth */}
      <path
        d={mouthPath}
        fill={emotion === 'sorpresa' || emotion === 'paura' ? '#582825' : 'none'}
        stroke={p.lipHex}
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}
