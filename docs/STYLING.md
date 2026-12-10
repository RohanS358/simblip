# SIMBLIP — Styling Guide

The one place to start. It describes what the code does today; where an older doc disagrees,
the code wins (see [Outdated statements](#outdated-statements-in-older-docs)).

## 1. Direction

"Apple designed MATLAB for engineering students": precision instruments floating over calm
paper. References: VisionOS, Freeform, Linear, Arc, Concepts. Chrome recedes; only **state**
gets saturated colour.

## 2. Where the rules live

| What | File |
|---|---|
| Colour tokens, themes, type scale, radius, glass, base and utility CSS | `app/globals.css` |
| Theme list, accent tint and institution brand precedence | `components/theme-provider.tsx` |
| Fonts, viewport, theme-color | `app/layout.tsx` |
| Motion springs | `lib/motion.ts` |
| Document paragraph styles | `lib/text/doc-styles.ts` |
| CSS colour to Three.js colour | `lib/render/theme-color.ts` |
| UI primitives (shadcn, "new-york", lucide icons) | `components/ui/`, `components.json` |
| Contrast check | `scripts/accent-contrast-audit.mjs` (`npm run audit:contrast`) |
| Design direction | `docs/design-system.md` |
| Building canvas components | `docs/component_making_guide.md` (§10 Design language) |
| UX behaviour | `docs/ux-masterplan.md` (§22 Visual Language), `docs/ui-simplification-plan.md` |
| Motion work, done and pending | `plans/README.md` |
| Accessibility audit | `DESIGN_AUDIT_REPORT.md`, `DESIGN_AUDIT_PROGRESS.md` |

Stack: Tailwind CSS v4 (no config file; tokens are in `@theme inline` in `globals.css`),
`tw-animate-css`, framer-motion, shadcn/ui, lucide-react.

## 3. Colour

**Tokens only.** No hex in components, no pure `#000`/`#fff`. Tint with
`color-mix(in oklch, var(--accent-blue) 18%, var(--card))`. This is what makes all themes work.

| Group | Tokens |
|---|---|
| Surfaces | `--background`, `--card`, `--popover`, `--sidebar`, `--canvas-dot` |
| Text | `--foreground`, `--muted-foreground`, `*-foreground` |
| Controls | `--primary`, `--secondary`, `--muted`, `--accent`, `--border`, `--input`, `--ring`, `--destructive` |
| Accents | `--accent-blue`, `-violet`, `-mint`, `-amber`, `-rose` |
| Data | `--chart-1` … `--chart-5` |
| Package hues | `--pkg-l`, `--pkg-c` (a package supplies only the hue angle) |

Accent meaning:

| Accent | Means |
|---|---|
| blue | selection, focus, primary action, dynamic bodies |
| mint | simulation running, logic high |
| amber | variables, formulas, values |
| violet | AI |
| rose | errors, destructive |
| gray | static, inactive |

- `--accent-blue` is the **user's tint**, not literally blue. Priority: user's choice, then
  institution brand, then theme default. Only `AccentApplier` writes it.
- `--accent` (hover fill) is derived: 14% of `--accent-blue`, translucent.
- Accents are used as text, so each must reach WCAG AA (4.5:1) on `--background` and
  `--card`. Run `npm run audit:contrast` after changing an accent or surface.
  `--chart-*` only needs 3:1.

### Themes

Light family: `light` (`:root`), `sepia`, `lily`, `solarized`, `sea`, `im-just-a-girl`.
Dark family: `dark`, `dim`, `midnight`, `contrast`, `mountains`, `diva`. Plus `system`.

A new theme needs: its token block in `globals.css`; an entry in `APP_THEMES`; and for a dark
theme, `DARK_FAMILY`, the `dark` custom variant, and every dark selector list in
`globals.css` (accent derivation, chrome glass, spreadsheet bridge, light-only contrast rule).

## 4. Typography

- UI: **Plus Jakarta Sans** (local, variable). `font-sans`.
- Code, expressions, numbers: **JetBrains Mono**. `font-mono`, plus `tabular-nums` for live values.
- Other fonts in `app/layout.tsx` are opt-in for user documents only, never for UI.

Use the chrome scale, never `text-[13px]` style values:

| Class | px | Use |
|---|---|---|
| `text-ui-3xs` | 10 | badge glyphs, superscripts only |
| `text-ui-2xs` | 11 | counts, dense metadata |
| `text-ui-xs` | 12 | secondary labels, hints |
| `text-ui-sm` | 13 | default panel body, buttons |
| `text-ui-md` | 14 | panel titles, list rows |
| `text-ui-lg` | 15 | section headings |
| `text-ui-xl` | 16 | panel header titles |
| `text-ui-2xl` | 18 | dialog titles, page headings |
| `text-ui-3xl` | 22 | largest chrome heading |

- No prose below 12px.
- Sizes are rem, so the UI-scale preference multiplies them.
- Tailwind's `text-xs/sm/base` are for document content, not chrome.
- Section header: `text-ui-3xs font-bold uppercase tracking-[0.12em] text-muted-foreground`.
- Inputs are at least 16px on touch devices (stops iOS zoom).
- Documents (A4 at 96dpi): Normal 16 / Title 40 / H1 30 / H2 24 / H3 19 / Caption 13.
  Keep `.doc-flow` CSS in step with `DOC_STYLES`.

## 5. Spacing, radius, layout

- 4px grid. Panel padding 12–16px; floating canvas chrome has 16–24px margins.
- `--radius` is 12px: `rounded-sm` 6, `rounded-md` 9, `rounded-lg` 12, `rounded-xl` 16.
- Controls `rounded-md`/`rounded-lg`; cards `rounded-xl`.
- Extra breakpoint `xs` = 400px.
- Canvas backgrounds: `.canvas-dots`, `.canvas-lines`, `.canvas-graph` (40px grid).

## 6. Surfaces

| Surface | Class |
|---|---|
| Card | `bg-card/60`–`/70` + `.hairline` |
| Floating menu, flyout, toolbar | `.glass` (`.glass-strong` = more elevation, same opacity) |
| Specular "physical" chrome | `.liquid-glass` |
| Content fading under chrome | `.progressive-blur-top` / `-bottom` |
| Always-dark pill in any theme | `.surface-dark` |
| Menu row highlight | `.menu-row` |
| Sidebar and header tint | `var(--chrome-glass)` |

- One soft shadow at most. No stacked shadows, no gradients on chrome.
- Do **not** hand-write `-webkit-backdrop-filter` next to `backdrop-filter`: the CSS
  transformer drops the unprefixed line and the blur disappears.

## 7. Components

- Reuse `components/ui/*`. Restyle through tokens; do not fork a primitive.
- Workspace components go in `components/workspace/`, canvas objects in `components/objects/`.
- Button variants: `default`, `destructive`, `outline`, `secondary`, `ghost`, `link`.
  Sizes: `default` (36px), `sm` (32), `lg` (40), `icon`, `icon-sm`, `icon-lg`.
- Icons: lucide-react.
- Canvas objects style by **behaviour**, never by component identity.
- Scrollbars are styled globally; use `.thin-scrollbar` or `.no-scrollbar` when needed.

## 8. Motion

- framer-motion: take the transition from `useSpring('default' | 'soft' | 'snap')`.
  Never hard-code stiffness or damping. The user picks bouncy, smooth or none, and the OS
  reduced-motion setting always wins.
- CSS: default 160ms with `--ease-strong`. `--ease-smooth` overshoots backwards; do not use
  it on colour fills.
- Press feedback: `active:scale-[0.97]`. No `transition-all`.
- Micro-interactions 200ms or less.
- Nothing on the canvas animates except the simulation (runtime clock, frozen outside Play).
- Frequent keyboard actions and rail section swaps are not animated.

## 9. Canvas sharpness

`will-change` and `translate3d` only while a pan or zoom gesture is running; settle to a
pixel-snapped 2D transform. Never enlarge fonts to compensate for blur.

## 10. Accessibility

- Focus: 2px `--ring` outline, offset 2px. Never remove it without a replacement.
- Hit targets at least 24×24px (`.hit-24`); 44px for primary touch controls.
- Hover-only controls also need `focus-visible:opacity-100`.
- `hover:` only applies on devices that can hover; give touch feedback with `active:`.
- Do not disable pinch zoom.

## Outdated statements in older docs

| Older doc says | Code does |
|---|---|
| Type scale 11 / 12.5 / 14 / 16 / 20 / 28, and 10.5 / 11.5 / 13.5 steps | `text-ui-*` scale (§4) |
| Radius 10 / 16 / 20px | 6 / 9 / 12 / 16px (§5) |
| Spring `380 / 30` | `useSpring()` presets (§8) |
| Glass is card 72%, blur 24px | `--chrome-glass-bright`, blur 20px, saturate 180% |

Known gaps: `npm run lint` has no config, so none of these rules are lint-enforced; the
accessibility audit covers only part of the app; motion plans 007–011 are still open.
