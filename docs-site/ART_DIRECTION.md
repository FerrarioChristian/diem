# Diem — Visual Style & Art Direction Guide

Use this reference whenever you want to generate new illustrations or abstract visuals that match the exact look and feel of the Diem website.

## Core Aesthetic

**Monochrome Horological Minimalism** — inspired by **Braun / Dieter Rams** industrial design, precision Swiss watchmaking, and architectural dark-mode developer sites (Linear, Stripe, Docker Dark).

## Color Palette & Surfaces

| Role                     | Token / Hex                                        | Usage                                                                            |
| :----------------------- | :------------------------------------------------- | :------------------------------------------------------------------------------- |
| **Studio Backdrop**      | `#0c0c0c` – `#0d0d0d`                              | Seamless matte obsidian canvas blending into dark cards (`oklch(0.145 0 0)`)     |
| **Primary Mass**         | `#181818` – `#222222`                              | Matte anodized dark aluminum and charcoal structural bodies                      |
| **Metallic Midtones**    | `#2f2f2f` – `#484848`                              | Brushed dark titanium, machined chamfers, smoked translucent glass               |
| **Rim Speculars**        | `#d4d4d4` – `#f5f5f5`                              | Razor-thin silver-white studio edge reflections                                  |
| **Micro Accents (< 2%)** | Rose `#f43f5e`, Amber `#f59e0b`, Emerald `#10b981` | Strictly tiny recessed instrument indicator pins mirroring Diem's 3 Focus Levels |

## Materials, Lighting & Composition

- **Materials**: Matte obsidian, bead-blasted dark anodized aluminum, brushed dark titanium, and smoked translucent glass.
- **Geometry**: Precision circular horological rings, concentric dial arcs, radial milled channels, or sculpted monolithic time blocks — always clean, geometric, and calm.
- **Lighting**: Soft top-down architectural studio rim lighting with deep soft ambient shadows and smooth dark vignette edges so every image melts into `#0d0d0d` without hard edges.
- **Avoid**: Blue/cyan/purple neon glows, cyberpunk holograms, glowing brains, busy grids, stock-photo gradients, and **any text, numbers, clock digits, or icons** inside the image.

## Reusable Image Generation Prompt Template

Replace `[SUBJECT]` with the concept you want to illustrate (for example _"concentric circadian dial rings"_ or _"sculpted monolithic time blocks arranged around a 24-hour ring"_):

```text
Ultra-minimalist 16:9 architectural abstract 3D editorial illustration for a dark-mode developer productivity app.

Subject: [SUBJECT], crafted from matte obsidian, brushed dark graphite aluminum, and smoked translucent glass, resting on a deep matte charcoal studio surface (#0d0d0d). Inspired by Braun / Dieter Rams industrial design and minimalist Swiss horology.

Lighting & palette: Pure dark neutral monochrome (#0c0c0c background, #1a1a1a matte charcoal, #3a3a3a brushed titanium, crisp silver-white specular edge highlights on machined chamfers). Soft top-down studio rim lighting with smooth dark vignette edges that blend seamlessly into #0d0d0d. Optional: 1 to 3 minuscule recessed instrument micro-dots in muted rose (#f43f5e), amber (#f59e0b), or emerald (#10b981) taking less than 1% of the frame.

Constraints: Zero text, zero numbers, zero letters, zero UI icons. No blue, purple, or neon gradients. Calm, formal, high-craft studio composition with generous negative space.
```
