# Garland components

The top garland is composed from individual components in
`components/design/Identity.tsx`. Each piece is separate and inspectable;
standalone SVG copies live in `public/figma/garland/` for Figma import.

| Component | Asset | Role |
|---|---|---|
| `GarlandBorder` | `garland/border.svg` | Static saree band: maroon, gold line, full triangles fitted to width. Never moves. |
| `GarlandStringSwag` | `garland/string-swag.svg` | One hanging catenary scallop: double string + flowers/leaves strung along it. |
| `GarlandJasmine` | `garland/jasmine.svg` | White jasmine, gold centre (Figma flower identity). |
| `GarlandMarigold` | `garland/marigold.svg` | Layered orange marigold. |
| `GarlandLeaf` | `garland/leaf.svg` | Mango leaf. |
| `GarlandBud` | `garland/bud.svg` | Jasmine bud. |
| `GarlandTiePoint` | `garland/tie-point.svg` | Knot + leaf sprig where a swag ties under the border. |

`BorderBand` composes them: it measures its width, hangs ~135px scallops
(3 on a phone, repeating on laptop) between tie points inset from the
edges so no flower is clipped, draws the static border above, then fixed
tie knots. Only the swags swing — a gentle spring-coupled pendulum per
scallop; drag/hover sends a ripple, reduced-motion disables it.
Composed reference strip: `public/figma/garland-swag.svg`.
