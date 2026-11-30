// Разрезы узлов (2D-иллюстрации в SVG, 320×180). В 3D-режиме это «врезки» на стенах комнаты,
// в 2D-варианте — статичные иллюстрации шагов. Точки (hotspots) накладываются поверх по процентам.

// Подпись плиты — со стороны, свободной от стены (у ниши стена справа).
const slab = (labelLeft = false) => `<rect x="0" y="0" width="320" height="26" fill="url(#concrete)"/><text x="${labelLeft ? 20 : 300}" y="18" text-anchor="${labelLeft ? 'start' : 'end'}" class="lbl lbl--dark">бетонная плита</text>`;
const defs = `<defs>
  <pattern id="concrete" width="8" height="8" patternUnits="userSpaceOnUse"><rect width="8" height="8" fill="#9a9a96"/><circle cx="2" cy="3" r="1" fill="#85857f"/><circle cx="6" cy="6" r=".8" fill="#adada8"/></pattern>
  <pattern id="plaster" width="10" height="10" patternUnits="userSpaceOnUse"><rect width="10" height="10" fill="#e9e4dc"/><path d="M0 10 10 0" stroke="#ddd6cb" stroke-width="1"/></pattern>
  <linearGradient id="alu" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d9dde2"/><stop offset=".5" stop-color="#9aa3ad"/><stop offset="1" stop-color="#c7ccd2"/></linearGradient>
  <radialGradient id="glow" cx=".5" cy="0" r="1"><stop offset="0" stop-color="#ffe7a8" stop-opacity=".95"/><stop offset="1" stop-color="#ffe7a8" stop-opacity="0"/></radialGradient>
</defs>`;
const canvasLine = (x1, x2, y) => `<path d="M${x1} ${y} H${x2}" stroke="#7d8a97" stroke-width="7"/><path d="M${x1} ${y} H${x2}" stroke="#ffffff" stroke-width="4"/>`;

export const SECTIONS = {
  baguette: `${defs}${slab()}
    <rect x="0" y="0" width="44" height="180" fill="url(#plaster)"/>
    ${canvasLine(140, 320, 102)}
    <path d="M44 60 H150 V104 H128 V82 H58 V104 H44 Z" fill="#fbfbfb" stroke="#8c96a0" stroke-width="1.5"/>
    <path d="M128 98 l10 6" stroke="#55606b" stroke-width="2"/>
    <rect x="44" y="100" width="28" height="16" rx="6" fill="#ffffff" stroke="#8c96a0"/>
    <text x="160" y="56" class="lbl">ПВХ-багет</text>
    <text x="230" y="96" class="lbl">полотно MSD</text>
    <text x="78" y="134" class="lbl">маскировочная вставка</text>`,
  floating: `${defs}${slab()}
    <rect x="0" y="0" width="44" height="180" fill="url(#plaster)"/>
    <ellipse cx="44" cy="104" rx="70" ry="70" fill="url(#glow)"/>
    ${canvasLine(120, 320, 96)}
    <path d="M44 56 H124 V100 H108 V72 H60 V100 H44 Z" fill="url(#alu)" stroke="#6b7480" stroke-width="1.5"/>
    <rect x="108" y="92" width="16" height="12" rx="2" fill="#fff3c4" stroke="#e0b84a"/>
    <path d="M44 100 V180" stroke="#ffd56b" stroke-width="3" opacity=".8"/>
    <text x="134" y="52" class="lbl">алюминиевый профиль</text>
    <text x="134" y="124" class="lbl">LED-лента в канале</text>
    <text x="230" y="90" class="lbl">полотно MSD</text>`,
  niche: `${defs}${slab(true)}
    <rect x="276" y="0" width="44" height="180" fill="url(#plaster)"/>
    <rect x="282" y="70" width="32" height="110" fill="#cfe6f5" stroke="#9fb5c4"/>
    ${canvasLine(0, 186, 100)}
    <rect x="180" y="26" width="12" height="80" fill="#c99d6a" stroke="#8a6a44"/>
    <rect x="196" y="38" width="76" height="10" rx="2" fill="#3c4450"/>
    <path d="M204 48 q5 22 0 44 q-5 22 0 44 q5 22 0 44" stroke="#c8b6e2" stroke-width="7" fill="none"/>
    <path d="M222 48 q5 22 0 44 q-5 22 0 44 q5 22 0 44" stroke="#b7a3d6" stroke-width="7" fill="none"/>
    <path d="M246 48 q5 22 0 44 q-5 22 0 44 q5 22 0 44" stroke="#eeeeee" stroke-width="5" fill="none" opacity=".9"/>
    <path d="M262 48 q5 22 0 44 q-5 22 0 44 q5 22 0 44" stroke="#f6f6f6" stroke-width="5" fill="none" opacity=".9"/>
    <text x="20" y="90" class="lbl">полотно MSD</text>
    <text x="20" y="130" class="lbl">ниша 10–15 см</text>
    <text x="198" y="66" class="lbl lbl--small">карниз</text>`,
};

export const SECTION_VIEWBOX = '0 0 320 180';
