/** Four pictures on the first screen: what the planner does, before anyone has to read much. */
const ink = '#3c2c19';
const olive = '#556b2f';
const tan = '#c8862e';
const wall = '#efe6d6';
const wood = '#a9825a';

function PhotoPic() {
  return (
    <svg viewBox="0 0 120 90" aria-hidden="true">
      <rect x="0" y="0" width="120" height="90" rx="8" fill={wall} />
      <rect x="0" y="66" width="120" height="24" fill={wood} opacity="0.55" />
      <rect x="40" y="8" width="40" height="74" rx="7" fill="#fff" stroke={ink} strokeWidth="2.5" />
      <rect x="44" y="16" width="32" height="54" rx="2" fill={wall} />
      <rect x="44" y="56" width="32" height="14" fill={wood} opacity="0.7" />
      <rect x="51" y="44" width="18" height="12" fill={ink} opacity="0.8" />
      <circle cx="60" cy="76" r="2.5" fill={ink} />
    </svg>
  );
}

function MeasurePic() {
  return (
    <svg viewBox="0 0 120 90" aria-hidden="true">
      <rect x="0" y="0" width="120" height="90" rx="8" fill={wall} />
      <rect x="0" y="74" width="120" height="16" fill={wood} opacity="0.55" />
      <rect x="26" y="12" width="34" height="62" fill="#fff" stroke={ink} strokeWidth="2" />
      <circle cx="54" cy="45" r="2" fill={ink} />
      <line x1="70" y1="12" x2="70" y2="74" stroke={olive} strokeWidth="3" />
      <circle cx="70" cy="12" r="4" fill={olive} stroke="#fff" strokeWidth="1.5" />
      <circle cx="70" cy="74" r="4" fill={olive} stroke="#fff" strokeWidth="1.5" />
      <rect x="77" y="35" width="32" height="18" rx="9" fill={ink} />
      <text x="93" y="48" textAnchor="middle" fontSize="11" fill="#fff" fontFamily="system-ui, sans-serif">80"</text>
    </svg>
  );
}

function RoomPic() {
  return (
    <svg viewBox="0 0 120 90" aria-hidden="true">
      <rect x="0" y="0" width="120" height="90" rx="8" fill={wall} />
      <rect x="0" y="66" width="120" height="24" fill={wood} opacity="0.55" />
      <rect x="0" y="64" width="120" height="3" fill="#fff" />
      <path d="M14 64 L14 46 Q14 40 20 40 L52 40 Q58 40 58 46 L58 64 Z" fill="none" stroke={ink} strokeWidth="2" strokeDasharray="5 4" opacity="0.6" />
      <circle cx="58" cy="38" r="9" fill="#fff" stroke={olive} strokeWidth="2" />
      <path d="M53.5 38 h9" stroke={olive} strokeWidth="2.5" strokeLinecap="round" />
      <rect x="72" y="46" width="36" height="4" fill={ink} />
      <rect x="74" y="50" width="3" height="16" fill={ink} />
      <rect x="103" y="50" width="3" height="16" fill={ink} />
    </svg>
  );
}

function PlacePic() {
  return (
    <svg viewBox="0 0 120 90" aria-hidden="true">
      <rect x="0" y="0" width="120" height="90" rx="8" fill={wall} />
      <rect x="0" y="74" width="120" height="16" fill={wood} opacity="0.55" />
      <rect x="40" y="10" width="40" height="30" fill="#fff" stroke={ink} strokeWidth="2.5" />
      <path d="M45 35 L56 22 L64 30 L70 24 L75 35 Z" fill={olive} opacity="0.85" />
      <rect x="30" y="58" width="60" height="5" fill={ink} opacity="0.85" />
      <path d="M54 58 C50 52 50 46 55 42 L65 42 C70 46 70 52 66 58 Z" fill={tan} />
      <rect x="56" y="38" width="8" height="5" rx="1" fill={tan} />
      <path d="M96 20 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3 Z" fill={tan} />
    </svg>
  );
}

const STEPS = [
  { pic: <PhotoPic />, text: 'Take a photo of your wall, shelf or table.' },
  { pic: <MeasurePic />, text: 'Measure one thing you can see, like a door.' },
  { pic: <RoomPic />, text: 'Tidy up: take things out and add a table or shelf.' },
  { pic: <PlacePic />, text: 'Place our pieces at their true size.' },
];

export function HowItWorks() {
  return (
    <ol className="how" aria-label="How it works">
      {STEPS.map((s, i) => (
        <li key={i}>
          {s.pic}
          <p>
            <b>{i + 1}.</b> {s.text}
          </p>
        </li>
      ))}
    </ol>
  );
}
