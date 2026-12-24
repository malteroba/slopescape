# ADR-0042: Rock and Snow of the Ground from the Shape of the Relief

- **Status:** accepted
- **Date:** 2026-12-24

## Context
The ground (ADR-0024) chose between snow and one rock colour per facet, from the facet's own slope and the sharpness
of the crest at its corners. Neighbouring facets of a rough slope fell on different sides of the angle, so rock showed
as random triangles. From 2200 m on the angle was 0°: all high ground had the same grey-brown colour, without
snowfields, and mountains had no recognisable faces. Mapped rock, scree and grassland lay over it as flat areas with
hard polygon edges, in other colours than the derived rock.

## Decision
- **Faces, not facets:** `groundRelief` (domain) measures the slope on the elevations smoothed over about 25 m, and how
  far a sample lies above or below its surroundings (≈ 110 m, `exposures`), and the mean slope of the mountain around it
  (≈ 500 m, `massifSlopes`). A facet takes 60 % of its slope from its face and 40 % from itself.
- **The rock angle follows where rock is bare:** elevation (`landCover.rockThresholds`), how steep the whole mountain is
  (rocky massifs against grassy hills), ridges and ribs blown bare and gullies filled (`ridgeBonusDegrees`), the aspect
  (sunny slopes barer), and a slow noise so the snow line is not one contour of the slope. Over 9° around it the facet
  turns from snow through snow-dusted rock into rock.
- **Turf:** steep ground that is no rock loses its snow from about 46° on and shows some dry grass (`groundTurf`).
- **Debris below rock faces:** `talus` follows what falls off the rock downhill on cells of about 25 m, from the highest to
  the lowest. It gathers where gullies leave a face, thins out within some hundred metres and rests between about 14°
  and 28°, so walls run out into grey, half snowed-in debris instead of ending at a hard edge. Parts of a face shed
  unevenly (noise), which gives streaks instead of an even band. It changes colours only; no boulders are added.
- **Snow with relief:** slopes turned away from the sun and hollows are tinted blue (`snowShade`), edges are as bright as
  the snow at the top. This follows the facet's own direction; shadows cast by other mountains come from the baked light
  (ADR-0040).
- **Fitted to orthophotos, offline:** see below. The app does not use the aerial image for this.
- **Rock colours:** light grey (`groundRock`) to a warm tint (`groundRockWarm`) over areas of more than a kilometre, and
  `groundRockDark` in steep walls and in tilted, bent layers about 45 m thick. The layers run through a whole face, so
  the variation follows a structure instead of a random value per facet.
- **Mapped rock, scree and grassland are part of the ground** (`groundCover`: rasterised onto the terrain samples)
  instead of the texture: rock shows on much gentler slopes, but level ground in it keeps its snow; scree is mixed
  with snow, more scree on slopes; grassland tints the snow, and steep rock shows through. In the texture, scree and
  rock erase what lies below them (e.g. forest). `landCover.colors.rock` is gone.
- The ground is coloured twice: from the relief alone when the terrain is shown, and again with the mapped areas once
  the land cover has arrived. The relief is computed once.
- Everything is a function of place and style (hash-based noise): the same region always looks the same.
- Boulders lie only where they could rest (up to 38°), not on rock faces.

## Comparison with Orthophotos
The parameters were fitted once (2026-12-24) to the basemap.at orthophoto of six Austrian regions with BEV elevations:
Ski Arlberg, Obertauern, Damüls-Mellau, Dachstein, Hochkönig, Kitzbühel. Bare rock was taken as the bright pixels without
the yellow-green of vegetation (plus mapped rock and scree in the first three, where shade hides it); dark pixels were
left out. Slopes above 30°, first version (slope, ridges) → fitted, calculated without OSM. "Found" is the share of the
rock in the photo that is calculated as rock, "invented" the share of the other ground that is:

| Region | Rock in the photo | Agreement | Found | Invented |
|---|---|---|---|---|
| Ski Arlberg | 35 % | 65 → 81 % | 64 → 82 % | 35 → 19 % |
| Obertauern | 12 % | 62 → 82 % | 55 → 51 % | 37 → 13 % |
| Damüls-Mellau | 7 % | 79 → 92 % | 33 → 5 % | 17 → 1 % |
| Dachstein | 67 % | 61 → 70 % | 61 → 65 % | 37 → 22 % |
| Hochkönig | 61 % | 67 → 77 % | 71 → 78 % | 40 → 26 % |
| Kitzbühel | 0 % | 88 → 99 % | – | 11 → 1 % |

- Fitted without the region in question, the agreement is within 2 points of these values, so the fit is not tied to
  single regions.
- The photo is a rough reference: mapped rock and scree look like rock in it to 47 % (Arlberg), 73 % (Obertauern) and
  16 % (Damüls-Mellau).
- Elevation decides most, then the slope of the massif and of the face. Ridges are no more rocky than their flanks (often
  grassy); a small `ridgeBonusDegrees` stays for wind-blown snow.
- In summer, level limestone plateaus (Dachstein) are bare too. They stay white here: the map shows winter.
- Where rock is rare (Damüls-Mellau, Kitzbühel, Obertauern), the agreement is high mostly because no rock is invented;
  never drawing rock would score as well. Small real outcrops low down are missed there unless they are mapped.
- The rock colours follow the photos in lightness, but cooler, since the warm sun of the scene tints them again.

## Consequences
- + Coherent rock faces, bare ridges, snowfields and couloirs; mapped and derived rock look the same.
- + No cost per frame: still one colour per facet, same geometry and shader.
- − More work once per terrain (on the main thread at first, in a worker since ADR-0045): for Ski Arlberg (233 k facets, 878 k samples) ≈ 0.55 s in several
  steps instead of ≈ 0.1 s (Chromium, cloud machine with 4 cores).
- − Edges of mapped rock, scree and grassland follow the facets, so small areas in coarse terrain get lost.
- − The elevations of `rockThresholds` fit the Austrian Alps; where the tree line is lower (e.g. Scandinavia) rock starts
  too high, unless it is mapped.
- − The debris cones are derived from the relief, not mapped or compared with the photos.
- − The layers and rock kinds are invented, not geology.
- − Breaking for own `rendering-style.json` files: `ridgeRockDegrees` and `landCover.colors.rock` are rejected.

## Alternatives Considered
- **Classifying the orthophoto at run time:** the most exact, but every region would need its imagery loaded and analysed,
  and shade, seams between photo flights and old snow would show up as rock or grass.
- **Voting among neighbouring facets:** removes single triangles but knows nothing about ridges and gullies, and needs
  the mesh adjacency.
- **A rock texture or per-pixel shader noise:** detail inside the facets breaks the low-poly look and costs time per frame.
- **Brightness jitter per facet:** livens up plain faces, but is the random pattern this decision removes.
- **A geological map:** real rock types, but another data source per country with its own licence.
