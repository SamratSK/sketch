// Processing's named numbers.
export const CONSTANTS = {
  // shape and text positions
  CORNER: 0, CORNERS: 1, RADIUS: 2, CENTER: 3, LEFT: 37, RIGHT: 39, TOP: 101, BOTTOM: 102, BASELINE: 0,
  // arc and shape ends
  OPEN: 1, CHORD: 2, PIE: 3, CLOSE: 2,
  // stroke caps and joins
  SQUARE: 1, ROUND: 2, PROJECT: 4, MITER: 8, BEVEL: 32,
  // colour modes
  RGB: 1, HSB: 3,
  // beginShape kinds
  POINTS: 3, LINES: 5, TRIANGLES: 9, TRIANGLE_STRIP: 10, TRIANGLE_FAN: 11, QUADS: 17, QUAD_STRIP: 18,
  // text styles
  NORMAL: 0, BOLD: 1, ITALIC: 2, BOLDITALIC: 3,
  // cursors
  ARROW: 0, CROSS: 1, TEXT: 2, WAIT: 3, HAND: 12, MOVE: 13,
  // keys
  BACKSPACE: 8, TAB: 9, ENTER: 10, RETURN: 13, SHIFT: 16, CONTROL: 17, ALT: 18, ESC: 27, UP: 38, DOWN: 40,
  DELETE: 127, CODED: 65535,
} as const;
