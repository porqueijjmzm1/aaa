declare module "cm-chessboard/src/Chessboard.js" {
  export const Chessboard: any;
  export const COLOR: { white: "w"; black: "b" };
  export const INPUT_EVENT_TYPE: Record<string, string>;
  export const BORDER_TYPE: Record<string, string>;
  export const FEN: { start: string; empty: string };
}
declare module "cm-chessboard/src/extensions/markers/Markers.js" {
  export const Markers: any;
  export const MARKER_TYPE: Record<string, { class: string; slice: string }>;
}
declare module "cm-chessboard/src/extensions/arrows/Arrows.js" {
  export const Arrows: any;
  export const ARROW_TYPE: Record<string, { class: string }>;
}
declare module "cm-chessboard/src/extensions/promotion-dialog/PromotionDialog.js" {
  export const PromotionDialog: any;
  export const PROMOTION_DIALOG_RESULT_TYPE: Record<string, string>;
}
