export interface WorkerStyle {
  skin: string;
  skinLight: string;
  skinShadow: string;
  hair: string;
  hairHighlight: string;
  hairStyle: "short" | "side" | "bun" | "wave" | "crop";
  jacket: string;
  jacketLight: string;
  jacketShade: string;
  shirt: string;
  accent: string;
  pants: string;
  shoe: string;
  glasses: boolean;
  beard: boolean;
  tie: boolean;
  cheek: string;
  lip: string;
}

const WORKER_STYLES: WorkerStyle[] = [
  { skin: "#E7B794", skinLight: "#F5D0B5", skinShadow: "#C38A64", hair: "#231E1C", hairHighlight: "#4A403C", hairStyle: "short", jacket: "#1E3A5F", jacketLight: "#2C5282", jacketShade: "#11243E", shirt: "#F8FAFC", accent: "#2563EB", pants: "#0F172A", shoe: "#1C1917", glasses: true, beard: true, tie: true, cheek: "#DE9A7F", lip: "#A85E4B" },
  { skin: "#C88E68", skinLight: "#DDA682", skinShadow: "#9E6644", hair: "#1A1715", hairHighlight: "#3F3733", hairStyle: "bun", jacket: "#334155", jacketLight: "#475569", jacketShade: "#1E293B", shirt: "#F1F5F9", accent: "#0EA5E9", pants: "#1E293B", shoe: "#292524", glasses: false, beard: false, tie: false, cheek: "#BC745A", lip: "#8F4A40" },
  { skin: "#F0C6A5", skinLight: "#FBE0C9", skinShadow: "#CE9C79", hair: "#563829", hairHighlight: "#865E47", hairStyle: "wave", jacket: "#475569", jacketLight: "#64748B", jacketShade: "#2B3646", shirt: "#FFFFFF", accent: "#D97706", pants: "#1E293B", shoe: "#3B2820", glasses: false, beard: false, tie: false, cheek: "#E4A491", lip: "#B2645A" },
  { skin: "#D9A079", skinLight: "#ECBA96", skinShadow: "#B17854", hair: "#25211F", hairHighlight: "#4B4440", hairStyle: "side", jacket: "#0F766E", jacketLight: "#149087", jacketShade: "#0B4D48", shirt: "#F8FAFC", accent: "#2DD4BF", pants: "#0F172A", shoe: "#1C1917", glasses: true, beard: true, tie: false, cheek: "#CC876B", lip: "#9A5446" },
  { skin: "#AE744E", skinLight: "#C78D66", skinShadow: "#824F32", hair: "#161618", hairHighlight: "#34343B", hairStyle: "crop", jacket: "#1D4ED8", jacketLight: "#3B82F6", jacketShade: "#1E3A8A", shirt: "#F8FAFC", accent: "#60A5FA", pants: "#0F172A", shoe: "#18181B", glasses: false, beard: true, tie: true, cheek: "#A06247", lip: "#7B3F36" },
  { skin: "#ECC09E", skinLight: "#F8D8BF", skinShadow: "#C89572", hair: "#472E1E", hairHighlight: "#745039", hairStyle: "bun", jacket: "#3F4F65", jacketLight: "#556882", jacketShade: "#243040", shirt: "#FFFFFF", accent: "#38BDF8", pants: "#1E293B", shoe: "#2C221E", glasses: true, beard: false, tie: false, cheek: "#E19F8D", lip: "#A85D53" },
  { skin: "#D29B74", skinLight: "#E7B691", skinShadow: "#AA744E", hair: "#1E242D", hairHighlight: "#455061", hairStyle: "short", jacket: "#1E293B", jacketLight: "#334155", jacketShade: "#0B1120", shirt: "#E0F2FE", accent: "#3B82F6", pants: "#0F172A", shoe: "#18181B", glasses: false, beard: true, tie: true, cheek: "#C68366", lip: "#965244" },
  { skin: "#F0C5A2", skinLight: "#FCDEC5", skinShadow: "#CE9B76", hair: "#684122", hairHighlight: "#96663E", hairStyle: "wave", jacket: "#334155", jacketLight: "#4B5D75", jacketShade: "#1A2433", shirt: "#FFFFFF", accent: "#16A34A", pants: "#1E293B", shoe: "#3F2B20", glasses: false, beard: false, tie: false, cheek: "#E4A390", lip: "#B2645A" },
  { skin: "#BE825A", skinLight: "#D69B73", skinShadow: "#945C3B", hair: "#151517", hairHighlight: "#37373E", hairStyle: "side", jacket: "#1E3A8A", jacketLight: "#2D52BA", jacketShade: "#132356", shirt: "#F8FAFC", accent: "#93C5FD", pants: "#0F172A", shoe: "#18181B", glasses: true, beard: false, tie: true, cheek: "#AF6C51", lip: "#84443B" },
  { skin: "#E5B490", skinLight: "#F4CDB0", skinShadow: "#BE8964", hair: "#3A2B26", hairHighlight: "#624D45", hairStyle: "crop", jacket: "#475569", jacketLight: "#617288", jacketShade: "#2A3444", shirt: "#F8FAFC", accent: "#F59E0B", pants: "#1E293B", shoe: "#29201D", glasses: false, beard: true, tie: false, cheek: "#DA967B", lip: "#A25849" },
  { skin: "#D8A17B", skinLight: "#ECBC9A", skinShadow: "#B07955", hair: "#47505C", hairHighlight: "#748091", hairStyle: "bun", jacket: "#111827", jacketLight: "#2B3648", jacketShade: "#030712", shirt: "#F8FAFC", accent: "#10B981", pants: "#1E293B", shoe: "#18181B", glasses: true, beard: false, tie: false, cheek: "#CC896D", lip: "#9C554C" },
  { skin: "#E8B896", skinLight: "#F6D2B7", skinShadow: "#C28D69", hair: "#252529", hairHighlight: "#4D4D54", hairStyle: "short", jacket: "#1E3A5F", jacketLight: "#2E5485", jacketShade: "#10233D", shirt: "#EFF6FF", accent: "#10B981", pants: "#0F172A", shoe: "#1C1917", glasses: false, beard: true, tie: true, cheek: "#DE9A80", lip: "#A75E4B" },
];

export function getWorkerStyle(index: number): WorkerStyle {
  return WORKER_STYLES[Math.abs(index) % WORKER_STYLES.length];
}

/**
 * Layered, realistically shaded hair silhouettes with directional sheen highlights.
 */
export function WorkerHair({
  style,
  color,
  highlight,
  yOffset,
  facing = "profile",
}: {
  style: WorkerStyle["hairStyle"];
  color: string;
  highlight: string;
  yOffset: number;
  facing?: "profile" | "front";
}) {
  if (facing === "front") {
    if (style === "bun") {
      return (
        <g>
          <circle cx="-1" cy={yOffset - 8.2} r="4.5" fill={color} />
          <path d={`M-4 ${yOffset - 9.5} Q-1 ${yOffset - 12} 2 ${yOffset - 9.5}`} stroke={highlight} strokeWidth="0.9" fill="none" strokeLinecap="round" opacity="0.6" />
          <path d={`M-7.8 ${yOffset + 2} C-8.5 ${yOffset - 7}, 8.5 ${yOffset - 7.5}, 7.8 ${yOffset + 2} C5 ${yOffset - 2.2}, -4.5 ${yOffset - 2.4}, -7.8 ${yOffset + 2} Z`} fill={color} />
          <path d={`M-5 ${yOffset - 3.6} Q0 ${yOffset - 6.2} 5 ${yOffset - 3.4}`} stroke={highlight} strokeWidth="1" fill="none" strokeLinecap="round" opacity="0.55" />
        </g>
      );
    }
    if (style === "wave") {
      return (
        <g>
          <path d={`M-8.6 ${yOffset + 7.5} C-9.5 ${yOffset - 6}, -5 ${yOffset - 9}, 0.5 ${yOffset - 9} C6 ${yOffset - 9}, 9.5 ${yOffset - 5}, 8.6 ${yOffset + 7.5} L6 ${yOffset + 6.5} C6.2 ${yOffset - 1.5}, 4 ${yOffset - 3.6}, 0 ${yOffset - 3.5} C-4.2 ${yOffset - 3.4}, -5.8 ${yOffset - 1}, -6.2 ${yOffset + 6.8} Z`} fill={color} />
          <path d={`M-4.8 ${yOffset - 4.5} Q1 ${yOffset - 7.2} 5.4 ${yOffset - 3.8}`} stroke={highlight} strokeWidth="1.1" fill="none" strokeLinecap="round" opacity="0.55" />
        </g>
      );
    }
    return (
      <g>
        <path d={`M-8.0 ${yOffset + 1.8} C-8.8 ${yOffset - 7.4}, 1.5 ${yOffset - 9.5}, 6.8 ${yOffset - 6.2} C9.2 ${yOffset - 4.2}, 8.8 ${yOffset - 0.5}, 7.8 ${yOffset + 1.8} C6.4 ${yOffset - 2.8}, 1.8 ${yOffset - 4.4}, -2.8 ${yOffset - 3.4} C-5.8 ${yOffset - 2.8}, -6.8 ${yOffset - 0.6}, -8.0 ${yOffset + 1.8} Z`} fill={color} />
        <path d={`M-4.6 ${yOffset - 5} Q1.2 ${yOffset - 7.4} 5.6 ${yOffset - 4.2}`} stroke={highlight} strokeWidth="1" fill="none" strokeLinecap="round" opacity="0.5" />
      </g>
    );
  }

  // Profile / 3-4 seated view
  if (style === "bun") {
    return (
      <g>
        <circle cx={-6.4} cy={yOffset - 3.2} r={4.2} fill={color} />
        <path d={`M-8.5 ${yOffset - 5.2} Q-6.2 ${yOffset - 6.8} -4 ${yOffset - 5}`} stroke={highlight} strokeWidth="0.9" fill="none" strokeLinecap="round" opacity="0.6" />
        <path d={`M-7.6 ${yOffset + 3.2} C-8.6 ${yOffset - 6.8}, 6.4 ${yOffset - 8.2}, 7.4 ${yOffset - 0.4} C5 ${yOffset - 3.4}, -2 ${yOffset - 3.2}, -4.2 ${yOffset + 2.8} Z`} fill={color} />
        <path d={`M-4.2 ${yOffset - 4.6} Q1.2 ${yOffset - 6.6} 5.2 ${yOffset - 3.2}`} stroke={highlight} strokeWidth="1" fill="none" strokeLinecap="round" opacity="0.55" />
      </g>
    );
  }
  if (style === "wave") {
    return (
      <g>
        <path d={`M-8.4 ${yOffset + 8.6} C-9.6 ${yOffset - 6.4}, 6.6 ${yOffset - 8.6}, 7.6 ${yOffset - 0.2} C4.6 ${yOffset - 3.2}, -0.8 ${yOffset - 3.2}, -3.2 ${yOffset + 1.8} C-4.2 ${yOffset + 4.4}, -4.4 ${yOffset + 7.2}, -5.2 ${yOffset + 9.4} Z`} fill={color} />
        <path d={`M-4.5 ${yOffset - 4.8} Q1.4 ${yOffset - 6.6} 5.4 ${yOffset - 3.2}`} stroke={highlight} strokeWidth="1" fill="none" strokeLinecap="round" opacity="0.52" />
      </g>
    );
  }
  if (style === "side") {
    return (
      <g>
        <path d={`M-7.6 ${yOffset + 2.2} C-8.8 ${yOffset - 6.8}, 6.6 ${yOffset - 8.2}, 8.2 ${yOffset - 1.2} C4.2 ${yOffset - 3.6}, -1.5 ${yOffset - 3.0}, -4.5 ${yOffset + 2.8} Z`} fill={color} />
        <path d={`M-3.5 ${yOffset - 5.2} Q2 ${yOffset - 6.8} 6.2 ${yOffset - 3.4}`} stroke={highlight} strokeWidth="1" fill="none" strokeLinecap="round" opacity="0.55" />
      </g>
    );
  }
  return (
    <g>
      <path d={`M-7.4 ${yOffset + 2.6} C-8.4 ${yOffset - 6.6}, 6.6 ${yOffset - 7.4}, 7.4 ${yOffset - 0.2} C4.2 ${yOffset - 3.0}, -1.5 ${yOffset - 3.2}, -4.4 ${yOffset + 2.6} Z`} fill={color} />
      <path d={`M-4.0 ${yOffset - 4.8} Q1.2 ${yOffset - 6.2} 4.8 ${yOffset - 3.2}`} stroke={highlight} strokeWidth="0.95" fill="none" strokeLinecap="round" opacity="0.5" />
    </g>
  );
}
