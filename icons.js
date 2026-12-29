/* Original unit insignia. Each glyph inherits the surrounding text color. */
(() => {
  'use strict';
  const solid = d => `<path fill="currentColor" stroke="none" fill-rule="evenodd" d="${d}"/>`;
  const shade = d => `<path fill="currentColor" fill-opacity=".22" stroke="none" d="${d}"/>`;
  const ink = d => `<path d="${d}"/>`;
  const plate = d => shade(d) + ink(d);
  const tilt = (angle, shape) => `<g transform="rotate(${angle} 16 16)">${shape}</g>`;
  const shapes = {
    ram: tilt(40,
      plate('M6 5H26V15H6Z') + solid('M3 3H8V17H3ZM24 3H29V17H24ZM13 15H19V28L16 30L13 28Z') +
      ink('M13 10H19')),
    brute: plate('M10 4Q16 10 22 4L25 12L23 23L16 28L9 23L7 12Z') +
      solid('M8 3L2 8V14L6 12ZM24 3L30 8V14L26 12ZM10 18L16 21L22 18V22L16 26L10 22Z') +
      ink('M9 11L16 15L23 11M16 15V20'),
    dart: tilt(35,
      solid('M16 1L21 9L17.5 8V21H14.5V8L11 9ZM13 21H19V29L16 31L13 29Z') +
      ink('M3 10Q8 14 16 14T29 10M3 10L16 22L29 10')),
    flock: solid('M7 3L16 7L25 3L16 16ZM1 14L9 18L16 15L9 27ZM16 15L23 18L31 14L23 27Z'),
    pack: tilt(45,
      plate('M14 4L16 1L18 4V22H14Z') + solid('M10 21H22V24H18V30H14V24H10Z')) +
      tilt(-45, plate('M14 4L16 1L18 4V11H14ZM14 20H18V22H14Z') +
        solid('M10 21H22V24H18V30H14V24H10Z')),
    airship: plate('M3 13C3 7 8 4 14 4S25 8 28 13C25 18 20 21 14 21S3 19 3 13Z') +
      ink('M4 13Q11 7 27 13M11 21L12 25M20 21L19 25') +
      solid('M24 8L30 6V12H27ZM24 18L30 20V14H27ZM10 24H21L19 28H12Z'),
    lure: solid('M16 4L21 10L16 16L11 10ZM14 15H18V24H14ZM10 22H22L26 28H6Z') +
      ink('M8 5Q4 10 8 15M24 5Q28 10 24 15M8 19C-2 22 2 29 16 29S34 22 24 19'),
    guard: plate('M16 3L28 8C27 20 23 25 16 29C9 25 5 20 4 8Z') +
      solid('M16 7V25Q23 20 24 10Z'),
    bow: tilt(45, ink('M3 19C8 18 6 10 16 10S24 18 29 19L16 27L3 19M16 6V27') +
      solid('M16 1L21 9L16 7L11 9ZM12 20L16 23L20 20V25L16 29L12 25Z')),
    coil: solid('M16 2H24L18 10H25L12 24L15 14H8Z') +
      ink('M8 16L7 24M23 16L25 24') + plate('M5 24H27L29 29H3Z'),
    bomb: tilt(35, plate('M12 10V7H20V10A10 10 0 1 1 12 10Z') +
      ink('M10 19Q10 16 14 15M16 7V6Q16 2 21 3M24 3L27 1M24 6L27 8')),
    blade: tilt(45, plate('M12 7L16 0L20 7V20H12Z') +
      solid('M16 2L20 8V20H16ZM7 18L12 19H20L25 18L24 22H18V28H19V31H13V28H14V22H8Z')),
    pulse: solid('M16 10L21 16L16 22L11 16Z') +
      ink('M10 9A9 9 0 0 0 10 23M22 9A9 9 0 0 1 22 23M7 5A14 14 0 0 0 7 27M25 5A14 14 0 0 1 25 27'),
    tower: plate('M8 12H24L26 28H6Z') +
      solid('M4 3H9V7H13V3H19V7H23V3H28V11L24 15H8L4 11ZM13 28V21A3 3 0 0 1 19 21V28Z') +
      ink('M4 28H28'),
    mark: solid('M2 3H9V8L13 10V3H19V10L23 8V3H30V15Q30 23 16 31Q2 23 2 15ZM8 13V16Q8 20 13 23V16ZM24 13L19 16V23Q24 20 24 16Z')
  };

  window.glyph = (id, size = 24) => {
    const px = Number(size) > 0 ? Number(size) : 24;
    const body = Object.hasOwn(shapes, id) ? shapes[id] : shapes.mark;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="${px}" height="${px}" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true" focusable="false">${body}</svg>`;
  };
})();
