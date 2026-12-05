import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const figPath = path.join(repo, 'design/cheerbud.fig');
const tokensJson = JSON.parse(fs.readFileSync(path.join(repo, 'design/tokens.json'), 'utf8'));

function parsePx(val) {
  if (typeof val !== 'string') return null;
  const m = val.trim().match(/^(-?[\d.]+)px$/);
  if (m) return parseFloat(m[1]);
  const rem = val.trim().match(/^(-?[\d.]+)rem$/);
  if (rem) return parseFloat(rem[1]) * 16;
  return null;
}

const floatSpecs = [];
for (const [name, tok] of Object.entries(tokensJson.tokens || {})) {
  if (!name.startsWith('--radius')) continue;
  const px = parsePx(tok.$value);
  if (px !== null && px >= 0) {
    floatSpecs.push({ name: name.replace(/^--/, ''), value: px });
  }
}

const extraFloats = [
  ['space/1', 4],
  ['space/2', 8],
  ['space/3', 12],
  ['space/4', 16],
  ['space/5', 20],
  ['space/6', 24],
  ['space/8', 32],
  ['radius/full', 999],
  ['text/xs', 11],
  ['text/sm', 13],
  ['text/base', 14],
  ['text/lg', 16],
  ['text/xl', 20],
  ['text/2xl', 28],
];
for (const [n, v] of extraFloats) {
  if (!floatSpecs.some((f) => f.name === n)) floatSpecs.push({ name: n, value: v });
}

const pluginScript = String.raw`
const FLOAT_SPECS = __FLOAT_SPECS__;

await figma.loadFontAsync({ family: "Inter", style: "Regular" });
await figma.loadFontAsync({ family: "Inter", style: "Medium" });
await figma.loadFontAsync({ family: "Inter", style: "Semi Bold" });
await figma.loadFontAsync({ family: "Inter", style: "Bold" }).catch(() => {});

const cols = await figma.variables.getLocalVariableCollectionsAsync();
const col = cols.find(c => c.name === "CheerBud Tokens") || cols[0];
const lightModeId = col.modes[0].modeId;

let allVars = await figma.variables.getLocalVariablesAsync();
const varByName = new Map(allVars.map(v => [v.name, v]));

// Add contrast-safe semantic helpers if missing
const extraColors = [
  ["on-primary", { r: 1, g: 1, b: 1, a: 1 }],
  ["danger-text", { r: 163/255, g: 48/255, b: 48/255, a: 1 }],
  ["success-text", { r: 36/255, g: 92/255, b: 52/255, a: 1 }],
  ["border-solid", { r: 220/255, g: 213/255, b: 201/255, a: 1 }],
];
for (const [name, val] of extraColors) {
  if (!varByName.has(name)) {
    const v = figma.variables.createVariable(name, col, "COLOR");
    v.setValueForMode(lightModeId, val);
    varByName.set(name, v);
  }
}

for (const spec of FLOAT_SPECS) {
  if (!varByName.has(spec.name)) {
    const v = figma.variables.createVariable(spec.name, col, "FLOAT");
    v.setValueForMode(lightModeId, spec.value);
    varByName.set(spec.name, v);
  }
}

const V = (names) => {
  for (const n of (Array.isArray(names) ? names : [names])) {
    if (varByName.has(n)) return varByName.get(n);
  }
  return null;
};

function parseHex(h) {
  const s = (h || "#FFFFFF").replace("#", "");
  const full = s.length === 3 ? s.split("").map(x => x + x).join("") : s.slice(0, 6);
  return {
    r: parseInt(full.slice(0, 2), 16) / 255,
    g: parseInt(full.slice(2, 4), 16) / 255,
    b: parseInt(full.slice(4, 6), 16) / 255,
  };
}

const bindPaint = (node, prop, varNames, fallbackHex = "#FFFFFF", opacity = 1) => {
  const v = V(varNames);
  let paint = { type: "SOLID", color: parseHex(fallbackHex), opacity };
  if (v) paint = figma.variables.setBoundVariableForPaint(paint, "color", v);
  node[prop] = [paint];
};

const bindFloat = (node, field, varNames, fallbackVal) => {
  if (fallbackVal !== undefined) node[field] = fallbackVal;
  const v = V(varNames);
  if (v) {
    try { node.setBoundVariable(field, v); } catch {}
  }
};

function getOrReplacePage(name) {
  let p = figma.root.children.find(c => c.name === name);
  if (p) {
    for (const ch of [...p.children]) {
      try { ch.remove(); } catch {}
    }
  } else {
    p = figma.createPage();
    p.name = name;
  }
  return p;
}

for (const pn of ["Flows", "Screens", "States", "Components"]) {
  getOrReplacePage(pn);
}

function makeText(str, sizeVar, fallbackSize, colorVars, fallbackHex, weight = "Regular", maxW = null) {
  const t = figma.createText();
  t.fontName = { family: "Inter", style: weight };
  t.characters = String(str);
  bindFloat(t, "fontSize", sizeVar, fallbackSize);
  bindPaint(t, "fills", colorVars, fallbackHex);
  if (maxW) {
    t.textAutoResize = "HEIGHT";
    t.resize(maxW, Math.max(18, fallbackSize * 1.4));
  }
  return t;
}

function makeAutoFrame(name, dir = "VERTICAL", gapVar = ["space/2"], gapFallback = 8, padVar = ["space/3"], padFallback = 12) {
  const f = figma.createFrame();
  f.name = name;
  f.layoutMode = dir;
  f.primaryAxisSizingMode = "AUTO";
  f.counterAxisSizingMode = "AUTO";
  bindFloat(f, "itemSpacing", gapVar, gapFallback);
  bindFloat(f, "paddingTop", padVar, padFallback);
  bindFloat(f, "paddingBottom", padVar, padFallback);
  bindFloat(f, "paddingLeft", padVar, padFallback);
  bindFloat(f, "paddingRight", padVar, padFallback);
  f.fills = [];
  return f;
}

// ---------- 1. COMPONENTS PAGE (18 Component Sets, 56 Variants) ----------
const compPage = getOrReplacePage("Components");
figma.currentPage = compPage;

const COMP_DEFS = [
  { name: "Button", source: "public/styles.css:297-345,889-915,1188-1203", desc: "Primary, Secondary, Danger, Link, and Loading button states",
    variants: [
      { label: "Variant=Primary, State=Default", w: 148, h: 38, bg: ["primary"], bgHex: "#2D5A47", fg: ["on-primary"], fgHex: "#FFFFFF", r: ["radius-sm"], rVal: 10, text: "Get Started" },
      { label: "Variant=Primary, State=Hover", w: 148, h: 38, bg: ["primary-hover"], bgHex: "#3A7259", fg: ["on-primary"], fgHex: "#FFFFFF", r: ["radius-sm"], rVal: 10, text: "Get Started" },
      { label: "Variant=Primary, State=Disabled", w: 148, h: 38, bg: ["primary"], bgHex: "#2D5A47", fg: ["on-primary"], fgHex: "#FFFFFF", r: ["radius-sm"], rVal: 10, text: "Get Started", op: 0.45 },
      { label: "Variant=Primary, State=Loading", w: 148, h: 38, bg: ["primary"], bgHex: "#2D5A47", fg: ["on-primary"], fgHex: "#FFFFFF", r: ["radius-sm"], rVal: 10, text: "Setting up..." },
      { label: "Variant=Secondary, State=Default", w: 148, h: 38, bg: ["bg-elev"], bgHex: "#FFFFFF", fg: ["text"], fgHex: "#1F1A14", stroke: ["border-solid"], strokeHex: "#DCD5C9", sw: 1, r: ["radius-sm"], rVal: 10, text: "Refresh" },
      { label: "Variant=Danger, State=Default", w: 148, h: 38, bg: ["danger-tint"], bgHex: "#F9EBEB", fg: ["danger-text"], fgHex: "#A33030", stroke: ["danger"], strokeHex: "#BF4949", sw: 1, r: ["radius-sm"], rVal: 10, text: "Delete" },
      { label: "Variant=Link, State=Default", w: 148, h: 32, bg: ["bg"], bgHex: "#F5F1EA", fg: ["primary"], fgHex: "#2D5A47", r: ["radius-sm"], rVal: 10, text: "Switch User" },
    ]
  },
  { name: "PIN Pad Key", source: "public/index.html:30-43,public/styles.css:836-880", desc: "12-key PIN pad digit, clear, and backspace buttons",
    variants: [
      { label: "Variant=Digit, State=Default", w: 68, h: 54, bg: ["bg-elev"], bgHex: "#FFFFFF", fg: ["text"], fgHex: "#1F1A14", stroke: ["border-solid"], strokeHex: "#DCD5C9", sw: 1, r: ["radius-sm"], rVal: 10, text: "5", sz: ["text/lg"], szVal: 16 },
      { label: "Variant=Digit, State=Hover", w: 68, h: 54, bg: ["primary-tint"], bgHex: "#EEF2EE", fg: ["primary"], fgHex: "#2D5A47", stroke: ["primary"], strokeHex: "#2D5A47", sw: 1, r: ["radius-sm"], rVal: 10, text: "5", sz: ["text/lg"], szVal: 16 },
      { label: "Variant=Digit, State=Pressed", w: 68, h: 54, bg: ["primary"], bgHex: "#2D5A47", fg: ["on-primary"], fgHex: "#FFFFFF", r: ["radius-sm"], rVal: 10, text: "5", sz: ["text/lg"], szVal: 16 },
      { label: "Variant=Clear, State=Default", w: 68, h: 54, bg: ["bg"], bgHex: "#F5F1EA", fg: ["muted"], fgHex: "#6E6254", stroke: ["border-solid"], strokeHex: "#DCD5C9", sw: 1, r: ["radius-sm"], rVal: 10, text: "C", sz: ["text/base"], szVal: 14 },
      { label: "Variant=Backspace, State=Default", w: 68, h: 54, bg: ["bg"], bgHex: "#F5F1EA", fg: ["muted"], fgHex: "#6E6254", stroke: ["border-solid"], strokeHex: "#DCD5C9", sw: 1, r: ["radius-sm"], rVal: 10, text: "⌫", sz: ["text/base"], szVal: 14 },
    ]
  },
  { name: "PIN Dot", source: "public/index.html:22-29,public/styles.css:792-827", desc: "PIN entry indicator dot (Empty, Filled, Error)",
    variants: [
      { label: "State=Empty", w: 20, h: 20, bg: ["bg-elev"], bgHex: "#FFFFFF", fg: ["muted"], fgHex: "#6E6254", stroke: ["border-solid"], strokeHex: "#DCD5C9", sw: 2, r: ["radius/full"], rVal: 999, text: "○", sz: ["text/xs"], szVal: 11 },
      { label: "State=Filled", w: 20, h: 20, bg: ["primary"], bgHex: "#2D5A47", fg: ["on-primary"], fgHex: "#FFFFFF", r: ["radius/full"], rVal: 999, text: "●", sz: ["text/xs"], szVal: 11 },
      { label: "State=Error", w: 20, h: 20, bg: ["danger"], bgHex: "#BF4949", fg: ["on-primary"], fgHex: "#FFFFFF", r: ["radius/full"], rVal: 999, text: "!", sz: ["text/xs"], szVal: 11 },
    ]
  },
  { name: "Text Input", source: "public/index.html:57,81,216,247,public/styles.css:244-295", desc: "Text, password, URL, date, and textarea form controls",
    variants: [
      { label: "Variant=Text, State=Default", w: 240, h: 40, bg: ["bg"], bgHex: "#F5F1EA", fg: ["muted"], fgHex: "#6E6254", stroke: ["border-solid"], strokeHex: "#DCD5C9", sw: 1, r: ["radius-sm"], rVal: 10, text: "Enter your name" },
      { label: "Variant=Text, State=Focus", w: 240, h: 40, bg: ["bg-elev"], bgHex: "#FFFFFF", fg: ["text"], fgHex: "#1F1A14", stroke: ["primary"], strokeHex: "#2D5A47", sw: 2, r: ["radius-sm"], rVal: 10, text: "Maya Patel" },
      { label: "Variant=Password, State=Filled", w: 240, h: 40, bg: ["bg"], bgHex: "#F5F1EA", fg: ["text"], fgHex: "#1F1A14", stroke: ["border-solid"], strokeHex: "#DCD5C9", sw: 1, r: ["radius-sm"], rVal: 10, text: "••••••" },
      { label: "Variant=Textarea, State=Default", w: 240, h: 72, bg: ["bg"], bgHex: "#F5F1EA", fg: ["muted"], fgHex: "#6E6254", stroke: ["border-solid"], strokeHex: "#DCD5C9", sw: 1, r: ["radius-sm"], rVal: 10, text: "Add report context..." },
    ]
  },
  { name: "Select Dropdown", source: "public/index.html:106,191,public/src/header.js:546", desc: "Profile switcher, measure picker, and AI provider select",
    variants: [
      { label: "Variant=Profile Switcher, State=Default", w: 180, h: 32, bg: ["bg-elev"], bgHex: "#FFFFFF", fg: ["text"], fgHex: "#1F1A14", stroke: ["border-solid"], strokeHex: "#DCD5C9", sw: 1, r: ["radius-sm"], rVal: 10, text: "Profile: Maya (Self)  ▾", sz: ["text/xs"], szVal: 11 },
      { label: "Variant=Measure Picker, State=Default", w: 210, h: 36, bg: ["bg"], bgHex: "#F5F1EA", fg: ["text"], fgHex: "#1F1A14", stroke: ["border-solid"], strokeHex: "#DCD5C9", sw: 1, r: ["radius-sm"], rVal: 10, text: "HbA1c (Glycated Hgb)  ▾" },
      { label: "Variant=Form Select, State=Default", w: 240, h: 40, bg: ["bg"], bgHex: "#F5F1EA", fg: ["text"], fgHex: "#1F1A14", stroke: ["border-solid"], strokeHex: "#DCD5C9", sw: 1, r: ["radius-sm"], rVal: 10, text: "Google Gemini (2.0 Flash)  ▾" },
    ]
  },
  { name: "Toggle Switch", source: "public/src/header.js:538-541,648-651,public/styles.css:1300-1339", desc: "Boolean switch for AI Insights and iCloud Backup",
    variants: [
      { label: "State=Off", w: 110, h: 30, bg: ["border-solid"], bgHex: "#DCD5C9", fg: ["text"], fgHex: "#1F1A14", r: ["radius/full"], rVal: 999, text: "○  Disabled", sz: ["text/xs"], szVal: 11 },
      { label: "State=On", w: 110, h: 30, bg: ["primary"], bgHex: "#2D5A47", fg: ["on-primary"], fgHex: "#FFFFFF", r: ["radius/full"], rVal: 999, text: "Enabled  ●", sz: ["text/xs"], szVal: 11 },
      { label: "State=Disabled", w: 110, h: 30, bg: ["bg"], bgHex: "#F5F1EA", fg: ["muted"], fgHex: "#6E6254", stroke: ["border-solid"], strokeHex: "#DCD5C9", sw: 1, r: ["radius/full"], rVal: 999, text: "Unavailable", sz: ["text/xs"], szVal: 11, op: 0.55 },
    ]
  },
  { name: "Status Badge", source: "public/src/reportsView.js:29-39,101,public/styles.css:443-468,1172", desc: "Lab reading status pill and user role badge",
    variants: [
      { label: "Variant=In Range", w: 92, h: 26, bg: ["success-tint"], bgHex: "#EAF3EC", fg: ["success-text"], fgHex: "#245C34", r: ["radius/full"], rVal: 999, text: "In range", sz: ["text/xs"], szVal: 11 },
      { label: "Variant=High", w: 92, h: 26, bg: ["danger-tint"], bgHex: "#F9EBEB", fg: ["danger-text"], fgHex: "#A33030", r: ["radius/full"], rVal: 999, text: "High", sz: ["text/xs"], szVal: 11 },
      { label: "Variant=Low", w: 92, h: 26, bg: ["danger-tint"], bgHex: "#F9EBEB", fg: ["danger-text"], fgHex: "#A33030", r: ["radius/full"], rVal: 999, text: "Low", sz: ["text/xs"], szVal: 11 },
      { label: "Variant=Recorded", w: 92, h: 26, bg: ["bg"], bgHex: "#F5F1EA", fg: ["text-secondary"], fgHex: "#4A4035", stroke: ["border-solid"], strokeHex: "#DCD5C9", sw: 1, r: ["radius/full"], rVal: 999, text: "Recorded", sz: ["text/xs"], szVal: 11 },
      { label: "Variant=Role", w: 92, h: 26, bg: ["primary-tint"], bgHex: "#EEF2EE", fg: ["primary"], fgHex: "#2D5A47", r: ["radius/full"], rVal: 999, text: "Owner", sz: ["text/xs"], szVal: 11 },
    ]
  },
  { name: "Metric Card", source: "public/app.js:154-173,public/styles.css:140-180", desc: "Dashboard KPI card for steps, resting HR, sleep, and lab reports",
    variants: [
      { label: "State=Populated", w: 180, h: 86, bg: ["bg-elev"], bgHex: "#FFFFFF", fg: ["text"], fgHex: "#1F1A14", stroke: ["border-solid"], strokeHex: "#DCD5C9", sw: 1, r: ["radius"], rVal: 16, text: "DAILY STEPS\n8,420", sz: ["text/base"], szVal: 14 },
      { label: "State=Empty", w: 180, h: 86, bg: ["bg-elev"], bgHex: "#FFFFFF", fg: ["muted"], fgHex: "#6E6254", stroke: ["border-solid"], strokeHex: "#DCD5C9", sw: 1, r: ["radius"], rVal: 16, text: "DAILY STEPS\n—", sz: ["text/base"], szVal: 14 },
    ]
  },
  { name: "Change Item Row", source: "public/src/trends.js:88-95,public/styles.css:1420-1470", desc: "Interactive measure change row in What changed panel",
    variants: [
      { label: "State=Default", w: 340, h: 52, bg: ["bg"], bgHex: "#F5F1EA", fg: ["text"], fgHex: "#1F1A14", stroke: ["border-solid"], strokeHex: "#DCD5C9", sw: 1, r: ["radius-sm"], rVal: 10, text: "HbA1c · 5.4% · Down 0.3% since 2026-08-12", sz: ["text/sm"], szVal: 13 },
      { label: "State=Out of Range", w: 340, h: 52, bg: ["danger-tint"], bgHex: "#F9EBEB", fg: ["danger-text"], fgHex: "#A33030", stroke: ["danger"], strokeHex: "#BF4949", sw: 1, r: ["radius-sm"], rVal: 10, text: "LDL Cholesterol · 142 mg/dL · Above range (<100)", sz: ["text/sm"], szVal: 13 },
    ]
  },
  { name: "Trend Chart", source: "public/src/charts.js:131-180,public/src/trends.js:114", desc: "SVG time-series chart with printed reference band and event markers",
    variants: [
      { label: "State=With Range & Events", w: 360, h: 120, bg: ["bg-elev"], bgHex: "#FFFFFF", fg: ["primary"], fgHex: "#2D5A47", stroke: ["border-solid"], strokeHex: "#DCD5C9", sw: 1, r: ["radius-sm"], rVal: 10, text: "HbA1c (%) · 5.7 → 5.4 [Band: 4.0–5.6] · Med: Metformin", sz: ["text/xs"], szVal: 11 },
      { label: "State=Empty", w: 360, h: 120, bg: ["bg"], bgHex: "#F5F1EA", fg: ["muted"], fgHex: "#6E6254", stroke: ["border-solid"], strokeHex: "#DCD5C9", sw: 1, r: ["radius-sm"], rVal: 10, text: "No readings for this measure yet.", sz: ["text/sm"], szVal: 13 },
    ]
  },
  { name: "Activity Bar Chart", source: "public/app.js:186-210,public/styles.css:350-405", desc: "7-day activity horizontal/vertical bar chart",
    variants: [
      { label: "State=Populated", w: 360, h: 88, bg: ["bg-elev"], bgHex: "#FFFFFF", fg: ["primary"], fgHex: "#2D5A47", stroke: ["border-solid"], strokeHex: "#DCD5C9", sw: 1, r: ["radius-sm"], rVal: 10, text: "Mon 7.2k · Tue 8.4k · Wed 9.1k · Thu 6.8k · Fri 8.9k", sz: ["text/xs"], szVal: 11 },
      { label: "State=Empty", w: 360, h: 88, bg: ["bg"], bgHex: "#F5F1EA", fg: ["muted"], fgHex: "#6E6254", stroke: ["border-solid"], strokeHex: "#DCD5C9", sw: 1, r: ["radius-sm"], rVal: 10, text: "No 7-day activity data synced yet.", sz: ["text/sm"], szVal: 13 },
    ]
  },
  { name: "Provenance Table", source: "public/src/reportsView.js:72-111,public/src/trends.js:120-138", desc: "Table showing test values, printed ranges, status, and page provenance",
    variants: [
      { label: "Variant=Lab Readings", w: 360, h: 84, bg: ["bg-elev"], bgHex: "#FFFFFF", fg: ["text"], fgHex: "#1F1A14", stroke: ["border-solid"], strokeHex: "#DCD5C9", sw: 1, r: ["radius-sm"], rVal: 10, text: "Test | Result | Range | Status | Page\nHbA1c | 5.4 % | 4.0–5.6 | In range | p.1", sz: ["text/xs"], szVal: 11 },
      { label: "Variant=Trend Provenance", w: 360, h: 84, bg: ["bg-elev"], bgHex: "#FFFFFF", fg: ["text"], fgHex: "#1F1A14", stroke: ["border-solid"], strokeHex: "#DCD5C9", sw: 1, r: ["radius-sm"], rVal: 10, text: "Date | Value | Source | Confidence\n2026-11-10 | 5.4 % | Synthetic demo | 95%", sz: ["text/xs"], szVal: 11 },
    ]
  },
  { name: "Report List Item", source: "public/src/reportsView.js:122-192,public/styles.css:415-442", desc: "Uploaded lab report row with expandable extracted readings",
    variants: [
      { label: "State=Collapsed", w: 360, h: 64, bg: ["bg-elev"], bgHex: "#FFFFFF", fg: ["text"], fgHex: "#1F1A14", stroke: ["border-solid"], strokeHex: "#DCD5C9", sw: 1, r: ["radius-sm"], rVal: 10, text: "demo_cbc_lipid_panel.pdf · 12 lab readings · View | Delete", sz: ["text/sm"], szVal: 13 },
      { label: "State=Expanded", w: 360, h: 96, bg: ["bg-elev"], bgHex: "#FFFFFF", fg: ["text"], fgHex: "#1F1A14", stroke: ["primary"], strokeHex: "#2D5A47", sw: 1, r: ["radius-sm"], rVal: 10, text: "demo_cbc_lipid_panel.pdf · 12 readings\n▾ Hemoglobin 14.2 g/dL (In range) · LDL 142 mg/dL (High)", sz: ["text/xs"], szVal: 11 },
      { label: "State=Empty", w: 360, h: 48, bg: ["bg"], bgHex: "#F5F1EA", fg: ["muted"], fgHex: "#6E6254", stroke: ["border-solid"], strokeHex: "#DCD5C9", sw: 1, r: ["radius-sm"], rVal: 10, text: "No reports uploaded yet.", sz: ["text/sm"], szVal: 13 },
    ]
  },
  { name: "Timeline Event Row", source: "public/src/trends.js:149-165", desc: "Hand-entered medication, supplement, or life event row",
    variants: [
      { label: "Category=Medication", w: 340, h: 40, bg: ["bg-elev"], bgHex: "#FFFFFF", fg: ["text"], fgHex: "#1F1A14", stroke: ["border-solid"], strokeHex: "#DCD5C9", sw: 1, r: ["radius-sm"], rVal: 10, text: "Med: Metformin (500mg daily) · 2026-09-01 (ongoing)", sz: ["text/xs"], szVal: 11 },
      { label: "Category=Supplement", w: 340, h: 40, bg: ["bg-elev"], bgHex: "#FFFFFF", fg: ["text"], fgHex: "#1F1A14", stroke: ["border-solid"], strokeHex: "#DCD5C9", sw: 1, r: ["radius-sm"], rVal: 10, text: "Supp: Vitamin D3 (2000 IU) · 2026-10-01 to 2026-11-15", sz: ["text/xs"], szVal: 11 },
      { label: "Category=Life Event", w: 340, h: 40, bg: ["bg-elev"], bgHex: "#FFFFFF", fg: ["text"], fgHex: "#1F1A14", stroke: ["border-solid"], strokeHex: "#DCD5C9", sw: 1, r: ["radius-sm"], rVal: 10, text: "Event: Marathon Training · 2026-08-01 to 2026-10-20", sz: ["text/xs"], szVal: 11 },
    ]
  },
  { name: "Header Bar", source: "public/index.html:101-131,public/styles.css:971-1118", desc: "Dashboard top bar with user avatar, profile switcher, and menu",
    variants: [
      { label: "State=Closed", w: 360, h: 56, bg: ["bg-elev"], bgHex: "#FFFFFF", fg: ["text"], fgHex: "#1F1A14", stroke: ["border-solid"], strokeHex: "#DCD5C9", sw: 1, r: ["radius"], rVal: 16, text: "[M] Maya Patel · Profile: Self ▾          [ Menu ▾ ]", sz: ["text/sm"], szVal: 13 },
      { label: "State=Menu Open", w: 360, h: 110, bg: ["bg-elev"], bgHex: "#FFFFFF", fg: ["text"], fgHex: "#1F1A14", stroke: ["primary"], strokeHex: "#2D5A47", sw: 1, r: ["radius"], rVal: 16, text: "[M] Maya Patel · [ Menu ▴ ]\nMy Profile · Family Profiles · Change PIN · AI Insights · Cloud Backup", sz: ["text/xs"], szVal: 11 },
    ]
  },
  { name: "Banner Notice", source: "public/index.html:17,public/src/trends.js:79,public/src/header.js:527,639", desc: "Synthetic demo, error, privacy, and iCloud warning banners",
    variants: [
      { label: "Variant=Synthetic Demo", w: 340, h: 44, bg: ["primary-tint"], bgHex: "#EEF2EE", fg: ["primary"], fgHex: "#2D5A47", stroke: ["primary"], strokeHex: "#2D5A47", sw: 1, r: ["radius-sm"], rVal: 10, text: "SYNTHETIC DEMO DATA: invented values for development.", sz: ["text/xs"], szVal: 11 },
      { label: "Variant=Error", w: 340, h: 44, bg: ["danger-tint"], bgHex: "#F9EBEB", fg: ["danger-text"], fgHex: "#A33030", stroke: ["danger"], strokeHex: "#BF4949", sw: 1, r: ["radius-sm"], rVal: 10, text: "Incorrect PIN. Please try again.", sz: ["text/xs"], szVal: 11 },
      { label: "Variant=Privacy Info", w: 340, h: 52, bg: ["primary-tint"], bgHex: "#EEF2EE", fg: ["text-secondary"], fgHex: "#4A4035", stroke: ["primary"], strokeHex: "#2D5A47", sw: 1, r: ["radius-sm"], rVal: 10, text: "Your Privacy: Raw uploaded files are never sent to AI.", sz: ["text/xs"], szVal: 11 },
      { label: "Variant=Warning", w: 340, h: 44, bg: ["danger-tint"], bgHex: "#F9EBEB", fg: ["danger-text"], fgHex: "#A33030", stroke: ["danger"], strokeHex: "#BF4949", sw: 1, r: ["radius-sm"], rVal: 10, text: "iCloud Drive is not available on this Mac.", sz: ["text/xs"], szVal: 11 },
    ]
  },
  { name: "Toast Notification", source: "public/index.html:298,public/app.js:87-96,public/styles.css:470-528", desc: "Floating status toast for upload, sync, and error feedback",
    variants: [
      { label: "Variant=Success", w: 300, h: 44, bg: ["bg-elev"], bgHex: "#FFFFFF", fg: ["success-text"], fgHex: "#245C34", stroke: ["success"], strokeHex: "#4A8C5A", sw: 2, r: ["radius-sm"], rVal: 10, text: "✓  Report uploaded. Detected 12 health metrics.", sz: ["text/xs"], szVal: 11 },
      { label: "Variant=Error", w: 300, h: 44, bg: ["bg-elev"], bgHex: "#FFFFFF", fg: ["danger-text"], fgHex: "#A33030", stroke: ["danger"], strokeHex: "#BF4949", sw: 2, r: ["radius-sm"], rVal: 10, text: "✕  Could not connect to sync bridge.", sz: ["text/xs"], szVal: 11 },
    ]
  },
  { name: "Modal Dialog Card", source: "public/src/header.js:107,268,464,524,635,public/styles.css:1341-1386", desc: "Centered modal card container for settings and destructive confirmations",
    variants: [
      { label: "Variant=Form Modal", w: 340, h: 72, bg: ["bg-elev"], bgHex: "#FFFFFF", fg: ["primary"], fgHex: "#2D5A47", stroke: ["border-solid"], strokeHex: "#DCD5C9", sw: 1, r: ["radius-lg"], rVal: 24, text: "Modal Dialog · Form Header & Controls", sz: ["text/base"], szVal: 14 },
      { label: "Variant=Destructive Confirm", w: 340, h: 72, bg: ["bg-elev"], bgHex: "#FFFFFF", fg: ["danger-text"], fgHex: "#A33030", stroke: ["danger"], strokeHex: "#BF4949", sw: 1, r: ["radius-lg"], rVal: 24, text: "!  Delete Report? This action cannot be undone.", sz: ["text/sm"], szVal: 13 },
    ]
  },
];

const chHeader = makeAutoFrame("Components Header", "VERTICAL", ["space/1"], 4, ["space/4"], 16);
chHeader.x = 40; chHeader.y = 24;
chHeader.appendChild(makeText("CheerBud — Component Library (18 Component Sets, 56 Variants/States)", ["text/xl"], 20, ["text"], "#1F1A14", "Bold"));
chHeader.appendChild(makeText("All fills, strokes, radii, spacing, and typography bound to CheerBud Tokens.", ["text/sm"], 13, ["text-secondary"], "#4A4035"));
compPage.appendChild(chHeader);

const setByName = {};
let cy = 120;
for (const def of COMP_DEFS) {
  const variantNodes = [];
  let vx = 0;
  for (const v of def.variants) {
    const c = figma.createComponent();
    c.name = v.label;
    c.layoutMode = "HORIZONTAL";
    c.primaryAxisSizingMode = "FIXED";
    c.counterAxisSizingMode = "FIXED";
    c.primaryAxisAlignItems = "CENTER";
    c.counterAxisAlignItems = "CENTER";
    c.resize(v.w, v.h);
    bindFloat(c, "paddingLeft", ["space/3"], 12);
    bindFloat(c, "paddingRight", ["space/3"], 12);
    bindFloat(c, "paddingTop", ["space/2"], 8);
    bindFloat(c, "paddingBottom", ["space/2"], 8);
    bindFloat(c, "cornerRadius", v.r || ["radius-sm"], v.rVal ?? 10);
    bindPaint(c, "fills", v.bg, v.bgHex, v.op ?? 1);
    if (v.stroke) {
      bindPaint(c, "strokes", v.stroke, v.strokeHex);
      c.strokeWeight = v.sw || 1;
    }
    const label = makeText(v.text, v.sz || ["text/sm"], v.szVal || 13, v.fg, v.fgHex, "Medium");
    c.appendChild(label);
    c.x = vx;
    c.y = 0;
    compPage.appendChild(c);
    variantNodes.push(c);
    vx += v.w + 16;
  }
  const compSet = figma.combineAsVariants(variantNodes, compPage);
  compSet.name = def.name;
  compSet.description = "Source: " + def.source;
  compSet.layoutMode = "HORIZONTAL";
  compSet.layoutWrap = "WRAP";
  compSet.primaryAxisSizingMode = "FIXED";
  compSet.counterAxisSizingMode = "AUTO";
  bindFloat(compSet, "itemSpacing", ["space/3"], 12);
  bindFloat(compSet, "paddingTop", ["space/4"], 16);
  bindFloat(compSet, "paddingBottom", ["space/4"], 16);
  bindFloat(compSet, "paddingLeft", ["space/4"], 16);
  bindFloat(compSet, "paddingRight", ["space/4"], 16);
  compSet.resize(Math.min(1180, Math.max(420, vx + 32)), 120);
  compSet.counterAxisSizingMode = "AUTO";
  compSet.x = 40;
  compSet.y = cy;
  setByName[def.name] = { set: compSet, variants: variantNodes, def };
  cy += compSet.height + 40;
}

// ---------- 2. STATES PAGE (18 Rows, 56 Live Instances) ----------
const statesPage = getOrReplacePage("States");
figma.currentPage = statesPage;

const stHeader = makeAutoFrame("States Header", "VERTICAL", ["space/1"], 4, ["space/4"], 16);
stHeader.x = 40; stHeader.y = 24;
stHeader.appendChild(makeText("CheerBud — Component States Matrix (18 rows, 56 live instances)", ["text/xl"], 20, ["text"], "#1F1A14", "Bold"));
stHeader.appendChild(makeText("Every variant and state rendered as a live INSTANCE of its Component Set.", ["text/sm"], 13, ["text-secondary"], "#4A4035"));
statesPage.appendChild(stHeader);

let sy = 120;
for (const def of COMP_DEFS) {
  const entry = setByName[def.name];
  const row = makeAutoFrame("Row · " + def.name, "VERTICAL", ["space/2"], 8, ["space/4"], 16);
  row.x = 40;
  row.y = sy;
  bindPaint(row, "fills", ["bg-elev"], "#FFFFFF");
  bindPaint(row, "strokes", ["border-solid"], "#DCD5C9");
  row.strokeWeight = 1;
  bindFloat(row, "cornerRadius", ["radius"], 16);

  const titleLine = makeText(def.name + "  (" + def.variants.length + " states) · " + def.source, ["text/base"], 14, ["primary"], "#2D5A47", "Semi Bold");
  row.appendChild(titleLine);

  const strip = makeAutoFrame("Strip · " + def.name, "HORIZONTAL", ["space/3"], 12, ["space/1"], 4);
  strip.layoutWrap = "WRAP";
  strip.primaryAxisSizingMode = "FIXED";
  strip.counterAxisSizingMode = "AUTO";
  strip.resize(1120, 80);
  strip.counterAxisSizingMode = "AUTO";

  for (const v of entry.variants) {
    const cell = makeAutoFrame("Cell · " + v.name, "VERTICAL", ["space/1"], 4, ["space/1"], 4);
    cell.appendChild(v.createInstance());
    cell.appendChild(makeText(v.name, ["text/xs"], 11, ["muted"], "#6E6254"));
    strip.appendChild(cell);
  }
  row.appendChild(strip);
  statesPage.appendChild(row);
  sy += row.height + 24;
}

// ---------- 3. SCREENS PAGE (15 Screens, built from Instances) ----------
const screensPage = getOrReplacePage("Screens");
figma.currentPage = screensPage;

const scHeader = makeAutoFrame("Screens Header", "VERTICAL", ["space/1"], 4, ["space/4"], 16);
scHeader.x = 40; scHeader.y = 24;
scHeader.appendChild(makeText("CheerBud — Screens (15 screens & dialogs, built from Component Instances)", ["text/xl"], 20, ["text"], "#1F1A14", "Bold"));
scHeader.appendChild(makeText("Synthetic fixture data only (Maya Patel, Demo Profile, HbA1c 5.4%, LDL 142 mg/dL).", ["text/sm"], 13, ["text-secondary"], "#4A4035"));
screensPage.appendChild(scHeader);

const SCREEN_DEFS = [
  { name: "Login PIN Lock", source: "public/index.html:10-51,public/src/login.js:74-121", w: 380,
    items: [["Banner Notice", 1], ["PIN Dot", 1], ["PIN Pad Key", 0], ["PIN Pad Key", 3], ["Button", 6]] },
  { name: "Login User Select", source: "public/index.html:19,public/src/login.js:128-159", w: 380,
    items: [["Button", 4], ["Button", 0], ["Button", 6]] },
  { name: "Login Add User", source: "public/index.html:52-66,public/src/login.js:289-349", w: 380,
    items: [["Text Input", 1], ["Text Input", 2], ["Button", 0], ["Button", 4]] },
  { name: "Onboarding", source: "public/index.html:70-97,public/src/onboarding.js:6-158", w: 380,
    items: [["Text Input", 0], ["Text Input", 2], ["Text Input", 2], ["Button", 0]] },
  { name: "Main Health Dashboard", source: "public/index.html:100-270,public/app.js:125-391", w: 420,
    items: [["Header Bar", 0], ["Banner Notice", 0], ["Change Item Row", 1], ["Trend Chart", 0], ["Metric Card", 0], ["Activity Bar Chart", 0], ["Report List Item", 1]] },
  { name: "Dashboard Empty", source: "public/app.js:104-108,public/src/trends.js:80-83,public/src/reportsView.js:117-120", w: 420,
    items: [["Header Bar", 0], ["Metric Card", 1], ["Trend Chart", 1], ["Activity Bar Chart", 1], ["Report List Item", 2]] },
  { name: "Account PINs Panel", source: "public/index.html:133-154,public/src/header.js:194-258,362-455", w: 400,
    items: [["Status Badge", 4], ["Button", 5], ["Text Input", 0], ["Text Input", 2], ["Button", 0]] },
  { name: "Family Profiles Panel", source: "public/index.html:156-177,public/app.js:559-646", w: 400,
    items: [["Select Dropdown", 0], ["Text Input", 0], ["Text Input", 1], ["Button", 0], ["Button", 4]] },
  { name: "AI Insights Panel", source: "public/index.html:272-295,public/src/insights.js:1-111", w: 400,
    items: [["Banner Notice", 2], ["Button", 0], ["Button", 3], ["Button", 4]] },
  { name: "My Profile Modal", source: "public/src/header.js:261-359", w: 380,
    items: [["Modal Dialog Card", 0], ["Text Input", 1], ["Button", 0], ["Button", 4]] },
  { name: "Change PIN Modal", source: "public/src/header.js:457-515", w: 380,
    items: [["Modal Dialog Card", 0], ["Text Input", 2], ["Text Input", 2], ["Button", 0], ["Button", 4]] },
  { name: "AI Settings Modal", source: "public/src/header.js:517-619", w: 380,
    items: [["Modal Dialog Card", 0], ["Banner Notice", 2], ["Toggle Switch", 1], ["Select Dropdown", 2], ["Text Input", 2], ["Button", 0]] },
  { name: "Cloud Backup Modal", source: "public/src/header.js:621-712", w: 380,
    items: [["Modal Dialog Card", 0], ["Banner Notice", 3], ["Toggle Switch", 2], ["Button", 4]] },
  { name: "Destructive Confirm Modal", source: "public/src/header.js:100-144", w: 380,
    items: [["Modal Dialog Card", 1], ["Button", 4], ["Button", 5]] },
  { name: "Header Menu & Toast", source: "public/index.html:109-130,298,public/app.js:87-96", w: 400,
    items: [["Header Bar", 1], ["Toast Notification", 0], ["Toast Notification", 1]] },
];

const screenFrameByName = {};
function buildScreenFrame(def, x, y) {
  const f = makeAutoFrame("Screen / " + def.name, "VERTICAL", ["space/3"], 12, ["space/4"], 16);
  f.description = "Source: " + def.source;
  f.x = x; f.y = y;
  f.primaryAxisSizingMode = "AUTO";
  f.counterAxisSizingMode = "FIXED";
  f.resize(def.w, 240);
  bindPaint(f, "fills", ["bg"], "#F5F1EA");
  bindPaint(f, "strokes", ["border-solid"], "#DCD5C9");
  f.strokeWeight = 1;
  bindFloat(f, "cornerRadius", ["radius"], 16);

  const top = makeAutoFrame("TopBar", "HORIZONTAL", ["space/2"], 8, ["space/1"], 4);
  top.appendChild(makeText("CHEERBUD · " + def.name, ["text/sm"], 13, ["primary"], "#2D5A47", "Semi Bold"));
  f.appendChild(top);
  f.appendChild(makeText("Source: " + def.source, ["text/xs"], 11, ["muted"], "#6E6254", "Regular", def.w - 32));

  for (const [cname, vIdx] of def.items) {
    const entry = setByName[cname];
    const variant = entry?.variants[vIdx] || entry?.variants[0];
    if (variant) f.appendChild(variant.createInstance());
  }
  screensPage.appendChild(f);
  return f;
}

let sx = 40, sy2 = 120, rowMaxH = 0;
for (let i = 0; i < SCREEN_DEFS.length; i++) {
  const def = SCREEN_DEFS[i];
  const f = buildScreenFrame(def, sx, sy2);
  screenFrameByName[def.name] = f;
  rowMaxH = Math.max(rowMaxH, f.height);
  if (i % 3 === 2) {
    sx = 40;
    sy2 += rowMaxH + 40;
    rowMaxH = 0;
  } else {
    sx += def.w + 36;
  }
}

// ---------- 4. FLOWS PAGE (8 Flows with Connectors) ----------
const flowsPage = getOrReplacePage("Flows");
figma.currentPage = flowsPage;

const flHeader = makeAutoFrame("Flows Header", "VERTICAL", ["space/1"], 4, ["space/4"], 16);
flHeader.x = 40; flHeader.y = 24;
flHeader.appendChild(makeText("CheerBud — User Flows (8 journeys, connected screen steps)", ["text/xl"], 20, ["text"], "#1F1A14", "Bold"));
flHeader.appendChild(makeText("Screen steps joined left-to-right with labelled createConnector() edges.", ["text/sm"], 13, ["text-secondary"], "#4A4035"));
flowsPage.appendChild(flHeader);

const FLOW_DEFS = [
  { name: "Flow 1: First-Run Onboarding", steps: [
    { screen: "Onboarding", action: "Submit Name & PIN" },
    { screen: "Main Health Dashboard", action: "" },
  ]},
  { name: "Flow 2: Returning User PIN Login", steps: [
    { screen: "Login PIN Lock", action: "Enter 4-6 digit PIN" },
    { screen: "Main Health Dashboard", action: "" },
  ]},
  { name: "Flow 3: Switch & Add User on Login", steps: [
    { screen: "Login PIN Lock", action: "Switch User" },
    { screen: "Login User Select", action: "Add Family Member" },
    { screen: "Login Add User", action: "Create User" },
    { screen: "Login PIN Lock", action: "" },
  ]},
  { name: "Flow 4: Inspect What Changed & Measure Trend", steps: [
    { screen: "Dashboard Empty", action: "Upload first report" },
    { screen: "Main Health Dashboard", action: "" },
  ]},
  { name: "Flow 5: Upload or Bulk Import Lab Report", steps: [
    { screen: "Main Health Dashboard", action: "Upload PDF / Import Folder" },
    { screen: "Header Menu & Toast", action: "Report detected" },
    { screen: "Main Health Dashboard", action: "" },
  ]},
  { name: "Flow 6: Manage Family Profiles", steps: [
    { screen: "Main Health Dashboard", action: "Open Menu" },
    { screen: "Header Menu & Toast", action: "Family Profiles" },
    { screen: "Family Profiles Panel", action: "Add / Switch Profile" },
    { screen: "Main Health Dashboard", action: "" },
  ]},
  { name: "Flow 7: Configure & Generate AI Insights", steps: [
    { screen: "Main Health Dashboard", action: "AI Settings" },
    { screen: "AI Settings Modal", action: "Enable & Save" },
    { screen: "AI Insights Panel", action: "" },
  ]},
  { name: "Flow 8: Account Settings, Profile & Delete Confirm", steps: [
    { screen: "Main Health Dashboard", action: "My Profile" },
    { screen: "My Profile Modal", action: "Change PIN" },
    { screen: "Change PIN Modal", action: "Cloud Backup" },
    { screen: "Cloud Backup Modal", action: "Account PINs" },
    { screen: "Account PINs Panel", action: "Delete User" },
    { screen: "Destructive Confirm Modal", action: "" },
  ]},
];

let fy = 120;
for (const flow of FLOW_DEFS) {
  const title = makeText(flow.name, ["text/lg"], 16, ["primary"], "#2D5A47", "Semi Bold");
  title.x = 40; title.y = fy;
  flowsPage.appendChild(title);

  let fx = 40;
  const stepY = fy + 32;
  const stepNodes = [];
  let maxStepH = 0;

  for (const st of flow.steps) {
    const srcFrame = screenFrameByName[st.screen];
    const card = srcFrame ? srcFrame.clone() : makeAutoFrame("FlowStep · " + st.screen, "VERTICAL");
    card.name = "FlowStep · " + st.screen;
    card.x = fx;
    card.y = stepY;
    flowsPage.appendChild(card);
    stepNodes.push({ node: card, action: st.action });
    fx += card.width + 120;
    if (card.height > maxStepH) maxStepH = card.height;
  }

  for (let i = 0; i < stepNodes.length - 1; i++) {
    const a = stepNodes[i];
    const b = stepNodes[i + 1];
    const conn = figma.createConnector();
    conn.name = "Edge: " + a.action;
    conn.connectorStart = { endpointNodeId: a.node.id, magnet: "RIGHT" };
    conn.connectorEnd = { endpointNodeId: b.node.id, magnet: "LEFT" };
    conn.connectorLineType = "ELBOWED";
    conn.connectorEndStrokeCap = "ARROW_EQUILATERAL";
    if (a.action && conn.text) {
      try { conn.text.characters = a.action; } catch {}
    }
    flowsPage.appendChild(conn);
  }
  fy = stepY + maxStepH + 64;
}

console.log("Built Components:", Object.keys(setByName).length, "Screens:", SCREEN_DEFS.length, "Flows:", FLOW_DEFS.length);
`;

execFileSync('openpencil', ['eval', figPath, '-w', '--stdin'], {
  input: pluginScript.replace('__FLOAT_SPECS__', JSON.stringify(floatSpecs)),
  stdio: ['pipe', 'inherit', 'inherit'],
  maxBuffer: 20 * 1024 * 1024,
});
