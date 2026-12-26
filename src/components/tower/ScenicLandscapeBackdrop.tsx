import type { LiveSkyState } from "../../lib/buildingPhysics";

const STOP_TRANSITION = { transition: "stop-color 1.2s ease, stop-opacity 1.2s ease" };
const FILL_TRANSITION = { transition: "fill 1.2s ease, opacity 1.2s ease" };
const STROKE_TRANSITION = { transition: "stroke-opacity 1.2s ease" };

/**
 * Scenic architectural backdrop rendered behind and around the Vértice tower.
 */
export function ScenicLandscapeBackdrop({ skyState }: { skyState: LiveSkyState }) {
  const { preset: t, themeId, celestialX, celestialY, isNight } = skyState;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
      style={{ backgroundColor: t.skyTop, transition: "background-color 1.2s ease" }}
    >
      <svg
        viewBox="0 0 1200 720"
        preserveAspectRatio="xMidYMax slice"
        className="block h-full w-full"
      >
        <defs>
          <linearGradient id="vt-sky-live" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={t.skyTop} style={STOP_TRANSITION} />
            <stop offset="52%" stopColor={t.skyMid} style={STOP_TRANSITION} />
            <stop offset="100%" stopColor={t.skyBottom} style={STOP_TRANSITION} />
          </linearGradient>
          <linearGradient id="vt-horizon-haze" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={t.skyBottom} stopOpacity="0" style={STOP_TRANSITION} />
            <stop
              offset="65%"
              stopColor={t.skyBottom}
              stopOpacity={isNight ? "0.28" : "0.42"}
              style={STOP_TRANSITION}
            />
            <stop
              offset="100%"
              stopColor={t.skyBottom}
              stopOpacity="0.06"
              style={STOP_TRANSITION}
            />
          </linearGradient>
          <linearGradient id="vt-plaza-fade" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={t.groundTop} stopOpacity="0.88" style={STOP_TRANSITION} />
            <stop offset="38%" stopColor={t.groundTop} stopOpacity="0.96" style={STOP_TRANSITION} />
            <stop offset="100%" stopColor={t.groundBottom} stopOpacity="1" style={STOP_TRANSITION} />
          </linearGradient>
          <radialGradient id="vt-celestial-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={t.sunColor} stopOpacity="0.92" style={STOP_TRANSITION} />
            <stop offset="38%" stopColor={t.sunGlow} stopOpacity="0.48" style={STOP_TRANSITION} />
            <stop offset="100%" stopColor={t.sunGlow} stopOpacity="0" style={STOP_TRANSITION} />
          </radialGradient>
        </defs>

        {/* Continuous sober atmospheric sky gradient */}
        <rect width="1200" height="720" fill="url(#vt-sky-live)" />

        {/* Subtle restrained starfield fading smoothly across twilight and night */}
        <g fill="#F1F5F9" opacity={t.starsOpacity} style={FILL_TRANSITION}>
          {[
            [84, 52, 1.1], [160, 118, 0.9], [240, 42, 1.3], [320, 96, 0.9],
            [440, 38, 1.0], [520, 88, 0.8], [680, 45, 1.2], [760, 108, 0.9],
            [860, 58, 1.1], [960, 34, 1.3], [1045, 92, 0.9], [1130, 50, 1.1],
            [120, 175, 0.8], [1085, 152, 1.0], [910, 134, 0.8], [290, 156, 0.8],
            [55, 205, 0.8], [1162, 118, 1.0],
          ].map(([cx, cy, r], i) => (
            <circle
              key={i}
              cx={cx}
              cy={cy}
              r={r}
              className={t.starsOpacity > 0.05 && i % 3 === 0 ? "vt-star-twinkle" : ""}
            />
          ))}
        </g>

        {/* Sun / Moon orb traveling smoothly along local-time celestial arc */}
        <g
          style={{ transition: "transform 1.2s ease, opacity 1.2s ease" }}
          transform={`translate(${celestialX}, ${celestialY})`}
        >
          <circle cx="0" cy="0" r="142" fill="url(#vt-celestial-glow)" />
          <circle
            cx="0"
            cy="0"
            r={isNight ? 16 : 22}
            fill={t.sunColor}
            fillOpacity="0.92"
            style={{ transition: "r 1.2s ease, fill 1.2s ease" }}
          />
          <circle
            cx="6"
            cy="-4"
            r="14"
            fill={t.skyTop}
            fillOpacity={isNight ? 0.94 : 0}
            style={{ transition: "fill 1.2s ease, fill-opacity 1.2s ease" }}
          />
        </g>

        {/* Thin stratified architectural cirrus clouds */}
        <g
          opacity={t.cloudOpacity * 0.65}
          className="vt-cloud-drift-a"
          fill={t.cloudTint}
          style={FILL_TRANSITION}
        >
          <path d="M50 144 C95 138 140 136 188 139 C220 141 255 136 286 142 C264 147 210 148 160 147 C110 146 72 148 50 144 Z" />
          <path d="M740 104 C788 97 838 98 886 101 C922 103 956 99 988 104 C952 109 896 108 844 108 C796 108 762 107 740 104 Z" />
          <path d="M1010 162 C1048 158 1092 157 1138 160 C1158 161 1178 160 1192 163 C1158 167 1098 166 1052 166 C1032 165 1020 164 1010 162 Z" />
        </g>
        <g
          opacity={t.cloudOpacity * 0.42}
          className="vt-cloud-drift-b"
          fill={t.cloudTint}
          style={FILL_TRANSITION}
        >
          <path d="M295 212 C348 205 408 206 468 209 C502 211 536 207 568 212 C522 217 458 216 402 216 C356 216 320 215 295 212 Z" />
          <path d="M880 228 C932 222 988 223 1042 225 C1078 227 1114 223 1146 228 C1104 233 1042 232 986 232 C940 232 904 231 880 228 Z" />
        </g>

        {/* Subtle elongated ridge horizons (far & mid) */}
        <path
          d="M0 538 L110 518 L225 530 L355 504 L495 524 L645 498 L795 522 L940 500 L1075 516 L1200 508 L1200 720 L0 720 Z"
          fill={t.hillFar}
          opacity="0.46"
          style={FILL_TRANSITION}
        />
        <path
          d="M0 572 C130 554 250 562 390 548 C535 534 665 556 815 546 C960 536 1085 552 1200 544 L1200 720 L0 720 Z"
          fill={t.hillNear}
          opacity="0.44"
          style={FILL_TRANSITION}
        />

        {/* Atmospheric mist wash separating background ridge from skyline */}
        <rect x="0" y="380" width="1200" height="240" fill="url(#vt-horizon-haze)" />

        {/* Far architectural skyline silhouettes with setbacks & spires */}
        <g fill={t.cityFar} opacity="0.54" style={FILL_TRANSITION}>
          <path d="M12 680 V492 H34 V478 H54 V680 Z" />
          <path d="M64 680 V448 H72 V420 H74 V448 H94 V462 H106 V680 Z" />
          <path d="M116 680 V518 H158 V502 H178 V680 Z" />
          <path d="M982 680 V474 H1004 V458 H1032 V680 Z" />
          <path d="M1044 680 V426 H1060 V394 H1062 V426 H1084 V444 H1100 V680 Z" />
          <path d="M1112 680 V496 H1136 V482 H1164 V680 Z" />
          <path d="M1170 680 V528 H1200 V680 Z" />
        </g>

        {/* Near architectural stepped skyline */}
        <g fill={t.cityNear} opacity="0.78" style={FILL_TRANSITION}>
          <path d="M0 680 V548 H42 V536 H50 V680 Z" />
          <path d="M56 680 V510 H68 V498 H92 V510 H100 V680 Z" />
          <path d="M108 680 V560 H148 V680 Z" />
          <path d="M1026 680 V532 H1042 V518 H1068 V532 H1078 V680 Z" />
          <path d="M1086 680 V500 H1102 V486 H1126 V500 H1138 V680 Z" />
          <path d="M1146 680 V544 H1184 V534 H1200 V680 Z" />
        </g>

        {/* Fine architectural window slits & horizontal floor ribbons */}
        <g fill={t.cityWindow} style={FILL_TRANSITION}>
          {[
            [63, 518, 2.2, 16], [71, 518, 2.2, 16], [79, 518, 2.2, 16], [87, 518, 2.2, 16],
            [63, 542, 26, 1.5], [63, 554, 26, 1.5], [63, 566, 26, 1.5],
            [115, 570, 24, 1.4], [115, 580, 18, 1.4], [115, 590, 24, 1.4],
            [10, 558, 24, 1.4], [10, 570, 24, 1.4], [10, 582, 16, 1.4],
            [1036, 536, 32, 1.4], [1036, 548, 22, 1.4], [1036, 560, 32, 1.4],
            [1096, 510, 2.2, 18], [1104, 510, 2.2, 18], [1112, 510, 2.2, 18], [1120, 510, 2.2, 18],
            [1096, 536, 28, 1.5], [1096, 548, 28, 1.5], [1096, 560, 20, 1.5], [1096, 572, 28, 1.5],
            [1156, 554, 24, 1.4], [1156, 566, 18, 1.4], [1156, 578, 24, 1.4],
          ].map(([x, y, w, h], i) => (
            <rect key={i} x={x} y={y} width={w} height={h} rx="0.4" />
          ))}
        </g>

        {/* Architectural flanking cypress/layered canopies & slim bollard lamps */}
        <g>
          {/* Left slim architectural lamppost */}
          <rect x="64" y="618" width="1.6" height="50" fill="#475569" opacity="0.85" />
          <rect x="59" y="616" width="11" height="2.2" rx="0.6" fill="#64748B" />
          <circle
            cx="64.8"
            cy="621"
            r="20"
            fill="#FDE68A"
            opacity={t.lampOpacity * 0.24}
            style={FILL_TRANSITION}
          />
          {/* Left architectural trees (tapered trunks + layered organic silhouettes) */}
          <path d="M29 668 L31 638 H33 L35 668 Z" fill="#334155" />
          <path d="M32 598 C40 606 43 624 41 642 H23 C21 624 24 606 32 598 Z" fill={t.treeDark} opacity="0.9" style={FILL_TRANSITION} />
          <path d="M32 602 C37 610 39 624 38 640 H30 C30 624 31 612 32 602 Z" fill={t.treeLight} opacity="0.42" style={FILL_TRANSITION} />
          <path d="M48 668 L49.5 646 H51.5 L53 668 Z" fill="#334155" />
          <path d="M50.5 616 C56.5 622 59 635 57.5 649 H43.5 C42 635 44.5 622 50.5 616 Z" fill={t.treeDark} opacity="0.84" style={FILL_TRANSITION} />
          <path d="M78 668 L79.2 648 H80.8 L82 668 Z" fill="#334155" />
          <path d="M80 624 C86 629 88 640 86.5 651 H73.5 C72 640 74 629 80 624 Z" fill={t.treeLight} opacity="0.62" style={FILL_TRANSITION} />

          {/* Right slim architectural lamppost */}
          <rect x="1134" y="618" width="1.6" height="50" fill="#475569" opacity="0.85" />
          <rect x="1129" y="616" width="11" height="2.2" rx="0.6" fill="#64748B" />
          <circle
            cx="1134.8"
            cy="621"
            r="20"
            fill="#FDE68A"
            opacity={t.lampOpacity * 0.24}
            style={FILL_TRANSITION}
          />
          {/* Right architectural trees */}
          <path d="M1117 668 L1118.2 648 H1119.8 L1121 668 Z" fill="#334155" />
          <path d="M1119 624 C1125 629 1127 640 1125.5 651 H1112.5 C1111 640 1113 629 1119 624 Z" fill={t.treeLight} opacity="0.62" style={FILL_TRANSITION} />
          <path d="M1146 668 L1147.5 646 H1149.5 L1151 668 Z" fill="#334155" />
          <path d="M1148.5 616 C1154.5 622 1157 635 1155.5 649 H1141.5 C1140 635 1142.5 622 1148.5 616 Z" fill={t.treeDark} opacity="0.84" style={FILL_TRANSITION} />
          <path d="M1165 668 L1167 638 H1169 L1171 668 Z" fill="#334155" />
          <path d="M1168 598 C1176 606 1179 624 1177 642 H1159 C1157 624 1160 606 1168 598 Z" fill={t.treeDark} opacity="0.9" style={FILL_TRANSITION} />
          <path d="M1168 602 C1173 610 1175 624 1174 640 H1166 C1166 624 1167 612 1168 602 Z" fill={t.treeLight} opacity="0.42" style={FILL_TRANSITION} />
        </g>

        {/* Smoothly blended architectural ground plaza */}
        <rect x="0" y="660" width="1200" height="60" fill="url(#vt-plaza-fade)" />
        <line
          x1="0"
          y1="668"
          x2="1200"
          y2="668"
          stroke="#FFFFFF"
          strokeOpacity={isNight ? "0.1" : "0.16"}
          strokeWidth="1"
          style={STROKE_TRANSITION}
        />
        <desc>{themeId}</desc>
      </svg>
    </div>
  );
}
