/**
 * Asks a canvas to draw itself at once. A WebGL canvas holds its picture only until the browser has shown it, so whoever
 * wants to read one that draws on demand sends it this first (docs/specs/012-reports/reports.md, The picture).
 */
export const DRAW_AGAIN = 'studio:draw-again'
