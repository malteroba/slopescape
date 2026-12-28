# ADR-0050: Land Cover as Shares per Kind, Edges Sharpened by the Shader

- **Status:** accepted
- **Date:** 2026-12-26

## Context
Scrub, forest and glacier are drawn into the land-cover texture (ADR-0012, ADR-0024), with 2 to 4 m per pixel on desktops
and more on phones. Close up their edges were blurred over a pixel of the texture and had grey rims: the texture held
premultiplied sRGB colours, and the GPU decodes sRGB before it blends, so half-covered pixels became much too dark. The rock of
the ground (facet colours) and the water (draped surfaces) are sharp at any zoom next to it.

## Decision
- The image no longer holds colours but the shares of the kinds: red = scrub, green = forest, blue = glacier
  (`LAND_COVER_DRAWN_KINDS`), black = ground, on an opaque canvas. The renderer reads it without sRGB decoding.
- The terrain shader (`land-cover-shading.ts`) gives each pixel the colour of the kind (or the ground) with the largest share.
  The edge is a line, smoothed over one pixel of the screen. It takes the mean of four places half a texel apart, otherwise
  straight edges would be wavy.
- Forests also get the snow of the canopy in that shader, by the slope of the face (added 2026-12-28).
- Where a screen pixel holds a texel or more, the shares mix the colours as they are, so overviews do not flicker.
- The ground is always colours of the mesh, on the full grid too (per vertex, `groundVertices`) instead of a ground image
  in the texture.

## Consequences
- + Sharp edges without grey rims at any zoom, also between neighbouring areas of one kind, where a faint line showed.
- + No further geometry, downloads or memory; drawing the image takes as long as before.
- − Corners are rounded by about one texel, and shapes narrower than that vanish close up; more so on phones.
- − At most three kinds fit into the image. A fourth would need the alpha channel or a second image.
- − Four more texture reads per pixel of the terrain.

## Alternatives Considered
- **Colouring whole facets, like the rock of the ground:** the facets are up to 100 m large, so edges would become coarse zigzags
  and forest aisles would vanish (as for the water in ADR-0025).
- **Draped surfaces, like the water:** exact shapes, but far more and larger areas than lakes, all cut along the terrain; the
  forest aisles would have to be cut out of the polygons, for which there is no code.
- **Only correcting the colour of the rims:** the edges would stay blurred.
